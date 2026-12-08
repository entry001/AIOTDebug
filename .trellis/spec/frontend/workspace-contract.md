# 工程文件与插件契约

桌面壳把可分享工程和本机密钥分开，并把 Pro 能力限制在插件宿主里。

## 1. Scope / Trigger

适用于 `*.aiotws.json` 的读写、渲染进程到主进程的工程 IPC，以及 Pro 插件是否安装的判断。后续协议、模型和诊断都要复用这些类型，不能另写一份工程格式。

## 2. Signatures

- `toWorkspaceFile(input: unknown): WorkspaceFile`
- `serializeWorkspace(input: unknown): string`
- `assertNoSecretFields(value: unknown): void`
- `createEmptyWorkspace(): WorkspaceFile`
- `readSessionConnection(input: unknown): SessionConnection`
- `defaultConnection(kind: SessionKind): SessionConnection | undefined`
- `loadPlugins(resolvePro?: () => Plugin | null): PluginHost`
- `toPluginSnapshot(host: PluginHost): PluginSnapshot`
- IPC：`workspace:save`、`workspace:open`、`plugins:status`、`session:open`、`session:close`、`session:send`、`session:rts`、`session:batch`、`session:state`

`WorkspaceFile` 只有 `version`、`sessions`、`layout`、`model`。`model` 只有 `name` 和 `ollamaBaseUrl`。`UserSecrets` 只有 `apiKey` 和 `license`，由用户目录读写函数处理。会话可以带可选 `connection`，没有连接参数时不写出这个字段。

## 3. Contracts

工程文件版本固定为 `1`。会话字段是 `id`、`title`、`kind`，字节会话、RTSP/RTMP、ONVIF 和 WebRTC 可以另有可选的 `connection`。`connection` 只保留 `host`、`port`、`localPort`、`path`、`baudRate`、`rts`、`url`、`topic`、`clientId`、`role`、`encoding`、`transport`、`allowBFrames`、`signaling`。`transport` 只能是 `tcp` 或 `udp`。`allowBFrames` 只能是布尔值。`signaling` 只能是 `whip`、`whep` 或 `manual`。手动 SDP 文本不进工程。没有这些字段时不要写出 `connection`。`kind` 必须属于 `SESSION_KINDS`。布局的 `activeSessionId` 要么是 `null`，要么指向现有会话。连接参数会保留到下次打开，不自动重连，也不自动播放。

`session:state` 在已连接的 RTSP/RTMP 会话上可以带 `mediaPort`，这是 `127.0.0.1` 上的引擎端口。它不写入工程文件。主进程不转发 Annex-B。

插件通过包名 `@aiotdebug/pro` 解析。桌面端不得出现指向 `pro/` 目录的 import。解析失败时注册空插件，快照里的 License 和报告导出都是「未安装」。

## 4. Validation & Error Matrix

| 输入 | 结果 |
| --- | --- |
| 合法版本 1 工程 | 返回白名单字段 |
| `version` 不是 1 | 抛出「工程文件版本不受支持」 |
| 会话编号重复、标题为空、协议未知 | 抛出对应中文错误 |
| 字段名去掉大小写和符号后包含 `apikey` 或 `license`，包括出现在 `connection` 里 | 抛出「工程文件拒绝写入密钥字段」 |
| 会话带白名单连接参数 | 读回这些参数，未知连接字段被丢掉 |
| Pro 包不存在或解析抛错 | `PluginSnapshot` 两项都是「未安装」 |

密钥判断在丢弃未知字段之前执行。`API Key`、`x-api-key`、`license key` 都不能静默删除后保存成功。

## 5. Good/Base/Bad Cases

- 正常：保存含两个会话的工程，再读回，会话编号、标题、协议和当前会话一致。
- 基准：空工程使用左侧 280、右侧 320、空模型名，Ollama 地址为 `http://127.0.0.1:11434`。
- 异常：工程或嵌套对象里出现密钥字段时，`serializeWorkspace` 抛错，不产生文件内容。

## 6. Tests Required

`packages/shared/src/workspace.test.ts` 必须保持这些断言：

- 保存后再打开，会话和布局保持不变。
- 落盘内容只包含允许的字段。
- 拒绝把 API Key 或 License 写入工程文件，包括变体字段名。
- 打开带密钥字段的工程文件时拒绝载入。
- 密钥写入用户目录，不进入工程文件。

## 连接生命周期

`session:open` 返回前，句柄就必须登记。`session:close` 要立刻中止尚未完成的 TCP、UDP、WebSocket、MQTT 和串口，并把这次结果标成过期。过期的成功或失败不能再改当前会话，也不能删掉用户随后新建的会话。串口如果在取消之后才真正打开，要在随后的打开事件里关掉，避免句柄泄漏。

## 7. Wrong vs Correct

错误：保存前删除不认识的字段，于是 `apiKey` 被悄悄丢掉，调用方以为保存成功。

正确：先用 `assertNoSecretFields` 扫描全部键名，命中密钥就抛错，然后 `toWorkspaceFile` 只复制白名单。
