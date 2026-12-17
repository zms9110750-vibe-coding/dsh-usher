/**
 * dsh-usher-image：把一张图片作为消息内容发给同一棵子代理树上的另一个代理。
 *
 * 图片经附件服务校验与规范化后，以 image 内容块随消息投递。
 * 接收方模型必须支持图片输入；本工具不做路由能力检查（见会议文档的已知边界）。
 */

import { readFile } from 'node:fs/promises'
import { basename, isAbsolute, resolve } from 'node:path'

export const name = 'usher-image'
export const inject = ['tools', 'attachments', 'subagents']

const EXTENSIONS = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

function matches(bytes, offset, expected) {
  if (bytes.length < offset + expected.length) return false
  return expected.every((byte, index) => bytes[offset + index] === byte)
}

function matchesAscii(bytes, offset, text) {
  if (bytes.length < offset + text.length) return false
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false
  }
  return true
}

/** 按文件签名识别图片格式，不信任扩展名。 */
function sniffMediaType(bytes, path) {
  if (matches(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (matches(bytes, 0, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (matchesAscii(bytes, 0, 'GIF87a') || matchesAscii(bytes, 0, 'GIF89a')) return 'image/gif'
  if (matchesAscii(bytes, 0, 'RIFF') && matchesAscii(bytes, 8, 'WEBP')) return 'image/webp'
  const extension = path.slice(path.lastIndexOf('.')).toLowerCase()
  const declared = EXTENSIONS[extension]
  throw new Error(`不是受支持的图片（PNG/JPEG/WebP/GIF）：${path}${declared === undefined ? '' : `（扩展名声称 ${declared}）`}`)
}

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export function apply(ctx) {
  ctx.tools.register({
    name: 'send_image',
    description: 'Send one image from a file to another agent in the same subagent tree. The target must be a live root or continuable subagent; the receiver must accept image input.',
    parameters: {
      agent: {
        type: 'string',
        required: true,
        description: 'Target agent name: `lead` for the root, or a full name such as `reviewer/checker`.',
      },
      path: {
        type: 'string',
        required: true,
        description: 'Image file path. A relative path resolves against the caller\'s working directory. PNG, JPEG, WebP, or GIF.',
      },
      text: {
        type: 'string',
        description: 'Optional one-line note delivered with the image.',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const sender = exec.agent
      if (sender === undefined) throw new Error('send_image requires a calling agent')

      const cwd = typeof sender.session?.header?.cwd === 'string' ? sender.session.header.cwd : process.cwd()
      const absolute = isAbsolute(args.path) ? args.path : resolve(cwd, args.path)
      const bytes = await readFile(absolute)
      const mediaType = sniffMediaType(bytes, absolute)

      const parts = []
      if (typeof args.text === 'string' && args.text.trim() !== '') {
        parts.push({ type: 'text', text: args.text })
      }
      parts.push({
        type: 'image',
        mediaType,
        data: bytes.toString('base64'),
        name: basename(absolute),
      })

      const admitted = await ctx.attachments.admitPromptContent(parts)
      const blocks = admitted.map(part => part.type === 'text'
        ? { type: 'text', text: part.text }
        : { type: 'image', attachment: part.attachment })

      let targetId
      try {
        targetId = await ctx.subagents.resolveName(sender, args.agent, exec.signal)
      } catch (error) {
        throw new Error(`找不到目标代理 ${JSON.stringify(args.agent)}：${error instanceof Error ? error.message : String(error)}`)
      }

      const messageId = await ctx.subagents.sendMessage(sender, targetId, blocks, { signal: exec.signal })
      return `sent image to agent ${args.agent} (messageId: ${messageId})`
    },
  })
}
