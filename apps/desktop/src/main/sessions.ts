import { BrowserWindow, ipcMain } from 'electron'
import { BYTE_BATCH_INTERVAL_MS, ByteBatcher, createSessionAdapter, encodePayload, type SessionAdapter } from '@aiotdebug/protocol'
import {
  IPC,
  SESSION_KINDS,
  isByteKind,
  readSessionConnection,
  type ByteEncoding,
  type SessionActionResult,
  type SessionConnection,
  type SessionKind,
  type SessionRuntimeState
} from '@aiotdebug/shared'

interface Runtime {
  adapter: SessionAdapter
  status: string
  connected: boolean
}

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
  const batcher = new ByteBatcher(BYTE_BATCH_INTERVAL_MS, (batches) => {
    sendToWindows(IPC.sessionBatch, batches)
  })

  function publish(sessionId: string, runtime: Runtime | undefined): void {
    const state: SessionRuntimeState = {
      sessionId,
      status: runtime?.status ?? '未连接',
      totalBytes: batcher.totalBytes(sessionId),
      connected: runtime?.connected ?? false
    }
    sendToWindows(IPC.sessionState, state)
  }

  async function stopAdapter(sessionId: string, clearBuffer: boolean, notify: boolean): Promise<void> {
    const runtime = runtimes.get(sessionId)
    runtimes.delete(sessionId)
    if (runtime) {
      try {
        await runtime.adapter.close()
      } catch {
        // 断开失败也不能留下未处理异常。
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

  ipcMain.handle(IPC.sessionOpen, async (_event, input: unknown): Promise<SessionActionResult> => {
    if (!input || typeof input !== 'object') return { ok: false, message: '连接参数无效' }
    const record = input as Record<string, unknown>
    if (typeof record.sessionId !== 'string' || !record.sessionId) return { ok: false, message: '会话编号无效' }
    if (typeof record.kind !== 'string' || !isSessionKind(record.kind)) return { ok: false, message: '协议不受支持' }
    if (!isByteKind(record.kind)) return { ok: false, message: '当前协议尚未接入' }
    let connection: SessionConnection
    try {
      connection = readSessionConnection(record.connection)
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : '连接参数无效' }
    }

    const sessionId = record.sessionId
    await stopAdapter(sessionId, false, false)
    const adapter = createSessionAdapter(record.kind, connection)
    const runtime: Runtime = { adapter, status: '正在连接', connected: false }
    runtimes.set(sessionId, runtime)
    const stillCurrent = (): boolean => runtimes.get(sessionId)?.adapter === adapter
    adapter.onEvent((event) => {
      if (!stillCurrent()) return
      batcher.push(sessionId, event)
    })
    adapter.onStatus((status) => {
      const current = runtimes.get(sessionId)
      if (current?.adapter !== adapter) return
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
    const current = runtimes.get(sessionId)
    if (!current) return { ok: false, message: '会话已关闭' }
    if (!result.ok) {
      current.status = result.message ?? '连接失败'
      current.connected = false
      publish(sessionId, current)
      try {
        await adapter.close()
      } catch {
        // 打开失败后的清理不能再抛出未处理异常。
      }
      runtimes.delete(sessionId)
      return result
    }
    current.connected = true
    current.status = result.port ? `已连接，端口 ${result.port}` : '已连接'
    publish(sessionId, current)
    return { ok: true, port: result.port, message: current.status }
  })

  ipcMain.handle(IPC.sessionClose, async (_event, sessionId: unknown, clearBuffer: unknown): Promise<SessionActionResult> => {
    if (typeof sessionId !== 'string' || !sessionId) return { ok: false, message: '会话编号无效' }
    await stopAdapter(sessionId, clearBuffer !== false, true)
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
    if (!runtime?.adapter.setRts) return { ok: false, message: '当前协议不支持 RTS' }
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
      await Promise.all(ids.map((id) => stopAdapter(id, true, false)))
      batcher.dispose()
    }
  }
}
