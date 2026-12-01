# 已确认的实现约束

这些约束来自规划对话，后续子任务直接遵守。

## 仓库现状

产品代码尚未存在。`.trellis/spec/frontend` 和 `.trellis/spec/backend` 是 Trellis 初始化模板，标题仍写着 “To fill”。在对应代码落地前，它们不是实现依据。依据是本任务的 `design.md` 和当前子任务的设计。

## 媒体通道

不使用 Named Pipe 把编码帧送到主进程。每个 `media-engine.exe` 在 `127.0.0.1` 的随机端口上提供 WebSocket，渲染进程直接把二进制帧交给 WebCodecs。stdout 只用于一行 `ready`。

## 码流格式

引擎输出 Annex-B。WebCodecs 配置不传 `description`。SPS/PPS/VPS 变化时重建 `VideoDecoder`。访问单元按解码序发送，时间戳用 PTS。检测到 B 帧后关闭会跳过重排的低延迟模式。

Electron 使用 32 或更高版本。HEVC 失败时提示安装 Windows HEVC 视频扩展，或改播 H.264。

## 进程隔离

一路视频一个引擎进程，默认最多 4 路。不修改 libavformat 源码来统计丢包。RTP 序号能提前读到就计数，否则解析该进程自己的 `av_log` miss 行。

## 开源边界

公开包提供网关、基础提示词、CRC 和插件契约。高阶诊断模板、报告导出、License 只存在于可选 `pro` 子模块。公开构建不依赖这个目录。
