# 媒体引擎与低延迟播放

## Goal

开发者输入 RTSP 或 RTMP 地址后，工作站低延迟出图，并在画面上看到实时统计。每一路视频由自己的引擎进程承担。

## Requirements

1. 每个媒体会话启动一个 `media-engine.exe`。同时播放默认最多 4 路。一路崩溃只影响该会话。
2. 引擎在 `127.0.0.1` 的随机端口提供 WebSocket。stdout 只写一行 `ready`。渲染进程直接连接，主进程不转发码流。
3. 二进制帧是固定小头加 Annex-B。WebCodecs 不传 `description`。
4. 参数集变化时重建解码器。访问单元按解码序送入，时间戳用 PTS。有 B 帧时关闭会跳过重排的低延迟模式。
5. 叠加层显示 FPS、码率、GOP、关键帧间隔、最新 PTS/DTS。首个 IDR 前显示“等待关键帧”。
6. 没有 HEVC 扩展时，H.265 失败提示可读，并可以改播 H.264。
7. 数据子页能看到本路信令、统计和解码错误。

## Acceptance Criteria

- [ ] 本机 RTSP 测试源出图，渲染进程的 WebSocket 连接目标是 `127.0.0.1`。
- [ ] 打开第二路时出现第二个 `media-engine.exe`。结束第一路后，第二路仍在播放。
- [ ] H.264 Annex-B 在不传 `description` 时可以解码。参数集变化会重建解码器。
- [ ] 带 B 帧的样本没有倒退的时间戳。
- [ ] 叠加层四项统计都有数值。断开时数据页能看到错误。

## Out of Scope

- ONVIF 发现和强制 I 帧。
- WebRTC。
- AI 诊断结论。

## Dependencies

依赖 `12-01-desktop-shell` 的会话标签。不依赖字节协议任务。
