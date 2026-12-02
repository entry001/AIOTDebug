import { createServer, type Server } from 'node:net'
import { Aedes } from 'aedes'
import { connect } from 'mqtt'
import { afterEach, describe, expect, it } from 'vitest'
import { createMqttAdapter } from './mqtt'
import { createSerialAdapter } from './serial'
import { createTcpClientAdapter, createTcpServerAdapter } from './tcp'
import type { AdapterResult, ByteEvent, SessionAdapter } from './types'
import { createUdpClientAdapter, createUdpServerAdapter } from './udp'
import { encodePayload } from './view'
import { createWsClientAdapter, createWsServerAdapter } from './websocket'

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}

async function waitFor(events: ByteEvent[], predicate: (event: ByteEvent) => boolean): Promise<ByteEvent> {
  const started = Date.now()
  while (Date.now() - started < 4000) {
    const found = events.find(predicate)
    if (found) return found
    await new Promise((resolve) => setTimeout(resolve, 15))
  }
  throw new Error('等待数据超时')
}

function assertOpen(result: AdapterResult): number {
  expect(result.ok, result.ok ? '' : result.message).toBe(true)
  if (!result.ok) return 0
  return result.port ?? 0
}

async function startBroker(): Promise<{ port: number; close: () => Promise<void> }> {
  const broker = new Aedes()
  await broker.listen()
  const server: Server = createServer((socket) => {
    broker.handle(socket)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  return {
    port,
    close: () =>
      new Promise((done) => {
        broker.close(() => server.close(() => done()))
      })
  }
}

describe('协议回环', () => {
  const opened: SessionAdapter[] = []

  function track<T extends SessionAdapter>(adapter: T): T {
    opened.push(adapter)
    return adapter
  }

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((adapter) => adapter.close()))
  })

  it('TCP echo 可以双向收发，并按连接区分', async () => {
    const server = track(createTcpServerAdapter({ host: '127.0.0.1', port: 0 }))
    const port = assertOpen(await server.open())
    const client = track(createTcpClientAdapter({ host: '127.0.0.1', port }))
    const other = track(createTcpClientAdapter({ host: '127.0.0.1', port }))
    const serverEvents: ByteEvent[] = []
    const clientEvents: ByteEvent[] = []
    server.onEvent((event) => serverEvents.push(event))
    client.onEvent((event) => clientEvents.push(event))
    assertOpen(await client.open())
    assertOpen(await other.open())

    const ping = Uint8Array.from([1, 2, 3, 4])
    const mark = Uint8Array.from([9])
    expect((await client.send(ping)).ok).toBe(true)
    expect((await other.send(mark)).ok).toBe(true)

    const incoming = await waitFor(serverEvents, (event) => event.direction === 'in' && event.bytes[0] === 1)
    const marked = await waitFor(serverEvents, (event) => event.direction === 'in' && event.bytes[0] === 9)
    expect(incoming.remoteId).not.toBe(marked.remoteId)
    expect(incoming.timestampMs).toBeGreaterThan(0)
    expect(sameBytes(incoming.bytes, ping)).toBe(true)

    const pong = Uint8Array.from([5, 6])
    expect((await server.send(pong, incoming.remoteId)).ok).toBe(true)
    const echoed = await waitFor(clientEvents, (event) => event.direction === 'in')
    expect(sameBytes(echoed.bytes, pong)).toBe(true)
    expect(clientEvents.some((event) => event.direction === 'out' && sameBytes(event.bytes, ping))).toBe(true)
    expect(echoed.timestampMs).toBeGreaterThanOrEqual(incoming.timestampMs)
  })

  it('UDP 回环按远端地址区分', async () => {
    const server = track(createUdpServerAdapter({ host: '127.0.0.1', port: 0, role: 'server' }))
    const port = assertOpen(await server.open())
    const client = track(createUdpClientAdapter({ host: '127.0.0.1', port, localPort: 0, role: 'client' }))
    const other = track(createUdpClientAdapter({ host: '127.0.0.1', port, localPort: 0, role: 'client' }))
    const serverEvents: ByteEvent[] = []
    const clientEvents: ByteEvent[] = []
    server.onEvent((event) => serverEvents.push(event))
    client.onEvent((event) => clientEvents.push(event))
    assertOpen(await client.open())
    assertOpen(await other.open())

    expect((await client.send(Uint8Array.from([1, 2, 3]))).ok).toBe(true)
    expect((await other.send(Uint8Array.from([4]))).ok).toBe(true)
    const incoming = await waitFor(serverEvents, (event) => event.direction === 'in' && event.bytes[0] === 1)
    const marked = await waitFor(serverEvents, (event) => event.direction === 'in' && event.bytes[0] === 4)
    expect(incoming.remoteId).not.toBe(marked.remoteId)
    expect(sameBytes(incoming.bytes, Uint8Array.from([1, 2, 3]))).toBe(true)

    expect((await server.send(Uint8Array.from([9]), incoming.remoteId)).ok).toBe(true)
    const echoed = await waitFor(clientEvents, (event) => event.direction === 'in')
    expect([...echoed.bytes]).toEqual([9])
  })

  it('WebSocket 回环可以双向收发', async () => {
    const server = track(createWsServerAdapter({ host: '127.0.0.1', port: 0 }))
    const port = assertOpen(await server.open())
    const client = track(createWsClientAdapter({ url: `ws://127.0.0.1:${port}` }))
    const serverEvents: ByteEvent[] = []
    const clientEvents: ByteEvent[] = []
    server.onEvent((event) => serverEvents.push(event))
    client.onEvent((event) => clientEvents.push(event))
    assertOpen(await client.open())

    const ping = encodePayload('ping', 'utf8')
    expect((await client.send(ping)).ok).toBe(true)
    const incoming = await waitFor(serverEvents, (event) => event.direction === 'in')
    expect(sameBytes(incoming.bytes, ping)).toBe(true)
    expect(incoming.remoteId.length).toBeGreaterThan(0)

    const pong = encodePayload('pong', 'utf8')
    expect((await server.send(pong, incoming.remoteId)).ok).toBe(true)
    const echoed = await waitFor(clientEvents, (event) => event.direction === 'in')
    expect(new TextDecoder().decode(echoed.bytes)).toBe('pong')
    expect(clientEvents.some((event) => event.direction === 'out')).toBe(true)
  })

  it('内嵌 MQTT 可以订阅并发布 Hex', async () => {
    const broker = await startBroker()
    try {
      const adapter = track(
        createMqttAdapter({
          url: `mqtt://127.0.0.1:${broker.port}`,
          topic: 'aiot/bytes',
          clientId: 'bench',
          encoding: 'hex'
        })
      )
      const events: ByteEvent[] = []
      adapter.onEvent((event) => events.push(event))
      assertOpen(await adapter.open())

      const peer = connect(`mqtt://127.0.0.1:${broker.port}`, { reconnectPeriod: 0, clientId: 'peer' })
      try {
        await new Promise<void>((resolve, reject) => {
          peer.once('connect', () => resolve())
          peer.once('error', reject)
        })
        await new Promise<void>((resolve, reject) => {
          peer.subscribe('aiot/bytes', (error) => (error ? reject(error) : resolve()))
        })

        const payload = encodePayload('0A 0B 0C', 'hex')
        const received = new Promise<Uint8Array>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('等待 MQTT 发布超时')), 4000)
          peer.once('message', (_topic, message) => {
            clearTimeout(timer)
            resolve(message)
          })
        })
        expect((await adapter.send(payload)).ok).toBe(true)
        expect([...await received]).toEqual([0x0a, 0x0b, 0x0c])
        expect(events.some((event) => event.direction === 'out' && sameBytes(event.bytes, payload))).toBe(true)

        const incoming = waitFor(events, (event) => event.direction === 'in' && event.bytes[0] === 0x11)
        peer.publish('aiot/bytes', Buffer.from([0x11, 0x22]))
        const event = await incoming
        expect([...event.bytes]).toEqual([0x11, 0x22])
        expect(event.remoteId).toBe('aiot/bytes')
      } finally {
        await new Promise<void>((resolve) => peer.end(true, {}, () => resolve()))
      }
    } finally {
      await broker.close()
    }
  })

  it('连接过程中关闭会停掉未完成的连接，并且不抛出未处理异常', async () => {
    const unhandled: unknown[] = []
    const onRejection = (error: unknown): void => {
      unhandled.push(error)
    }
    const onException = (error: unknown): void => {
      unhandled.push(error)
    }
    process.on('unhandledRejection', onRejection)
    process.on('uncaughtException', onException)
    try {
      const tcp = track(createTcpClientAdapter({ host: '127.0.0.1', port: 1 }))
      const tcpServer = track(createTcpServerAdapter({ host: '127.0.0.1', port: 0 }))
      const udp = track(createUdpClientAdapter({ host: '127.0.0.1', port: 9, localPort: 0, role: 'client' }))
      const ws = track(createWsClientAdapter({ url: 'ws://127.0.0.1:1' }))
      const serial = track(createSerialAdapter({ path: 'COM255', baudRate: 115200, rts: true }))
      const opening = Promise.all([tcp.open(), tcpServer.open(), udp.open(), ws.open(), serial.open()])
      const closed = await Promise.all([tcp.close(), tcpServer.close(), udp.close(), ws.close(), serial.close()])
      const opened = await opening
      await new Promise((resolve) => setTimeout(resolve, 80))
      expect(closed.every((result) => result.ok)).toBe(true)
      expect(opened.map((result) => result.ok)).toEqual([false, false, false, false, false])
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onRejection)
      process.off('uncaughtException', onException)
    }
  })

  it('串口打开失败时返回错误，不抛出未处理异常', async () => {
    const unhandled: unknown[] = []
    const onRejection = (error: unknown): void => {
      unhandled.push(error)
    }
    const onException = (error: unknown): void => {
      unhandled.push(error)
    }
    process.on('unhandledRejection', onRejection)
    process.on('uncaughtException', onException)
    try {
      const adapter = track(createSerialAdapter({ path: 'COM255', baudRate: 9600, rts: true }))
      const result = await adapter.open()
      const toggled = await adapter.setRts?.(false)
      await new Promise((resolve) => setTimeout(resolve, 80))
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.message.length).toBeGreaterThan(0)
      expect(toggled?.ok).toBe(false)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onRejection)
      process.off('uncaughtException', onException)
    }
  })
})
