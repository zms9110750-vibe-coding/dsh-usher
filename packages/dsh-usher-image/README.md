# dsh-usher-image

代理之间发送图片的独立插件，只注册一个 `send_image` 工具。和派发闸门（`dsh-usher`）分包，互不依赖。

## 工具

`send_image({ agent, path, text? })`

- `agent`：接收方名字（`list_agents` 里的名字）。
- `path`：图片的绝对路径，支持 PNG / JPEG / GIF / WebP。
- `text`：可选，附带的文字。

调用后图片作为附件进入接收方的下一条用户消息（`ImageBlock`），文字一起发送。返回发送结果和 messageId。

## 安装

```powershell
$env:DSH_HOME='X:\dsh_plugin\isolation'
$dsh='B:\DeepSeek Harness\0.2.2-rc2\resources\runtime\cli\bin\dsh.cmd'
& $dsh plugin --profile <profile> add 'link:<repo>\project\dsh-usher\packages\dsh-usher-image'
```

## 已知边界

- 发送前不预检接收方模型是否支持图片；不支持时会在接收方下一次请求失败。
- 只按文件头识别 PNG/JPEG/GIF/WebP，不支持的格式报错。
