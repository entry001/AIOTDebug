# AIOTDebug 调试工作站

## Goal

做一个 Windows 桌面调试工作站，让嵌入式和音视频开发者在同一个窗口里连接设备、看字节流或视频，并用大模型解释报文和视频故障。用户不再需要在串口助手、网络调试助手、抓包工具、播放器和命令行之间来回切换。

## Background

仓库在规划时几乎只有 README，产品名定为 AIOTDebug。范围、协议边界和四条 Windows 落地决定已经在规划对话里确认。`.trellis/spec/` 仍是 Trellis 初始化留下的空模板，不能当作本产品的实现约定。

## Requirements

1. 界面固定为三栏：左侧连接中心、中间数据或画面工作台、右侧 AI 副驾驶。
2. 字节协议覆盖串口（含 RS485 的 RTS 方向控制）、TCP/UDP 的 Client 与 Server、WebSocket 的 Client 与 Server、MQTT 的订阅与发布。
3. 媒体协议覆盖 RTSP、RTMP、WebRTC 调试客户端，以及 ONVIF 发现、取流和设备支持时的强制 I 帧。
4. 多会话用标签页打开。工程保存为单个 `*.aiotws.json`，可以在团队之间分享。API Key 和 License 不进工程文件。
5. 字节工作台支持 Hex、ASCII、UTF-8，带毫秒时间戳、累计字节和正则高亮。正则只高亮，不删除原始流。
6. RTSP/RTMP 由每路一个 `media-engine.exe` 解复用。渲染进程通过 `127.0.0.1` 上的 WebSocket 直接接收 Annex-B，并用 WebCodecs 硬解。画面叠加 FPS、码率、GOP、关键帧间隔、PTS/DTS。
7. AI 可以解析选中报文、按自然语言生成待发送指令、生成受限压测脚本，并依据最近 10 秒的信令、丢包和解码日志给出视频根因。发送和运行脚本必须经用户确认。
8. 公开仓库保留模型网关、基础提示词、CRC 和插件契约。高阶诊断模板、报告导出和 License 放在默认不检出的 `pro` 子模块。没有该目录时，基础功能仍可编译和使用。
9. 桌面端使用 Electron 32 或更高的当前稳定版。没有 HEVC 视频扩展时，界面说明原因，并允许改播 H.264。

## Acceptance Criteria

- [ ] 父任务下的七个子任务都有独立验收，并且按依赖顺序完成后，下面的总验收可以通过。
- [ ] 虚拟串口对或 TCP echo 可以双向收发 Hex，工程重开后会话还在。
- [ ] MQTT 可以订阅，并发布 Hex 载荷。
- [ ] 两路 RTSP 同时播放时出现两个 `media-engine.exe`，关掉一路不影响另一路。渲染进程直连本机 WebSocket，H.264 Annex-B 能出图，叠加层有 FPS、码率、关键帧间隔和 PTS/DTS。
- [ ] 参数集变化会重建解码器。带 B 帧的样本按解码序播放。无 HEVC 扩展时，H.265 失败提示可读。
- [ ] 选中一条带 CRC16 的报文后，AI 给出字段表，本地校验结果覆盖模型的对错判断。自然语言生成的报文必须确认后才发送。
- [ ] 不检出 `pro` 时，解析和开流仍可用，报告导出显示为未安装。
- [ ] 人为制造关键帧丢失或明显抖动后，诊断结论引用统计里的时间点。
- [ ] electron-builder 打出的 Windows 目录包带有 `media-engine.exe` 和 FFmpeg 运行库。

## Out of Scope

- 做成通用抓包器或 NVR。
- 自建 WebRTC 信令服务器。WebRTC 只做 WHIP/WHEP 和手动 SDP。
- ONVIF 的完整设备控制面。只做发现、设备信息、媒体 Profile、RTSP 地址和强制 I 帧。
- RS485 的电气层。软件只做串口加 RTS。
- 用模型识别花屏像素作为主诊断路径。
- 在应用内启动任意 Python 解释器。Python 压测脚本只导出文件。
- 公开仓库包含高阶提示词、报告导出实现或 License 校验实现。

## Key Decisions

- 每路 RTSP/RTMP 独占一个引擎进程，避免 FFmpeg 全局 `av_log` 串线，也避免一路崩溃拖垮界面。同时播放默认最多 4 路。
- 编码帧走本机 WebSocket，文本帧和二进制帧用 opcode 分开。主进程只负责启动、回收和把端口交给渲染进程。
- 解复用输出统一为 Annex-B。WebCodecs 不传 `description`。参数集变化时重建解码器。有 B 帧时按解码序送入，时间戳用 PTS。
- 丢包不改 libavformat。能在解复用前读到 RTP 序号就直接计数，否则只解析本进程日志里的 miss 行。
- 压测脚本只允许调用注入的 `session.send`、`session.wait`、`session.waitPacket`。

## Child Map

父任务保存总需求和总验收，不直接写产品代码。子任务按下面的顺序交付，后一个可以依赖前一个已经落地的契约：

1. `12-01-desktop-shell`：三栏壳、会话模型、工程文件、插件宿主。
2. `12-01-byte-bench`：串口、TCP、UDP、WebSocket、MQTT 和 Hex 工作台。依赖桌面壳的会话模型。
3. `12-01-ai-core`：模型网关、报文解析、指令生成、压测脚本、CRC。依赖选区和工作台。
4. `12-01-media-player`：媒体引擎和 WebCodecs 播放。依赖桌面壳的会话标签，不依赖字节协议。
5. `12-01-onvif-webrtc`：ONVIF 和 WebRTC。依赖播放器会话和连接中心。
6. `12-01-video-diagnosis`：10 秒诊断上下文和诊断卡。依赖播放器统计和 AI 网关。
7. `12-01-windows-package`：打包和总验收。依赖前面全部子任务。
