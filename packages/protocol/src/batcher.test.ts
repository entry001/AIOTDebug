import { afterEach, describe, expect, it, vi } from 'vitest'
import { BYTE_BATCH_INTERVAL_MS, ByteBatcher } from './batcher'
import type { SessionBatch } from '@aiotdebug/shared'
import type { ByteEvent } from './types'

const sample = (value: number): ByteEvent => ({
  direction: 'in',
  timestampMs: value,
  bytes: Uint8Array.from([value]),
  remoteId: 'peer'
})

describe('批量推送', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('32ms 内的多条记录合并成一次推送', async () => {
    vi.useFakeTimers()
    const batches: SessionBatch[][] = []
    const batcher = new ByteBatcher(BYTE_BATCH_INTERVAL_MS, (items) => {
      batches.push(items)
    })

    batcher.push('session', sample(1))
    batcher.push('session', sample(2))
    batcher.push('session', sample(3))
    expect(batches).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(BYTE_BATCH_INTERVAL_MS)

    expect(BYTE_BATCH_INTERVAL_MS).toBe(32)
    expect(batches).toHaveLength(1)
    expect(batches[0]).toHaveLength(1)
    expect(batches[0][0].records).toHaveLength(3)
    expect(batches[0][0].totalBytes).toBe(3)
    batcher.dispose()
  })

  it('一批里已经丢掉的旧记录不会再推送，累计字节保留', async () => {
    vi.useFakeTimers()
    const batches: SessionBatch[][] = []
    const batcher = new ByteBatcher(32, (items) => batches.push(items), { maxRecords: 1, maxBytes: 100 })
    batcher.push('session', sample(1))
    batcher.push('session', sample(2))
    await vi.advanceTimersByTimeAsync(32)

    expect(batches).toHaveLength(1)
    expect(batches[0][0].records.map((record) => record.bytes[0])).toEqual([2])
    expect(batches[0][0].droppedRecords).toBe(1)
    expect(batches[0][0].totalBytes).toBe(2)
    expect(batches[0][0].firstSeq).toBe(batches[0][0].records[0].seq)
    batcher.dispose()
  })
})
