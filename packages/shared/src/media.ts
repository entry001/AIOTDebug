import type { SessionActionResult } from './types'

/** 同时播放的媒体引擎进程上限。 */
export const MAX_MEDIA_SESSIONS = 4

export const MEDIA_FRAME_HEADER_BYTES = 28
export const MEDIA_FRAME_MAGIC = 0x31424e41
/** 小头里没有时间戳时的 PTS/DTS，对应 C++ INT64_MIN。 */
export const MEDIA_NO_TIMESTAMP = -9223372036854775808n

const ENGINE_MISSING =
  '找不到媒体引擎。请设置 AIOTDEBUG_ENGINE，或在用户数据目录的 engine-path.json 里填写 executable，或使用安装包内的 resources/engine/media-engine.exe。'

export interface MediaFrameHeader {
  version: number
  /** 1 = H.264，2 = H.265，0 = 其他。 */
  codec: 0 | 1 | 2
  keyframe: boolean
  parameterSetChanged: boolean
  pts: bigint
  dts: bigint
  payloadBytes: number
}

export interface MediaFrame {
  header: MediaFrameHeader
  payload: Uint8Array
}

/** 解析 28 字节小端小头。校验失败或载荷被截断时返回 null，不抛异常。 */
export function parseMediaFrame(buffer: Uint8Array): MediaFrame | null {
  if (buffer.byteLength < MEDIA_FRAME_HEADER_BYTES) return null
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  if (view.getUint32(0, true) !== MEDIA_FRAME_MAGIC) return null
  const version = view.getUint8(4)
  if (version !== 1) return null
  const codecByte = view.getUint8(5)
  if (codecByte !== 0 && codecByte !== 1 && codecByte !== 2) return null
  const flags = view.getUint8(6)
  const pts = view.getBigInt64(8, true)
  const dts = view.getBigInt64(16, true)
  const payloadBytes = view.getUint32(24, true)
  if (buffer.byteLength < MEDIA_FRAME_HEADER_BYTES + payloadBytes) return null
  return {
    header: {
      version,
      codec: codecByte,
      keyframe: (flags & 0x1) !== 0,
      parameterSetChanged: (flags & 0x2) !== 0,
      pts,
      dts,
      payloadBytes
    },
    payload: buffer.subarray(MEDIA_FRAME_HEADER_BYTES, MEDIA_FRAME_HEADER_BYTES + payloadBytes)
  }
}

/** stdout 的唯一就绪行：`ready 127.0.0.1:<port>`。 */
export function parseReadyLine(line: string): number | null {
  const matched = /^ready 127\.0\.0\.1:(\d+)$/.exec(line.trim())
  if (!matched?.[1]) return null
  const port = Number(matched[1])
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  return port
}

/**
 * 新开一路播放前的门槛。activeCount 是已经占着的媒体会话数，不含这一次。
 * 引擎路径只接受调用方已经按 AIOTDEBUG_ENGINE、engine-path.json、安装包路径解析好的结果。
 */
export function admitMediaPlayback(input: { activeCount: number; enginePath: string | null }): SessionActionResult {
  if (!Number.isInteger(input.activeCount) || input.activeCount < 0) {
    return { ok: false, message: '播放路数无效' }
  }
  if (input.activeCount >= MAX_MEDIA_SESSIONS) {
    return { ok: false, message: `同时最多播放 ${MAX_MEDIA_SESSIONS} 路，请先断开一路再连接` }
  }
  if (!input.enginePath?.trim()) return { ok: false, message: ENGINE_MISSING }
  return { ok: true }
}
