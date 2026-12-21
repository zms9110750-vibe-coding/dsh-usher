# 引座员（dsh-usher）

主会话只路由：主会话只和用户沟通、把任务放上任务板并派发，执行全部交给子代理；子代理先拒绝派发，走完流程核验和三次握手才动手。另附一个独立的跨代理发图插件。

项目包含两个可独立安装的 DSH 插件包，以及设计文档。源码用 TypeScript 开发，构建产物是 `lib/` 下的 JavaScript；打包与发布只带 JS（及 `.d.ts`），不带 TS 源码。

## 包含

| 包 | 作用 | Release 附件 | 文档 |
| --- | --- | --- | --- |
| `dsh-usher` | 三个预设（`usher-router` / `usher-executor` / `usher-explorer`）+ 派发闸门 + 13 个 `usher-*` skill | `dsh-usherv<版本>.tgz` | [packages/dsh-usher/README.md](packages/dsh-usher/README.md) |
| `dsh-usher-image` | 跨代理发图：`send_image` 工具（把本地图片作为消息内容推给同一子代理树上的另一个代理） | `dsh-usher-imagev<版本>.tgz` | [packages/dsh-usher-image/README.md](packages/dsh-usher-image/README.md) |

设计过程与取舍在 [meetings/](meetings/)。

## 兼容性

- 只在 **DSH 0.2.2-rc.2** 上验证与使用；两个包的 `engines.dsh` 都是 `>=0.2.2-rc.2 <0.3.0-0`。
- **不兼容 0.3.0-rc.x**：没有适配。0.3 的兼容检查会因 engines 拒绝本包；另外 0.3 默认启用 CUA，会给每个 agent 加 `cua_run_code`，本包没有针对它做拦截。

## 安装（从 Release 产物）

从本仓库的 [Releases](../../releases) 下载两个 `.tgz`（附件名形如 `dsh-usherv<版本>.tgz`、`dsh-usher-imagev<版本>.tgz`），分别装进目标 profile：

```powershell
$dsh = '<DSH 安装位置>\resources\runtime\cli\bin\dsh.cmd'
& $dsh plugin --profile <profile> add <dsh-usherv<版本>.tgz 路径>
& $dsh plugin --profile <profile> add <dsh-usher-imagev<版本>.tgz 路径>
& $dsh --profile <profile> --no-open
```

重启后，把 profile 的 `agent-preset-registry.default` 设为 `usher-router`（或在预设管理里选它），新建会话即用路由预设。`dsh-usher-image` 只需要 `tools`、`attachments`、`subagents` 三个宿主服务，装好即可给路由用 `send_image`。

## 从源码构建

`lib/` 不入库，两个包都是 TypeScript + `tsc`：

```powershell
cd packages/dsh-usher
npm install
npm run build      # tsc -p tsconfig.json，产出 lib/*.js 与 .d.ts
npm pack           # 产出 dsh-usher-<版本>.tgz

cd ../dsh-usher-image
npm install
npm run build
npm pack
```

开发期也可以不打包，直接 `dsh plugin --profile <profile> add 'link:<本目录>\packages\dsh-usher'`（改完源码先 `npm run build`）。开发期联调建议先装进隔离 `DSH_HOME`，不要直接动正式 profile。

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

开发语言是 TypeScript（`tsconfig.json` 输出到 `lib/`，`tsconfig.test.json` 输出到 `lib-test/`，两者都不入库）：

```powershell
cd packages/dsh-usher
npm install
npm run typecheck
npm run build
npm test            # tsc -p tsconfig.test.json && node --test "lib-test/test/*.test.js"

cd ../dsh-usher-image
npm install
npm run typecheck
npm run build
```

CI 与发布调用组织共享工作流（[zms9110750-vibe-coding/.github](https://github.com/zms9110750-vibe-coding/.github)）：`.github/workflows/{ci,dev,pre,rc}.yml` 是调用方，参数固定为 `language: ts`、两个包的路径（`packages/dsh-usher/package.json`、`packages/dsh-usher-image/package.json`）。`ci` 模板同时跑 `compile-check`（`typecheck` + `build`）和独立 `test`；`dev` / `pre` / `rc` 由共享流水线发现、打包并发布，版本来源按 GitHub 里程碑或 label 判定（见组织仓库 [docs/版本.md](https://github.com/zms9110750-vibe-coding/.github/blob/main/docs/版本.md)）。

| 阶段 | 触发 | 产物 |
| --- | --- | --- |
| `ci` | 任意 PR 合并 | Actions artifact（90 天），版本 `<版本>-ci.<run>` |
| `dev` | 带版本作用对象的 PR 合并 | dev 预览发布，版本 `<版本>-dev.<序号>` |
| `pre` | 带版本作用对象且里程碑进度已满的 issue 关闭 | pre 预览发布，版本 `<版本>-pre.<序号>` |
| `rc` | 名字符合版本作用对象的里程碑关闭 | rc 预览发布 + 正式版 `v<版本>` 草稿；正式版只能手动发布草稿 |

版本作用对象：里程碑名字（或 PR/issue 的 label）是 `SemVer`、`release` 或有效版本字符串。有效版本字符串（例如里程碑 `0.1.0`）会把两个包一起发布、用同一个版本；`release` / `SemVer` 按项目独立发布。插件不是标准库，通常用版本字符串或 `release`。正式版草稿带 `<!-- org-dotgithub:release-draft -->` 标记。

### 手动触发（测试 / 应急）

Actions 里选中 **manual** → Run workflow，可手动选择 `stage`（`ci` / `dev` / `pre` / `rc`）并调用共享 pipeline（模板来自组织仓库 `workflow-templates/manual.yml`）：

- 默认参数已按本仓库配好：`language: ts`、两个包路径、`version: 0.1.0`、`runtime-dependent`、`semver: false`；`version-source: auto` 会把 `0.1.0` 判为直接版本（两个包一起发布、同一版本）。
- `ci` 用项目元数据版本；`dev` / `pre` / `rc` 用 `version`（或显式 `version-source`）；手动 `pre` 不校验里程碑。
- 手动触发会创建真实的预览 Release / tag（`rc` 还会创建正式版草稿），点之前确认要发的版本。
- 正常发布仍走 `dev` / `pre` / `rc` 的事件流程（PR 合并 / issue 关闭 / 里程碑关闭）。
## 许可

[MIT](LICENSE)
