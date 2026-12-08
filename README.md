# AIOTDebug

Windows 桌面调试工作站。在同一个窗口里连接设备、看字节流或视频。界面固定三栏：左侧连接中心、中间工作台、右侧 AI 副驾驶。

当前版本 `0.0.1`。字节协议、RTSP/RTMP、WebRTC 和 ONVIF 可以实际使用。右侧四个 AI 入口还没接上，选中的字节会留在那里，等模型网关接上后直接用。报告导出和 License 在没有可选包 `@aiotdebug/pro` 时显示「未安装」，基础功能照常可用。

## 功能

**字节会话**可以收发：串口（含 RTS 方向）、TCP 客户端与服务端、UDP、WebSocket 客户端与服务端、MQTT 订阅与发布。日志支持 Hex、ASCII、UTF-8，带时间和累计字节。正则只做高亮，不删原始数据。点一行记下选区，按住 Shift 再点另一行可以扩选。

**RTSP / RTMP** 每路拉起一个 `media-engine.exe` 解复用，渲染进程用本机 WebSocket 收 Annex-B，再用 WebCodecs 解码。画面上有 FPS、码率、GOP、关键帧间隔、PTS 和 DTS。没有 HEVC 解码器时会提示安装 Windows HEVC 视频扩展，或改播 H.264。同时播放默认最多 4 路。

**WebRTC** 在渲染进程里播放，不拉起媒体引擎。支持 WHEP、WHIP 和手动 SDP。

**ONVIF** 做发现、设备信息、媒体 Profile、取出 RTSP 地址，以及设备支持时的强制 I 帧。不做完整设备控制。

工程保存为单个 `*.aiotws.json`，可以互相传递。API Key 和 License 不会写进工程。重新打开工程后会话还在，但不会自动重连。

## 环境

- Windows 10 或更高
- Node.js 22 或更高
- 开发依赖用 npm 安装。串口绑定带预编译文件，不需要本机再编译

打包还需要：

- Visual Studio 2022 Build Tools，并且装有 CMake 和 v141 工具集。脚本按 Build Tools 的默认安装路径调用
- `curl.exe`（Windows 自带即可）
- 能下载 [BtbN FFmpeg LGPL 共享库](https://github.com/BtbN/FFmpeg-Builds/releases)。打包脚本会拉取并缓存到 `apps/desktop/third_party/ffmpeg/`

## 仓库

```text
apps/desktop          Electron 桌面端（主进程、预加载、渲染界面）
packages/shared       工程文件、会话和媒体类型
packages/protocol     串口、TCP、UDP、WebSocket、MQTT、ONVIF、WebRTC
packages/plugin-api   可选 Pro 插件的宿主契约
native/media-engine   RTSP/RTMP 解复用进程（C++，链接 FFmpeg）
```

## 开发

在仓库根目录：

```bash
npm install
npm run dev
```

常用检查：

```bash
npm test
npm run typecheck
npm run verify:ui
```

`npm run dev` 用 electron-vite 拉起当前源码。播放 RTSP 或 RTMP 时，开发模式不会自动带上引擎，需要把编好的 `media-engine.exe` 指给它：

```powershell
$env:AIOTDEBUG_ENGINE = "D:\path\to\media-engine.exe"
npm run dev
```

也可以在 Electron 用户数据目录放 `engine-path.json`，内容为 `{ "executable": "D:\\path\\to\\media-engine.exe" }`。字节会话、WebRTC 和 ONVIF 不依赖这个文件。

## 打包

```bash
npm run pack
```

脚本会编译界面、下载 FFmpeg 运行库、编译 `media-engine.exe`、写入开源声明，再用 electron-builder 打出 Windows 安装包和目录包。产物在 `apps/desktop/release/`：

- `AIOTDebug-Setup-0.0.1.exe`
- `win-unpacked/AIOTDebug.exe`，旁边的 `resources/engine/` 里有 `media-engine.exe` 和 FFmpeg 运行库

安装包不签名。目录包可以用下面的命令做一次界面检查：

```bash
npm run verify:ui -- --mode packaged
```

## 界面检查

`npm run verify:ui` 通过 Chrome DevTools Protocol 拉起程序，截图并核对页面文字。需要 Node.js 22 或更高（脚本用内置 `WebSocket`）。默认检查页面含「AIOT 调试工作站」「连接中心」「新建会话」。

```bash
npm run verify:ui -- --help
npm run verify:ui -- --fail-on-exception --expect 开源组件
```

输出在 `apps/desktop/test-results/<时间>/`，其中 `ui.png` 是截图，`run.log` 是运行日志，`report.json` 是检查结果。脚本使用临时用户数据目录，不会读到本机已保存的设置。系统文件对话框、真实串口和真实网络连接不在它的覆盖范围内。

## License

本项目采用 GNU General Public License v3.0 开源。协议全文见仓库根目录的 [LICENSE](LICENSE)。
