import { useEffect, useRef, useState } from 'react'
import {
  createEmptyWorkspace,
  defaultConnection,
  isByteKind,
  isMediaKind,
  type ByteEncoding,
  type ByteRecordView,
  type ByteSelection,
  type PluginSnapshot,
  type Session,
  type SessionConnection,
  type SessionKind,
  type WebrtcStatsSnapshot,
  type WorkspaceFile
} from '@aiotdebug/shared'
import { SESSION_KIND_LABEL } from './labels'
import {
  mediaPlayerSessionIds,
  setMediaPlaybackSink,
  startMediaPlayer,
  stopAllMediaPlayers,
  stopMediaPlayer,
  type MediaNoteKind,
  type MediaPlaybackSink,
  type MediaStatsView
} from './media-playback'
import { setWebrtcSink, stopAllWebrtc, stopWebrtcPlayback, webrtcSessionIds, type WebrtcSink } from './webrtc-playback'
import { setByteSelection } from './selection'

const NOT_INSTALLED: PluginSnapshot = {
  licenseLabel: '未安装',
  exporterLabel: '未安装'
}

export interface MediaNote {
  id: number
  at: number
  kind: MediaNoteKind
  text: string
}

export interface SessionRuntime {
  status: string
  totalBytes: number
  connected: boolean
  droppedRecords: number
  records: ByteRecordView[]
  remotes: string[]
  mediaPort?: number
  mediaNotes: MediaNote[]
  mediaNoteSeq: number
  mediaStats: MediaStatsView | null
  awaitingKeyframe: boolean
  mediaFailure: string | null
  webrtcStats: WebrtcStatsSnapshot | null
}

function emptyRuntime(): SessionRuntime {
  return {
    status: '未连接',
    totalBytes: 0,
    connected: false,
    droppedRecords: 0,
    records: [],
    remotes: [],
    mediaNotes: [],
    mediaNoteSeq: 0,
    mediaStats: null,
    awaitingKeyframe: true,
    mediaFailure: null,
    webrtcStats: null
  }
}

function appendMediaNote(runtime: SessionRuntime, kind: MediaNoteKind, text: string): SessionRuntime {
  const note: MediaNote = { id: runtime.mediaNoteSeq + 1, at: Date.now(), kind, text }
  const notes = [...runtime.mediaNotes, note]
  return {
    ...runtime,
    mediaNoteSeq: note.id,
    mediaNotes: notes.length > 200 ? notes.slice(notes.length - 200) : notes
  }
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
  const seenMediaStatus = useRef<Record<string, string>>({})
  const playbackSink = useRef<MediaPlaybackSink>({
    note: () => {},
    stats: () => {},
    timing: () => {},
    awaiting: () => {},
    failure: () => {}
  })
  const webrtcSink = useRef<WebrtcSink>({
    status: () => {},
    stats: () => {}
  })

  function patchRuntime(sessionId: string, patch: (runtime: SessionRuntime) => SessionRuntime): void {
    setRuntimes((current) => {
      const previous = current[sessionId]
      if (!previous) return current
      return { ...current, [sessionId]: patch(previous) }
    })
  }

  function writeRuntime(sessionId: string, patch: (runtime: SessionRuntime) => SessionRuntime): void {
    setRuntimes((current) => {
      const previous = current[sessionId] ?? emptyRuntime()
      return { ...current, [sessionId]: patch(previous) }
    })
  }

  playbackSink.current = {
    note(sessionId, kind, text) {
      patchRuntime(sessionId, (runtime) => appendMediaNote(runtime, kind, text))
    },
    stats(sessionId, stats) {
      patchRuntime(sessionId, (runtime) => ({ ...runtime, mediaStats: stats }))
    },
    timing(sessionId, pts, dts) {
      patchRuntime(sessionId, (runtime) => ({
        ...runtime,
        mediaStats: {
          fps: runtime.mediaStats?.fps ?? null,
          bitrate: runtime.mediaStats?.bitrate ?? null,
          gopSize: runtime.mediaStats?.gopSize ?? null,
          keyframeIntervalMs: runtime.mediaStats?.keyframeIntervalMs ?? null,
          pts,
          dts
        }
      }))
    },
    awaiting(sessionId, waiting) {
      patchRuntime(sessionId, (runtime) => ({ ...runtime, awaitingKeyframe: waiting }))
    },
    failure(sessionId, message) {
      patchRuntime(sessionId, (runtime) => {
        if (!message) return { ...runtime, mediaFailure: null }
        if (runtime.mediaFailure === message) return runtime
        return appendMediaNote({ ...runtime, mediaFailure: message }, 'error', message)
      })
    }
  }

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
            connected: state.connected,
            mediaPort: state.connected ? (state.mediaPort ?? previous.mediaPort) : undefined
          }
        }
      })
    })
    return () => {
      offBatch()
      offState()
    }
  }, [])

  const mediaLinkKey = file.sessions
    .map((session) => {
      const runtime = runtimes[session.id]
      return `${session.id}:${session.kind}:${runtime?.connected ? 1 : 0}:${runtime?.mediaPort ?? ''}`
    })
    .join('|')
  const mediaStatusKey = file.sessions
    .filter((session) => isMediaKind(session.kind))
    .map((session) => `${session.id}:${runtimes[session.id]?.status ?? ''}`)
    .join('|')

  webrtcSink.current = {
    status(sessionId, status, connected) {
      writeRuntime(sessionId, (runtime) => ({ ...runtime, status, connected }))
    },
    stats(sessionId, stats) {
      writeRuntime(sessionId, (runtime) => ({ ...runtime, webrtcStats: stats }))
    }
  }

  useEffect(() => {
    setMediaPlaybackSink({
      note: (sessionId, kind, text) => playbackSink.current.note(sessionId, kind, text),
      stats: (sessionId, stats) => playbackSink.current.stats(sessionId, stats),
      timing: (sessionId, pts, dts) => playbackSink.current.timing(sessionId, pts, dts),
      awaiting: (sessionId, waiting) => playbackSink.current.awaiting(sessionId, waiting),
      failure: (sessionId, message) => playbackSink.current.failure(sessionId, message)
    })
    setWebrtcSink({
      status: (sessionId, status, connected) => webrtcSink.current.status(sessionId, status, connected),
      stats: (sessionId, stats) => webrtcSink.current.stats(sessionId, stats)
    })
  }, [])

  useEffect(() => {
    const ids = new Set(file.sessions.map((session) => session.id))
    for (const sessionId of mediaPlayerSessionIds()) {
      if (!ids.has(sessionId)) stopMediaPlayer(sessionId, false)
    }
    for (const sessionId of webrtcSessionIds()) {
      if (!ids.has(sessionId)) stopWebrtcPlayback(sessionId)
    }
    for (const session of file.sessions) {
      if (!isMediaKind(session.kind)) continue
      const runtime = runtimes[session.id]
      if (runtime?.connected && runtime.mediaPort) startMediaPlayer(session.id, runtime.mediaPort, session.connection?.allowBFrames === true)
      else stopMediaPlayer(session.id, true)
    }
  }, [mediaLinkKey])

  useEffect(() => {
    for (const session of file.sessions) {
      if (!isMediaKind(session.kind)) continue
      const status = runtimes[session.id]?.status ?? '未连接'
      if (seenMediaStatus.current[session.id] === status) continue
      seenMediaStatus.current[session.id] = status
      if (status === '未连接' || status === '正在连接' || status === '已连接' || status === '已断开') continue
      patchRuntime(session.id, (runtime) => appendMediaNote(runtime, 'error', status))
    }
  }, [mediaStatusKey])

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
    setStatus('已新建会话')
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
    stopMediaPlayer(id, false)
    stopWebrtcPlayback(id)
    delete seenMediaStatus.current[id]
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
      stopAllMediaPlayers()
      stopAllWebrtc()
      await Promise.all(file.sessions.map((session) => window.desktop.closeSession(session.id, true)))
      connectAttempts.current = {}
      seenMediaStatus.current = {}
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
    const sessionKind = active.kind
    const sessionId = active.id
    if (!isByteKind(sessionKind) && !isMediaKind(sessionKind)) return
    const connection = active.connection ?? defaultConnection(sessionKind) ?? {}
    const attempt = bumpConnect(sessionId)
    setRuntimes((current) => {
      const previous = current[sessionId] ?? emptyRuntime()
      return {
        ...current,
        [sessionId]: {
          ...previous,
          status: '正在连接',
          connected: false,
          ...(isMediaKind(sessionKind) ? { mediaPort: undefined, mediaStats: null, mediaFailure: null, awaitingKeyframe: true } : {})
        }
      }
    })
    const result = await window.desktop.openSession({ sessionId, kind: sessionKind, connection })
    if (connectAttempts.current[sessionId] !== attempt) return
    if (!result.ok) {
      setRuntimes((current) => ({
        ...current,
        [sessionId]: {
          ...(current[sessionId] ?? emptyRuntime()),
          status: result.message ?? '连接失败',
          connected: false,
          mediaPort: undefined
        }
      }))
      return
    }
    if (!isMediaKind(sessionKind)) return
    if (!result.port) {
      setRuntimes((current) => ({
        ...current,
        [sessionId]: {
          ...(current[sessionId] ?? emptyRuntime()),
          status: '媒体引擎没有返回端口',
          connected: false,
          mediaPort: undefined
        }
      }))
      return
    }
    setRuntimes((current) => {
      const previous = current[sessionId] ?? emptyRuntime()
      if (!previous.connected && previous.status !== '正在连接' && previous.status !== '未连接' && previous.status !== '已断开') return current
      return {
        ...current,
        [sessionId]: {
          ...previous,
          connected: true,
          mediaPort: result.port,
          status: previous.status === '正在连接' || previous.status === '未连接' ? '已连接' : previous.status
        }
      }
    })
  }

  function setSessionStatus(sessionId: string, status: string, connected?: boolean): void {
    writeRuntime(sessionId, (runtime) => ({
      ...runtime,
      status,
      connected: connected ?? runtime.connected
    }))
  }

  function adoptRtspStream(rtspUrl: string): { title: string; playing: boolean } {
    const existing =
      file.sessions.find((session) => session.kind === 'rtsp' && runtimes[session.id]?.connected !== true) ??
      file.sessions.find((session) => session.kind === 'rtsp')
    if (existing) {
      updateConnection(existing.id, { url: rtspUrl })
      return { title: existing.title.trim() || '未命名会话', playing: runtimes[existing.id]?.connected === true }
    }
    const count = file.sessions.filter((session) => session.kind === 'rtsp').length + 1
    const title = `RTSP ${count}`
    const id = crypto.randomUUID()
    const connection = { ...(defaultConnection('rtsp') ?? {}), url: rtspUrl }
    const session: Session = { id, title, kind: 'rtsp', connection }
    setFile((current) => ({ ...current, sessions: [...current.sessions, session] }))
    return { title, playing: false }
  }

  async function disconnect(): Promise<void> {
    if (!active) return
    const sessionId = active.id
    if (active.kind === 'webrtc') {
      stopWebrtcPlayback(sessionId)
      writeRuntime(sessionId, (runtime) => ({ ...runtime, status: '已断开', connected: false, webrtcStats: null }))
      return
    }
    bumpConnect(sessionId)
    stopMediaPlayer(sessionId, true)
    await window.desktop.closeSession(sessionId, false)
    setRuntimes((current) => ({
      ...current,
      [sessionId]: { ...(current[sessionId] ?? emptyRuntime()), status: '已断开', connected: false, mediaPort: undefined }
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
    sendBytes,
    setSessionStatus,
    adoptRtspStream
  }
}

export type WorkspaceController = ReturnType<typeof useWorkspace>
