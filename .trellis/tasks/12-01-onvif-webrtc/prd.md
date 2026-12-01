# ONVIF 与 WebRTC

## Goal

开发者可以扫描 ONVIF 设备并直接打开它的 RTSP 流，也可以用 WHIP/WHEP 或手动 SDP 调试 WebRTC。

## Requirements

1. ONVIF 做 WS-Discovery、设备信息、媒体 Profile 和 RTSP 地址。选中结果后创建 RTSP 会话。
2. 设备支持时提供强制 I 帧。不支持时按钮给出明确失败原因。
3. WebRTC 支持 WHIP/WHEP URL 和手动粘贴 SDP。不自建信令服务器。
4. WebRTC 画面使用 Chromium 播放。统计来自 `getStats()`，至少包括丢包、抖动、解码帧和卡顿计数。
5. WebRTC 会话不启动 `media-engine.exe`。

## Acceptance Criteria

- [ ] 没有真实摄像机时，发现流程对空网段给出空结果而不是未处理异常。有设备或夹具时，能取出 RTSP 地址并交给播放器。
- [ ] 强制 I 帧的成功和失败都能在会话状态里看到。
- [ ] WHIP/WHEP 或手动 SDP 建立连接后，统计区出现 `getStats()` 的丢包和抖动。

## Out of Scope

- ONVIF 云台、录像和事件全量接口。
- 自建房间服务器。

## Dependencies

依赖 `12-01-media-player` 的 RTSP 会话，以及 `12-01-desktop-shell` 的连接中心。
