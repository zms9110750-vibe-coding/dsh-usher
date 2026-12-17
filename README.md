# 引座员（dsh-usher）

主会话只路由：主会话只和用户沟通、把任务放上任务板并派发，执行全部交给子代理；子代理先拒绝派发，走完流程核验和三次握手才动手。另附一个独立的跨代理发图插件。

项目包含两个可独立安装的 DSH 插件包，以及设计文档。

## 包含

| 包 | 作用 | 产物 | 文档 |
| --- | --- | --- | --- |
| `dsh-usher` | 三个预设（`usher-router` / `usher-executor` / `usher-explorer`）+ 派发闸门 + 13 个 `usher-*` skill | `dsh-usher-0.1.0.tgz` | [packages/dsh-usher/README.md](packages/dsh-usher/README.md) |
| `dsh-usher-image` | 跨代理发图：`send_image` 工具（把本地图片作为消息内容推给同一子代理树上的另一个代理） | `dsh-usher-image-0.1.0.tgz` | [packages/dsh-usher-image/README.md](packages/dsh-usher-image/README.md) |

设计过程与取舍在 [meetings/](meetings/)。

## 兼容性

- 只在 **DSH 0.2.2-rc.2** 上验证与使用；两个包的 `engines.dsh` 都是 `>=0.2.2-rc.2 <0.3.0-0`。
- **不兼容 0.3.0-rc.x**：没有适配。0.3 的兼容检查会因 engines 拒绝本包；另外 0.3 默认启用 CUA，会给每个 agent 加 `cua_run_code`，本包没有针对它做拦截。

## 安装（从 Release 产物）

从本仓库的 [Releases](../../releases) 下载两个 `.tgz`，分别装进目标 profile：

```powershell
$dsh = '<DSH 安装位置>\resources\runtime\cli\bin\dsh.cmd'
& $dsh plugin --profile <profile> add <dsh-usher-0.1.0.tgz 路径>
& $dsh plugin --profile <profile> add <dsh-usher-image-0.1.0.tgz 路径>
& $dsh --profile <profile> --no-open
```

重启后，把 profile 的 `agent-preset-registry.default` 设为 `usher-router`（或在预设管理里选它），新建会话即用路由预设。`dsh-usher-image` 只需要 `tools`、`attachments`、`subagents` 三个宿主服务，装好即可给路由用 `send_image`。

## 从源码构建

`lib/` 不入库。每个包各有一个无依赖的构建脚本（复制 `src/` 到 `lib/`）：

```powershell
node packages/dsh-usher/scripts/build.mjs
node packages/dsh-usher-image/scripts/build.mjs
```

之后可以 `npm pack`（在包目录里），或者用 `dsh plugin add link:<本目录>\packages\dsh-usher` 做开发期链接安装。开发期联调建议先装进隔离 `DSH_HOME`，不要直接动正式 profile。

## 怎么用（一句话版）

- 对 `usher-router` 说需求；它先建任务、复述理解并列出“你没说但做的时候会遇到的事”，请你确认。
- 只有两种回复算确认：`全部通过` 或 `<任务id>通过`（如 `task-3通过`）。补信息、改需求、提问都不算，握手从“我想要这个”重新开始。
- 用户确认后路由才能派发；派发 prompt 只准是 `task-<数字>`，且任务必须已在任务板、不是本轮才建/改的。子代理启动后先读任务板，信息不足就拒绝并要求补，够了再走三次握手，对齐后才执行。
- 详情见两个包各自的 README；`send_image` 的参数与推送/读图链路见 [packages/dsh-usher-image/README.md](packages/dsh-usher-image/README.md)。

## 已知边界

- 任务在任务板上完成后仍停在 `in_progress`：本包不提供 `team_task_update` 给任何预设，状态更新留给别的 mod。
- “握手/用户确认”目前只在提示词层强制，工具层的强制是积压项（[meetings/握手强制.md](meetings/握手强制.md)）。
- `send_image` 发送前不预检接收方模型是否支持图片输入；接收方模型不支持图片时，会在它下一次请求时报 `UNSUPPORTED_CONTENT`。
- 0.3.0-rc.x 未适配（见上）。

## 开发与测试

```powershell
node packages/dsh-usher/scripts/build.mjs
node packages/dsh-usher/test/gate.test.mjs   # 闸门 + guard 逻辑检查
```

发布流程四个工作流（`ci` / `dev` / `pre` / `rc`），版本基数取 milestone 标题 `X.Y.Z`：

| 工作流 | 触发 | 行为 |
| --- | --- | --- |
| `ci` | push `master` / PR | 构建两个包、跑闸门测试、打 `-ci.<run>` 版本号并打包上传 artifact |
| `dev` | PR 合并（PR 需带版本 milestone） | 在合并提交打 `vX.Y.Z-dev.N`，两个包改成该版本打包，发预发布 |
| `pre` | issue 关闭且其 milestone 已完成 | 在 `master` HEAD 打 `vX.Y.Z-pre.N`，两个包打 pre 包，发预发布 |
| `rc` | milestone 关闭 | 在 `master` HEAD 打 `vX.Y.Z-rc.N`，发 rc 预发布；并创建/更新正式版 `vX.Y.Z` 的**草稿** Release（附件是两个包声明版本的 tgz，正文自动生成），正式版由人手动发布 |

两个包的 `package.json` 版本号要一起改；workflow 打包时会临时 `npm version` 再 `npm pack`，不会提交回仓库。

## 许可

[MIT](LICENSE)
