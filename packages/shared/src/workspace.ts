import {
  BYTE_ENCODINGS,
  SESSION_KINDS,
  WEBRTC_SIGNALINGS,
  type ByteEncoding,
  type MediaTransport,
  type Session,
  type SessionConnection,
  type SessionKind,
  type WebrtcSignaling,
  type WorkspaceFile,
  type WorkspaceLayout,
  type WorkspaceModel
} from './types'

export const WORKSPACE_VERSION = 1

/** 去掉大小写、空格和符号后，字段名里出现 API Key 或 License 即拒绝。 */
function isSecretField(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '')
  return normalized.includes('apikey') || normalized.includes('license')
}

export function createEmptyWorkspace(): WorkspaceFile {
  return {
    version: WORKSPACE_VERSION,
    sessions: [],
    layout: {
      leftWidth: 280,
      rightWidth: 320,
      activeSessionId: null
    },
    model: {
      name: '',
      ollamaBaseUrl: 'http://127.0.0.1:11434'
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 遍历全部字段名，遇到 API Key 或 License 直接拒绝。 */
export function assertNoSecretFields(value: unknown): void {
  const visit = (current: unknown): void => {
    if (Array.isArray(current)) {
      current.forEach(visit)
      return
    }
    if (!isRecord(current)) return
    for (const [key, child] of Object.entries(current)) {
      if (isSecretField(key)) {
        throw new Error(`工程文件拒绝写入密钥字段：${key}`)
      }
      visit(child)
    }
  }
  visit(value)
}

function isSessionKind(value: string): value is SessionKind {
  return (SESSION_KINDS as readonly string[]).includes(value)
}

function readString(source: Record<string, unknown>, key: string, label: string): string {
  const value = source[key]
  if (typeof value !== 'string') throw new Error(`${label}必须是字符串`)
  return value
}

function readOptionalString(source: Record<string, unknown>, key: string, label: string): string | undefined {
  if (!(key in source)) return undefined
  const value = source[key]
  if (typeof value !== 'string') throw new Error(`${label}必须是字符串`)
  return value
}

function readOptionalPort(source: Record<string, unknown>, key: string, label: string): number | undefined {
  if (!(key in source)) return undefined
  const value = source[key]
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 65535) {
    throw new Error(`${label}无效`)
  }
  return value
}

function readEncoding(value: unknown): ByteEncoding {
  if (typeof value !== 'string' || !(BYTE_ENCODINGS as readonly string[]).includes(value)) {
    throw new Error('载荷编码无效')
  }
  return value as ByteEncoding
}

/** 只复制连接参数白名单。调用方需要先拒绝密钥字段。 */
function parseConnection(input: unknown): SessionConnection {
  if (!isRecord(input)) throw new Error('连接参数格式无效')
  const connection: SessionConnection = {}
  const host = readOptionalString(input, 'host', '地址')
  const path = readOptionalString(input, 'path', '串口')
  const url = readOptionalString(input, 'url', '地址')
  const topic = readOptionalString(input, 'topic', '主题')
  const clientId = readOptionalString(input, 'clientId', '客户端编号')
  const port = readOptionalPort(input, 'port', '端口')
  const localPort = readOptionalPort(input, 'localPort', '本地端口')
  if (host !== undefined) connection.host = host
  if (port !== undefined) connection.port = port
  if (localPort !== undefined) connection.localPort = localPort
  if (path !== undefined) connection.path = path
  if ('baudRate' in input) {
    const baudRate = input.baudRate
    if (typeof baudRate !== 'number' || !Number.isInteger(baudRate) || baudRate <= 0 || baudRate > 10_000_000) {
      throw new Error('波特率无效')
    }
    connection.baudRate = baudRate
  }
  if ('rts' in input) {
    if (typeof input.rts !== 'boolean') throw new Error('RTS 方向无效')
    connection.rts = input.rts
  }
  if (url !== undefined) connection.url = url
  if (topic !== undefined) connection.topic = topic
  if (clientId !== undefined) connection.clientId = clientId
  if ('role' in input) {
    if (input.role !== 'client' && input.role !== 'server') throw new Error('连接角色无效')
    connection.role = input.role
  }
  if ('encoding' in input) connection.encoding = readEncoding(input.encoding)
  if ('transport' in input) connection.transport = readTransport(input.transport)
  if ('allowBFrames' in input) {
    if (typeof input.allowBFrames !== 'boolean') throw new Error('B 帧开关无效')
    connection.allowBFrames = input.allowBFrames
  }
  if ('signaling' in input) connection.signaling = readSignaling(input.signaling)
  return connection
}

function readSignaling(value: unknown): WebrtcSignaling {
  if (typeof value !== 'string' || !(WEBRTC_SIGNALINGS as readonly string[]).includes(value)) {
    throw new Error('信令方式无效')
  }
  return value as WebrtcSignaling
}

function readTransport(value: unknown): MediaTransport {
  if (value !== 'tcp' && value !== 'udp') throw new Error('传输模式无效')
  return value
}

/** 读取连接参数。未提供时返回空对象，密钥字段会先被拒绝。 */
export function readSessionConnection(input: unknown): SessionConnection {
  if (input === undefined) return {}
  assertNoSecretFields(input)
  return parseConnection(input)
}

export function defaultConnection(kind: SessionKind): SessionConnection | undefined {
  switch (kind) {
    case 'serial':
      return { path: 'COM1', baudRate: 115200, rts: false, encoding: 'hex' }
    case 'tcp-client':
      return { host: '127.0.0.1', port: 9000, encoding: 'hex' }
    case 'tcp-server':
      return { host: '127.0.0.1', port: 9000, encoding: 'hex' }
    case 'udp':
      return { role: 'client', host: '127.0.0.1', port: 9000, localPort: 0, encoding: 'hex' }
    case 'ws-client':
      return { url: 'ws://127.0.0.1:9000', encoding: 'hex' }
    case 'ws-server':
      return { host: '127.0.0.1', port: 9000, encoding: 'hex' }
    case 'mqtt':
      return { url: 'mqtt://127.0.0.1:1883', topic: 'aiot/bytes', clientId: '', encoding: 'hex' }
    case 'rtsp':
      return { url: 'rtsp://127.0.0.1:8554/live', transport: 'tcp', allowBFrames: false }
    case 'rtmp':
      return { url: 'rtmp://127.0.0.1:1935/live', transport: 'tcp', allowBFrames: false }
    case 'webrtc':
      return { url: '', signaling: 'whep' }
    case 'onvif':
      return { url: '' }
    default:
      return undefined
  }
}

function readSession(value: unknown, index: number): Session {
  if (!isRecord(value)) throw new Error(`会话 ${index + 1} 格式无效`)
  const id = readString(value, 'id', `会话 ${index + 1} 的编号`).trim()
  const title = readString(value, 'title', `会话 ${index + 1} 的标题`).trim()
  const kind = readString(value, 'kind', `会话 ${index + 1} 的协议`)
  if (!id) throw new Error(`会话 ${index + 1} 缺少编号`)
  if (!title) throw new Error(`会话 ${index + 1} 缺少标题`)
  if (!isSessionKind(kind)) throw new Error(`会话 ${index + 1} 的协议不受支持`)
  const session: Session = { id, title, kind }
  if ('connection' in value && value.connection !== undefined) {
    const connection = parseConnection(value.connection)
    if (Object.keys(connection).length > 0) session.connection = connection
  }
  return session
}

function readLayout(value: unknown, sessionIds: ReadonlySet<string>): WorkspaceLayout {
  if (!isRecord(value)) throw new Error('布局格式无效')
  const { leftWidth, rightWidth, activeSessionId } = value
  if (typeof leftWidth !== 'number' || !Number.isFinite(leftWidth) || leftWidth <= 0) {
    throw new Error('左侧宽度无效')
  }
  if (typeof rightWidth !== 'number' || !Number.isFinite(rightWidth) || rightWidth <= 0) {
    throw new Error('右侧宽度无效')
  }
  if (activeSessionId !== null && typeof activeSessionId !== 'string') {
    throw new Error('当前会话无效')
  }
  if (typeof activeSessionId === 'string' && !sessionIds.has(activeSessionId)) {
    throw new Error('当前会话不存在')
  }
  return { leftWidth, rightWidth, activeSessionId }
}

function readModel(value: unknown): WorkspaceModel {
  if (!isRecord(value)) throw new Error('模型配置格式无效')
  return {
    name: readString(value, 'name', '模型名称'),
    ollamaBaseUrl: readString(value, 'ollamaBaseUrl', 'Ollama 地址')
  }
}

/** 只保留工程文件允许的字段。调用前会拒绝密钥字段。 */
export function toWorkspaceFile(input: unknown): WorkspaceFile {
  assertNoSecretFields(input)
  if (!isRecord(input)) throw new Error('工程文件格式无效')
  if (input.version !== WORKSPACE_VERSION) throw new Error('工程文件版本不受支持')
  if (!Array.isArray(input.sessions)) throw new Error('会话列表格式无效')

  const sessions = input.sessions.map((item, index) => readSession(item, index))
  const ids = new Set<string>()
  for (const session of sessions) {
    if (ids.has(session.id)) throw new Error('会话编号重复')
    ids.add(session.id)
  }

  return {
    version: WORKSPACE_VERSION,
    sessions,
    layout: readLayout(input.layout, ids),
    model: readModel(input.model)
  }
}

export function serializeWorkspace(input: unknown): string {
  return JSON.stringify(toWorkspaceFile(input), null, 2)
}
