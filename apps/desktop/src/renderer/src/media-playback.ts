import { MEDIA_NO_TIMESTAMP, parseMediaFrame, type MediaFrameHeader } from '@aiotdebug/shared'

export type MediaNoteKind = 'signal' | 'stats' | 'codec' | 'error' | 'decoder'

export interface MediaStatsView {
  fps: number | null
  bitrate: number | null
  gopSize: number | null
  keyframeIntervalMs: number | null
  pts: number | null
  dts: number | null
}

export interface MediaPlaybackSink {
  note(sessionId: string, kind: MediaNoteKind, text: string): void
  stats(sessionId: string, stats: MediaStatsView): void
  timing(sessionId: string, pts: number | null, dts: number | null): void
  awaiting(sessionId: string, waiting: boolean): void
  failure(sessionId: string, message: string | null): void
}

const HEVC_HINT = '当前环境没有 HEVC 解码器。请安装 Windows HEVC 视频扩展，或把地址改成 H.264 后再连接。'

interface DecodedFrame {
  displayWidth: number
  displayHeight: number
  timestamp: number
  close(): void
  clone(): DecodedFrame
}

interface DecoderConfig {
  codec: string
  hardwareAcceleration: 'prefer-hardware'
  optimizeForLatency: boolean
}

interface VideoDecoderLike {
  state: string
  configure(config: DecoderConfig): void
  decode(chunk: unknown): void
  flush(): Promise<void>
  close(): void
}

interface WebCodecsHost {
  VideoDecoder: {
    new (init: { output: (frame: DecodedFrame) => void; error: (error: { message?: string }) => void }): VideoDecoderLike
    isConfigSupported(config: DecoderConfig): Promise<{ supported?: boolean }>
  }
  EncodedVideoChunk: new (init: { type: 'key' | 'delta'; timestamp: number; data: Uint8Array }) => unknown
}

interface EngineText {
  kind: MediaNoteKind
  text?: string
  name?: string
  changed: boolean
  fps?: number
  bitrate?: number
  gopSize?: number
  keyframeIntervalMs?: number
  pts?: number
  dts?: number
}

const canvases = new Map<string, HTMLCanvasElement>()
const players = new Map<string, MediaSocket>()
let sink: MediaPlaybackSink | null = null

export function setMediaPlaybackSink(next: MediaPlaybackSink | null): void {
  sink = next
}

export function bindMediaCanvas(sessionId: string, canvas: HTMLCanvasElement): () => void {
  canvases.set(sessionId, canvas)
  players.get(sessionId)?.redraw()
  return () => {
    if (canvases.get(sessionId) === canvas) canvases.delete(sessionId)
  }
}

export function startMediaPlayer(sessionId: string, port: number, allowBFrames: boolean): void {
  const existing = players.get(sessionId)
  if (existing?.port === port) return
  existing?.stop(false)
  const player = new MediaSocket(sessionId, port, allowBFrames)
  players.set(sessionId, player)
  player.open()
}

export function stopMediaPlayer(sessionId: string, reportDisconnect: boolean): void {
  const player = players.get(sessionId)
  if (!player) return
  players.delete(sessionId)
  player.stop(reportDisconnect)
}

export function stopAllMediaPlayers(): void {
  for (const sessionId of [...players.keys()]) stopMediaPlayer(sessionId, false)
}

export function mediaPlayerSessionIds(): string[] {
  return [...players.keys()]
}

export function formatBitrate(bitsPerSecond: number | null): string {
  if (bitsPerSecond === null || !Number.isFinite(bitsPerSecond)) return '—'
  if (bitsPerSecond >= 1_000_000) return `${(bitsPerSecond / 1_000_000).toFixed(2)} Mbps`
  if (bitsPerSecond >= 1000) return `${(bitsPerSecond / 1000).toFixed(1)} kbps`
  return `${Math.round(bitsPerSecond)} bps`
}

export function formatTimestampUs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${Math.round(value)} 微秒`
}

function readWebCodecs(): WebCodecsHost | null {
  const host = globalThis as unknown as Partial<WebCodecsHost>
  if (typeof host.VideoDecoder !== 'function' || typeof host.EncodedVideoChunk !== 'function') return null
  return host as WebCodecsHost
}

function usableTimestamp(value: bigint): number | null {
  if (value === MEDIA_NO_TIMESTAMP) return null
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) return null
  return Number(value)
}

function numberField(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function readEngineText(raw: string): EngineText | null {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const kind = record.kind
  if (kind !== 'signal' && kind !== 'stats' && kind !== 'codec' && kind !== 'error' && kind !== 'decoder') return null
  return {
    kind,
    text: typeof record.text === 'string' ? record.text : undefined,
    name: typeof record.name === 'string' ? record.name : undefined,
    changed: record.changed === true,
    fps: numberField(record.fps),
    bitrate: numberField(record.bitrate),
    gopSize: numberField(record.gopSize),
    keyframeIntervalMs: numberField(record.keyframeIntervalMs),
    pts: numberField(record.pts),
    dts: numberField(record.dts)
  }
}

function decoderConfig(codec: 1 | 2, allowBFrames: boolean): DecoderConfig {
  return {
    codec: codec === 2 ? 'hev1.1.6.L120.B0' : 'avc1.640028',
    hardwareAcceleration: 'prefer-hardware',
    optimizeForLatency: !allowBFrames
  }
}

function codecLabel(name: string | undefined): string {
  if (name === 'h265') return 'H.265'
  if (name === 'h264') return 'H.264'
  return name || '未知编码'
}

function drawToCanvas(sessionId: string, frame: DecodedFrame, keep: boolean): void {
  const canvas = canvases.get(sessionId)
  if (!canvas) {
    if (!keep) frame.close()
    return
  }
  const width = frame.displayWidth
  const height = frame.displayHeight
  if (width > 0 && height > 0 && (canvas.width !== width || canvas.height !== height)) {
    canvas.width = width
    canvas.height = height
  }
  const context = canvas.getContext('2d')
  if (context) context.drawImage(frame as CanvasImageSource, 0, 0, canvas.width, canvas.height)
  if (!keep) frame.close()
}

class MediaSocket {
  readonly port: number
  private readonly allowBFrames: boolean
  private socket: WebSocket | null = null
  private decoder: VideoDecoderLike | null = null
  private decoderCodec: 1 | 2 | null = null
  private host: WebCodecsHost | null = null
  private acceptOutput: { current: boolean } | null = null
  private chain: Promise<void> = Promise.resolve()
  private waitingKeyframe = true
  private closing = false
  private shouldReport = true
  private reported = false
  private notedBadFrame = false
  private notedForeignCodec = false
  private suppressCodecSignals = 0
  private codecName: string | null = null
  private lastFed = -1
  private lastFrame: DecodedFrame | null = null
  private lastFailure: string | null = null
  /** 首帧或参数集变化后的下一帧画出来之前，界面保持「等待关键帧」。 */
  private showWait = true
  private readonly blocked = new Set<number>()
  private readonly supportCache = new Map<number, boolean>()

  constructor(
    private readonly sessionId: string,
    port: number,
    allowBFrames: boolean
  ) {
    this.port = port
    this.allowBFrames = allowBFrames
  }

  open(): void {
    if (!Number.isInteger(this.port) || this.port < 1 || this.port > 65535) {
      this.note('error', '视频端口无效')
      return
    }
    let socket: WebSocket
    try {
      socket = new WebSocket(`ws://127.0.0.1:${this.port}`)
    } catch (error) {
      this.note('error', error instanceof Error ? error.message : '无法连接视频端口')
      return
    }
    this.socket = socket
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => {
      this.note('signal', `已连接本机视频端口 ${this.port}`)
      this.emitAwaiting(true)
    }
    socket.onmessage = (event) => {
      try {
        this.onMessage(event.data)
      } catch (error) {
        this.note('error', error instanceof Error ? error.message : '处理视频数据失败')
      }
    }
    socket.onerror = () => {
      this.note('error', 'WebSocket 连接失败')
    }
    socket.onclose = () => {
      this.closing = true
      this.noteDisconnect()
      this.emitAwaiting(true)
    }
  }

  stop(reportDisconnect: boolean): void {
    this.shouldReport = reportDisconnect
    this.closing = true
    this.noteDisconnect()
    try {
      this.socket?.close()
    } catch {
      // 套接字已经关闭。
    }
    this.socket = null
    void this.retireDecoder()
    this.lastFrame?.close()
    this.lastFrame = null
  }

  redraw(): void {
    if (this.lastFrame) drawToCanvas(this.sessionId, this.lastFrame, true)
  }

  private onMessage(data: unknown): void {
    if (this.closing) return
    if (typeof data === 'string') {
      this.enqueue(() => this.handleText(data))
      return
    }
    if (!(data instanceof ArrayBuffer)) return
    const frame = parseMediaFrame(new Uint8Array(data))
    if (!frame) {
      if (!this.notedBadFrame) {
        this.notedBadFrame = true
        this.note('error', '收到无法解析的视频帧')
      }
      return
    }
    if (frame.header.parameterSetChanged) this.suppressCodecSignals += 1
    const copy = frame.payload.slice()
    this.enqueue(() => this.handleFrame(frame.header, copy))
  }

  private enqueue(task: () => Promise<void>): void {
    this.chain = this.chain.then(task).catch((error: unknown) => {
      this.note('error', error instanceof Error ? error.message : '视频解码失败')
    })
  }

  private async handleText(raw: string): Promise<void> {
    if (this.closing) return
    const message = readEngineText(raw)
    if (!message) {
      this.note('error', '收到无法解析的文本消息')
      return
    }
    if (message.kind === 'stats') {
      const stats: MediaStatsView = {
        fps: message.fps ?? 0,
        bitrate: message.bitrate ?? 0,
        gopSize: message.gopSize ?? 0,
        keyframeIntervalMs: message.keyframeIntervalMs ?? 0,
        pts: message.pts ?? 0,
        dts: message.dts ?? 0
      }
      this.emitStats(stats)
      this.note(
        'stats',
        `FPS ${stats.fps}，码率 ${formatBitrate(stats.bitrate)}，GOP ${stats.gopSize}，关键帧间隔 ${stats.keyframeIntervalMs} ms，PTS ${formatTimestampUs(stats.pts)}，DTS ${formatTimestampUs(stats.dts)}`
      )
      return
    }
    if (message.kind === 'signal') {
      this.note('signal', message.text ?? '信令')
      return
    }
    if (message.kind === 'error') {
      this.note('error', message.text ?? '媒体引擎报告了错误')
      return
    }
    if (message.kind === 'decoder') {
      this.note('decoder', message.text ?? '解码器日志')
      return
    }
    const label = codecLabel(message.name)
    this.note('codec', message.changed ? `${label} 参数集已变化` : `编码 ${label}`)
    const previous = this.codecName
    if (message.name) this.codecName = message.name
    const nameChanged = Boolean(message.name && previous && message.name !== previous)
    if (message.changed && this.suppressCodecSignals > 0) {
      this.suppressCodecSignals -= 1
      if (!nameChanged) return
    }
    if ((message.changed || nameChanged) && this.decoder) {
      await this.retireDecoder()
      this.waitingKeyframe = true
      this.emitAwaiting(true)
    }
  }

  private async handleFrame(header: MediaFrameHeader, payload: Uint8Array): Promise<void> {
    if (this.closing) return
    this.emitTiming(usableTimestamp(header.pts), usableTimestamp(header.dts))
    if (header.codec === 0) {
      if (!this.notedForeignCodec) {
        this.notedForeignCodec = true
        this.note('error', '这条视频不是 H.264 或 H.265，无法解码。')
      }
      return
    }
    if (header.parameterSetChanged) {
      await this.retireDecoder()
      this.waitingKeyframe = true
      this.emitAwaiting(true)
    }
    if (this.blocked.has(header.codec)) return
    if (this.waitingKeyframe && !header.keyframe) return
    const ready = await this.ensureDecoder(header.codec)
    if (!ready || !this.decoder || this.closing) {
      this.waitingKeyframe = true
      return
    }
    try {
      this.feed(header, payload)
      this.waitingKeyframe = false
    } catch (error) {
      this.note('error', error instanceof Error ? `解码失败：${error.message}` : '解码失败')
      this.waitingKeyframe = true
      this.emitAwaiting(true)
      await this.retireDecoder()
    }
  }

  private async ensureDecoder(codec: 1 | 2): Promise<boolean> {
    if (this.decoder && this.decoderCodec === codec && this.decoder.state === 'configured') return true
    await this.retireDecoder()
    if (this.closing) return false
    const host = this.host ?? readWebCodecs()
    if (!host) {
      this.fail(codec, '当前环境没有 WebCodecs 视频解码器。')
      return false
    }
    this.host = host
    if (!(await this.supported(codec, host)) || this.closing) return false
    const config = decoderConfig(codec, this.allowBFrames)
    const acceptOutput = { current: true }
    let decoder: VideoDecoderLike
    try {
      decoder = new host.VideoDecoder({
        output: (frame) => {
          if (!acceptOutput.current || this.closing) {
            frame.close()
            return
          }
          this.present(frame)
        },
        error: (error) => {
          if (!acceptOutput.current || this.decoder !== decoder) return
          const detail = error.message || '解码失败'
          if (codec === 2) this.fail(codec, `${HEVC_HINT}（${detail}）`)
          else this.note('error', `解码失败：${detail}`)
          this.waitingKeyframe = true
          this.emitAwaiting(true)
          this.decoder = null
          this.decoderCodec = null
        }
      })
      decoder.configure(config)
    } catch (error) {
      const detail = error instanceof Error ? error.message : '无法配置解码器'
      if (codec === 2) this.fail(codec, `${HEVC_HINT}（${detail}）`)
      else this.note('error', `无法配置解码器：${detail}`)
      return false
    }
    if (decoder.state === 'closed') return false
    this.decoder = decoder
    this.decoderCodec = codec
    this.acceptOutput = acceptOutput
    this.lastFed = -1
    return true
  }

  private async supported(codec: 1 | 2, host: WebCodecsHost): Promise<boolean> {
    const cached = this.supportCache.get(codec)
    if (cached !== undefined) return cached
    try {
      const result = await host.VideoDecoder.isConfigSupported(decoderConfig(codec, this.allowBFrames))
      const ok = result.supported !== false
      this.supportCache.set(codec, ok)
      if (!ok) this.fail(codec, codec === 2 ? HEVC_HINT : '当前环境无法解码 H.264。')
      return ok
    } catch (error) {
      const detail = error instanceof Error ? error.message : '解码器不可用'
      this.supportCache.set(codec, false)
      this.fail(codec, codec === 2 ? `${HEVC_HINT}（${detail}）` : `无法创建 H.264 解码器：${detail}`)
      return false
    }
  }

  private feed(header: MediaFrameHeader, payload: Uint8Array): void {
    const decoder = this.decoder
    const host = this.host
    if (!decoder || !host || decoder.state !== 'configured') throw new Error('解码器尚未就绪')
    const displayPts = usableTimestamp(header.pts)
    let decoderTs = displayPts ?? this.lastFed + 1
    if (!Number.isFinite(decoderTs) || decoderTs <= this.lastFed) decoderTs = this.lastFed + 1
    this.lastFed = decoderTs
    decoder.decode(new host.EncodedVideoChunk({ type: header.keyframe ? 'key' : 'delta', timestamp: decoderTs, data: payload }))
  }

  private present(frame: DecodedFrame): void {
    try {
      const copy = frame.clone()
      this.lastFrame?.close()
      this.lastFrame = copy
    } catch {
      // 克隆失败时只画当前这一帧。
    }
    drawToCanvas(this.sessionId, frame, false)
    // 解码输出的 PTS 即使早于已经显示的上一帧，也照样画出来，不用丢帧把时间戳拉直。
    if (this.showWait) {
      this.showWait = false
      this.emitAwaiting(false)
    }
    if (this.lastFailure) this.emitFailure(null)
  }

  private async retireDecoder(): Promise<void> {
    const current = this.decoder
    const acceptOutput = this.acceptOutput
    this.decoder = null
    this.decoderCodec = null
    this.acceptOutput = null
    if (!current) return
    try {
      if (current.state === 'configured') await current.flush()
    } catch {
      // 参数集变化时清空失败，仍然换新的解码器。
    }
    if (acceptOutput) acceptOutput.current = false
    try {
      if (current.state !== 'closed') current.close()
    } catch {
      // 解码器已经关闭。
    }
  }

  private fail(codec: number, message: string): void {
    this.blocked.add(codec)
    this.waitingKeyframe = true
    this.emitAwaiting(true)
    this.emitFailure(message)
  }

  private note(kind: MediaNoteKind, text: string): void {
    try {
      sink?.note(this.sessionId, kind, text)
    } catch {
      // 界面已经卸下时不再抛出未处理异常。
    }
  }

  private noteDisconnect(): void {
    if (!this.shouldReport || this.reported) return
    this.reported = true
    this.note('error', 'WebSocket 已断开')
  }

  private emitStats(stats: MediaStatsView): void {
    try {
      sink?.stats(this.sessionId, stats)
    } catch {
      // 界面已经卸下。
    }
  }

  private emitTiming(pts: number | null, dts: number | null): void {
    try {
      sink?.timing(this.sessionId, pts, dts)
    } catch {
      // 界面已经卸下。
    }
  }

  private emitAwaiting(waiting: boolean): void {
    if (waiting) this.showWait = true
    try {
      sink?.awaiting(this.sessionId, waiting)
    } catch {
      // 界面已经卸下。
    }
  }

  private emitFailure(message: string | null): void {
    if (message === this.lastFailure) return
    this.lastFailure = message
    try {
      sink?.failure(this.sessionId, message)
    } catch {
      // 界面已经卸下。
    }
  }
}
