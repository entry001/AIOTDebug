# ONVIF 与 WebRTC 设计

## ONVIF

发现和 SOAP 调用放在 `packages/protocol`。发现结果是设备列表，选择 Profile 后只返回 RTSP URL 和是否声明支持强制 I 帧。打开流复用媒体播放器任务的 RTSP 会话，不另写播放路径。

## WebRTC

会话运行在渲染进程。WHIP/WHEP 使用 HTTP 交换 SDP。手动模式提供 offer 和 answer 文本框。统计面板读取 `getStats()`，数据页展示最近的统计快照，供诊断任务复用。

## Rollback

ONVIF 或 WebRTC 失败时，手工输入 RTSP 地址的播放路径保持可用。
