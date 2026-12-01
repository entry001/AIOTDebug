# AIOTDebug 设计

## Boundaries

- `apps/desktop`：Electron 渲染进程和主进程。主进程拥有字节会话、工程读写、进程生命周期和模型网关。渲染进程拥有界面、WebCodecs 和到媒体引擎的 WebSocket。
- `packages/protocol`：串口、TCP、UDP、WebSocket、MQTT、ONVIF。统一 `SessionAdapter`：`open`、`close`、`send`、`onEvent`。
- `packages/ai`：公开网关、基础提示词插槽、JSON 校验、本地 CRC。
- `packages/plugin-api`：`prompts`、`exporters`、`license` 三个钩子。
- `packages/shared`：会话、报文、工作区和统计类型，以及 `*.aiotws.json` 读写。
- `native/media-engine`：一个会话一个进程。只在 stdout 打一行 `ready`，之后只用本机 WebSocket。
- `pro/`：可选 git 子模块。公开构建不初始化它。

`.trellis/spec/` 里的空模板不是本设计的约束。实现以本文件和对应子任务的 `design.md` 为准。代码落地后再把真实约定写回 spec。

## Session Model

会话种类：`serial`、`tcp-client`、`tcp-server`、`udp`、`ws-client`、`ws-server`、`mqtt`、`rtsp`、`rtmp`、`webrtc`、`onvif`。

字节事件留在主进程环形缓冲里，大约 64MB 或 20 万条，以先到者为准，每 32ms 批量推给界面。界面只虚拟滚动可见行。

媒体会话有「数据」和「画面」两个子页。数据页显示信令、统计和解码日志。画面页显示 WebCodecs 输出和叠加层。

## Media Path

```mermaid
flowchart LR
  mainProc[ElectronMain] -->|"spawn 和回收"| engine[MediaEngineProcess]
  engine -->|"stdout 一行 ready"| mainProc
  mainProc -->|"ws 地址"| renderer[Renderer]
  engine -->|"文本 JSON 与二进制 Annex-B"| renderer
  renderer --> decoder[WebCodecs]
```

启动参数包含 url、协议和 transport。进程绑定 `127.0.0.1:0`。WebSocket 只接受本机连接。

文本消息：

- 引擎发送 `signal`、`stats`、`decoder`、`codec`、`error`。
- 渲染进程发送 `requestKeyFrame`。

二进制帧：固定小头加 Annex-B 访问单元。小头包含 codec、关键帧标记、PTS、DTS、参数集是否变化。AVCC/HVCC 在引擎里写成 `00 00 00 01` 起始码，参数集放在关键帧前面。

`stats` 字段：`fps`、`bitrate`、`gopSize`、`keyframeIntervalMs`、`pts`、`dts`、`rtpLoss`、`jitterMs`。

播放器按解码序送入访问单元，`timestamp` 使用 PTS 微秒。存在 B 帧时不按显示序重排，也不开启会跳过重排的低延迟解码提示。`codec` 的参数集哈希变化时，`flush` 后销毁并新建 `VideoDecoder`，从下一帧带参数集的 IDR 继续。

HEVC 创建失败时，把“安装 HEVC 视频扩展或改用 H.264”写进画面状态和诊断缓冲。

## AI Path

网关支持 Ollama `POST /api/chat` 和 OpenAI 兼容 `POST /v1/chat/completions`。温度保持低。结果必须是 JSON，校验失败时保留原文并标成未结构化，不自动发送。

提示词从插件宿主的 `prompts` 插槽读取。公开包提供基础模板。Pro 可以替换诊断模板。

本地校验器覆盖 CRC16-Modbus、CRC16-CCITT、CRC8、CRC32、累加和、异或。模型可以猜测算法，校验是否正确以本地复算为准。

压测运行器只注入三个方法。确认前只展示脚本。

视频诊断的输入是该会话最近 10 秒的 `signal`、`stats`、`decoder` 文本，并截断到上下文上限。报告导出只调用 Pro 的 `exporters`。

## Workspace File

`*.aiotws.json` 包含会话参数、布局、过滤器和模型名称、Ollama 地址。密钥与 License 写到系统用户目录。

## Compatibility

- 目标平台是 Windows。媒体引擎用 CMake 和 MSVC，动态链接 `FFMPEG_DIR` 指向的预编译 FFmpeg。
- Electron 版本不低于 32。H.265 硬解仍依赖系统 HEVC 视频扩展和显卡。
- 默认同时播放上限是 4 个引擎进程。
- 公开 CI 不检出 `pro`。缺少插件时宿主注册空实现。

## Rollback

每个子任务只增加自己的包或目录。回退时删除该子任务引入的目录，并保留已验收子任务的契约。媒体引擎是独立可执行文件，播放器不可用时字节会话和 AI 报文解析仍可运行。
