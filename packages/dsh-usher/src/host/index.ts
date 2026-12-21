/**
 * dsh-usher 派发闸门。
 *
 *  1. 默认工具面由各预设显式挂载；本插件再按预设做一层工具裁剪兜底；
 *  2. 拦截创建子代理的调用：参数必须是任务 id；
 *  3. 同一轮创建/修改的任务不能本轮派发，且轮次必须由用户消息启动；
 *  4. 计划模式下拒绝创建子代理与派发任务；
 *  5. 子代理启动后，把任务内容注入它的系统提示词，并把任务改派给它。
 *
 * 不拦截 shell、不拦文件改动、不做回执。
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { TeamTaskId } from '@deepseek-ai/dsh-agent-team'
import type { Session } from '@deepseek-ai/dsh-session'
import type { PreToolDecision, ToolExecution } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-plan-mode'
import type {} from '@deepseek-ai/dsh-subagent'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { registerSkills } from './skills.js'

export const name = 'usher'
export const inject = ['tools', 'systemPrompt']

const CREATE_TOOLS = new Set(['subagent', 'subagent_fork'])
const TASK_ID = /^task-([1-9]\d*)$/
const TASK_ID_ANY = /(?:^|[^A-Za-z0-9_-])(task-[1-9]\d*)(?![A-Za-z0-9_-])/

const ROUTER_PRESET = 'usher-router'
const EXECUTOR_PRESET = 'usher-executor'
const EXPLORER_PRESET = 'usher-explorer'
const USHER_PRESETS = new Set([ROUTER_PRESET, EXECUTOR_PRESET, EXPLORER_PRESET])

const MUTATE_TOOLS = ['team_task_update']
const PLUGIN_TOOLS = ['plugin_manager', 'plugin_market']

interface TurnState {
  seq: number
  byUser: boolean
}

interface SessionState {
  turn: TurnState | null
  tasks: Map<string, number>
  planActive: boolean
}

interface ChildBinding {
  taskId: string
  text: string
}

function presetOf(agent: Agent | undefined): string | undefined {
  const value = agent?.session?.header?.agentPreset
  return typeof value === 'string' && value !== '' ? value : undefined
}

function denyFor(preset: string | undefined): string[] | undefined {
  if (preset === undefined || !USHER_PRESETS.has(preset)) return undefined
  return [...MUTATE_TOOLS, ...PLUGIN_TOOLS]
}

function deny(reason: string): PreToolDecision {
  return { kind: 'deny', reason }
}

function argsOf(exec: Readonly<ToolExecution>): Record<string, unknown> {
  const raw = exec.arguments
  return typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {}
}

export function apply(ctx: Context): void {
  // 可选服务要现取：插件 apply 时它们可能还没挂载。每次调用都重新 ctx.get。
  const teams = () => ctx.get('agentTeams')
  const subs = () => ctx.get('subagents')
  const agents = () => ctx.get('agents')
  const agentPresets = () => ctx.get('agentPresets')

  const sessions = new Map<string, SessionState>()
  const childTasks = new Map<string, ChildBinding>()
  /** 已经补过 Team 模式的主会话。 */
  const teamEnsured = new Set<string>()

  const stateOf = (id: string): SessionState => {
    let state = sessions.get(id)
    if (state === undefined) {
      state = { turn: null, tasks: new Map(), planActive: false }
      sessions.set(id, state)
    }
    return state
  }

  // usher 会话必须开着 Team 模式，任务板工具才会出现。
  // defaultEnabled 只覆盖新启动的会话；复用旧空白会话时不会触发，所以在预设被选中时补一次。
  const ensureTeam = (agent: Agent): void => {
    const t = teams()
    const s = subs()
    if (t === undefined || s === undefined) return
    try {
      if (t.isEnabled(agent)) return
      const root = s.rootOf(agent)
      if (root !== agent) return
      agent.session.append('team/mode', { enabled: true })
    } catch (error) {
      ctx.logger?.warn?.(`usher: 开启 Team 模式失败: ${String(error)}`)
    }
  }

  const presetFor = (agent: Agent | undefined): string | undefined => {
    if (agent === undefined) return undefined
    const direct = presetOf(agent)
    if (direct !== undefined) return direct
    try {
      return agentPresets()?.presetForSession(agent.session) ?? undefined
    } catch {
      return undefined
    }
  }

  ctx.on('agent/created', ({ agent }) => {
    const preset = presetFor(agent)
    if (preset === ROUTER_PRESET) ensureTeam(agent)
    const denyList = denyFor(preset)
    if (denyList === undefined) return undefined
    agent.ctx.effect(() => {
      // restrict 只接受当前 profile 里真实注册的全局工具；插件管理工具在 Web profile 里不注册。
      try {
        return agent.ctx.tools.restrict({ deny: denyList })
      } catch {
        try {
          return agent.ctx.tools.restrict({ deny: ['team_task_update'] })
        } catch {
          return () => {}
        }
      }
    })
    return undefined
  })

  ctx.on('agent-preset/selected', (sessionId, preset) => {
    if (preset !== ROUTER_PRESET) return
    const agent = agents()?.get(sessionId)
    if (agent !== undefined) ensureTeam(agent)
  })

  // 子代理初始化消息里带任务 id：记下任务内容，并把任务改派给它。
  const bindChild = (session: Session, messageText: string): void => {
    const childId = session.header.id
    if (childTasks.has(childId)) return
    if (session.header.origin !== 'subagent') return
    const t = teams()
    const s = subs()
    const a = agents()
    if (t === undefined || s === undefined || a === undefined) return
    const match = TASK_ID_ANY.exec(messageText)
    if (match === null) return
    const taskId = match[1]
    const agent = a.get(childId)
    if (agent === undefined) return
    let root: Agent | undefined
    try {
      root = s.rootOf(agent)
    } catch {
      root = undefined
    }
    if (root === undefined) return
    let task
    try {
      task = t.getTask(root, taskId as TeamTaskId)
    } catch {
      task = undefined
    }
    if (task === undefined) return
    const text = typeof task.description === 'string' ? task.description : ''
    childTasks.set(childId, { taskId, text })
    t.updateTask(root, {
      taskId: taskId as TeamTaskId,
      expectedRevision: task.revision,
      action: 'reassign',
      owner: childId,
    }).catch((error) => ctx.logger?.warn?.(`usher: 改派 ${taskId} 失败: ${String(error)}`))
  }

  ctx.on('session/event', (session, event) => {
    const state = stateOf(session.header.id)
    switch (event.type) {
      case 'turn/start':
        state.turn = { seq: event.seq, byUser: false }
        break
      case 'turn/end':
        state.turn = null
        break
      case 'user/message': {
        const message = event.data
        if (message.source.kind === 'user' && state.turn !== null) {
          state.turn.byUser = true
        }
        if (session.header.origin === 'subagent') {
          const text = message.content
            .filter(block => block.type === 'text')
            .map(block => block.text)
            .join('\n')
          bindChild(session, text)
        }
        break
      }
      case 'team/task': {
        const task = event.data.task
        if (typeof task.id === 'string') state.tasks.set(task.id, event.seq)
        break
      }
      case 'plan/mode': {
        state.planActive = event.data.active === true
        break
      }
      case 'agent-preset/selected': {
        if (event.data.agentPreset !== ROUTER_PRESET) break
        if (session.header.origin === 'subagent') break
        const id = session.header.id
        if (teamEnsured.has(id)) break
        teamEnsured.add(id)
        queueMicrotask(() => {
          try {
            session.append('team/mode', { enabled: true })
          } catch (error) {
            ctx.logger?.warn?.(`usher: 开启 Team 模式失败: ${String(error)}`)
          }
        })
        break
      }
      default:
        break
    }
  })

  // 派发前校验：任务 id、用户轮次、隔一轮、计划模式。
  ctx.on('tools/pre-execute', async (exec, next) => {
    const preset = presetFor(exec.agent)
    const args = argsOf(exec)
    if (USHER_PRESETS.has(preset ?? '') && (args['sandbox_permissions'] !== undefined || args['justification'] !== undefined)) {
      return deny('本预设不提权：不能使用 sandbox_permissions。')
    }
    if (!CREATE_TOOLS.has(exec.name)) return next()
    const agent = exec.agent
    if (agent === undefined) return next()
    if (preset !== ROUTER_PRESET) return next()

    const raw = args['prompt']
    const prompt = typeof raw === 'string' ? raw.trim() : ''
    const match = TASK_ID.exec(prompt)
    if (match === null) {
      return deny('派发参数必须是任务板上的任务 id（例如 task-3）。')
    }
    const taskId = match[0]

    const t = teams()
    const s = subs()
    if (t === undefined || s === undefined) {
      return deny('任务板服务不可用。')
    }
    let root: Agent | undefined
    try {
      root = s.rootOf(agent)
    } catch {
      root = undefined
    }
    if (root === undefined) return deny('当前没有可用的任务树。')
    try {
      t.getTask(root, taskId as TeamTaskId)
    } catch {
      return deny(`任务板上没有 ${taskId}。`)
    }

    const state = stateOf(agent.session.header.id)
    if (state.planActive) return deny('计划模式中：先退出计划模式再派发。')
    if (state.turn === null) return deny('派发必须发生在用户消息启动的轮次里。')
    if (state.turn.byUser !== true) {
      return deny('当前轮次不是用户消息启动的：目标驱动、注入、子代理启动的轮次不能派发。')
    }
    const mutatedAt = state.tasks.get(taskId)
    if (mutatedAt !== undefined && mutatedAt >= state.turn.seq) {
      return deny(`${taskId} 是本轮创建或修改的，下一轮再派发。`)
    }
    return next()
  })

  // 兜底：工具级硬拒绝。
  ctx.tools.guard((exec) => {
    const preset = presetFor(exec.agent)
    const denyList = denyFor(preset)
    if (denyList !== undefined && denyList.includes(exec.name)) {
      return `工具 ${exec.name} 在 ${preset} 预设里被禁用。`
    }
    const args = argsOf(exec)
    if (USHER_PRESETS.has(preset ?? '') && (args['sandbox_permissions'] !== undefined || args['justification'] !== undefined)) {
      return '本预设不提权：不能使用 sandbox_permissions。'
    }
    return undefined
  })

  // 注册场景 skill（初始提示词只写「什么情况看哪个 skill」，细节按需加载）。
  registerSkills(ctx)

  // 给模板化创建的子代理注入任务内容。
  ctx.systemPrompt.section({
    name: 'usher:task',
    order: 900,
    text: (context) => {
      const agent = context.agent
      if (agent === undefined) return ''
      const binding = childTasks.get(agent.session.header.id)
      if (binding === undefined) return ''
      return `你是被模板化创建的子代理。${binding.taskId} 在任务板上的内容为：${binding.text}`
    },
  })
}
