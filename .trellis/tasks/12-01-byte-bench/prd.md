# 字节协议与数据工作台

## Goal

开发者能在工作站里连接串口、TCP、UDP、WebSocket 和 MQTT，并在中间栏实时查看和发送字节。

## Requirements

1. 串口支持波特率和 RTS 方向控制，用来覆盖 RS485 的软件侧。
2. TCP 和 UDP 同时支持 Client 与 Server。UDP 按远端地址区分数据。TCP Server 按连接区分。
3. WebSocket 支持 Client 与 Server。MQTT 支持连接、订阅、发布，载荷可以是文本或 Hex。
4. 主进程保存环形缓冲，大约 64MB 或 20 万条，以先到者为准，每 32ms 批量推给界面。
5. 工作台可在 Hex、ASCII、UTF-8 之间切换，显示方向、毫秒时间戳和累计字节。正则只高亮匹配行。
6. 用户可以选中一段字节，供后续 AI 解析使用。

## Acceptance Criteria

- [ ] TCP echo 可以双向收发，时间戳和字节统计持续增长。
- [ ] 正则高亮命中行，未命中的原始数据仍在。
- [ ] MQTT 能订阅并发布一条 Hex 载荷。
- [ ] 有可用串口时，打开、关闭和 RTS 切换不报未处理异常。没有设备时，错误显示在会话状态里。
- [ ] 工程重开后，这些会话的连接参数还在。

## Out of Scope

- RTSP、RTMP、WebRTC、ONVIF。
- 调用大模型。

## Dependencies

依赖 `12-01-desktop-shell` 的会话模型和工程文件。
