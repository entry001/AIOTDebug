# 字节协议设计

## Adapters

`packages/protocol` 实现 `SessionAdapter`：`open`、`close`、`send`、`onEvent`。事件包含方向、时间戳、字节和远端标识。适配器运行在 Electron 主进程。

串口使用成熟的 Node 串口库，RTS 作为方向控制暴露给表单。TCP/UDP 使用 Node 内置网络模块。WebSocket 和 MQTT 使用对应的成熟库，不自写协议栈。

## UI

连接表单按协议切换字段。工作台使用虚拟列表。选区记录字节范围和所属会话，AI 任务只读取这个选区，不重新解析界面 DOM。

## Data

环形缓冲满时丢弃最旧记录，并在统计里保留累计字节。界面批次不能因为一次大量到达而逐条 IPC。

## Rollback

协议包可以独立移除。桌面壳的占位会话应退回空状态，而不是留下打不开的标签。
