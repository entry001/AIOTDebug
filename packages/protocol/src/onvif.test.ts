import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { discoverOnvifDevices } from './onvif/discover'
import {
  parseProbeMatches,
  parseRtspUri,
  readForceIFrameSupport,
  readOnvifDevice,
  readOnvifStream,
  requestOnvifKeyFrame
} from './onvif/soap'

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'onvif')

function fixture(name: string): string {
  return readFileSync(join(fixtureDir, name), 'utf8')
}

function fixtureFetch(overrides?: Record<string, { file: string; status?: number }>): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = String(init?.body ?? '')
    const selected = overrides
      ? Object.entries(overrides).find(([marker]) => body.includes(marker))
      : undefined
    const file = selected
      ? selected[1].file
      : body.includes('GetServiceCapabilities')
        ? 'media-capabilities.xml'
        : body.includes('GetCapabilities')
          ? 'get-capabilities.xml'
          : body.includes('GetDeviceInformation')
            ? 'get-device-information.xml'
            : body.includes('GetProfiles')
              ? 'get-profiles.xml'
              : body.includes('GetStreamUri')
                ? 'get-stream-uri.xml'
                : body.includes('SetSynchronizationPoint')
                  ? 'set-synchronization-point.xml'
                  : ''
    if (!file) return new Response('missing', { status: 500 })
    const status = selected?.[1].status ?? (file === 'soap-fault.xml' ? 500 : 200)
    return new Response(fixture(file), { status, headers: { 'content-type': 'application/soap+xml' } })
  }) as typeof fetch
}

describe('ONVIF 发现', () => {
  it('空网段返回空设备列表', async () => {
    const result = await discoverOnvifDevices({
      transport: { transmit: async () => [] }
    })
    expect(result).toEqual({ ok: true, devices: [] })
    expect(parseProbeMatches(fixture('probe-empty.xml'))).toEqual([])
  })

  it('网卡不可达时不抛出未处理异常', async () => {
    await expect(
      discoverOnvifDevices({
        transport: {
          transmit: async () => {
            throw Object.assign(new Error('send ENETUNREACH'), { code: 'ENETUNREACH' })
          }
        }
      })
    ).resolves.toEqual({ ok: true, devices: [] })

    const failed = await discoverOnvifDevices({
      transport: {
        transmit: async () => {
          throw new Error('boom')
        }
      }
    })
    expect(failed.ok).toBe(false)
    expect(failed.devices).toEqual([])
    expect(failed.message).toMatch(/设备发现失败/)
    expect(failed.message).toMatch(/[\u4e00-\u9fff]/)
  })

  it('从录制的 ProbeMatches 解析出设备', async () => {
    const result = await discoverOnvifDevices({
      transport: { transmit: async () => [Buffer.from(fixture('probe-matches.xml'))] }
    })
    expect(result.ok).toBe(true)
    expect(result.devices).toEqual([
      {
        endpoint: 'urn:uuid:7f8a1c2e-4b55-4d0a-9c1e-0a0b0c0d0e0f',
        name: 'Lobby Cam',
        xaddr: 'http://192.168.1.64/onvif/device_service',
        scopes: 'onvif://www.onvif.org/name/Lobby%20Cam onvif://www.onvif.org/hardware/AIOT-CAM onvif://www.onvif.org/Profile/Streaming'
      }
    ])
  })
})

describe('ONVIF SOAP', () => {
  it('从录制的 SOAP 解析出 RTSP 地址和是否支持强制 I 帧', () => {
    expect(parseRtspUri(fixture('get-stream-uri.xml'))).toBe('rtsp://192.168.1.64:554/Streaming/Channels/101')
    expect(readForceIFrameSupport(fixture('media-capabilities.xml'))).toBe(true)
    expect(readForceIFrameSupport(fixture('media-capabilities-unsupported.xml'))).toBe(false)
  })

  it('用夹具读出设备、Profile 和 RTSP 地址', async () => {
    const fetchImpl = fixtureFetch()
    const device = await readOnvifDevice('http://192.168.1.64/onvif/device_service', fetchImpl)
    expect(device.ok).toBe(true)
    expect(device.info).toMatchObject({ manufacturer: 'AIOT', model: 'AIOT-CAM', serialNumber: 'SN-10001' })
    expect(device.mediaXAddr).toBe('http://192.168.1.64/onvif/media_service')
    expect(device.forceIFrameSupported).toBe(true)
    expect(device.profiles?.map((profile) => profile.name)).toEqual(['主码流', '子码流'])
    expect(device.profiles?.[0]).toMatchObject({ token: 'Profile_1', forceIFrameSupported: true })

    const stream = await readOnvifStream('http://192.168.1.64/onvif/media_service', 'Profile_1', fetchImpl)
    expect(stream).toEqual({ ok: true, rtspUrl: 'rtsp://192.168.1.64:554/Streaming/Channels/101' })
  })

  it('未声明支持时不发请求，调用失败时给出中文原因', async () => {
    let called = false
    const skipped = await requestOnvifKeyFrame('http://192.168.1.64/onvif/media_service', 'Profile_1', false, async () => {
      called = true
      return new Response('')
    })
    expect(called).toBe(false)
    expect(skipped).toEqual({ ok: false, message: '设备未声明支持强制 I 帧' })

    const failed = await requestOnvifKeyFrame(
      'http://192.168.1.64/onvif/media_service',
      'Profile_1',
      true,
      fixtureFetch({ SetSynchronizationPoint: { file: 'soap-fault.xml', status: 500 } })
    )
    expect(failed.ok).toBe(false)
    expect(failed.message).toBe('强制 I 帧失败：设备不支持该操作')
    expect(failed.message).toMatch(/[\u4e00-\u9fff]/)

    const succeeded = await requestOnvifKeyFrame(
      'http://192.168.1.64/onvif/media_service',
      'Profile_1',
      true,
      fixtureFetch()
    )
    expect(succeeded).toEqual({ ok: true, message: '已请求强制 I 帧' })
  })

  it('请求被中止时给出超时原因', async () => {
    const error = new Error('The operation was aborted')
    error.name = 'AbortError'
    const result = await readOnvifDevice('http://192.168.1.64/onvif/device_service', async () => {
      throw error
    })
    expect(result).toEqual({ ok: false, message: '设备请求失败：超时' })
  })
})
