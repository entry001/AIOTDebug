# 桌面壳与插件边界

## Goal

先交出一个能启动的 Windows 桌面壳。开发者可以建立会话标签、保存和打开工程，并在没有 Pro 子模块时仍能使用基础界面。

## Requirements

1. 使用 npm workspaces 和 Electron 32 或更高版本。界面是三栏：连接中心、工作台、AI 面板。
2. 会话标签可以新建、切换、重命名和关闭。这一阶段会话可以是占位连接，不要求真实收发。
3. 工程文件为 `*.aiotws.json`，保存会话参数和布局。API Key、License 不写入该文件。
4. `packages/plugin-api` 定义 `prompts`、`exporters`、`license`。桌面端通过宿主加载。`pro/` 不存在时，报告导出和 License 显示为未安装，应用仍能启动。
5. 共享类型放在 `packages/shared`，至少包含会话、工程文件和插件钩子的类型。

## Acceptance Criteria

- [ ] `npm` 工作区能启动 Electron 窗口，三栏同时可见。
- [ ] 新建两个占位会话，切换标签后各自标题保留。
- [ ] 保存工程再打开，会话和布局恢复。文件内容不包含密钥字段。
- [ ] 不创建 `pro/` 时，构建和启动成功，Pro 入口显示未安装。

## Out of Scope

- 真实串口、网络、MQTT、视频和模型调用。
- 安装包。

## Dependencies

无。这是后续子任务的基础。
