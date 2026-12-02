export type ByteDirection = 'in' | 'out'

/** 适配器抛出的一条原始字节。序号和累计偏移由环形缓冲补上。 */
export interface ByteEvent {
  direction: ByteDirection
  timestampMs: number
  bytes: Uint8Array
  remoteId: string
}

export type AdapterResult = { ok: true; port?: number } | { ok: false; message: string }

export interface SessionAdapter {
  open(): Promise<AdapterResult>
  close(): Promise<AdapterResult>
  send(bytes: Uint8Array, remoteId?: string): Promise<AdapterResult>
  onEvent(listener: (event: ByteEvent) => void): () => void
  onStatus(listener: (status: string) => void): () => void
  /** 串口在打开后切换 RTS。其它协议没有这个方法。 */
  setRts?(rts: boolean): Promise<AdapterResult>
}
