import { connect, createServer, type Server, type Socket } from 'node:net'
import type { SessionConnection } from '@aiotdebug/shared'
import { createEmitter, emitByte, endpointPort, fail, formatRemote, settleCallback } from './support'
import type { ByteEvent, SessionAdapter } from './types'

const TIMEOUT_MS = 5000

function remoteOf(socket: Socket): string {
  return formatRemote(socket.remoteAddress ?? 'unknown', socket.remotePort ?? 0)
}

function writeBytes(socket: Socket, bytes: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.write(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

export function createTcpClientAdapter(connection: SessionConnection): SessionAdapter {
  const events = createEmitter<ByteEvent>()
  const statuses = createEmitter<string>()
  let socket: Socket | null = null
  let closing = false
  let connected = false

  return {
    onEvent: events.subscribe,
    onStatus: statuses.subscribe,
    async open() {
      if (socket) return { ok: false, message: '已经连接' }
      const host = connection.host?.trim() ?? ''
      const port = connection.port
      if (!host) return { ok: false, message: '请填写地址' }
      if (port === undefined) return { ok: false, message: '请填写端口' }
      closing = false
      const next = connect({ host, port })
      socket = next
      next.on('error', (error) => {
        if (connected && !closing) statuses.emit(`连接错误：${error.message}`)
      })
      next.on('data', (chunk: Buffer) => {
        if (closing) return
        emitByte(events, 'in', chunk, remoteOf(next))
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
          next.once('connect', () => done())
          next.once('error', (error) => done(error))
          next.once('close', () => done(new Error('已断开')))
        })
      } catch (error) {
        if (socket === next) socket = null
        next.destroy()
        return fail(error, closing ? '已断开' : '连接失败')
      }
      if (closing || socket !== next) {
        next.destroy()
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
        if (current.destroyed) {
          resolve()
          return
        }
        current.once('close', () => resolve())
        current.destroy(new Error('已断开'))
      })
      return { ok: true }
    },
    async send(bytes) {
      const current = socket
      if (!current || !connected) return { ok: false, message: '尚未连接' }
      try {
        await writeBytes(current, bytes)
      } catch (error) {
        return fail(error, '发送失败')
      }
      emitByte(events, 'out', bytes, remoteOf(current))
      return { ok: true }
    }
  }
}

export function createTcpServerAdapter(connection: SessionConnection): SessionAdapter {
  const events = createEmitter<ByteEvent>()
  const statuses = createEmitter<string>()
  const clients = new Map<string, Socket>()
  let server: Server | null = null
  let closing = false
  let connected = false

  function track(socket: Socket): void {
    if (closing) {
      socket.destroy()
      return
    }
    const remoteId = remoteOf(socket)
    clients.set(remoteId, socket)
    socket.on('data', (chunk: Buffer) => {
      if (closing) return
      emitByte(events, 'in', chunk, remoteId)
    })
    socket.on('error', () => {
      clients.delete(remoteId)
    })
    socket.on('close', () => {
      clients.delete(remoteId)
    })
  }

  return {
    onEvent: events.subscribe,
    onStatus: statuses.subscribe,
    async open() {
      if (server) return { ok: false, message: '已经连接' }
      const host = connection.host?.trim() || '127.0.0.1'
      if (connection.port === undefined) return { ok: false, message: '请填写端口' }
      closing = false
      const next = createServer((socket) => track(socket))
      server = next
      next.on('error', (error) => {
        if (connected && !closing) statuses.emit(`连接错误：${error.message}`)
      })
      try {
        await settleCallback(TIMEOUT_MS, '监听超时', (done) => {
          next.once('error', (error) => done(error))
          next.once('close', () => done(new Error('已断开')))
          next.listen(connection.port, host, () => done())
        })
      } catch (error) {
        if (server === next) server = null
        try {
          next.close()
        } catch {
          // 还没监听成功时关闭会抛错。
        }
        return fail(error, closing ? '已断开' : '监听失败')
      }
      if (closing || server !== next) {
        try {
          next.close()
        } catch {
          // 关闭过程中服务可能已经停了。
        }
        if (server === next) server = null
        return { ok: false, message: '已断开' }
      }
      connected = true
      return { ok: true, port: endpointPort(next.address(), connection.port) }
    },
    async close() {
      closing = true
      connected = false
      for (const client of clients.values()) client.destroy()
      clients.clear()
      const current = server
      server = null
      if (!current) return { ok: true }
      await new Promise<void>((resolve) => {
        try {
          current.close(() => resolve())
        } catch {
          resolve()
        }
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
        await writeBytes(client, bytes)
      } catch (error) {
        return fail(error, '发送失败')
      }
      emitByte(events, 'out', bytes, targetId)
      return { ok: true }
    }
  }
}
