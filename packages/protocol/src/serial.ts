import type { SessionConnection } from '@aiotdebug/shared'
import { createEmitter, emitByte, fail, settleCallback, toBuffer } from './support'
import type { AdapterResult, ByteEvent, SessionAdapter } from './types'

const TIMEOUT_MS = 5000

interface OpenablePort {
  isOpen: boolean
  open(callback: (error: Error | null) => void): void
  on(event: 'data', listener: (chunk: Buffer) => void): void
  on(event: 'error', listener: (error: Error) => void): void
  on(event: 'close', listener: () => void): void
  on(event: 'open', listener: () => void): void
  write(data: Buffer, callback?: (error: Error | null | undefined) => void): void
  set(options: { rts?: boolean }, callback?: (error: Error | null) => void): void
  close(callback?: (error?: Error | null) => void): void
}

async function openPort(path: string, baudRate: number): Promise<OpenablePort> {
  const imported = (await import('serialport')) as {
    SerialPort: new (options: { path: string; baudRate: number; autoOpen: boolean }) => OpenablePort
  }
  return new imported.SerialPort({ path, baudRate, autoOpen: false })
}

function applyRts(port: OpenablePort, rts: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    port.set({ rts }, (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

function release(port: OpenablePort): void {
  const shut = (): void => {
    port.on('error', () => undefined)
    if (port.isOpen) port.close(() => undefined)
  }
  port.on('error', () => undefined)
  if (port.isOpen) {
    shut()
    return
  }
  // 打开回调还没回来时，等它真正打开后再关掉，避免句柄泄漏。
  port.on('open', shut)
}

export function createSerialAdapter(connection: SessionConnection): SessionAdapter {
  const events = createEmitter<ByteEvent>()
  const statuses = createEmitter<string>()
  let port: OpenablePort | null = null
  let closing = false
  let connected = false

  return {
    onEvent: events.subscribe,
    onStatus: statuses.subscribe,
    async open(): Promise<AdapterResult> {
      if (port) return { ok: false, message: '已经连接' }
      const path = connection.path?.trim() ?? ''
      const baudRate = connection.baudRate
      if (!path) return { ok: false, message: '请填写串口' }
      if (baudRate === undefined) return { ok: false, message: '请填写波特率' }
      closing = false
      let current: OpenablePort | null = null
      try {
        current = await openPort(path, baudRate)
        port = current
        current.on('error', (error) => {
          if (!connected || closing) return
          statuses.emit(`串口错误：${error.message}`)
        })
        current.on('data', (chunk) => {
          if (closing) return
          emitByte(events, 'in', chunk, path)
        })
        current.on('close', () => {
          if (port === current) port = null
          if (connected && !closing) {
            connected = false
            statuses.emit('已断开')
          }
        })
        if (closing || port !== current) {
          release(current)
          if (port === current) port = null
          return { ok: false, message: '已断开' }
        }
        await settleCallback(TIMEOUT_MS, '打开串口超时', (done) => {
          current?.open((error) => done(error ?? undefined))
        })
        if (closing || port !== current) {
          release(current)
          if (port === current) port = null
          return { ok: false, message: '已断开' }
        }
        await applyRts(current, connection.rts === true)
        if (closing || port !== current) {
          release(current)
          if (port === current) port = null
          return { ok: false, message: '已断开' }
        }
        connected = true
        return { ok: true }
      } catch (error) {
        if (current) release(current)
        if (port === current) port = null
        return fail(error, closing ? '已断开' : '无法打开串口')
      }
    },
    async close() {
      closing = true
      connected = false
      const current = port
      port = null
      if (!current) return { ok: true }
      current.on('error', () => undefined)
      if (!current.isOpen) {
        release(current)
        return { ok: true }
      }
      await new Promise<void>((resolve) => {
        current.close(() => resolve())
      })
      return { ok: true }
    },
    async send(bytes) {
      const current = port
      if (!current || !connected) return { ok: false, message: '尚未连接' }
      try {
        await new Promise<void>((resolve, reject) => {
          current.write(toBuffer(bytes), (error) => {
            if (error) reject(error)
            else resolve()
          })
        })
      } catch (error) {
        return fail(error, '发送失败')
      }
      emitByte(events, 'out', bytes, connection.path?.trim() || '串口')
      return { ok: true }
    },
    async setRts(rts: boolean): Promise<AdapterResult> {
      const current = port
      if (!current || !current.isOpen) return { ok: false, message: '串口未打开' }
      try {
        await applyRts(current, rts)
      } catch (error) {
        return fail(error, '无法切换 RTS')
      }
      statuses.emit(rts ? 'RTS 方向：发送' : 'RTS 方向：接收')
      return { ok: true }
    }
  }
}
