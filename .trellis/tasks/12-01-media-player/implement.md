# 媒体播放执行计划

1. 固定 WebSocket 消息和小头的结构，先用一个假服务器喂给渲染进程，确认 Annex-B 能出图。
2. 实现 C++ 解复用、Annex-B 输出、本机 WebSocket 和一行 `ready`。
3. 主进程按会话 spawn 和回收，并执行 4 路上限。
4. 接入叠加层、B 帧判断和参数集变化后的解码器重建。
5. 用 MediaMTX 加 FFmpeg `testsrc` 做 RTSP TCP 验收，再打开第二路验证进程隔离。
6. 在没有 HEVC 扩展的环境记录失败提示。有扩展时再补一条 H.265 样本。

回退点：WebCodecs 无法消费引擎输出时，先修小头和 Annex-B，不改回主进程转发。
