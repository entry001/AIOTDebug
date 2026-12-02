import { describe, expect, it } from 'vitest'
import { ByteRingBuffer, RING_MAX_BYTES, RING_MAX_RECORDS } from './ring-buffer'
import type { ByteEvent } from './types'

function event(size: number, seed = 1): ByteEvent {
  return {
    direction: 'in',
    timestampMs: seed,
    bytes: new Uint8Array(size).fill(seed),
    remoteId: 'peer'
  }
}

describe('环形缓冲', () => {
  it('默认上限是 20 万条或 64MB', () => {
    expect(RING_MAX_RECORDS).toBe(200_000)
    expect(RING_MAX_BYTES).toBe(64 * 1024 * 1024)
  })

  it('条数先满时丢掉最旧记录，累计字节仍然保留', () => {
    const buffer = new ByteRingBuffer(2, 1024)
    buffer.push(event(4, 1))
    buffer.push(event(4, 2))
    buffer.push(event(4, 3))

    expect(buffer.size).toBe(2)
    expect(buffer.droppedRecords).toBe(1)
    expect(buffer.payloadBytes).toBe(8)
    expect(buffer.totalBytes).toBe(12)
    expect(buffer.firstSeq).toBe(2)
  })

  it('字节先满时丢掉最旧记录，累计字节仍然保留', () => {
    const buffer = new ByteRingBuffer(10, 8)
    buffer.push(event(6, 1))
    buffer.push(event(6, 2))

    expect(buffer.size).toBe(1)
    expect(buffer.droppedRecords).toBe(1)
    expect(buffer.payloadBytes).toBe(6)
    expect(buffer.totalBytes).toBe(12)
    expect([...buffer.push(event(1, 3)).bytes]).toEqual([3])
    expect(buffer.totalBytes).toBe(13)
  })
})
