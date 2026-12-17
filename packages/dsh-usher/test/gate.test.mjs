import assert from 'node:assert/strict'
import { apply } from '../src/host/index.js'

const listeners = new Map()
const guards = []
const sections = []
let planState = { active: false }

const tasks = new Map()
const agents = new Map()
const rootAgent = { session: { header: { id: 'root-1', agentPreset: 'usher-router' } } }
agents.set('root-1', rootAgent)

const ctx = {
  on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, [])
    listeners.get(event).push(fn)
  },
  get(service) {
    if (service === 'planMode') return { get: () => planState }
    if (service === 'agentTeams') {
      return {
        getTask: (_root, id) => {
          if (!tasks.has(id)) throw new Error('not found')
          return tasks.get(id)
        },
        updateTask: async () => ({ ok: true }),
      }
    }
    if (service === 'subagents') return { rootOf: () => rootAgent }
    if (service === 'agents') return { get: (id) => agents.get(id) }
    return undefined
  },
  tools: {
    guard(fn) { guards.push(fn) },
    restrict() { return () => {} },
  },
  systemPrompt: { section(def) { sections.push(def) } },
  logger: { warn() {} },
}

apply(ctx)

const emit = (event, ...args) => {
  for (const fn of listeners.get(event) ?? []) fn(...args)
}

const runPre = async (exec) => {
  let nextCalled = false
  const decision = await listeners.get('tools/pre-execute')[0](exec, async () => { nextCalled = true; return { kind: 'allow' } })
  return { decision, nextCalled }
}

const router = rootAgent
const executor = { session: { header: { id: 'child-1', origin: 'subagent', agentPreset: 'usher-executor' } } }

// 1. 提权被拒
const guard = guards[0]
assert.ok(typeof guard({ name: 'pwsh', agent: executor, arguments: { command: 'x', sandbox_permissions: 'danger-full-access', justification: 'y' } }) === 'string', 'escalation must be denied')
assert.equal(guard({ name: 'pwsh', agent: executor, arguments: { command: 'x' } }), undefined, 'normal shell allowed')

// 2. 子代理改任务被拒
assert.ok(typeof guard({ name: 'team_task_update', agent: executor, arguments: {} }) === 'string')
assert.ok(typeof guard({ name: 'team_task_update', agent: router, arguments: {} }) === 'string')

// 3. 派发参数不是任务 id 被拒
{
  const { decision } = await runPre({ name: 'subagent', agent: router, arguments: { prompt: '随便写点什么' } })
  assert.equal(decision.kind, 'deny')
}

// 4. 本轮创建的任务不能本轮派
{
  emit('session/event', router.session, { type: 'turn/start', seq: 10 })
  emit('session/event', router.session, { type: 'user/message', seq: 11, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] } })
  tasks.set('task-1', { id: 'task-1', description: '读 AGENTS.md 前 5 行', revision: 1 })
  emit('session/event', router.session, { type: 'team/task', seq: 12, data: { task: { id: 'task-1' } } })
  const { decision } = await runPre({ name: 'subagent', agent: router, arguments: { prompt: 'task-1' } })
  assert.equal(decision.kind, 'deny')
}

// 5. 下一轮、用户消息启动后可以派
{
  emit('session/event', router.session, { type: 'turn/end', seq: 13, data: {} })
  emit('session/event', router.session, { type: 'turn/start', seq: 20 })
  emit('session/event', router.session, { type: 'user/message', seq: 21, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '派吧' }] } })
  const { decision, nextCalled } = await runPre({ name: 'subagent', agent: router, arguments: { prompt: 'task-1' } })
  assert.equal(decision.kind, 'allow')
  assert.equal(nextCalled, true)
}

// 6. 非用户消息启动的轮次不能派
{
  emit('session/event', router.session, { type: 'turn/end', seq: 22, data: {} })
  emit('session/event', router.session, { type: 'turn/start', seq: 30 })
  emit('session/event', router.session, { type: 'user/message', seq: 31, data: { source: { kind: 'tool-jobs' }, content: [{ type: 'text', text: 'job done' }] } })
  const { decision } = await runPre({ name: 'subagent', agent: router, arguments: { prompt: 'task-1' } })
  assert.equal(decision.kind, 'deny')
}

// 7. 计划模式冻结
{
  emit('session/event', router.session, { type: 'turn/end', seq: 32, data: {} })
  emit('session/event', router.session, { type: 'turn/start', seq: 40 })
  emit('session/event', router.session, { type: 'user/message', seq: 41, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'go' }] } })
  emit('session/event', router.session, { type: 'plan/mode', seq: 42, data: { active: true } })
  const { decision } = await runPre({ name: 'subagent', agent: router, arguments: { prompt: 'task-1' } })
  assert.equal(decision.kind, 'deny')
  emit('session/event', router.session, { type: 'plan/mode', seq: 43, data: { active: false } })
}

// 8. 子代理注入
{
  const child = { session: { header: { id: 'child-9', origin: 'subagent', agentPreset: 'usher-executor' } } }
  agents.set('child-9', child)
  emit('session/event', child.session, { type: 'turn/start', seq: 1 })
  emit('session/event', child.session, { type: 'user/message', seq: 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'task-1' }] } })
  const text = sections[0].text({ agent: child })
  assert.equal(text, '你是被模板化创建的子代理。task-1 在任务板上的内容为：读 AGENTS.md 前 5 行')
  assert.equal(sections[0].text({ agent: router }), '')
}

console.log('all gate logic checks passed')

