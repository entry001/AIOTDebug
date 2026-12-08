import { describe, expect, it } from 'vitest'
import { exchangeWebrtcSdp, readWebrtcStats } from './webrtc'

const OFFER = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\n'
const ANSWER = 'v=0\r\no=- 2 2 IN IP4 127.0.0.1\r\ns=-\r\n'

describe('WebRTC 统计', () => {
  it('从 getStats 读出丢包、抖动、解码帧和卡顿', () => {
    const report = new Map<string, object>([
      ['in-video', { type: 'inbound-rtp', kind: 'video', packetsLost: 4, jitter: 0.02, framesDecoded: 120, freezeCount: 2 }],
      ['in-audio', { type: 'inbound-rtp', kind: 'audio', packetsLost: 1, jitter: 0.005, framesDecoded: 0, freezeCount: 0 }],
      ['out', { type: 'outbound-rtp', packetsSent: 10 }]
    ])
    expect(readWebrtcStats(report)).toEqual({
      packetsLost: 5,
      jitterMs: 20,
      framesDecoded: 120,
      freezeCount: 2
    })
  })

  it('只有发送方向时使用对端回报的丢包和抖动', () => {
    expect(
      readWebrtcStats(new Map([['remote', { type: 'remote-inbound-rtp', packetsLost: 3, jitter: 0.015 }]]))
    ).toEqual({
      packetsLost: 3,
      jitterMs: 15,
      framesDecoded: 0,
      freezeCount: 0
    })
  })
})

describe('WebRTC SDP 交换', () => {
  it('WHIP 和 WHEP 用假的 fetch 交换 SDP', async () => {
    const whip = await exchangeWebrtcSdp({
      mode: 'whip',
      url: 'http://127.0.0.1:8889/live/whip',
      offer: OFFER,
      fetchImpl: async () =>
        new Response(ANSWER, {
          status: 201,
          headers: { 'content-type': 'application/sdp', location: '/live/resource/1' }
        })
    })
    expect(whip).toEqual({
      ok: true,
      mode: 'whip',
      answer: ANSWER.trim(),
      resource: 'http://127.0.0.1:8889/live/resource/1'
    })

    const whep = await exchangeWebrtcSdp({
      mode: 'whep',
      url: 'http://127.0.0.1:8889/live/whep',
      offer: OFFER,
      fetchImpl: async () => new Response(ANSWER, { status: 200 })
    })
    expect(whep).toMatchObject({ ok: true, mode: 'whep', answer: ANSWER.trim() })
  })

  it('WHIP 不可用时返回中文原因，手动 SDP 仍能独立完成', async () => {
    const whip = await exchangeWebrtcSdp({
      mode: 'whip',
      url: 'http://127.0.0.1:9/whip',
      offer: OFFER,
      fetchImpl: async () => {
        throw new TypeError('fetch failed')
      }
    })
    expect(whip).toEqual({ ok: false, message: 'WHIP 不可用：网络请求失败' })

    const missing = await exchangeWebrtcSdp({
      mode: 'whep',
      url: 'http://127.0.0.1:9/whep',
      offer: OFFER,
      fetchImpl: async () => new Response('gone', { status: 404 })
    })
    expect(missing).toEqual({ ok: false, message: 'WHEP 不可用：HTTP 404' })

    let called = false
    const manual = await exchangeWebrtcSdp({
      mode: 'manual',
      remoteSdp: `v=0\no=- 9 9 IN IP4 127.0.0.1\n`,
      fetchImpl: async () => {
        called = true
        return new Response('should-not-run')
      }
    })
    expect(called).toBe(false)
    expect(manual).toEqual({ ok: true, mode: 'manual', sdp: 'v=0\r\no=- 9 9 IN IP4 127.0.0.1' })
  })

  it('请求被中止时给出超时原因', async () => {
    const error = new Error('The operation was aborted')
    error.name = 'AbortError'
    const result = await exchangeWebrtcSdp({
      mode: 'whep',
      url: 'http://127.0.0.1:9/whep',
      offer: OFFER,
      fetchImpl: async () => {
        throw error
      }
    })
    expect(result).toEqual({ ok: false, message: 'WHEP 不可用：超时' })
  })

  it('空 SDP 和无效地址给出中文原因', async () => {
    expect(await exchangeWebrtcSdp({ mode: 'manual', remoteSdp: 'not-sdp' })).toEqual({
      ok: false,
      message: '远端 SDP 格式无效'
    })
    expect(await exchangeWebrtcSdp({ mode: 'whip', url: '', offer: OFFER })).toEqual({
      ok: false,
      message: '请填写 WHIP 地址'
    })
  })
})
