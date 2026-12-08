import { randomUUID } from 'node:crypto'
import { createSocket, type Socket } from 'node:dgram'
import type { OnvifDevice, OnvifDiscoveryResult } from '@aiotdebug/shared'
import { parseProbeMatches } from './soap'

const DISCOVERY_ADDRESS = '239.255.255.250'
const DISCOVERY_PORT = 3702

const QUIET_CODES = new Set(['ENETUNREACH', 'ENETDOWN', 'EADDRNOTAVAIL', 'EHOSTUNREACH', 'EHOSTDOWN', 'ENODEV'])

export interface OnvifDiscoveryTransport {
  transmit(probe: Buffer, timeoutMs: number): Promise<Buffer[]>
}

export function buildDiscoveryProbe(): Buffer {
  const id = randomUUID()
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
  <e:Header>
    <w:MessageID>uuid:${id}</w:MessageID>
    <w:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>
    <w:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action>
  </e:Header>
  <e:Body>
    <d:Probe>
      <d:Types>dn:NetworkVideoTransmitter</d:Types>
    </d:Probe>
  </e:Body>
</e:Envelope>`
  return Buffer.from(xml, 'utf8')
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error && 'code' in error && typeof error.code === 'string') return error.code
  return ''
}

function isQuietNetwork(error: unknown): boolean {
  if (QUIET_CODES.has(errorCode(error))) return true
  const message = error instanceof Error ? error.message : ''
  return /ENETUNREACH|ENETDOWN|EADDRNOTAVAIL|EHOSTUNREACH|network is unreachable|no route to host/i.test(message)
}

function dedupe(devices: OnvifDevice[]): OnvifDevice[] {
  const seen = new Set<string>()
  const result: OnvifDevice[] = []
  for (const device of devices) {
    if (seen.has(device.xaddr)) continue
    seen.add(device.xaddr)
    result.push(device)
  }
  return result
}

/** 本机网段组播探测。没有应答时返回空列表，不把套接字错误抛出调用方。 */
export function createUdpDiscoveryTransport(): OnvifDiscoveryTransport {
  return {
    transmit(probe, timeoutMs) {
      return new Promise((resolve, reject) => {
        const socket: Socket = createSocket({ type: 'udp4', reuseAddr: true })
        const packets: Buffer[] = []
        let settled = false
        const finish = (error?: Error): void => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          socket.removeAllListeners()
          try {
            socket.close()
          } catch {
            // 套接字已经关掉时忽略。
          }
          if (error && packets.length === 0) reject(error)
          else resolve(packets)
        }
        const timer = setTimeout(() => finish(), timeoutMs)
        socket.on('message', (message) => {
          packets.push(Buffer.from(message))
        })
        socket.on('error', (error) => finish(error))
        try {
          socket.bind(0, () => {
            try {
              socket.setMulticastTTL(2)
              socket.send(probe, DISCOVERY_PORT, DISCOVERY_ADDRESS, (error) => {
                if (error) finish(error ?? undefined)
              })
            } catch (error) {
              finish(error instanceof Error ? error : new Error('设备发现失败'))
            }
          })
        } catch (error) {
          finish(error instanceof Error ? error : new Error('设备发现失败'))
        }
      })
    }
  }
}

export async function discoverOnvifDevices(options?: {
  timeoutMs?: number
  transport?: OnvifDiscoveryTransport
}): Promise<OnvifDiscoveryResult> {
  const timeoutMs = options?.timeoutMs ?? 2000
  const transport = options?.transport ?? createUdpDiscoveryTransport()
  try {
    const packets = await transport.transmit(buildDiscoveryProbe(), timeoutMs)
    const devices: OnvifDevice[] = []
    for (const packet of packets) {
      try {
        devices.push(...parseProbeMatches(packet.toString('utf8')))
      } catch {
        // 单条应答无法解析时跳过，空网段仍然得到空列表。
      }
    }
    return { ok: true, devices: dedupe(devices) }
  } catch (error) {
    if (isQuietNetwork(error)) return { ok: true, devices: [] }
    const detail = error instanceof Error && error.message ? error.message : '请检查本机网络'
    return { ok: false, devices: [], message: `设备发现失败：${detail}` }
  }
}
