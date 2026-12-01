# 前端目录

当前桌面端是 Electron 三栏壳。界面状态放在渲染进程，工程文件和插件解析放在主进程。

## 目录

```
apps/desktop/
  src/main/        主进程、工程对话框、插件快照
  src/preload/     DesktopBridge
  src/renderer/    三栏界面和 useWorkspace
packages/shared/   会话、工程文件、IPC 常量
packages/plugin-api/  插件宿主和空插件
```

渲染进程通过 `window.desktop` 调用 `saveWorkspace`、`openWorkspace`、`getPluginStatus`。不要在渲染进程里直接读写工程文件，也不要 import `pro/`。

会话这一阶段只有 `id`、`title`、`kind`。协议名称只用于占位标签，不代表已经建立连接。

## 界面状态

`useWorkspace` 保存当前 `WorkspaceFile`、新建会话所用的协议、插件快照和状态文字。分隔条宽度限制在 220 到 480。重命名以输入框当前文字为准，空标题显示为「未命名会话」。

AI 面板的解析报文、生成指令、压测脚本、视频诊断保持禁用，直到对应子任务实现。
