# 前端目录

当前桌面端是 Electron 三栏壳。界面状态放在渲染进程，工程文件和插件解析放在主进程。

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

会话字段是 `id`、`title`、`kind`，字节会话还可以有可选 `connection`。媒体协议仍然只是占位标签。重新打开工程后保留连接参数，不自动重连。

## 界面状态

`useWorkspace` 保存当前 `WorkspaceFile`、新建会话所用的协议、插件快照和状态文字。分隔条宽度限制在 220 到 480。重命名以输入框当前文字为准，空标题显示为「未命名会话」。

AI 面板的解析报文、生成指令、压测脚本、视频诊断保持禁用，直到对应子任务实现。字节选区记在渲染进程的选区对象里，供后续 AI 读取。
