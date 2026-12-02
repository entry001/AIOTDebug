import type { SessionConnection } from '@aiotdebug/shared'
import { connect, type MqttClient } from 'mqtt'
import { createEmitter, emitByte, fail, settleCallback, toBuffer } from './support'
import type { ByteEvent, SessionAdapter } from './types'

const TIMEOUT_MS = 5000

export function createMqttAdapter(connection: SessionConnection): SessionAdapter {
  const events = createEmitter<ByteEvent>()
  const statuses = createEmitter<string>()
  let client: MqttClient | null = null
  let topic = ''
  let closing = false
  let connected = false

  function subscribe(current: MqttClient, nextTopic: string): Promise<void> {
    return new Promise((resolve, reject) => {
      current.subscribe(nextTopic, (error) => {
        if (error) reject(error)
        else resolve()
      })
    })
  }

  return {
    onEvent: events.subscribe,
    onStatus: statuses.subscribe,
    async open() {
      if (client) return { ok: false, message: '已经连接' }
      const url = connection.url?.trim() ?? ''
      topic = connection.topic?.trim() ?? ''
      if (!url) return { ok: false, message: '请填写 Broker 地址' }
      if (!topic) return { ok: false, message: '请填写主题' }
      closing = false
      const clientId = connection.clientId?.trim()
      const next = connect(url, {
        // 这一阶段不自动重连，断线后要用户再次点击连接。
        reconnectPeriod: 0,
        connectTimeout: TIMEOUT_MS,
        ...(clientId ? { clientId } : {})
      })
      client = next
      next.on('error', (error) => {
        if (connected && !closing) statuses.emit(`连接错误：${error.message}`)
      })
      next.on('message', (receivedTopic, payload) => {
        if (closing) return
        emitByte(events, 'in', payload, receivedTopic)
      })
      next.on('close', () => {
        if (client === next) client = null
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
        if (closing || client !== next) {
          next.end(true)
          if (client === next) client = null
          return { ok: false, message: '已断开' }
        }
        await subscribe(next, topic)
      } catch (error) {
        closing = true
        if (client === next) client = null
        next.end(true)
        return fail(error, '连接失败')
      }
      if (closing || client !== next) {
        next.end(true)
        if (client === next) client = null
        return { ok: false, message: '已断开' }
      }
      connected = true
      return { ok: true }
    },
    async close() {
      closing = true
      connected = false
      const current = client
      client = null
      if (!current) return { ok: true }
      await new Promise<void>((resolve) => {
        current.end(true, {}, () => resolve())
      })
      return { ok: true }
    },
    async send(bytes, remoteId) {
      const current = client
      if (!current || !connected) return { ok: false, message: '尚未连接' }
      const nextTopic = remoteId?.trim() || topic
      if (!nextTopic) return { ok: false, message: '请填写主题' }
      try {
        if (nextTopic !== topic) {
          await subscribe(current, nextTopic)
          topic = nextTopic
        }
        await new Promise<void>((resolve, reject) => {
          current.publish(nextTopic, toBuffer(bytes), (error) => {
            if (error) reject(error)
            else resolve()
          })
        })
      } catch (error) {
        return fail(error, '发布失败')
      }
      emitByte(events, 'out', bytes, nextTopic)
      return { ok: true }
    }
  }
}
