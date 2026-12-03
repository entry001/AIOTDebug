# Windows 打包验收记录

日期：2026-12-03

## 产物

- 目录包：`apps/desktop/release/win-unpacked/AIOTDebug.exe`
- 安装程序：`apps/desktop/release/AIOTDebug-Setup-0.0.1.exe`（约 305 MB）
- 未签名，使用 Electron 默认图标。
- `resources/engine/` 含 `media-engine.exe` 和 7 个 FFmpeg LGPL 共享库。
- 开源声明在安装程序许可页和应用内「开源组件」。

## 本任务验收

- 通过：在 `win-unpacked` 目录启动应用，工作目录就是该目录，未设置 `ELECTRON_RENDERER_URL`。进程保持运行后被关闭。
- 通过：安装目录和 `app.asar` 路径中没有 `pro`。
- 通过：打包脚本编译 `native/media-engine`，并拒绝带 `--enable-gpl` 或 `--enable-nonfree` 的 FFmpeg 构建。
- 通过：用本地 H.264 文件跑通引擎。标准输出只有 `ready` 一行，WebSocket 收到 Annex-B 帧。MPEG-4 在 `ready` 之前被拒绝。
- 未做：应用内 RTSP/RTMP 播放。主进程还不会拉起 `media-engine.exe`。

## 父任务总验收

- 七个子任务尚未全部完成，不能做总通过。
- 串口、TCP、MQTT、CRC、视频诊断和 HEVC 提示没有在这次打包里复测。
- 无 Pro 时应用可以启动。
