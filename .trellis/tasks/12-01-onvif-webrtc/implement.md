# ONVIF 与 WebRTC 执行计划

1. 实现 WS-Discovery 和取流 URI，并用录制的 SOAP 夹具做单测。
2. 把取到的 RTSP 地址交给已有媒体会话。
3. 接上强制 I 帧动作和失败提示。
4. 实现 WHIP/WHEP 与手动 SDP，接入 `getStats()` 面板。
5. 用空网段验证发现不会抛出未处理异常。有条件时再用真实设备或公共 WHIP 试验流做手动验收。

回退点：WHIP 服务不可用时，手动 SDP 仍必须可以独立验收。
