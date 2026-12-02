import type { SessionConnection } from '@aiotdebug/shared'
import { WebSocket, WebSocketServer, type RawData } from 'ws'
import { copyBytes, createEmitter, emitByte, endpointPort, fail, formatRemote, settleCallback, toBuffer } from './support'
import type { ByteEvent, SessionAdapter } from './types'

const TIMEOUT_MS = 5000

function rawToBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return copyBytes(Buffer.concat(data))
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  return data
}

function sendBinary(socket: WebSocket, bytes: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.send(toBuffer(bytes), { binary: true }, (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

export function createWsClientAdapter(connection: SessionConnection): SessionAdapter {
  const events = createEmitter<ByteEvent>()
  const statuses = createEmitter<string>()
  let socket: WebSocket | null = null
  let closing = false
  let connected = false
  const remoteId = connection.url?.trim() || 'websocket'

  return {
    onEvent: events.subscribe,
    onStatus: statuses.subscribe,
    async open() {
      if (socket) return { ok: false, message: '已经连接' }
      const url = connection.url?.trim() ?? ''
      if (!url) return { ok: false, message: '请填写地址' }
      closing = false
      const next = new WebSocket(url)
      socket = next
      next.on('error', (error) => {
        if (connected && !closing) statuses.emit(`连接错误：${error.message}`)
      })
      next.on('message', (data) => {
        if (closing) return
        emitByte(events, 'in', rawToBytes(data), remoteId)
      })
      next.on('close', () => {
        if (socket === next) socket = null
        if (connected && !closing) {
          connected = false
          statuses.emit('已断开')
        }
      })
      try {
        await settleCallback(TIMEOUT_MS, '连接超时', (done) => {
          next.once('open', () => done())
          next.once('error', (error) => done(error))
          next.once('close', () => done(new Error('已断开')))
        })
      } catch (error) {
        if (socket === next) socket = null
        next.terminate()
        return fail(error, closing ? '已断开' : '连接失败')
      }
      if (closing || socket !== next) {
        next.terminate()
        if (socket === next) socket = null
        return { ok: false, message: '已断开' }
      }
      connected = true
      return { ok: true }
    },
    async close() {
      closing = true
      connected = false
      const current = socket
      socket = null
      if (!current) return { ok: true }
      await new Promise<void>((resolve) => {
        if (current.readyState === WebSocket.CLOSED) {
          resolve()
          return
        }
        current.once('close', () => resolve())
        if (current.readyState === WebSocket.CONNECTING) current.terminate()
        else current.close()
      })
      return { ok: true }
    },
    async send(bytes) {
      const current = socket
      if (!current || !connected) return { ok: false, message: '尚未连接' }
      try {
        await sendBinary(current, bytes)
      } catch (error) {
        return fail(error, '发送失败')
      }
      emitByte(events, 'out', bytes, remoteId)
      return { ok: true }
    }
  }
}

export function createWsServerAdapter(connection: SessionConnection): SessionAdapter {
  const events = createEmitter<ByteEvent>()
  const statuses = createEmitter<string>()
  const clients = new Map<string, WebSocket>()
  let server: WebSocketServer | null = null
  let closing = false
  let connected = false

  return {
    onEvent: events.subscribe,
    onStatus: statuses.subscribe,
    async open() {
      if (server) return { ok: false, message: '已经连接' }
      const host = connection.host?.trim() || '127.0.0.1'
      if (connection.port === undefined) return { ok: false, message: '请填写端口' }
      closing = false
      const next = new WebSocketServer({ host, port: connection.port })
      server = next
      next.on('error', (error) => {
        if (connected && !closing) statuses.emit(`连接错误：${error.message}`)
      })
      next.on('connection', (socket, request) => {
        if (closing) {
          socket.terminate()
          return
        }
        const remoteId = formatRemote(request.socket.remoteAddress ?? 'unknown', request.socket.remotePort ?? 0)
        clients.set(remoteId, socket)
        socket.on('message', (data) => {
          if (closing) return
          emitByte(events, 'in', rawToBytes(data), remoteId)
        })
        socket.on('error', () => {
          clients.delete(remoteId)
        })
        socket.on('close', () => {
          clients.delete(remoteId)
        })
      })
      try {
        await settleCallback(TIMEOUT_MS, '监听超时', (done) => {
          next.once('listening', () => done())
          next.once('error', (error) => done(error))
          next.once('close', () => done(new Error('已断开')))
        })
      } catch (error) {
        if (server === next) server = null
        next.close()
        return fail(error, closing ? '已断开' : '监听失败')
      }
      if (closing || server !== next) {
        next.close()
        if (server === next) server = null
        return { ok: false, message: '已断开' }
      }
      connected = true
      return { ok: true, port: endpointPort(next.address(), connection.port) }
    },
    async close() {
      closing = true
      connected = false
      for (const client of clients.values()) client.terminate()
      clients.clear()
      const current = server
      server = null
      if (!current) return { ok: true }
      await new Promise<void>((resolve) => {
        current.close(() => resolve())
      })
      return { ok: true }
    },
    async send(bytes, remoteId) {
      if (!connected) return { ok: false, message: '尚未连接' }
      let targetId = remoteId
      if (!targetId) {
        if (clients.size === 1) targetId = clients.keys().next().value
        else if (clients.size === 0) return { ok: false, message: '没有可发送的连接' }
        else return { ok: false, message: '请选择远端' }
      }
      const client = targetId ? clients.get(targetId) : undefined
      if (!targetId || !client) return { ok: false, message: '远端已断开' }
      try {
        await sendBinary(client, bytes)
      } catch (error) {
        return fail(error, '发送失败')
      }
      emitByte(events, 'out', bytes, targetId)
      return { ok: true }
    }
  }
}
