import type { WebrtcSignaling, WebrtcStatsSnapshot } from '@aiotdebug/shared'

export type WebrtcFetch = typeof fetch

export type WebrtcExchangeResult =
  | { ok: true; mode: 'manual'; sdp: string }
  | { ok: true; mode: 'whip' | 'whep'; answer: string; resource?: string }
  | { ok: false; message: string }

interface StatRecord {
  type?: string
  kind?: string
  packetsLost?: number
  jitter?: number
  framesDecoded?: number
  freezeCount?: number
}

function asRecord(value: unknown): StatRecord | null {
  if (!value || typeof value !== 'object') return null
  return value as StatRecord
}

function collectStats(report: unknown): StatRecord[] {
  if (!report) return []
  if (report instanceof Map) {
    return [...report.values()].map(asRecord).filter((item): item is StatRecord => item !== null)
  }
  if (Array.isArray(report)) {
    return report
      .map((item) => (Array.isArray(item) ? asRecord(item[1]) : asRecord(item)))
      .filter((item): item is StatRecord => item !== null)
  }
  if (typeof report === 'object' && 'forEach' in report && typeof report.forEach === 'function') {
    const list: StatRecord[] = []
    ;(report as { forEach: (fn: (value: unknown) => void) => void }).forEach((value) => {
      const record = asRecord(value)
      if (record) list.push(record)
    })
    return list
  }
  return []
}

function numberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 读 getStats()。优先用入站 RTP；只有发送方向时退回收端回报的丢包和抖动。 */
export function readWebrtcStats(report: unknown): WebrtcStatsSnapshot {
  const records = collectStats(report)
  const inbound = records.filter((item) => item.type === 'inbound-rtp')
  const source = inbound.length > 0 ? inbound : records.filter((item) => item.type === 'remote-inbound-rtp')
  let packetsLost = 0
  let framesDecoded = 0
  let freezeCount = 0
  let jitterMs = 0
  for (const item of source) {
    const lost = numberOf(item.packetsLost)
    if (lost !== null) packetsLost += lost
    const decoded = numberOf(item.framesDecoded)
    if (decoded !== null) framesDecoded += decoded
    const freezes = numberOf(item.freezeCount)
    if (freezes !== null) freezeCount += freezes
    const jitter = numberOf(item.jitter)
    if (jitter !== null) jitterMs = Math.max(jitterMs, Math.round(jitter * 1000))
  }
  return {
    packetsLost: Math.max(0, Math.round(packetsLost)),
    jitterMs: Math.max(0, jitterMs),
    framesDecoded: Math.max(0, Math.round(framesDecoded)),
    freezeCount: Math.max(0, Math.round(freezeCount))
  }
}

export function readRemoteSdp(text: string): { ok: true; sdp: string } | { ok: false; message: string } {
  const sdp = text.replace(/^\uFEFF/, '').trim().replace(/\r?\n/g, '\r\n')
  if (!sdp) return { ok: false, message: '请先粘贴远端 SDP' }
  if (!sdp.startsWith('v=0')) return { ok: false, message: '远端 SDP 格式无效' }
  return { ok: true, sdp }
}

const HTTP_TIMEOUT_MS = 15000

function signalingLabel(mode: 'whip' | 'whep'): string {
  return mode === 'whip' ? 'WHIP' : 'WHEP'
}

function fetchWithTimeout(input: string | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(HTTP_TIMEOUT_MS) })
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function requireHttpUrl(value: string | undefined, mode: 'whip' | 'whep'): { ok: true; url: string } | { ok: false; message: string } {
  const label = signalingLabel(mode)
  const url = value?.trim() ?? ''
  if (!url) return { ok: false, message: `请填写 ${label} 地址` }
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, message: `${label} 地址必须是 HTTP 或 HTTPS` }
    return { ok: true, url }
  } catch {
    return { ok: false, message: `${label} 地址无效` }
  }
}

/**
 * WHIP / WHEP 用 HTTP 交换 SDP。手动模式只校验粘贴的 SDP，不发网络请求。
 * WHIP 失败不影响随后的手动交换。
 */
export async function exchangeWebrtcSdp(input: {
  mode: WebrtcSignaling
  url?: string
  offer?: string
  remoteSdp?: string
  fetchImpl?: WebrtcFetch
}): Promise<WebrtcExchangeResult> {
  if (input.mode === 'manual') {
    const remote = readRemoteSdp(input.remoteSdp ?? '')
    if (!remote.ok) return remote
    return { ok: true, mode: 'manual', sdp: remote.sdp }
  }

  const target = requireHttpUrl(input.url, input.mode)
  if (!target.ok) return target
  const offer = readRemoteSdp(input.offer ?? '')
  if (!offer.ok) return { ok: false, message: offer.message === '请先粘贴远端 SDP' ? '本机还没有生成 Offer' : offer.message }
  const label = signalingLabel(input.mode)
  const fetchImpl = input.fetchImpl ?? (fetchWithTimeout as WebrtcFetch)
  try {
    const response = await fetchImpl(target.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/sdp',
        Accept: 'application/sdp'
      },
      body: offer.sdp
    })
    const answerText = (await response.text()).trim()
    if (response.status !== 200 && response.status !== 201) {
      return { ok: false, message: `${label} 不可用：HTTP ${response.status}` }
    }
    if (!answerText.startsWith('v=0')) return { ok: false, message: `${label} 没有返回有效的 SDP` }
    let resource: string | undefined
    const location = response.headers.get('location')
    if (location) {
      try {
        resource = new URL(location, target.url).toString()
      } catch {
        resource = undefined
      }
    }
    return { ok: true, mode: input.mode, answer: answerText.replace(/\r?\n/g, '\r\n'), ...(resource ? { resource } : {}) }
  } catch (error) {
    if (isAbort(error)) return { ok: false, message: `${label} 不可用：超时` }
    return { ok: false, message: `${label} 不可用：网络请求失败` }
  }
}
