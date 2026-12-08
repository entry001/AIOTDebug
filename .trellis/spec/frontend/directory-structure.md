# 前端目录

当前桌面端是 Electron 三栏壳。界面状态放在渲染进程，工程文件和插件解析放在主进程。各功能从哪里点进去、对应哪段代码，见 [界面操作路径](./ui-paths.md)。

## 目录

```
apps/desktop/
  src/main/        主进程、工程对话框、插件快照、字节会话
  src/preload/     DesktopBridge
  src/renderer/    三栏界面、useWorkspace、字节工作台
packages/shared/   会话、工程文件、IPC 常量
packages/protocol/ 字节协议适配器、环形缓冲、批量推送
packages/plugin-api/  插件宿主和空插件
```

窗口是无边框的。标题栏、打开/保存、亮暗切换和窗口按钮在同一条栏里，使用 TDesign 组件，不再使用系统标题栏。皮肤记在本地 `aiot-theme`，默认深色。渲染进程通过 `window.desktop` 调用 `saveWorkspace`、`openWorkspace`、`getPluginStatus`、窗口最小化和关闭，以及会话的连接、断开、发送和批次订阅。不要在渲染进程里直接读写工程文件，也不要 import `pro/`。字节适配器只在主进程运行。

会话字段是 `id`、`title`、`kind`，字节会话、RTSP/RTMP、ONVIF 和 WebRTC 还可以有可选 `connection`。重新打开工程后保留连接参数，不自动重连，也不自动播放。RTSP/RTMP 由主进程按会话拉起 `media-engine.exe`，渲染进程直连 `127.0.0.1` 上的 WebSocket。同时最多 4 路。ONVIF 发现在主进程，选中 Profile 后只填写 RTSP 会话。WebRTC 在渲染进程用 `RTCPeerConnection`，不启动媒体引擎。退出应用前要等各路引擎进程树结束。

## 打包

在仓库根目录执行 `npm run pack`。脚本先构建桌面端，再编译 `native/media-engine` 并连同 FFmpeg 运行库放进 `apps/desktop/resources/engine/`，然后用 electron-builder 打出 Windows 目录包和 NSIS 安装程序。

- 目录包：`apps/desktop/release/win-unpacked/AIOTDebug.exe`
- 安装程序：`apps/desktop/release/AIOTDebug-Setup-<version>.exe`
- 引擎目录是 `resources/engine`。打包时用本机的 Visual Studio 2022（v141）编译 `native/media-engine`，并下载 BtbN 的 Windows x64 LGPL 共享库，拒绝带 `--enable-gpl` 或 `--enable-nonfree` 的构建。`media-engine.exe` 和这些 DLL 放在同一目录。
- 开源声明写到 `resources/notices/OPEN-SOURCE-NOTICES.txt`，许可证原文在 `resources/notices/licenses`。安装程序会先展示这份声明。界面右侧「开源组件」可以打开同一份文本。
- 安装后的引擎路径是 `resources/engine/media-engine.exe`。主进程先读 `AIOTDEBUG_ENGINE`，再读用户数据目录里的 `engine-path.json`（字段 `executable`），最后才用包内路径。
- 不要把 `pro/` 打进安装包。界面库已经由渲染进程打包，保持在 devDependencies，避免安装包再带一份源码。

## 界面状态

`useWorkspace` 保存当前 `WorkspaceFile`、新建会话所用的协议、插件快照和状态文字。分隔条宽度限制在 220 到 480。重命名以输入框当前文字为准，空标题显示为「未命名会话」。

AI 面板的解析报文、生成指令、压测脚本、视频诊断保持禁用，直到对应子任务实现。字节选区记在渲染进程的选区对象里，供后续 AI 读取。
