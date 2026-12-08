import type { OnvifActionResult, OnvifDeviceResult, OnvifDiscoveryResult, OnvifStreamResult } from './onvif'

/** 工作台支持的协议。RTSP 和 RTMP 由媒体引擎播放。WebRTC 在渲染进程播放，不拉起媒体引擎。 */
export const SESSION_KINDS = [
  'serial',
  'tcp-client',
  'tcp-server',
  'udp',
  'ws-client',
  'ws-server',
  'mqtt',
  'rtsp',
  'rtmp',
  'webrtc',
  'onvif'
] as const

export type SessionKind = (typeof SESSION_KINDS)[number]

export const BYTE_ENCODINGS = ['hex', 'ascii', 'utf8'] as const

export type ByteEncoding = (typeof BYTE_ENCODINGS)[number]

export type ByteDirection = 'in' | 'out'

export const MEDIA_TRANSPORTS = ['tcp', 'udp'] as const

export type MediaTransport = (typeof MEDIA_TRANSPORTS)[number]

/** WebRTC 信令。手动模式不访问 WHIP 或 WHEP。 */
export const WEBRTC_SIGNALINGS = ['whip', 'whep', 'manual'] as const

export type WebrtcSignaling = (typeof WEBRTC_SIGNALINGS)[number]

/** 从 RTCPeerConnection.getStats() 整理出的一帧统计。 */
export interface WebrtcStatsSnapshot {
  packetsLost: number
  jitterMs: number
  framesDecoded: number
  freezeCount: number
}

/** 工程文件里的连接参数。只允许这些字段，不能放 API Key 或 License。 */
export interface SessionConnection {
  host?: string
  port?: number
  localPort?: number
  path?: string
  baudRate?: number
  rts?: boolean
  url?: string
  topic?: string
  clientId?: string
  role?: 'client' | 'server'
  encoding?: ByteEncoding
  /** RTSP/RTMP 传输。缺省按 TCP。 */
  transport?: MediaTransport
  /** 关闭时引擎走低延迟。打开后不设置 low_delay，允许 B 帧重排。 */
  allowBFrames?: boolean
  /** WebRTC 信令。缺省按 WHEP 播放。 */
  signaling?: WebrtcSignaling
}

export interface Session {
  id: string
  title: string
  kind: SessionKind
  /** 没有连接参数时不要写出这个字段。 */
  connection?: SessionConnection
}

export function isByteKind(kind: SessionKind): boolean {
  return (
    kind === 'serial' ||
    kind === 'tcp-client' ||
    kind === 'tcp-server' ||
    kind === 'udp' ||
    kind === 'ws-client' ||
    kind === 'ws-server' ||
    kind === 'mqtt'
  )
}

/** RTSP / RTMP 走媒体引擎。WebRTC 不在这里，避免拉起 media-engine.exe。 */
export function isMediaKind(kind: SessionKind): kind is 'rtsp' | 'rtmp' {
  return kind === 'rtsp' || kind === 'rtmp'
}

export interface WorkspaceLayout {
  leftWidth: number
  rightWidth: number
  activeSessionId: string | null
}

export interface WorkspaceModel {
  name: string
  ollamaBaseUrl: string
}

/** 工程文件只允许这些字段。密钥和 License 不能出现在这里。 */
export interface WorkspaceFile {
  version: 1
  sessions: Session[]
  layout: WorkspaceLayout
  model: WorkspaceModel
}

/** 密钥只放在用户目录，不进入工程文件。 */
export interface UserSecrets {
  apiKey: string
  license: string
}

export interface PromptSlot {
  id: string
  title: string
  content: string
}

export interface ExporterSlot {
  id: string
  title: string
}

export interface LicenseState {
  installed: boolean
  label: string
}

export interface Plugin {
  id: string
  prompts?: PromptSlot[]
  exporters?: ExporterSlot[]
  license?: () => LicenseState
}

export interface PluginSnapshot {
  licenseLabel: string
  exporterLabel: string
}

export interface SaveWorkspaceResult {
  ok: boolean
  filePath?: string
  message?: string
}

export interface OpenWorkspaceResult {
  ok: boolean
  file?: WorkspaceFile
  message?: string
}

/** 主进程环形缓冲推给界面的一条字节记录。 */
export interface ByteRecordView {
  seq: number
  direction: ByteDirection
  timestampMs: number
  bytes: Uint8Array
  remoteId: string
  offset: number
}

export interface SessionBatch {
  sessionId: string
  records: ByteRecordView[]
  totalBytes: number
  firstSeq: number | null
  droppedRecords: number
}

export interface SessionRuntimeState {
  sessionId: string
  status: string
  totalBytes: number
  connected: boolean
  /** 媒体引擎在 127.0.0.1 上的 WebSocket 端口。主进程不转发码流。 */
  mediaPort?: number
}

export interface SessionActionResult {
  ok: boolean
  message?: string
  port?: number
}

export interface SessionOpenRequest {
  sessionId: string
  kind: SessionKind
  connection?: SessionConnection
}

export interface SessionSendRequest {
  sessionId: string
  text: string
  encoding: ByteEncoding
  remoteId?: string
}

/** 供后续 AI 读取的字节选区。界面只负责记下，不从 DOM 反推。 */
export interface ByteSelection {
  sessionId: string
  startOffset: number
  endOffset: number
}

export interface DesktopBridge {
  saveWorkspace(input: unknown): Promise<SaveWorkspaceResult>
  openWorkspace(): Promise<OpenWorkspaceResult>
  getPluginStatus(): Promise<PluginSnapshot>
  openSession(input: SessionOpenRequest): Promise<SessionActionResult>
  closeSession(sessionId: string, clearBuffer?: boolean): Promise<SessionActionResult>
  sendSession(input: SessionSendRequest): Promise<SessionActionResult>
  setSessionRts(sessionId: string, rts: boolean): Promise<SessionActionResult>
  onSessionBatch(listener: (batches: SessionBatch[]) => void): () => void
  onSessionState(listener: (state: SessionRuntimeState) => void): () => void
  minimizeWindow(): void
  toggleMaximizeWindow(): void
  closeWindow(): void
  isWindowMaximized(): Promise<boolean>
  onWindowMaximized(listener: (maximized: boolean) => void): () => void
  getOpenSourceNotices(): Promise<string>
  discoverOnvif(): Promise<OnvifDiscoveryResult>
  readOnvifDevice(xaddr: string): Promise<OnvifDeviceResult>
  readOnvifStream(input: { mediaXAddr: string; profileToken: string }): Promise<OnvifStreamResult>
  requestOnvifKeyFrame(input: {
    mediaXAddr: string
    profileToken: string
    forceIFrameSupported: boolean
  }): Promise<OnvifActionResult>
}

export const IPC = {
  saveWorkspace: 'workspace:save',
  openWorkspace: 'workspace:open',
  pluginStatus: 'plugins:status',
  sessionOpen: 'session:open',
  sessionClose: 'session:close',
  sessionSend: 'session:send',
  sessionRts: 'session:rts',
  sessionBatch: 'session:batch',
  sessionState: 'session:state',
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:is-maximized',
  windowMaximized: 'window:maximized',
  openSourceNotices: 'notices:open-source',
  onvifDiscover: 'onvif:discover',
  onvifDevice: 'onvif:device',
  onvifStream: 'onvif:stream',
  onvifKeyFrame: 'onvif:key-frame'
} as const
