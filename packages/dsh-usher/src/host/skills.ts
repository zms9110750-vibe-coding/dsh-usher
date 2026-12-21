/**
 * 把 dsh-usher 自带的场景 skill 注册进全局 skill 层。
 *
 * 三个预设都挂了 tool-skill；skill 内容放在包根 skills/ 目录（Markdown），
 * 初始系统提示词只写「什么情况看哪个 skill」，细节由模型按需加载。
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type { SkillRegistration } from '@deepseek-ai/dsh-skill'

export interface UsherSkill {
  readonly name: string
  readonly file: string
  readonly description: string
}

export const USHER_SKILLS: readonly UsherSkill[] = [
  {
    name: 'usher-index',
    file: 'usher-index.md',
    description: 'usher 体系 skill 索引：以 usher- 开头的 skill 都是本套路由/探索/执行纪律；不确定读哪个时先读本页。',
  },
  {
    name: 'usher-route-complete',
    file: 'usher-route-complete.md',
    description: '路由：语义补全——用户没说但做的时候会遇到的东西。把需求变成任务之前用。',
  },
  {
    name: 'usher-route-dispatch',
    file: 'usher-route-dispatch.md',
    description: '路由：判断任务阶段、该派谁、任务描述的模板化信息。建任务和派发之前用。',
  },
  {
    name: 'usher-route-confirm',
    file: 'usher-route-confirm.md',
    description: '路由：与用户的三次握手、确认的两种字样、子代理问题/阻碍转达、交付。回复用户或处理子代理消息时用。',
  },
  {
    name: 'usher-explore-direction',
    file: 'usher-explore-direction.md',
    description: '探索者：调查粒度=方向（一无所知，只决定往哪查）。确认类型后用。',
  },
  {
    name: 'usher-explore-alternative',
    file: 'usher-explore-alternative.md',
    description: '探索者：调查粒度=替代（已有判断，不确定是否最优，只用本地知识）。确认类型后用。',
  },
  {
    name: 'usher-explore-premise',
    file: 'usher-explore-premise.md',
    description: '探索者：调查粒度=前提（核对事实与猜想是否吻合）。确认类型后用。',
  },
  {
    name: 'usher-explore-report',
    file: 'usher-explore-report.md',
    description: '探索者：证据格式、预期不符的定性、汇报与阻碍。准备回报或判断某处是否缺陷时用。',
  },
  {
    name: 'usher-exec-verify',
    file: 'usher-exec-verify.md',
    description: '执行者：任务是一次校验。要的参数、做法、何时拒绝。',
  },
  {
    name: 'usher-exec-followup',
    file: 'usher-exec-followup.md',
    description: '执行者：任务不为一次校验。下一步是什么、目的、做法、何时拒绝。',
  },
  {
    name: 'usher-exec-forward',
    file: 'usher-exec-forward.md',
    description: '执行者：一次正向操作。要已验证事实/授权不验证事实、拍脑袋清单、何时拒绝。',
  },
  {
    name: 'usher-exec-reverse',
    file: 'usher-exec-reverse.md',
    description: '执行者：一次逆向操作。降级思路、防穷举、成功可能性、何时拒绝。',
  },
  {
    name: 'usher-exec-report',
    file: 'usher-exec-report.md',
    description: '执行者：交付、阻碍、失败复盘与边界。做完、做不了或要汇报时用。',
  },
]

/** 读取并注册全部 skill；skills 服务不可用时静默跳过。 */
export function registerSkills(ctx: Context): void {
  if (typeof ctx.inject !== 'function') return
  ctx.inject(['skills'], (scope) => {
    const service = typeof scope.get === 'function' ? scope.get('skills') : undefined
    if (service === undefined || typeof service.register !== 'function') return
    for (const skill of USHER_SKILLS) {
      try {
        const path = fileURLToPath(new URL(`../../skills/${skill.file}`, import.meta.url))
        const content = readFileSync(path, 'utf8')
        const registration: SkillRegistration = {
          name: skill.name,
          description: skill.description,
          content,
          source: 'runtime',
          invocation: { modelInvocable: true, userInvocable: false },
        }
        scope.effect(() => service.register(registration))
      } catch (error) {
        ctx.logger?.warn?.(`usher: 注册 skill ${skill.name} 失败: ${String(error)}`)
      }
    }
  })
}
