# AIOTDebug 执行计划

父任务不写产品代码。一次只启动一个子任务，完成检查、规格回写和归档后，再启动下一个。

## Order

1. `12-01-desktop-shell`
2. `12-01-byte-bench`
3. `12-01-ai-core`
4. `12-01-media-player`，可与 `12-01-ai-core` 并行，但不能早于桌面壳。
5. `12-01-onvif-webrtc`，必须在媒体播放器之后。
6. `12-01-video-diagnosis`，必须在媒体播放器和 AI 网关之后。
7. `12-01-windows-package`

## Validation

每个子任务按自己的 `implement.md` 运行检查。最后一个子任务执行父 PRD 的总验收：串口或 TCP、MQTT、双路 RTSP、CRC 报文、无 Pro 构建、视频诊断和 Windows 目录包。

## Review Gate

- 子任务进入 `task.py start` 之前，该子任务的 `prd.md`、`design.md`、`implement.md` 已写完，并且 `implement.jsonl` 和 `check.jsonl` 都有真实条目。
- 不要启动父任务来写产品代码。
- `.trellis/spec/` 的空模板不能覆盖本目录里的设计。子任务完成时，把已经落地的约定写进 spec。

## Rollback Points

- 桌面壳未验收前，不在其上叠加协议和播放器。
- 媒体引擎协议不稳定时，停在 `12-01-media-player`，不继续 ONVIF 和诊断。
- Pro 子模块缺失时，公开路径必须仍然通过构建。不要用条件编译把私有源码编进默认包。
