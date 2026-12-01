import { SESSION_KINDS, type Session, type SessionKind, type WorkspaceFile, type WorkspaceLayout, type WorkspaceModel } from './types'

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

function readSession(value: unknown, index: number): Session {
  if (!isRecord(value)) throw new Error(`会话 ${index + 1} 格式无效`)
  const id = readString(value, 'id', `会话 ${index + 1} 的编号`).trim()
  const title = readString(value, 'title', `会话 ${index + 1} 的标题`).trim()
  const kind = readString(value, 'kind', `会话 ${index + 1} 的协议`)
  if (!id) throw new Error(`会话 ${index + 1} 缺少编号`)
  if (!title) throw new Error(`会话 ${index + 1} 缺少标题`)
  if (!isSessionKind(kind)) throw new Error(`会话 ${index + 1} 的协议不受支持`)
  return { id, title, kind }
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
