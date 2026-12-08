# 界面操作路径

给其他 agent 用的定位表。改某个功能前先在这里找到入口，再打开对应文件。不要从 DOM 反推业务状态；字节选区读 `getByteSelection()`。

窗口只有一条界面，没有路由。三栏从左到右是「连接中心」「会话工作台」「AI 副驾驶」，顶上是无边框标题栏。状态列的含义：`可用` 已接上，`只读` 只展示，`禁用` 按钮在但点不了，`占位` 能建会话但不会连接。

CDP 验证见仓库根目录 `AGENTS.md`。打开、保存工程会弹出系统对话框，脚本覆盖不到。点击用 `--eval`，结果用 `--assert`，不能用 `--expect`（`--expect` 在点击之前检查）。

## 标题栏

文件：`apps/desktop/src/renderer/src/title-bar.tsx`。工程读写在 `apps/desktop/src/renderer/src/store.ts` 的 `open` / `save`，主题在 `apps/desktop/src/renderer/src/theme.ts`。

| 功能 | 状态 | 操作路径 | 锚点 | 代码 |
| --- | --- | --- | --- | --- |
| 打开工程 | 可用 | 标题栏 →「打开工程」。成功后断开当前全部会话，载入文件，不自动重连 | 按钮文案「打开工程」 | `useWorkspace.open` → `window.desktop.openWorkspace` |
| 保存工程 | 可用 | 标题栏 →「保存工程」。空标题先收成「未命名会话」再写盘 | 按钮文案「保存工程」 | `useWorkspace.save` → `window.desktop.saveWorkspace` |
| 工程状态 | 只读 | 标题栏中间的标签，例如「尚未打开工程」「已保存 …」「已打开工程」 | `.title-status` | `useWorkspace` 的 `status` |
| 切换深浅色 | 可用 | 标题栏窗口按钮最左。偏好写在本机 `localStorage` 键 `aiot-theme`，默认深色，不进工程文件 | `aria-label` 为「切换到浅色」或「切换到深色」 | `App.toggleTheme` → `writeTheme` |
| 最小化 | 可用 | 标题栏窗口按钮 | `aria-label="最小化"` | `window.desktop.minimizeWindow` |
| 最大化 / 还原 | 可用 | 标题栏窗口按钮，或双击品牌区、状态标签 | `aria-label` 为「最大化」或「还原」 | `window.desktop.toggleMaximizeWindow` |
| 关闭窗口 | 可用 | 标题栏最右 | `aria-label="关闭"` | `window.desktop.closeWindow` |

## 连接中心（左栏）

文件：`apps/desktop/src/renderer/src/App.tsx`。协议文案在 `apps/desktop/src/renderer/src/labels.ts`。

| 功能 | 状态 | 操作路径 | 锚点 | 代码 |
| --- | --- | --- | --- | --- |
| 选择协议 | 可用 | 左栏「协议」下拉。只决定下一次新建用哪种，不改已有会话 | 左栏标题「连接中心」，字段「协议」 | `useWorkspace.setKind` |
| 新建会话 | 可用 | 先选协议，再点「新建会话」。新会话成为当前页签 | 按钮文案「新建会话」 | `useWorkspace.createSession` |
| 调整左栏宽度 | 可用 | 拖左栏与工作台之间的分隔条。宽度限制 220–480，写进工程 `layout.leftWidth` | `aria-label="调整连接中心宽度"` | `App.startResize('left')` → `useWorkspace.setWidth` |

协议与新建后的工作台：

| 协议 | 下拉文案 | 新建后 |
| --- | --- | --- |
| `serial` | 串口 | 字节工作台 |
| `tcp-client` | TCP 客户端 | 字节工作台 |
| `tcp-server` | TCP 服务端 | 字节工作台 |
| `udp` | UDP | 字节工作台 |
| `ws-client` | WebSocket 客户端 | 字节工作台 |
| `ws-server` | WebSocket 服务端 | 字节工作台 |
| `mqtt` | MQTT | 字节工作台 |
| `rtsp` | RTSP | 播放器。地址、传输、B 帧、画面和数据页 |
| `rtmp` | RTMP | 播放器，字段与 RTSP 相同 |
| `webrtc` | WebRTC | 播放器。WHIP、WHEP 或手动 SDP，统计来自 `getStats()`，不启动媒体引擎 |
| `onvif` | ONVIF | 发现设备。选中 Profile 后把 RTSP 地址写入 RTSP 会话，不自动播放 |

字节协议判断是 `packages/shared/src/types.ts` 的 `isByteKind`。默认连接参数是 `packages/shared/src/workspace.ts` 的 `defaultConnection`。`defaultConnection('webrtc')` 是 `{ url: '', signaling: 'whep' }`，`defaultConnection('onvif')` 是 `{ url: '' }`。

## 会话工作台（中栏）

页签在 `App.tsx`。字节工作台在 `apps/desktop/src/renderer/src/byte-bench.tsx`，连接参数表单在 `apps/desktop/src/renderer/src/connection-form.tsx`。RTSP/RTMP 播放器在 `apps/desktop/src/renderer/src/media-bench.tsx`，解码在 `media-playback.ts`。ONVIF 在 `onvif-bench.tsx`，WebRTC 在 `webrtc-bench.tsx` 和 `webrtc-playback.ts`。

没有会话时，中栏是空状态「还没有会话」。

| 功能 | 状态 | 操作路径 | 锚点 | 代码 |
| --- | --- | --- | --- | --- |
| 切换会话 | 可用 | 中栏顶部页签。页签文字是会话标题，空标题显示「未命名会话」 | `.session-tabs` | `useWorkspace.activate` |
| 关闭会话 | 可用 | 页签上的关闭。会断开该会话并清掉它的收发缓冲；当前页关掉后选相邻页 | TDesign `Tabs` 的 removable | `useWorkspace.closeSession` |
| 重命名 | 可用 | 工作台顶部「名称」。失焦时空白收成「未命名会话」 | 字段「名称」 | `useWorkspace.renameSession` |
| 播放 RTSP/RTMP | 可用 | 中栏地址、传输、B 帧，再点「连接」。渲染进程直连 `ws://127.0.0.1:<port>`，主进程不转发码流 | 按钮文案「连接」；首帧前「等待关键帧」 | `MediaBench` → `useWorkspace.connect` → `startMediaPlayer` |
| 扫描 ONVIF | 可用 | 中栏设备地址，扫描后选择 Profile。空网段给出空列表。强制 I 帧的成败写在会话状态里 | `OnvifBench` | `apps/desktop/src/main/onvif.ts`，发现在 `packages/protocol` |
| 播放 WebRTC | 可用 | 中栏地址和信令（WHIP / WHEP / 手动）。手动 SDP 不进工程。统计区有丢包、抖动、解码帧、卡顿 | `WebrtcBench` | `webrtc-playback.ts`，不调用 `media-engine.exe` |

### 连接参数

字节会话的连接参数在下面的表里。RTSP/RTMP 的地址、传输和 B 帧在 `media-bench.tsx`，字段是 `url`、`transport`（`tcp` 或 `udp`）、`allowBFrames`。改字段即写入该会话的 `connection`，保存工程后保留，重新打开不自动重连。已连接时改串口「RTS 方向」会立刻下发。B 帧开关在下一次连接时传给引擎。

| 协议 | 字段 | 代码 |
| --- | --- | --- |
| 串口 | 串口、波特率、RTS 方向（接收 / 发送） | `ConnectionForm`，`kind === 'serial'` |
| TCP 客户端 | 远端地址、远端端口 | `kind === 'tcp-client'` |
| TCP 服务端 | 监听地址、监听端口 | `kind === 'tcp-server'` |
| UDP | 角色（客户端 / 服务端）、地址、端口；客户端另有本地端口 | `kind === 'udp'` |
| WebSocket 客户端 | 地址 | `kind === 'ws-client'` |
| WebSocket 服务端 | 监听地址、监听端口 | `kind === 'ws-server'` |
| MQTT | Broker 地址、主题、客户端编号 | `kind === 'mqtt'` |
| ONVIF | 设备地址 `url` | `onvif-bench.tsx` |
| WebRTC | 地址 `url`、信令 `signaling`（`whip` / `whep` / `manual`）。手动 SDP 文本不进工程 | `webrtc-bench.tsx` |

### 连接、日志、发送

| 功能 | 状态 | 操作路径 | 锚点 | 代码 |
| --- | --- | --- | --- | --- |
| 连接 | 可用 | 参数区右侧「连接」。进行中按钮禁用，标签变为「正在连接」 | 按钮文案「连接」 | `useWorkspace.connect` → `window.desktop.openSession` |
| 断开 | 可用 | 已连接时同一按钮变为「断开」。会话参数保留，缓冲保留 | 按钮文案「断开」 | `useWorkspace.disconnect` → `window.desktop.closeSession(id, false)` |
| 连接状态 | 只读 | 「连接 / 断开」右侧标签：未连接、正在连接、已连接、已断开，或失败原因 | `.stage-actions` 里的 `Tag` | `activeRuntime.status`，主进程经 `session:state` 推送 |
| 切换日志显示 | 可用 | 日志工具条 Hex / ASCII / UTF-8。只改这一屏的显示，不改发送编码，也不写进工程 | `.log-toolbar` 的单选 | `ByteBench` 的 `view` |
| 正则高亮 | 可用 | 工具条输入框。匹配行加高亮，不删除数据。正则无效时输入框警告，日志仍全留 | placeholder「正则高亮，不删除数据」 | `matchLine`（`@aiotdebug/protocol/view`） |
| 字节统计 | 只读 | 工具条「累计 N」「N 条」。缓冲溢出时出现「已丢弃 N」 | `.stage-stat` | `activeRuntime.totalBytes` / `records.length` / `droppedRecords` |
| 选中一行 | 可用 | 点日志一行。右栏出现「待解析：…第 A 到 B 字节」 | `.byte-row` | `ByteBench.onRowClick` → `useWorkspace.selectBytes` → `setByteSelection` |
| 扩大选区 | 可用 | 先点一行，再按住 Shift 点另一行。选区按字节偏移合并 | `.byte-row.is-selected` | 同上，`shiftKey` 分支 |
| 发送编码 | 可用 | 底栏左侧下拉：Hex / ASCII / UTF-8。写入 `connection.encoding`，会进工程文件 | `.send-encoding` | `useWorkspace.updateConnection` |
| 选择远端 | 可用 | 仅 TCP 服务端、UDP、WebSocket 服务端。底栏「远端」下拉，无对端时是「等待对端」 | `.send-remote`，placeholder「远端」 | `ByteBench` 的 `remoteId` |
| 发送 | 可用 | 底栏输入内容后点「发送」。Hex 示例占位「发送内容，例如 0A 0B 0C」。MQTT 用连接参数里的主题当投递目标，不显示远端下拉 | 按钮文案「发送」，`.send-draft` | `useWorkspace.sendBytes` → `window.desktop.sendSession` |

日志列从左到右：方向（接收 / 发送）、时间、对端、位置、内容。空日志文案是「还没有字节。连接后发送或等待对端数据。」

## AI 副驾驶（右栏）

文件：`apps/desktop/src/renderer/src/App.tsx`。四个入口定义在 `labels.ts` 的 `AI_ENTRIES`，目前全部 `disabled`。

| 功能 | 状态 | 操作路径 | 锚点 | 代码 |
| --- | --- | --- | --- | --- |
| 选区摘要 | 只读 | 在中栏点字节后，右栏自动更新。未选时是「先在中间点一行字节，这里才会有东西可解析。」 | `.ai-selection` | `workspace.selection` |
| 解析报文 | 禁用 | 右栏列表第一项。说明「把选中字节读成字段」 | 按钮文案「解析报文」 | `AI_ENTRIES`，尚未接处理函数 |
| 生成指令 | 禁用 | 第二项。说明「按描述写出可发送的一帧」 | 「生成指令」 | 同上 |
| 压测脚本 | 禁用 | 第三项。说明「先预览，再重复发送」 | 「压测脚本」 | 同上 |
| 视频诊断 | 禁用 | 第四项。说明「用最近十秒的信令找卡顿」 | 「视频诊断」 | 同上 |
| 报告导出 | 只读 | 右栏底部。未装 Pro 时为「未安装」 | `.meta-list` 的「报告导出」 | `plugins.exporterLabel` |
| License | 只读 | 同上 | 「License」 | `plugins.licenseLabel` |
| 模型 | 只读 | 同上。空名为「未配置」。当前界面不能改 | 「模型」 | `file.model.name` |
| Ollama | 只读 | 同上。默认 `http://127.0.0.1:11434`。当前界面不能改 | 「Ollama」 | `file.model.ollamaBaseUrl` |
| 开源声明 | 可用 | 「开源组件」→「查看声明」。对话框标题「开源声明」 | `.text-button`，文案「查看声明」 | `App.showNotices` → `window.desktop.getOpenSourceNotices` |
| 调整右栏宽度 | 可用 | 拖工作台与 AI 面板之间的分隔条。宽度限制 220–480，写进 `layout.rightWidth` | `aria-label="调整 AI 面板宽度"` | `App.startResize('right')` → `useWorkspace.setWidth` |

## 改功能时先打开的文件

| 要改的事 | 先打开 |
| --- | --- |
| 按钮、栏位、空状态文案 | `apps/desktop/src/renderer/src/App.tsx`、`byte-bench.tsx`、`connection-form.tsx`、`title-bar.tsx` |
| 协议中文名、AI 入口文案 | `apps/desktop/src/renderer/src/labels.ts` |
| 会话、连接、发送、选区状态 | `apps/desktop/src/renderer/src/store.ts` |
| 选区给后续 AI 读 | `apps/desktop/src/renderer/src/selection.ts` 的 `getByteSelection` |
| 渲染进程到主进程 | `apps/desktop/src/preload/index.ts`，通道常量在 `packages/shared` |
| 真正建连、收发、断连、拉起媒体引擎 | `apps/desktop/src/main/sessions.ts`、`media-process.ts` |
| 播放器画面、小头解析 | `apps/desktop/src/renderer/src/media-bench.tsx`、`media-playback.ts`、`packages/shared/src/media.ts` |
| ONVIF 发现和 WebRTC 信令 | `onvif-bench.tsx`、`webrtc-bench.tsx`、`packages/protocol/src/onvif.ts`、`packages/protocol/src/webrtc.ts` |
| 工程对话框、窗口、开源声明 | `apps/desktop/src/main/index.ts` |
| 协议是否算字节会话、默认连接参数 | `packages/shared/src/types.ts`、`packages/shared/src/workspace.ts` |
