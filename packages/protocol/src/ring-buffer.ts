import type { ByteRecordView } from '@aiotdebug/shared'
import { copyBytes } from './support'
import type { ByteEvent } from './types'

/** 约 64MB 或 20 万条，以先到的限制为准。这里按载荷字节计，不含对象开销。 */
export const RING_MAX_RECORDS = 200_000
export const RING_MAX_BYTES = 64 * 1024 * 1024

export class ByteRingBuffer {
  private readonly records: ByteRecordView[] = []
  private start = 0
  private bufferedBytes = 0
  private nextSeq = 1
  private nextOffset = 0
  private byteTotal = 0
  private dropped = 0

  constructor(
    private readonly maxRecords = RING_MAX_RECORDS,
    private readonly maxBytes = RING_MAX_BYTES
  ) {}

  get totalBytes(): number {
    return this.byteTotal
  }

  get size(): number {
    return this.records.length - this.start
  }

  get payloadBytes(): number {
    return this.bufferedBytes
  }

  get droppedRecords(): number {
    return this.dropped
  }

  get firstSeq(): number | null {
    return this.size === 0 ? null : this.records[this.start].seq
  }

  has(seq: number): boolean {
    if (this.size === 0) return false
    const first = this.records[this.start].seq
    const last = this.records[this.records.length - 1].seq
    return seq >= first && seq <= last
  }

  push(event: ByteEvent): ByteRecordView {
    const bytes = copyBytes(event.bytes)
    const record: ByteRecordView = {
      seq: this.nextSeq,
      direction: event.direction,
      timestampMs: event.timestampMs,
      bytes,
      remoteId: event.remoteId,
      offset: this.nextOffset
    }
    this.nextSeq += 1
    this.nextOffset += bytes.byteLength
    this.byteTotal += bytes.byteLength
    this.records.push(record)
    this.bufferedBytes += bytes.byteLength
    this.evict()
    return record
  }

  private evict(): void {
    while (this.overLimit()) {
      const removed = this.records[this.start]
      this.start += 1
      this.bufferedBytes -= removed.bytes.byteLength
      this.dropped += 1
    }
    if (this.start > 1024 && this.start * 2 > this.records.length) {
      this.records.splice(0, this.start)
      this.start = 0
    }
  }

  private overLimit(): boolean {
    if (this.size > this.maxRecords) return true
    return this.bufferedBytes > this.maxBytes && this.size > 1
  }
}
