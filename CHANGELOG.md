# 更新记录

## v0.1.0 — 2026-12-17

首次发布。两个独立插件包，均在 DSH 0.2.2-rc.2 上验证。源码为 TypeScript，构建产物（`lib/`）与发布附件为 JavaScript。

### dsh-usher 0.1.0

- 三个代理预设：
  - `usher-router`：主会话只路由。任务板读写、派发、`send_message`、`wait_agent`、`present`、`todo_write`；没有文件读写、命令执行、`ask_user_question`、`team_task_update`、插件管理。
  - `usher-executor`：执行者。文件读写、命令执行、搜索、web、jobs、子代理控制/发现工具、任务板只读；先拒绝派发，流程核验 + 三次握手后才执行。
  - `usher-explorer`：只读探索者。只读文件、搜索、web、任务板只读；先拒绝派发，流程核验 + 三次握手后才执行。
- 派发闸门 `usher`：派发 prompt 必须是 `task-<数字>` 且任务存在；只在用户消息启动的轮次派发；本轮建/改的任务本轮不可派；计划模式冻结派发；子代理启动后以 Lead 身份 `reassign` 任务并把任务内容注入子代理系统提示词；提权调用（`sandbox_permissions`/`justification`）一律拒绝；三个预设都禁 `team_task_update` 与插件管理。
- 13 个 `usher-*` skill：索引 + 3 个路由（建任务/派发/确认）+ 4 个探索（方向/替代/前提/汇报）+ 5 个执行（校验/下一步/正向/逆向/汇报）。
- 用户确认只认「全部通过」与「<任务id>通过」；三次握手定义、断裂重置、子代理不验原文真实性、模板化信息与四类任务独立条件等规则都写在预设初始提示词里，skill 只放该情形下的做法。

### dsh-usher-image 0.1.0

- `send_image({ agent, path, text? })`：读本地 PNG/JPEG/WebP/GIF，经 `ctx.attachments.admitPromptContent` 落盘为附件，再以 `ImageBlock` 引用经 `ctx.subagents.sendMessage` 推给目标代理；工具返回一句状态文本（含 `messageId`），不返回图片给调用方。

### 验证

- 闸门单测（`packages/dsh-usher` 下 `npm test`）：提权拒绝、改任务拒绝、非任务 id 拒绝、本轮创建本轮不可派、用户轮次隔一轮可派、非用户轮次不可派、计划模式冻结、注入文本，全部通过。
- 真实会话端到端：执行者写文件并交付；探索者只读统计目录；`/plan` 计划模式拒绝派发；`send_image` 把红底蓝方块图片推给探索者并正确回报颜色形状。
- 已知边界见根 README 与两个包的 README。
