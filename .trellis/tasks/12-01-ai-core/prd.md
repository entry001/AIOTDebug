# AI 网关与报文生成

## Goal

开发者选中报文或输入自然语言后，工作站调用本地或云端模型，得到可读的字段表、待发送报文和受限压测脚本。

## Requirements

1. 网关支持 Ollama `POST /api/chat` 和 OpenAI 兼容 `POST /v1/chat/completions`。
2. 结果必须是 JSON。解析失败时展示原文，标成未结构化，并且不发送。
3. 报文解析使用选中 Hex、前后最多各 20 条和会话参数。输出字段表。
4. 本地复算 CRC16-Modbus、CRC16-CCITT、CRC8、CRC32、累加和、异或。模型猜测的“校验是否正确”被本地结果覆盖。
5. 指令生成输出待发送 Hex。只有用户确认后才调用当前会话的 `send`。
6. 压测脚本是 JavaScript，只能调用 `session.send`、`session.wait`、`session.waitPacket`。Python 只导出文件，不在应用内执行。
7. 基础提示词放在公开包的插槽里。本任务不实现高阶诊断模板和报告导出。

## Acceptance Criteria

- [ ] 用固定的带 CRC16 报文和假模型响应，字段表出现，并且本地校验结果为通过。
- [ ] 模型返回坏 JSON 时，界面不出现发送按钮的自动执行。
- [ ] 自然语言生成一帧后，取消确认不会调用 `send`。
- [ ] 生成的脚本在运行器里不能访问进程、文件或任意网络，只能打到当前会话。

## Out of Scope

- 视频诊断。
- Pro 报告导出和 License。

## Dependencies

依赖 `12-01-byte-bench` 的选区和 `send`。
