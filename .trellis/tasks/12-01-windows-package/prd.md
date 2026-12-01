# Windows 打包与总验收

## Goal

交出一个可以在 Windows 上运行的目录包，并把前面各子任务的验收串成一次总验收。

## Requirements

1. 使用 electron-builder 打 Windows 目录包。
2. 包内包含 `media-engine.exe` 和它依赖的 FFmpeg 运行库。
3. 默认包不包含 `pro` 源码或私有提示词。
4. 总验收覆盖父任务 PRD 里的观察结果：TCP 或串口、MQTT、双路 RTSP、CRC 报文、无 Pro 行为、视频诊断和安装布局。

## Acceptance Criteria

- [ ] 在干净的目录包里启动应用，不依赖仓库里的构建目录。
- [ ] 双路 RTSP 仍对应两个引擎进程，关掉一路不影响另一路。
- [ ] 无 Pro 时应用可启动，报告导出显示未安装。
- [ ] 父 PRD 的总验收清单逐条有结果记录。

## Out of Scope

- 代码签名和自动更新。
- 应用商店上架。

## Dependencies

依赖前面六个子任务都已完成。
