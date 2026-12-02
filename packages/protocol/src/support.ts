import type { AdapterResult, ByteEvent } from './types'

export function createEmitter<T>() {
  const listeners = new Set<(value: T) => void>()
  return {
    emit(value: T): void {
      for (const listener of [...listeners]) listener(value)
    },
    subscribe(listener: (value: T) => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}

/** 回调式连接只结算一次，避免超时和错误同时触发。 */
export function settleCallback(timeoutMs: number, timeoutMessage: string, start: (done: (error?: unknown) => void) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => done(new Error(timeoutMessage)), timeoutMs)
    function done(error?: unknown): void {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) {
        reject(error instanceof Error ? error : new Error(timeoutMessage))
        return
      }
      resolve()
    }
    try {
      start(done)
    } catch (error) {
      done(error)
    }
  })
}

export function fail(error: unknown, fallback: string): AdapterResult {
  const detail = error instanceof Error && error.message ? error.message : ''
  if (!detail) return { ok: false, message: fallback }
  if (/[\u4e00-\u9fff]/.test(detail)) return { ok: false, message: detail }
  return { ok: false, message: `${fallback}：${detail}` }
}

export function copyBytes(input: Uint8Array): Uint8Array {
  const copy = new Uint8Array(input.byteLength)
  copy.set(input)
  return copy
}

export function toBuffer(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export function emitByte(events: { emit(event: ByteEvent): void }, direction: ByteEvent['direction'], bytes: Uint8Array, remoteId: string): void {
  events.emit({
    direction,
    timestampMs: Date.now(),
    bytes: copyBytes(bytes),
    remoteId
  })
}

export function formatRemote(address: string, port: number): string {
  if (address.includes(':')) return `[${address}]:${port}`
  return `${address}:${port}`
}

export function parseRemote(remoteId: string): { address: string; port: number } | null {
  const match = /^(?:\[(.+)\]|([^:]+)):(\d+)$/.exec(remoteId)
  if (!match) return null
  const address = match[1] ?? match[2]
  const port = Number(match[3])
  if (!address || !Number.isInteger(port) || port < 0 || port > 65535) return null
  return { address, port }
}

export function endpointPort(address: unknown, fallback: number): number {
  if (typeof address === 'object' && address !== null && 'port' in address && typeof address.port === 'number') {
    return address.port
  }
  return fallback
}
