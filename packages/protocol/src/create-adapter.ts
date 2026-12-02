import type { SessionConnection } from '@aiotdebug/shared'
import { createMqttAdapter } from './mqtt'
import { createSerialAdapter } from './serial'
import { createEmitter } from './support'
import { createTcpClientAdapter, createTcpServerAdapter } from './tcp'
import type { AdapterResult, ByteEvent, SessionAdapter } from './types'
import { createUdpClientAdapter, createUdpServerAdapter } from './udp'
import { createWsClientAdapter, createWsServerAdapter } from './websocket'

function createClosedAdapter(message: string): SessionAdapter {
  const events = createEmitter<ByteEvent>()
  const statuses = createEmitter<string>()
  const rejected = async (): Promise<AdapterResult> => ({ ok: false, message })
  return {
    open: rejected,
    close: async () => ({ ok: true }),
    send: rejected,
    onEvent: events.subscribe,
    onStatus: statuses.subscribe
  }
}

export function createSessionAdapter(kind: string, connection: SessionConnection): SessionAdapter {
  switch (kind) {
    case 'serial':
      return createSerialAdapter(connection)
    case 'tcp-client':
      return createTcpClientAdapter(connection)
    case 'tcp-server':
      return createTcpServerAdapter(connection)
    case 'udp':
      return connection.role === 'server' ? createUdpServerAdapter(connection) : createUdpClientAdapter(connection)
    case 'ws-client':
      return createWsClientAdapter(connection)
    case 'ws-server':
      return createWsServerAdapter(connection)
    case 'mqtt':
      return createMqttAdapter(connection)
    default:
      return createClosedAdapter('当前协议尚未接入')
  }
}
