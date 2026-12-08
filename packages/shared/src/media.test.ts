import { describe, expect, it } from 'vitest'
import { createEmptyWorkspace, defaultConnection, toWorkspaceFile } from './workspace'
import {
  MEDIA_FRAME_HEADER_BYTES,
  MEDIA_FRAME_MAGIC,
  MEDIA_NO_TIMESTAMP,
  admitMediaPlayback,
  parseMediaFrame,
  parseReadyLine
} from './media'

function buildFrame(input: {
  codec?: number
  flags?: number
  pts?: bigint
  dts?: bigint
  payload?: Uint8Array
  version?: number
  magic?: number
  truncate?: number
}): Uint8Array {
  const payload = input.payload ?? new Uint8Array([0, 0, 0, 1, 0x65])
  const bytes = new Uint8Array(MEDIA_FRAME_HEADER_BYTES + payload.byteLength)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, input.magic ?? MEDIA_FRAME_MAGIC, true)
  view.setUint8(4, input.version ?? 1)
  view.setUint8(5, input.codec ?? 1)
  view.setUint8(6, input.flags ?? 0)
  view.setUint8(7, 0)
  view.setBigInt64(8, input.pts ?? 3000n, true)
  view.setBigInt64(16, input.dts ?? 2000n, true)
  view.setUint32(24, payload.byteLength, true)
  bytes.set(payload, MEDIA_FRAME_HEADER_BYTES)
  if (input.truncate === undefined) return bytes
  return bytes.subarray(0, input.truncate)
}

describe('媒体帧小头', () => {
  it('解析关键帧、参数集变化和 Annex-B 载荷', () => {
    const payload = new Uint8Array([0, 0, 0, 1, 0x67, 0x42])
    const frame = parseMediaFrame(buildFrame({ flags: 0x3, codec: 1, pts: 40_000n, dts: 0n, payload }))

    expect(frame).not.toBeNull()
    expect(frame?.header).toMatchObject({
      version: 1,
      codec: 1,
      keyframe: true,
      parameterSetChanged: true,
      pts: 40_000n,
      dts: 0n,
      payloadBytes: payload.byteLength
    })
    expect(frame?.payload).toEqual(payload)
  })

  it('保留无时间戳和 H.265 标记，普通帧不是关键帧', () => {
    const frame = parseMediaFrame(buildFrame({ codec: 2, flags: 0, pts: MEDIA_NO_TIMESTAMP, dts: MEDIA_NO_TIMESTAMP }))

    expect(frame?.header.codec).toBe(2)
    expect(frame?.header.keyframe).toBe(false)
    expect(frame?.header.parameterSetChanged).toBe(false)
    expect(frame?.header.pts).toBe(MEDIA_NO_TIMESTAMP)
    expect(frame?.header.dts).toBe(MEDIA_NO_TIMESTAMP)
  })

  it('魔数、版本或载荷长度不对时返回 null', () => {
    expect(parseMediaFrame(buildFrame({ magic: 0 }))).toBeNull()
    expect(parseMediaFrame(buildFrame({ version: 2 }))).toBeNull()
    expect(parseMediaFrame(buildFrame({ truncate: 10 }))).toBeNull()
    expect(parseMediaFrame(buildFrame({ truncate: MEDIA_FRAME_HEADER_BYTES - 1 }))).toBeNull()
    const shortPayload = buildFrame({ payload: new Uint8Array(8) })
    shortPayload[24] = 50
    expect(parseMediaFrame(shortPayload)).toBeNull()
  })
})

describe('媒体播放门槛', () => {
  it('已经有 4 路时拒绝，并说明上限', () => {
    const result = admitMediaPlayback({ activeCount: 4, enginePath: 'D:\\engine\\media-engine.exe' })

    expect(result.ok).toBe(false)
    expect(result.message).toContain('4')
    expect(result.message).toMatch(/最多/)
  })

  it('不足 4 路且引擎路径存在时允许', () => {
    expect(admitMediaPlayback({ activeCount: 3, enginePath: 'D:\\engine\\media-engine.exe' })).toEqual({ ok: true })
    expect(admitMediaPlayback({ activeCount: 0, enginePath: 'media-engine.exe' })).toEqual({ ok: true })
  })

  it('找不到引擎时返回可读错误，不另起搜索路径', () => {
    for (const enginePath of [null, '', '   ']) {
      const result = admitMediaPlayback({ activeCount: 0, enginePath })
      expect(result.ok).toBe(false)
      expect(result.message).toMatch(/找不到媒体引擎/)
      expect(result.message).toContain('AIOTDEBUG_ENGINE')
      expect(result.message).toContain('engine-path.json')
      expect(result.message).toContain('media-engine.exe')
    }
  })
})

describe('就绪行和工程字段', () => {
  it('只接受本机 ready 行', () => {
    expect(parseReadyLine('ready 127.0.0.1:43123')).toBe(43123)
    expect(parseReadyLine(' ready 127.0.0.1:80\r')).toBe(80)
    expect(parseReadyLine('ready 0.0.0.0:80')).toBeNull()
    expect(parseReadyLine('ready 127.0.0.1:0')).toBeNull()
    expect(parseReadyLine('not ready')).toBeNull()
  })

  it('传输、B 帧和 WebRTC 信令能写入工程，重新打开不含自动连接标记', () => {
    const empty = createEmptyWorkspace()
    const file = toWorkspaceFile({
      ...empty,
      sessions: [
        {
          id: 'rtsp-1',
          title: 'RTSP 1',
          kind: 'rtsp',
          connection: {
            url: 'rtsp://127.0.0.1:8554/live',
            transport: 'udp',
            allowBFrames: true,
            note: '丢掉'
          }
        }
      ],
      layout: { ...empty.layout, activeSessionId: 'rtsp-1' }
    })

    expect(file.sessions[0]?.connection).toEqual({
      url: 'rtsp://127.0.0.1:8554/live',
      transport: 'udp',
      allowBFrames: true
    })
    expect(defaultConnection('rtsp')).toEqual({
      url: 'rtsp://127.0.0.1:8554/live',
      transport: 'tcp',
      allowBFrames: false
    })
    expect(defaultConnection('rtmp')?.transport).toBe('tcp')
    expect(defaultConnection('webrtc')).toEqual({ url: '', signaling: 'whep' })
    expect(defaultConnection('onvif')).toEqual({ url: '' })
    const webrtc = toWorkspaceFile({
      ...empty,
      sessions: [
        {
          id: 'webrtc-1',
          title: 'WebRTC 1',
          kind: 'webrtc',
          connection: { url: 'http://127.0.0.1:8889/live/whep', signaling: 'manual', extra: '丢掉' }
        }
      ],
      layout: { ...empty.layout, activeSessionId: 'webrtc-1' }
    })
    expect(webrtc.sessions[0]?.connection).toEqual({ url: 'http://127.0.0.1:8889/live/whep', signaling: 'manual' })
    expect(JSON.stringify(webrtc)).not.toMatch(/connected|autoplay/)
    expect(() =>
      toWorkspaceFile({
        ...empty,
        sessions: [{ id: 'rtsp-1', title: 'RTSP 1', kind: 'rtsp', connection: { transport: 'quic' } }]
      })
    ).toThrow(/传输模式无效/)
    expect(() =>
      toWorkspaceFile({
        ...empty,
        sessions: [{ id: 'rtsp-1', title: 'RTSP 1', kind: 'rtsp', connection: { allowBFrames: 'yes' } }]
      })
    ).toThrow(/B 帧开关无效/)
    expect(() =>
      toWorkspaceFile({
        ...empty,
        sessions: [{ id: 'webrtc-1', title: 'WebRTC 1', kind: 'webrtc', connection: { signaling: 'room' } }]
      })
    ).toThrow(/信令方式无效/)
  })
})
