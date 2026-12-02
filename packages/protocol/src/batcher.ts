import type { SessionBatch } from '@aiotdebug/shared'
import { ByteRingBuffer } from './ring-buffer'
import type { ByteEvent } from './types'

export const BYTE_BATCH_INTERVAL_MS = 32

export interface RingLimits {
  maxRecords?: number
  maxBytes?: number
}

/** 把短时间内到达的字节合成一批，避免一条记录一次 IPC。 */
export class ByteBatcher {
  private readonly buffers = new Map<string, ByteRingBuffer>()
  private readonly pending = new Map<string, SessionBatch['records']>()
  private readonly dirty = new Set<string>()
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly intervalMs: number,
    private readonly emit: (batches: SessionBatch[]) => void,
    private readonly limits?: RingLimits
  ) {}

  push(sessionId: string, event: ByteEvent): void {
    const buffer = this.bufferFor(sessionId)
    const record = buffer.push(event)
    const queued = this.pending.get(sessionId) ?? []
    queued.push(record)
    this.pending.set(sessionId, queued)
    this.dirty.add(sessionId)
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.flush()
    }, this.intervalMs)
  }

  totalBytes(sessionId: string): number {
    return this.buffers.get(sessionId)?.totalBytes ?? 0
  }

  clear(sessionId: string): void {
    this.buffers.delete(sessionId)
    this.pending.delete(sessionId)
    this.dirty.delete(sessionId)
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (this.dirty.size === 0) return
    const batches: SessionBatch[] = []
    for (const sessionId of this.dirty) {
      const buffer = this.buffers.get(sessionId)
      const queued = this.pending.get(sessionId) ?? []
      this.pending.set(sessionId, [])
      if (!buffer) continue
      batches.push({
        sessionId,
        records: queued.filter((record) => buffer.has(record.seq)),
        totalBytes: buffer.totalBytes,
        firstSeq: buffer.firstSeq,
        droppedRecords: buffer.droppedRecords
      })
    }
    this.dirty.clear()
    if (batches.length > 0) this.emit(batches)
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.buffers.clear()
    this.pending.clear()
    this.dirty.clear()
  }

  private bufferFor(sessionId: string): ByteRingBuffer {
    const existing = this.buffers.get(sessionId)
    if (existing) return existing
    const created = new ByteRingBuffer(this.limits?.maxRecords, this.limits?.maxBytes)
    this.buffers.set(sessionId, created)
    return created
  }
}
