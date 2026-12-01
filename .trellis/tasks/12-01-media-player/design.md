# 媒体引擎设计

## Process

`native/media-engine` 用 CMake 和 MSVC 构建，动态链接 `FFMPEG_DIR` 指向的 FFmpeg。主进程按会话 spawn，关闭会话时结束进程。超过 4 路时拒绝新的播放并说明上限。

打开参数使用短 probe、`nobuffer`、`low_delay`，传输模式由会话配置选择 TCP 或 UDP。

## Socket

WebSocket 文本消息携带 `signal`、`stats`、`decoder`、`codec`、`error`。渲染进程可以发送 `requestKeyFrame`。二进制小头包含 codec、关键帧标记、PTS、DTS 和参数集是否变化。

引擎把 AVCC/HVCC 写成 Annex-B 起始码。参数集附在关键帧前。不把 extradata 交给 WebCodecs 的 `description`。

## Stats

不修改 libavformat。RTP 序号在送入解复用前可读时直接计算跳变。读不到时，只解析本进程 `av_log` 的 RTP miss 行。信令同样来自本进程日志，供数据页显示。诊断任务以后再截取最近 10 秒。

## Player

渲染进程使用 `VideoDecoder`，`hardwareAcceleration` 设为 `prefer-hardware`。`codec` 哈希变化或解码器要求新配置时，`flush` 后新建解码器，并从下一帧带参数集的 IDR 继续。

## Rollback

引擎可执行文件无法启动时，媒体会话停在可读错误。字节会话和 AI 报文功能保持可用。
