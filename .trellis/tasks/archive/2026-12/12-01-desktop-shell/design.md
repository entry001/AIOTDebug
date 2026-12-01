# 桌面壳设计

## Layout

`apps/desktop` 使用 electron-vite、React、TypeScript、Tailwind。状态用一个轻量 store 保存当前会话、标签顺序和布局宽度。主进程负责工程读写和以后的进程管理。渲染进程负责三栏界面。

连接中心这一阶段只提供“新建会话”和协议种类列表。工作台显示当前会话的空状态。AI 面板显示四个入口的禁用态：解析报文、生成指令、压测脚本、视频诊断。

## Packages

- `packages/shared`：`Session`、`WorkspaceFile`、插件钩子类型。
- `packages/plugin-api`：宿主接口 `registerPlugin` 和三个钩子槽。
- `apps/desktop` 启动时调用 `loadPlugins()`。解析不到 `pro` 包时注册空插件。

不要在桌面端直接 import `pro/` 下的路径。可选包通过宿主注册。

## Workspace

`WorkspaceFile` 包含 `version`、`sessions`、`layout`、`model.name`、`model.ollamaBaseUrl`。密钥使用单独的用户目录存储接口，这一阶段可以只有读写函数和测试，不要求设置页做完。

## Rollback

本任务只新增工作区、桌面壳和两个包。失败时删除这些新目录，不影响 Trellis 任务记录。
