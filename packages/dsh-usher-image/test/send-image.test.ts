import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { apply } from '../src/host/index.js'

interface SentMessage {
  readonly targetId: string
  readonly blocks: readonly Record<string, unknown>[]
}

// 1x1 PNG（只要求文件头被识别为 PNG；附件服务由假实现替代）。
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function setup() {
  let definition: ToolDefinition | undefined
  const admitted: Record<string, unknown>[] = []
  const sent: SentMessage[] = []
  let resolveFailure: Error | undefined
  const ctx = {
    tools: {
      register(d: ToolDefinition) { definition = d },
    },
    attachments: {
      async admitPromptContent(parts: Record<string, unknown>[]) {
        admitted.push(...parts)
        return parts.map(part => part['type'] === 'text'
          ? part
          : {
            type: 'image',
            attachment: {
              attachmentId: 'sha256:test',
              mediaType: part['mediaType'],
              width: 1,
              height: 1,
              bytes: PNG.length,
              name: part['name'],
            },
          })
      },
    },
    subagents: {
      async resolveName(_sender: unknown, name: string) {
        if (resolveFailure !== undefined) throw resolveFailure
        return `session-${name}`
      },
      async sendMessage(_sender: unknown, targetId: string, blocks: Record<string, unknown>[]) {
        sent.push({ targetId, blocks })
        return 'msg-1'
      },
    },
  }
  apply(ctx as unknown as Context)
  assert.ok(definition !== undefined, 'send_image 应被注册')
  return {
    definition,
    admitted,
    sent,
    failResolve(error: Error) { resolveFailure = error },
  }
}

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-usher-image-test-'))
  writeFileSync(join(dir, 'pic.png'), PNG)
  writeFileSync(join(dir, 'note.txt'), 'not an image')
  return dir
}

const execFor = (dir: string) => ({
  agent: { session: { header: { cwd: dir } } },
  signal: new AbortController().signal,
})

test('send_image 的参数是 JSON Schema，agent/path 必填', () => {
  const { definition } = setup()
  assert.equal(definition.name, 'send_image')
  assert.equal(definition.parameters['type'], 'object')
  assert.deepEqual(definition.parameters['required'], ['agent', 'path'])
  assert.deepEqual(Object.keys(definition.parameters['properties'] as Record<string, unknown>), ['agent', 'path', 'text'])
})

test('发送：图片经附件准入后以 image 块随消息推给目标代理', async () => {
  const dir = workspace()
  try {
    const { definition, admitted, sent } = setup()
    const result = await definition.execute({ agent: 'lead', path: 'pic.png', text: 'note' }, execFor(dir) as never)
    assert.equal(result, 'sent image to agent lead (messageId: msg-1)')
    assert.deepEqual(admitted.map(part => part['type']), ['text', 'image'])
    assert.equal(admitted[1]['mediaType'], 'image/png')
    assert.equal(sent.length, 1)
    assert.equal(sent[0].targetId, 'session-lead')
    assert.deepEqual(sent[0].blocks.map(block => block['type']), ['text', 'image'])
    const image = sent[0].blocks[1]['attachment'] as Record<string, unknown>
    assert.equal(image['attachmentId'], 'sha256:test')
    assert.equal(image['mediaType'], 'image/png')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('缺 agent/path 参数直接报错', async () => {
  const dir = workspace()
  try {
    const { definition } = setup()
    await assert.rejects(() => definition.execute({ path: 'pic.png' }, execFor(dir) as never), /agent/)
    await assert.rejects(() => definition.execute({ agent: 'lead' }, execFor(dir) as never), /path/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('按文件头识别格式：非图片内容报错', async () => {
  const dir = workspace()
  try {
    const { definition } = setup()
    await assert.rejects(
      () => definition.execute({ agent: 'lead', path: 'note.txt' }, execFor(dir) as never),
      /不是受支持的图片/,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('找不到目标代理时报错并保留原因', async () => {
  const dir = workspace()
  try {
    const { definition, failResolve } = setup()
    failResolve(new Error('unknown agent'))
    await assert.rejects(
      () => definition.execute({ agent: 'nobody', path: 'pic.png' }, execFor(dir) as never),
      /找不到目标代理 "nobody"：unknown agent/,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
