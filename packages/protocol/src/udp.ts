import { createSocket, type Socket } from 'node:dgram'
import type { SessionConnection } from '@aiotdebug/shared'
import { createEmitter, emitByte, endpointPort, fail, formatRemote, parseRemote, settleCallback, toBuffer } from './support'
import type { ByteEvent, SessionAdapter } from './types'

const TIMEOUT_MS = 5000

function bindAddress(host: string): string {
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1') return '127.0.0.1'
  return '0.0.0.0'
}

function sendTo(socket: Socket, bytes: Uint8Array, port: number, address: string): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.send(toBuffer(bytes), port, address, (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

export function createUdpClientAdapter(connection: SessionConnection): SessionAdapter {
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
      if (!host) return { ok: false, message: '请填写远端地址' }
      if (port === undefined) return { ok: false, message: '请填写远端端口' }
      closing = false
      const next = createSocket('udp4')
      socket = next
      next.on('error', (error) => {
        if (connected && !closing) statuses.emit(`连接错误：${error.message}`)
      })
      next.on('message', (message, info) => {
        if (closing) return
        emitByte(events, 'in', message, formatRemote(info.address, info.port))
      })
      next.on('close', () => {
        if (socket === next) socket = null
        if (connected && !closing) {
          connected = false
          statuses.emit('已断开')
        }
      })
      try {
        await settleCallback(TIMEOUT_MS, '绑定超时', (done) => {
          next.once('error', (error) => done(error))
          next.once('close', () => done(new Error('已断开')))
          next.bind(connection.localPort ?? 0, bindAddress(host), () => done())
        })
      } catch (error) {
        if (socket === next) socket = null
        try {
          next.close()
        } catch {
          // 绑定失败时套接字可能已经关掉。
        }
        return fail(error, closing ? '已断开' : '绑定失败')
      }
      if (closing || socket !== next) {
        try {
          next.close()
        } catch {
          // 关闭时套接字可能还没绑定。
        }
        if (socket === next) socket = null
        return { ok: false, message: '已断开' }
      }
      connected = true
      return { ok: true, port: endpointPort(next.address(), connection.localPort ?? 0) }
    },
    async close() {
      closing = true
      connected = false
      const current = socket
      socket = null
      if (!current) return { ok: true }
      await new Promise<void>((resolve) => {
        try {
          current.once('close', () => resolve())
          current.close()
        } catch {
          resolve()
        }
      })
      return { ok: true }
    },
    async send(bytes, remoteId) {
      const current = socket
      if (!current || !connected) return { ok: false, message: '尚未连接' }
      const target = remoteId ? parseRemote(remoteId) : null
      const host = target?.address ?? connection.host?.trim() ?? ''
      const port = target?.port ?? connection.port
      if (!host || port === undefined) return { ok: false, message: '请填写远端地址' }
      try {
        await sendTo(current, bytes, port, host)
      } catch (error) {
        return fail(error, '发送失败')
      }
      emitByte(events, 'out', bytes, formatRemote(host, port))
      return { ok: true }
    }
  }
}

export function createUdpServerAdapter(connection: SessionConnection): SessionAdapter {
  const events = createEmitter<ByteEvent>()
  const statuses = createEmitter<string>()
  const peers = new Set<string>()
  let socket: Socket | null = null
  let closing = false
  let connected = false

  return {
    onEvent: events.subscribe,
    onStatus: statuses.subscribe,
    async open() {
      if (socket) return { ok: false, message: '已经连接' }
      const host = connection.host?.trim() || '127.0.0.1'
      if (connection.port === undefined) return { ok: false, message: '请填写监听端口' }
      closing = false
      const next = createSocket('udp4')
      socket = next
      next.on('error', (error) => {
        if (connected && !closing) statuses.emit(`连接错误：${error.message}`)
      })
      next.on('message', (message, info) => {
        if (closing) return
        const remoteId = formatRemote(info.address, info.port)
        peers.add(remoteId)
        emitByte(events, 'in', message, remoteId)
      })
      next.on('close', () => {
        if (socket === next) socket = null
        if (connected && !closing) {
          connected = false
          statuses.emit('已断开')
        }
      })
      try {
        await settleCallback(TIMEOUT_MS, '监听超时', (done) => {
          next.once('error', (error) => done(error))
          next.once('close', () => done(new Error('已断开')))
          next.bind(connection.port, host, () => done())
        })
      } catch (error) {
        if (socket === next) socket = null
        try {
          next.close()
        } catch {
          // 监听失败时套接字可能已经关掉。
        }
        return fail(error, closing ? '已断开' : '监听失败')
      }
      if (closing || socket !== next) {
        try {
          next.close()
        } catch {
          // 关闭时套接字可能还没绑定。
        }
        if (socket === next) socket = null
        return { ok: false, message: '已断开' }
      }
      connected = true
      return { ok: true, port: endpointPort(next.address(), connection.port) }
    },
    async close() {
      closing = true
      connected = false
      peers.clear()
      const current = socket
      socket = null
      if (!current) return { ok: true }
      await new Promise<void>((resolve) => {
        try {
          current.once('close', () => resolve())
          current.close()
        } catch {
          resolve()
        }
      })
      return { ok: true }
    },
    async send(bytes, remoteId) {
      const current = socket
      if (!current || !connected) return { ok: false, message: '尚未连接' }
      let targetId = remoteId
      if (!targetId) {
        if (peers.size === 1) targetId = peers.values().next().value
        else if (peers.size === 0) return { ok: false, message: '没有可发送的远端' }
        else return { ok: false, message: '请选择远端' }
      }
      const target = targetId ? parseRemote(targetId) : null
      if (!targetId || !target) return { ok: false, message: '远端地址无效' }
      try {
        await sendTo(current, bytes, target.port, target.address)
      } catch (error) {
        return fail(error, '发送失败')
      }
      emitByte(events, 'out', bytes, targetId)
      return { ok: true }
    }
  }
}
