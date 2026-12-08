import type {
  OnvifActionResult,
  OnvifDevice,
  OnvifDeviceInfo,
  OnvifDeviceResult,
  OnvifProfile,
  OnvifStreamResult
} from '@aiotdebug/shared'

const SOAP_NS = {
  envelope: 'http://www.w3.org/2003/05/soap-envelope',
  device: 'http://www.onvif.org/ver10/device/wsdl',
  media: 'http://www.onvif.org/ver10/media/wsdl',
  schema: 'http://www.onvif.org/ver10/schema'
} as const

export type SoapFetch = typeof fetch

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function allText(xml: string, localName: string): string[] {
  const pattern = new RegExp(`<(?:[\\w.-]+:)?${localName}\\b[^>]*>([^<]*)</(?:[\\w.-]+:)?${localName}>`, 'gi')
  return [...xml.matchAll(pattern)].map((match) => decodeXml(match[1].trim())).filter((item) => item.length > 0)
}

function firstText(xml: string, localName: string): string | null {
  return allText(xml, localName)[0] ?? null
}

function attribute(source: string, name: string): string | null {
  const match = source.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"|\\b${name}\\s*=\\s*'([^']*)'`, 'i'))
  if (!match) return null
  return decodeXml((match[1] ?? match[2] ?? '').trim())
}

function requireHttpUrl(value: string, emptyMessage: string): { ok: true; url: string } | { ok: false; message: string } {
  const url = value.trim()
  if (!url) return { ok: false, message: emptyMessage }
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, message: '设备地址必须是 HTTP 或 HTTPS' }
    return { ok: true, url }
  } catch {
    return { ok: false, message: '设备地址无效' }
  }
}

function envelope(body: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="${SOAP_NS.envelope}" xmlns:tds="${SOAP_NS.device}" xmlns:trt="${SOAP_NS.media}" xmlns:tt="${SOAP_NS.schema}">
  <s:Body>${body}</s:Body>
</s:Envelope>`
}

function deviceName(scopes: string, xaddr: string): string {
  const named = scopes.match(/onvif:\/\/www\.onvif\.org\/name\/([^\s]+)/i)
  if (named) {
    try {
      return decodeURIComponent(named[1])
    } catch {
      return named[1]
    }
  }
  const hardware = scopes.match(/onvif:\/\/www\.onvif\.org\/hardware\/([^\s]+)/i)
  if (hardware) {
    try {
      return decodeURIComponent(hardware[1])
    } catch {
      return hardware[1]
    }
  }
  return xaddr
}

/** 从 WS-Discovery 的 ProbeMatches 取出设备。没有匹配时返回空列表。 */
export function parseProbeMatches(xml: string): OnvifDevice[] {
  const devices: OnvifDevice[] = []
  const pattern = /<(?:[\w.-]+:)?ProbeMatch\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?ProbeMatch>/gi
  for (const match of xml.matchAll(pattern)) {
    const body = match[1]
    const xaddrs = firstText(body, 'XAddrs') ?? ''
    const xaddr = xaddrs.split(/\s+/).find((item) => /^https?:\/\//i.test(item)) ?? ''
    if (!xaddr) continue
    const scopes = firstText(body, 'Scopes') ?? ''
    devices.push({
      endpoint: firstText(body, 'Address') ?? xaddr,
      name: deviceName(scopes, xaddr),
      xaddr,
      scopes
    })
  }
  return devices
}

export function parseDeviceInformation(xml: string): OnvifDeviceInfo {
  return {
    manufacturer: firstText(xml, 'Manufacturer') ?? '',
    model: firstText(xml, 'Model') ?? '',
    firmwareVersion: firstText(xml, 'FirmwareVersion') ?? '',
    serialNumber: firstText(xml, 'SerialNumber') ?? '',
    hardwareId: firstText(xml, 'HardwareId') ?? ''
  }
}

export function parseMediaXAddr(xml: string): string | null {
  const media = xml.match(/<(?:[\w.-]+:)?Media\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?Media>/i)
  if (!media) return null
  const xaddr = firstText(media[1], 'XAddr')
  if (!xaddr || !/^https?:\/\//i.test(xaddr)) return null
  return xaddr
}

export function parseProfiles(xml: string): Array<Pick<OnvifProfile, 'token' | 'name'>> {
  const profiles: Array<Pick<OnvifProfile, 'token' | 'name'>> = []
  const pattern = /<(?:[\w.-]+:)?Profiles\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?Profiles>/gi
  for (const match of xml.matchAll(pattern)) {
    const token = attribute(match[1], 'token')
    if (!token) continue
    profiles.push({ token, name: firstText(match[2], 'Name') ?? token })
  }
  return profiles
}

export function parseRtspUri(xml: string): string | null {
  for (const uri of allText(xml, 'Uri')) {
    if (uri.toLowerCase().startsWith('rtsp://')) return uri
  }
  return null
}

/** 只有媒体能力明确写出 SetSynchronizationPoint="true" 才算设备声明支持。 */
export function readForceIFrameSupport(xml: string): boolean {
  const match = xml.match(/\bSetSynchronizationPoint\s*=\s*"([^"]+)"/i) ?? xml.match(/\bSetSynchronizationPoint\s*=\s*'([^']+)'/i)
  return match?.[1].toLowerCase() === 'true'
}

export function describeSoapFault(xml: string): string | null {
  if (!/<(?:[\w.-]+:)?Fault\b/.test(xml)) return null
  const combined = `${allText(xml, 'Value').join(' ')} ${allText(xml, 'Text').join(' ')}`
  if (/ActionNotSupported|not support|not implemented/i.test(combined)) return '设备不支持该操作'
  if (/NotAuthorized|not author|FailedAuthentication|Sender not Authorized/i.test(combined)) return '设备拒绝访问'
  const reason = allText(xml, 'Text').join(' ').trim()
  if (reason) return `设备返回错误：${reason}`
  return '设备返回了无法识别的错误'
}

async function postSoap(
  url: string,
  action: string,
  body: string,
  fetchImpl: SoapFetch
): Promise<{ ok: true; xml: string } | { ok: false; message: string }> {
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': `application/soap+xml; charset=utf-8; action="${action}"` },
      body: envelope(body)
    })
    const xml = await response.text()
    const fault = describeSoapFault(xml)
    if (fault) return { ok: false, message: fault }
    if (response.status === 401 || response.status === 403) return { ok: false, message: '设备拒绝访问' }
    if (!response.ok) return { ok: false, message: `设备请求失败：HTTP ${response.status}` }
    return { ok: true, xml }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return { ok: false, message: '设备请求失败：超时' }
    const detail = error instanceof Error && error.message ? error.message : '网络不可达'
    return { ok: false, message: `设备请求失败：${detail}` }
  }
}

export async function readOnvifDevice(xaddr: string, fetchImpl: SoapFetch = fetch): Promise<OnvifDeviceResult> {
  const target = requireHttpUrl(xaddr, '请先填写或选择设备地址')
  if (!target.ok) return target
  const capabilities = await postSoap(
    target.url,
    'http://www.onvif.org/ver10/device/wsdl/GetCapabilities',
    '<tds:GetCapabilities><tds:Category>All</tds:Category></tds:GetCapabilities>',
    fetchImpl
  )
  if (!capabilities.ok) return { ok: false, message: capabilities.message }
  const mediaXAddr = parseMediaXAddr(capabilities.xml)
  if (!mediaXAddr) return { ok: false, message: '设备没有提供媒体服务地址' }

  const information = await postSoap(target.url, 'http://www.onvif.org/ver10/device/wsdl/GetDeviceInformation', '<tds:GetDeviceInformation/>', fetchImpl)
  if (!information.ok) return { ok: false, message: information.message }
  const profilesCall = await postSoap(mediaXAddr, 'http://www.onvif.org/ver10/media/wsdl/GetProfiles', '<trt:GetProfiles/>', fetchImpl)
  if (!profilesCall.ok) return { ok: false, message: profilesCall.message }
  const parsed = parseProfiles(profilesCall.xml)
  if (parsed.length === 0) return { ok: false, message: '设备没有返回媒体 Profile' }

  const serviceCapabilities = await postSoap(
    mediaXAddr,
    'http://www.onvif.org/ver10/media/wsdl/GetServiceCapabilities',
    '<trt:GetServiceCapabilities/>',
    fetchImpl
  )
  let forceIFrameSupported = false
  let forceIFrameNote = '设备未声明支持强制 I 帧'
  if (!serviceCapabilities.ok) {
    forceIFrameNote = `未能确认是否支持强制 I 帧：${serviceCapabilities.message}`
  } else if (readForceIFrameSupport(serviceCapabilities.xml)) {
    forceIFrameSupported = true
    forceIFrameNote = ''
  }
  const profiles: OnvifProfile[] = parsed.map((profile) => ({ ...profile, forceIFrameSupported }))
  return {
    ok: true,
    info: parseDeviceInformation(information.xml),
    mediaXAddr,
    profiles,
    forceIFrameSupported,
    ...(forceIFrameNote ? { forceIFrameNote } : {})
  }
}

export async function readOnvifStream(mediaXAddr: string, profileToken: string, fetchImpl: SoapFetch = fetch): Promise<OnvifStreamResult> {
  const target = requireHttpUrl(mediaXAddr, '设备没有提供媒体服务地址')
  if (!target.ok) return target
  const token = profileToken.trim()
  if (!token) return { ok: false, message: '请先选择媒体 Profile' }
  const call = await postSoap(
    target.url,
    'http://www.onvif.org/ver10/media/wsdl/GetStreamUri',
    `<trt:GetStreamUri><trt:StreamSetup><tt:Stream>RTP-Unicast</tt:Stream><tt:Transport><tt:Protocol>RTSP</tt:Protocol></tt:Transport></trt:StreamSetup><trt:ProfileToken>${escapeXml(token)}</trt:ProfileToken></trt:GetStreamUri>`,
    fetchImpl
  )
  if (!call.ok) return { ok: false, message: call.message }
  const rtspUrl = parseRtspUri(call.xml)
  if (!rtspUrl) return { ok: false, message: '设备没有返回 RTSP 地址' }
  return { ok: true, rtspUrl }
}

export async function requestOnvifKeyFrame(
  mediaXAddr: string,
  profileToken: string,
  forceIFrameSupported: boolean,
  fetchImpl: SoapFetch = fetch
): Promise<OnvifActionResult> {
  if (!forceIFrameSupported) return { ok: false, message: '设备未声明支持强制 I 帧' }
  const target = requireHttpUrl(mediaXAddr, '设备没有提供媒体服务地址')
  if (!target.ok) return { ok: false, message: `强制 I 帧失败：${target.message}` }
  const token = profileToken.trim()
  if (!token) return { ok: false, message: '请先选择媒体 Profile' }
  const call = await postSoap(
    target.url,
    'http://www.onvif.org/ver10/media/wsdl/SetSynchronizationPoint',
    `<trt:SetSynchronizationPoint><trt:ProfileToken>${escapeXml(token)}</trt:ProfileToken></trt:SetSynchronizationPoint>`,
    fetchImpl
  )
  if (!call.ok) return { ok: false, message: `强制 I 帧失败：${call.message}` }
  return { ok: true, message: '已请求强制 I 帧' }
}
