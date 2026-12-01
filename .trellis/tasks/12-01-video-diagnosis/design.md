# 视频诊断设计

## Buffer

播放器把 `signal`、`stats`、`decoder` 追加到会话缓冲，按时间戳丢弃 10 秒以前的记录。点击诊断时生成一份纯文本快照，不把二进制帧发给模型。

## Prompt

场景名使用 `video-diagnosis`。公开基础模板要求模型列出现象、证据时间点和建议，并禁止编造输入里没有的数字。Pro 通过 `prompts` 钩子替换模板。

## Export

界面询问宿主是否注册了 `exporters`。没有注册时不创建导出实现，只显示未安装。

## Rollback

诊断卡可以隐藏，播放和统计保持可用。不要为了诊断改变 Annex-B 或 WebSocket 契约。
