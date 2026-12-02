import { useEffect, useRef, useState } from 'react'
import {
  createEmptyWorkspace,
  defaultConnection,
  isByteKind,
  type ByteEncoding,
  type ByteRecordView,
  type ByteSelection,
  type PluginSnapshot,
  type Session,
  type SessionConnection,
  type SessionKind,
  type WorkspaceFile
} from '@aiotdebug/shared'
import { SESSION_KIND_LABEL } from './labels'
import { setByteSelection } from './selection'

const NOT_INSTALLED: PluginSnapshot = {
  licenseLabel: '未安装',
  exporterLabel: '未安装'
}

export interface SessionRuntime {
  status: string
  totalBytes: number
  connected: boolean
  droppedRecords: number
  records: ByteRecordView[]
  remotes: string[]
}

function emptyRuntime(): SessionRuntime {
  return { status: '未连接', totalBytes: 0, connected: false, droppedRecords: 0, records: [], remotes: [] }
}

function clampWidth(width: number): number {
  return Math.min(480, Math.max(220, Math.round(width)))
}

function mergeConnection(current: SessionConnection | undefined, patch: Partial<SessionConnection>): SessionConnection {
  const next: SessionConnection = { ...current, ...patch }
  for (const key of Object.keys(patch) as (keyof SessionConnection)[]) {
    if (patch[key] === undefined) delete next[key]
  }
  return next
}

function rememberRemote(remotes: string[], remoteId: string): string[] {
  if (!remoteId) return remotes
  return [remoteId, ...remotes.filter((item) => item !== remoteId)].slice(0, 20)
}

export function useWorkspace() {
  const [file, setFile] = useState<WorkspaceFile>(() => createEmptyWorkspace())
  const [kind, setKind] = useState<SessionKind>('serial')
  const [plugins, setPlugins] = useState<PluginSnapshot>(NOT_INSTALLED)
  const [status, setStatus] = useState('尚未打开工程')
  const [runtimes, setRuntimes] = useState<Record<string, SessionRuntime>>({})
  const [selection, setSelection] = useState<ByteSelection | null>(null)
  const connectAttempts = useRef<Record<string, number>>({})

  function bumpConnect(sessionId: string): number {
    const next = (connectAttempts.current[sessionId] ?? 0) + 1
    connectAttempts.current[sessionId] = next
    return next
  }

  useEffect(() => {
    if (!window.desktop) return
    let cancelled = false
    window.desktop
      .getPluginStatus()
      .then((snapshot) => {
        if (!cancelled) setPlugins(snapshot)
      })
      .catch(() => {
        if (!cancelled) setPlugins(NOT_INSTALLED)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!window.desktop) return
    const offBatch = window.desktop.onSessionBatch((batches) => {
      setRuntimes((current) => {
        const next = { ...current }
        for (const batch of batches) {
          const previous = next[batch.sessionId] ?? emptyRuntime()
          let records = previous.records
          if (batch.firstSeq === null) records = []
          else if (records.length > 0 && records[0].seq < batch.firstSeq) {
            records = records.filter((record) => record.seq >= batch.firstSeq!)
          }
          if (batch.records.length > 0) records = records.concat(batch.records)
          let remotes = previous.remotes
          for (const record of batch.records) remotes = rememberRemote(remotes, record.remoteId)
          next[batch.sessionId] = {
            ...previous,
            records,
            remotes,
            totalBytes: batch.totalBytes,
            droppedRecords: batch.droppedRecords
          }
        }
        return next
      })
    })
    const offState = window.desktop.onSessionState((state) => {
      setRuntimes((current) => {
        const previous = current[state.sessionId] ?? emptyRuntime()
        return {
          ...current,
          [state.sessionId]: {
            ...previous,
            status: state.status,
            totalBytes: state.totalBytes,
            connected: state.connected
          }
        }
      })
    })
    return () => {
      offBatch()
      offState()
    }
  }, [])

  const active = file.sessions.find((session) => session.id === file.layout.activeSessionId) ?? null
  const activeRuntime = active ? (runtimes[active.id] ?? emptyRuntime()) : emptyRuntime()

  function createSession(): void {
    setFile((current) => {
      const count = current.sessions.filter((session) => session.kind === kind).length + 1
      const connection = defaultConnection(kind)
      const session: Session = {
        id: crypto.randomUUID(),
        title: `${SESSION_KIND_LABEL[kind]} ${count}`,
        kind,
        ...(connection ? { connection } : {})
      }
      return {
        ...current,
        sessions: [...current.sessions, session],
        layout: { ...current.layout, activeSessionId: session.id }
      }
    })
    setStatus(isByteKind(kind) ? '已新建会话' : '已新建占位会话')
  }

  function activate(id: string): void {
    setFile((current) => ({
      ...current,
      layout: { ...current.layout, activeSessionId: id }
    }))
  }

  function renameSession(id: string, title: string): void {
    setFile((current) => ({
      ...current,
      sessions: current.sessions.map((session) => (session.id === id ? { ...session, title } : session))
    }))
  }

  function closeSession(id: string): void {
    bumpConnect(id)
    void window.desktop.closeSession(id, true)
    setRuntimes((current) => {
      const next = { ...current }
      delete next[id]
      return next
    })
    if (selection?.sessionId === id) setByteSelection(null)
    setSelection((current) => (current?.sessionId === id ? null : current))
    setFile((current) => {
      const index = current.sessions.findIndex((session) => session.id === id)
      const sessions = current.sessions.filter((session) => session.id !== id)
      let activeSessionId = current.layout.activeSessionId
      if (activeSessionId === id) {
        activeSessionId = sessions[index - 1]?.id ?? sessions[index]?.id ?? null
      }
      return {
        ...current,
        sessions,
        layout: { ...current.layout, activeSessionId }
      }
    })
  }

  function updateConnection(id: string, patch: Partial<SessionConnection>): void {
    const session = file.sessions.find((item) => item.id === id)
    const connected = runtimes[id]?.connected === true
    const base = session?.connection ?? (session ? defaultConnection(session.kind) : undefined) ?? {}
    setFile((current) => ({
      ...current,
      sessions: current.sessions.map((item) => {
        if (item.id !== id) return item
        return { ...item, connection: mergeConnection(base, patch) }
      })
    }))
    if (patch.rts === undefined || session?.kind !== 'serial' || !connected) return
    void window.desktop.setSessionRts(id, patch.rts).then((result) => {
      if (result.ok || !result.message) return
      setRuntimes((current) => {
        const previous = current[id] ?? emptyRuntime()
        return { ...current, [id]: { ...previous, status: result.message ?? previous.status } }
      })
    })
  }

  function selectBytes(next: ByteSelection): void {
    setSelection(next)
    setByteSelection(next)
  }

  function setWidth(side: 'left' | 'right', width: number): void {
    const next = clampWidth(width)
    setFile((current) => ({
      ...current,
      layout: {
        ...current.layout,
        leftWidth: side === 'left' ? next : current.layout.leftWidth,
        rightWidth: side === 'right' ? next : current.layout.rightWidth
      }
    }))
  }

  async function save(): Promise<void> {
    const payload: WorkspaceFile = {
      ...file,
      sessions: file.sessions.map((session) => ({
        ...session,
        title: session.title.trim() || '未命名会话'
      }))
    }
    setFile(payload)
    const result = await window.desktop.saveWorkspace(payload)
    if (result.ok && result.filePath) {
      setStatus(`已保存 ${result.filePath}`)
      return
    }
    setStatus(result.message ?? '已取消保存')
  }

  async function open(): Promise<void> {
    const result = await window.desktop.openWorkspace()
    if (result.ok && result.file) {
      await Promise.all(file.sessions.map((session) => window.desktop.closeSession(session.id, true)))
      connectAttempts.current = {}
      setRuntimes({})
      setSelection(null)
      setByteSelection(null)
      setFile(result.file)
      setStatus('已打开工程')
      return
    }
    if (result.message) setStatus(result.message)
  }

  async function connect(): Promise<void> {
    if (!active) return
    if (!isByteKind(active.kind)) {
      setRuntimes((current) => ({
        ...current,
        [active.id]: { ...(current[active.id] ?? emptyRuntime()), status: '当前协议尚未接入', connected: false }
      }))
      return
    }
    const connection = active.connection ?? defaultConnection(active.kind) ?? {}
    const sessionId = active.id
    const attempt = bumpConnect(sessionId)
    setRuntimes((current) => ({
      ...current,
      [sessionId]: { ...(current[sessionId] ?? emptyRuntime()), status: '正在连接', connected: false }
    }))
    const result = await window.desktop.openSession({ sessionId, kind: active.kind, connection })
    if (connectAttempts.current[sessionId] !== attempt) return
    if (!result.ok) {
      setRuntimes((current) => ({
        ...current,
        [sessionId]: { ...(current[sessionId] ?? emptyRuntime()), status: result.message ?? '连接失败', connected: false }
      }))
    }
  }

  async function disconnect(): Promise<void> {
    if (!active) return
    const sessionId = active.id
    bumpConnect(sessionId)
    await window.desktop.closeSession(sessionId, false)
    setRuntimes((current) => ({
      ...current,
      [sessionId]: { ...(current[sessionId] ?? emptyRuntime()), status: '已断开', connected: false }
    }))
  }

  async function sendBytes(text: string, encoding: ByteEncoding, remoteId?: string): Promise<void> {
    if (!active) return
    const sessionId = active.id
    const result = await window.desktop.sendSession({ sessionId, text, encoding, remoteId })
    if (result.ok || !result.message) return
    setRuntimes((current) => {
      const previous = current[sessionId] ?? emptyRuntime()
      return { ...current, [sessionId]: { ...previous, status: result.message ?? previous.status } }
    })
  }

  return {
    file,
    kind,
    setKind,
    plugins,
    status,
    active,
    activeRuntime,
    selection,
    createSession,
    activate,
    renameSession,
    closeSession,
    updateConnection,
    selectBytes,
    setWidth,
    save,
    open,
    connect,
    disconnect,
    sendBytes
  }
}

export type WorkspaceController = ReturnType<typeof useWorkspace>
