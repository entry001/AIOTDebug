import { BrowserWindow, ipcMain } from 'electron'
import { BYTE_BATCH_INTERVAL_MS, ByteBatcher, createSessionAdapter, encodePayload, type SessionAdapter } from '@aiotdebug/protocol'
import {
  IPC,
  SESSION_KINDS,
  admitMediaPlayback,
  isByteKind,
  isMediaKind,
  readSessionConnection,
  type ByteEncoding,
  type MediaTransport,
  type SessionActionResult,
  type SessionConnection,
  type SessionKind,
  type SessionRuntimeState
} from '@aiotdebug/shared'
import { mediaEnginePath } from './engine-path'
import { isRunningEngine, startMediaEngine } from './media-process'

interface ByteRuntime {
  kind: 'byte'
  adapter: SessionAdapter
  status: string
  connected: boolean
}

interface MediaRuntime {
  kind: 'media'
  status: string
  connected: boolean
  generation: number
  mediaPort?: number
  stop: () => Promise<void>
}

type Runtime = ByteRuntime | MediaRuntime

function isSessionKind(value: string): value is SessionKind {
  return (SESSION_KINDS as readonly string[]).includes(value)
}

function isEncoding(value: string): value is ByteEncoding {
  return value === 'hex' || value === 'ascii' || value === 'utf8'
}

function sendToWindows(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

export function registerSessionHub(): { closeAll(): Promise<void> } {
  const runtimes = new Map<string, Runtime>()
  let mediaGeneration = 0
  const batcher = new ByteBatcher(BYTE_BATCH_INTERVAL_MS, (batches) => {
    sendToWindows(IPC.sessionBatch, batches)
  })

  function countMedia(): number {
    let count = 0
    for (const runtime of runtimes.values()) if (runtime.kind === 'media') count += 1
    return count
  }

  function publish(sessionId: string, runtime: Runtime | undefined, mediaPort?: number): void {
    const state: SessionRuntimeState = {
      sessionId,
      status: runtime?.status ?? '未连接',
      totalBytes: batcher.totalBytes(sessionId),
      connected: runtime?.connected ?? false
    }
    const port = mediaPort ?? (runtime?.kind === 'media' ? runtime.mediaPort : undefined)
    if (state.connected && port) state.mediaPort = port
    sendToWindows(IPC.sessionState, state)
  }

  async function stopRuntime(sessionId: string, clearBuffer: boolean, notify: boolean): Promise<void> {
    const runtime = runtimes.get(sessionId)
    runtimes.delete(sessionId)
    if (runtime?.kind === 'byte') {
      try {
        await runtime.adapter.close()
      } catch {
        // 断开失败也不能留下未处理异常。
      }
    }
    if (runtime?.kind === 'media') {
      try {
        await runtime.stop()
      } catch {
        // 结束引擎失败时也不能留下未处理异常。
      }
    }
    if (clearBuffer) batcher.clear(sessionId)
    if (!notify) return
    sendToWindows(IPC.sessionState, {
      sessionId,
      status: '已断开',
      totalBytes: batcher.totalBytes(sessionId),
      connected: false
    } satisfies SessionRuntimeState)
  }

  async function openMedia(sessionId: string, connection: SessionConnection): Promise<SessionActionResult> {
    await stopRuntime(sessionId, false, false)
    const enginePath = mediaEnginePath
    const gate = admitMediaPlayback({ activeCount: countMedia(), enginePath })
    if (!gate.ok) {
      sendToWindows(IPC.sessionState, {
        sessionId,
        status: gate.message ?? '无法播放',
        totalBytes: 0,
        connected: false
      } satisfies SessionRuntimeState)
      return gate
    }
    const url = connection.url?.trim() ?? ''
    if (!url) {
      const message = '请先填写地址'
      sendToWindows(IPC.sessionState, { sessionId, status: message, totalBytes: 0, connected: false } satisfies SessionRuntimeState)
      return { ok: false, message }
    }
    const transport: MediaTransport = connection.transport === 'udp' ? 'udp' : 'tcp'
    const allowBFrames = connection.allowBFrames === true
    const generation = ++mediaGeneration
    let engineStop: () => Promise<void> = async () => {}
    const runtime: MediaRuntime = {
      kind: 'media',
      status: '正在连接',
      connected: false,
      generation,
      stop: () => engineStop()
    }
    runtimes.set(sessionId, runtime)
    publish(sessionId, runtime)

    const started = await startMediaEngine({
      executable: enginePath ?? '',
      url,
      transport,
      allowBFrames,
      attachStop(stop) {
        engineStop = stop
      },
      onUnexpectedExit(message) {
        const current = runtimes.get(sessionId)
        if (!current || current.kind !== 'media' || current.generation !== generation) return
        current.status = message
        current.connected = false
        current.mediaPort = undefined
        publish(sessionId, current)
        runtimes.delete(sessionId)
      }
    })

    const current = runtimes.get(sessionId)
    if (!current || current.kind !== 'media' || current.generation !== generation) {
      if (isRunningEngine(started)) await started.stop()
      return { ok: false, message: '会话已关闭' }
    }
    if (!isRunningEngine(started)) {
      const message = started.message ?? '媒体引擎启动失败'
      current.status = message
      current.connected = false
      publish(sessionId, current)
      runtimes.delete(sessionId)
      return { ok: false, message }
    }
    engineStop = started.stop
    current.stop = started.stop
    current.connected = true
    current.status = '已连接'
    current.mediaPort = started.port
    publish(sessionId, current)
    return { ok: true, port: started.port, message: '已连接' }
  }

  ipcMain.handle(IPC.sessionOpen, async (_event, input: unknown): Promise<SessionActionResult> => {
    if (!input || typeof input !== 'object') return { ok: false, message: '连接参数无效' }
    const record = input as Record<string, unknown>
    if (typeof record.sessionId !== 'string' || !record.sessionId) return { ok: false, message: '会话编号无效' }
    if (typeof record.kind !== 'string' || !isSessionKind(record.kind)) return { ok: false, message: '协议不受支持' }
    if (!isByteKind(record.kind) && !isMediaKind(record.kind)) return { ok: false, message: '当前协议尚未接入' }
    let connection: SessionConnection
    try {
      connection = readSessionConnection(record.connection)
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : '连接参数无效' }
    }
    if (isMediaKind(record.kind)) return openMedia(record.sessionId, connection)

    const sessionId = record.sessionId
    await stopRuntime(sessionId, false, false)
    const adapter = createSessionAdapter(record.kind, connection)
    const runtime: ByteRuntime = { kind: 'byte', adapter, status: '正在连接', connected: false }
    runtimes.set(sessionId, runtime)
    const stillCurrent = (): boolean => runtimes.get(sessionId)?.kind === 'byte' && runtimes.get(sessionId) === runtime
    adapter.onEvent((event) => {
      if (!stillCurrent()) return
      batcher.push(sessionId, event)
    })
    adapter.onStatus((status) => {
      const current = runtimes.get(sessionId)
      if (current !== runtime) return
      current.status = status
      if (status.startsWith('已连接')) current.connected = true
      if (status === '已断开' || status.startsWith('连接错误') || status.startsWith('串口错误')) current.connected = false
      publish(sessionId, current)
    })
    publish(sessionId, runtime)

    let result: SessionActionResult
    try {
      result = await adapter.open()
    } catch (error) {
      result = { ok: false, message: error instanceof Error ? error.message : '连接失败' }
    }
    if (!stillCurrent()) {
      try {
        await adapter.close()
      } catch {
        // 旧连接关掉失败时，不能再抛成未处理异常。
      }
      return { ok: false, message: '会话已关闭' }
    }
    if (!result.ok) {
      runtime.status = result.message ?? '连接失败'
      runtime.connected = false
      publish(sessionId, runtime)
      try {
        await adapter.close()
      } catch {
        // 打开失败后的清理不能再抛出未处理异常。
      }
      runtimes.delete(sessionId)
      return result
    }
    runtime.connected = true
    runtime.status = result.port ? `已连接，端口 ${result.port}` : '已连接'
    publish(sessionId, runtime)
    return { ok: true, port: result.port, message: runtime.status }
  })

  ipcMain.handle(IPC.sessionClose, async (_event, sessionId: unknown, clearBuffer: unknown): Promise<SessionActionResult> => {
    if (typeof sessionId !== 'string' || !sessionId) return { ok: false, message: '会话编号无效' }
    await stopRuntime(sessionId, clearBuffer !== false, true)
    return { ok: true, message: '已断开' }
  })

  ipcMain.handle(IPC.sessionSend, async (_event, input: unknown): Promise<SessionActionResult> => {
    if (!input || typeof input !== 'object') return { ok: false, message: '发送参数无效' }
    const record = input as Record<string, unknown>
    if (typeof record.sessionId !== 'string' || !record.sessionId) return { ok: false, message: '会话编号无效' }
    if (typeof record.text !== 'string') return { ok: false, message: '发送内容无效' }
    if (typeof record.encoding !== 'string' || !isEncoding(record.encoding)) return { ok: false, message: '载荷编码无效' }
    if (record.remoteId !== undefined && typeof record.remoteId !== 'string') return { ok: false, message: '远端无效' }
    const runtime = runtimes.get(record.sessionId)
    if (runtime?.kind === 'media') return { ok: false, message: '当前协议不支持发送' }
    if (!runtime?.connected) return { ok: false, message: '尚未连接' }
    let bytes: Uint8Array
    try {
      bytes = encodePayload(record.text, record.encoding)
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : '发送内容无效' }
    }
    if (bytes.byteLength === 0) return { ok: false, message: '发送内容为空' }
    try {
      return await runtime.adapter.send(bytes, typeof record.remoteId === 'string' ? record.remoteId : undefined)
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : '发送失败' }
    }
  })

  ipcMain.handle(IPC.sessionRts, async (_event, sessionId: unknown, rts: unknown): Promise<SessionActionResult> => {
    if (typeof sessionId !== 'string' || typeof rts !== 'boolean') return { ok: false, message: 'RTS 参数无效' }
    const runtime = runtimes.get(sessionId)
    if (runtime?.kind !== 'byte' || !runtime.adapter.setRts) return { ok: false, message: '当前协议不支持 RTS' }
    try {
      const result = await runtime.adapter.setRts(rts)
      if (!result.ok) {
        runtime.status = result.message
        publish(sessionId, runtime)
      }
      return result
    } catch (error) {
      const message = error instanceof Error ? error.message : '无法切换 RTS'
      runtime.status = message
      publish(sessionId, runtime)
      return { ok: false, message }
    }
  })

  return {
    async closeAll() {
      const ids = [...runtimes.keys()]
      await Promise.all(ids.map((id) => stopRuntime(id, true, false)))
      batcher.dispose()
    }
  }
}
