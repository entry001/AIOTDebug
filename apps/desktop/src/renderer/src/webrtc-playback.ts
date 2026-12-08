import type { WebrtcStatsSnapshot } from '@aiotdebug/shared'
import { exchangeWebrtcSdp, readRemoteSdp, readWebrtcStats } from '@aiotdebug/protocol/webrtc'
import { setWebrtcStats } from './webrtc-stats'

export interface WebrtcSink {
  status(sessionId: string, status: string, connected: boolean): void
  stats(sessionId: string, stats: WebrtcStatsSnapshot | null): void
}

interface LiveSession {
  pc: RTCPeerConnection
  timer: number
  resource?: string
  localTracks: MediaStreamTrack[]
  stream: MediaStream | null
}

const ICE_GATHER_MS = 3000
const HTTP_TIMEOUT_MS = 15000

const lives = new Map<string, LiveSession>()
const videos = new Map<string, HTMLVideoElement>()
let sink: WebrtcSink | null = null

function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(HTTP_TIMEOUT_MS) })
}

/** 等本机候选写进 SDP。超时也返回，避免按钮一直停在收集阶段。 */
function waitForLocalIce(pc: RTCPeerConnection, sessionId: string): Promise<void> {
  if (pc.iceGatheringState === 'complete' || !lives.has(sessionId)) return Promise.resolve()
  return new Promise((resolve) => {
    let timer = 0
    const finish = (): void => {
      pc.removeEventListener('icegatheringstatechange', onChange)
      window.clearTimeout(timer)
      resolve()
    }
    const onChange = (): void => {
      if (pc.iceGatheringState === 'complete' || !lives.has(sessionId)) finish()
    }
    pc.addEventListener('icegatheringstatechange', onChange)
    if (pc.iceGatheringState === 'complete' || !lives.has(sessionId)) {
      finish()
      return
    }
    timer = window.setTimeout(finish, ICE_GATHER_MS)
  })
}

export function currentLocalSdp(sessionId: string): string {
  return lives.get(sessionId)?.pc.localDescription?.sdp ?? ''
}

export function setWebrtcSink(next: WebrtcSink | null): void {
  sink = next
}

export function webrtcSessionIds(): string[] {
  return [...lives.keys()]
}

function attachStream(sessionId: string, stream: MediaStream): void {
  const live = lives.get(sessionId)
  if (live) live.stream = stream
  const video = videos.get(sessionId)
  if (!video) return
  video.srcObject = stream
  void video.play().catch(() => undefined)
}

export function bindWebrtcVideo(sessionId: string, video: HTMLVideoElement): () => void {
  videos.set(sessionId, video)
  const stream = lives.get(sessionId)?.stream
  if (stream) {
    video.srcObject = stream
    void video.play().catch(() => undefined)
  }
  return () => {
    if (videos.get(sessionId) === video) videos.delete(sessionId)
  }
}

function publishStats(sessionId: string, pc: RTCPeerConnection): void {
  if (!lives.has(sessionId)) return
  void pc
    .getStats()
    .then((report) => {
      if (!lives.has(sessionId)) return
      const stats = readWebrtcStats(report)
      setWebrtcStats(sessionId, stats)
      sink?.stats(sessionId, stats)
    })
    .catch(() => undefined)
}

function watchConnection(sessionId: string, pc: RTCPeerConnection): void {
  const publish = (): void => {
    if (!lives.has(sessionId)) return
    if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed') {
      sink?.status(sessionId, '连接失败：ICE 协商失败', false)
      return
    }
    if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed' || pc.connectionState === 'connected') {
      sink?.status(sessionId, '已连接', true)
    }
  }
  pc.addEventListener('iceconnectionstatechange', publish)
  pc.addEventListener('connectionstatechange', publish)
}

function createPeer(sessionId: string): RTCPeerConnection {
  stopWebrtcPlayback(sessionId)
  const pc = new RTCPeerConnection()
  const live: LiveSession = { pc, timer: 0, localTracks: [], stream: null }
  lives.set(sessionId, live)
  pc.ontrack = (event) => {
    const [existing] = event.streams
    attachStream(sessionId, existing ?? new MediaStream([event.track]))
  }
  watchConnection(sessionId, pc)
  publishStats(sessionId, pc)
  live.timer = window.setInterval(() => publishStats(sessionId, pc), 1000)
  return pc
}

export function stopWebrtcPlayback(sessionId: string): void {
  const live = lives.get(sessionId)
  setWebrtcStats(sessionId, null)
  if (!live) return
  lives.delete(sessionId)
  window.clearInterval(live.timer)
  live.pc.ontrack = null
  live.pc.close()
  for (const track of live.localTracks) track.stop()
  const video = videos.get(sessionId)
  if (video) video.srcObject = null
  if (live.resource) void fetch(live.resource, { method: 'DELETE' }).catch(() => undefined)
}

export function stopAllWebrtc(): void {
  for (const sessionId of [...lives.keys()]) stopWebrtcPlayback(sessionId)
}

async function openCamera(): Promise<MediaStream | { message: string }> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return { message: '当前环境没有摄像头接口，WHIP 需要发送画面。可以改用手动 SDP。' }
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
  } catch {
    try {
      return await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
    } catch {
      return { message: '无法打开本机摄像头，WHIP 需要发送画面。可以改用手动 SDP。' }
    }
  }
}

export async function connectWebrtc(input: {
  sessionId: string
  mode: 'whip' | 'whep'
  url: string
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const pc = createPeer(input.sessionId)
  const live = lives.get(input.sessionId)
  if (!live) return { ok: false, message: '无法创建 WebRTC 连接' }
  try {
    if (input.mode === 'whip') {
      const camera = await openCamera()
      if (!(camera instanceof MediaStream)) {
        stopWebrtcPlayback(input.sessionId)
        return { ok: false, message: camera.message }
      }
      live.localTracks = [...camera.getTracks()]
      for (const track of live.localTracks) pc.addTrack(track, camera)
      attachStream(input.sessionId, camera)
    } else {
      pc.addTransceiver('video', { direction: 'recvonly' })
      pc.addTransceiver('audio', { direction: 'recvonly' })
    }
    const offer = await pc.createOffer()
    if (!lives.has(input.sessionId)) return { ok: false, message: '已断开' }
    await pc.setLocalDescription(offer)
    await waitForLocalIce(pc, input.sessionId)
    if (!lives.has(input.sessionId)) return { ok: false, message: '已断开' }
    const exchanged = await exchangeWebrtcSdp({
      mode: input.mode,
      url: input.url,
      offer: pc.localDescription?.sdp ?? '',
      fetchImpl: fetchWithTimeout
    })
    if (!lives.has(input.sessionId)) return { ok: false, message: '已断开' }
    if (!exchanged.ok || exchanged.mode === 'manual') {
      const message = exchanged.ok ? '没有返回有效的 SDP' : exchanged.message
      stopWebrtcPlayback(input.sessionId)
      return { ok: false, message }
    }
    await pc.setRemoteDescription({ type: 'answer', sdp: exchanged.answer })
    if (!lives.has(input.sessionId)) return { ok: false, message: '已断开' }
    live.resource = exchanged.resource
    return { ok: true }
  } catch (error) {
    if (!lives.has(input.sessionId)) return { ok: false, message: '已断开' }
    stopWebrtcPlayback(input.sessionId)
    const detail = error instanceof Error && error.message ? error.message : '协商失败'
    return { ok: false, message: `连接失败：${detail}` }
  }
}

export async function createManualOffer(sessionId: string): Promise<{ ok: true; sdp: string } | { ok: false; message: string }> {
  const pc = createPeer(sessionId)
  try {
    pc.addTransceiver('video', { direction: 'recvonly' })
    pc.addTransceiver('audio', { direction: 'recvonly' })
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    if (!lives.has(sessionId)) return { ok: false, message: '已断开' }
    await waitForLocalIce(pc, sessionId)
    if (!lives.has(sessionId)) return { ok: false, message: '已断开' }
    const sdp = pc.localDescription?.sdp ?? ''
    if (!sdp) {
      stopWebrtcPlayback(sessionId)
      return { ok: false, message: '无法生成本机 SDP' }
    }
    sink?.status(sessionId, '已生成本机 Offer，等待远端 Answer', false)
    return { ok: true, sdp }
  } catch {
    if (lives.has(sessionId)) stopWebrtcPlayback(sessionId)
    return { ok: false, message: '无法生成本机 SDP' }
  }
}

export async function applyManualSdp(
  sessionId: string,
  remoteSdp: string
): Promise<{ ok: true; sdp: string } | { ok: false; message: string }> {
  const remote = readRemoteSdp(remoteSdp)
  if (!remote.ok) return remote
  const existing = lives.get(sessionId)
  if (existing?.pc.localDescription) {
    try {
      await existing.pc.setRemoteDescription({ type: 'answer', sdp: remote.sdp })
      if (!lives.has(sessionId)) return { ok: false, message: '已断开' }
      sink?.status(sessionId, '正在连接', false)
      return { ok: true, sdp: existing.pc.localDescription.sdp }
    } catch {
      return { ok: false, message: '远端 SDP 无法作为 Answer 应用。本机已经生成 Offer 时，请粘贴对端的 Answer。' }
    }
  }
  const created = !existing
  const pc = existing?.pc ?? createPeer(sessionId)
  try {
    await pc.setRemoteDescription({ type: 'offer', sdp: remote.sdp })
    const answer = await pc.createAnswer()
    await pc.setLocalDescription(answer)
    if (!lives.has(sessionId)) return { ok: false, message: '已断开' }
    await waitForLocalIce(pc, sessionId)
    if (!lives.has(sessionId)) return { ok: false, message: '已断开' }
    sink?.status(sessionId, '正在连接', false)
    return { ok: true, sdp: pc.localDescription?.sdp ?? '' }
  } catch {
    if (created && lives.has(sessionId)) stopWebrtcPlayback(sessionId)
    return { ok: false, message: '远端 SDP 无法作为 Offer 应用' }
  }
}
