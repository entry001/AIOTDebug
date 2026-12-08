import { useEffect, useRef, useState } from 'react'
import { Button, Input, Radio, Select, Tag } from 'tdesign-react'
import type { WebrtcSignaling } from '@aiotdebug/shared'
import type { WorkspaceController } from './store'
import { applyManualSdp, bindWebrtcVideo, connectWebrtc, createManualOffer, currentLocalSdp } from './webrtc-playback'

const menuProps = { attach: () => document.body, overlayInnerStyle: { maxHeight: 320 } }

function readSignaling(value: string | undefined): WebrtcSignaling {
  if (value === 'whip' || value === 'manual') return value
  return 'whep'
}

export function WebrtcBench({ workspace }: { workspace: WorkspaceController }) {
  const session = workspace.active
  const sessionId = session?.id
  const videoRef = useRef<HTMLVideoElement>(null)
  const [page, setPage] = useState<'picture' | 'data'>('picture')
  const [localSdp, setLocalSdp] = useState('')
  const [remoteSdp, setRemoteSdp] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  useEffect(() => {
    const video = videoRef.current
    if (!sessionId || !video) return
    return bindWebrtcVideo(sessionId, video)
  }, [sessionId])

  useEffect(() => {
    if (!sessionId) return
    const existing = currentLocalSdp(sessionId)
    if (existing) setLocalSdp(existing)
  }, [sessionId])

  if (!session || session.kind !== 'webrtc' || !sessionId) return null
  const current = session
  const runtime = workspace.activeRuntime
  const signaling = readSignaling(current.connection?.signaling)
  const stats = runtime.webrtcStats
  const connecting = runtime.status === '正在连接'
  const pictureMessage = !runtime.connected && runtime.status !== '未连接' && runtime.status !== '已断开' ? runtime.status : null

  async function runExclusive(task: () => Promise<void>): Promise<void> {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      await task()
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  async function connect(): Promise<void> {
    if (signaling === 'manual') return
    await runExclusive(async () => {
      workspace.setSessionStatus(current.id, '正在连接', false)
      const result = await connectWebrtc({ sessionId: current.id, mode: signaling, url: current.connection?.url ?? '' })
      if (!result.ok && result.message !== '已断开') workspace.setSessionStatus(current.id, result.message, false)
    })
  }

  async function makeOffer(): Promise<void> {
    await runExclusive(async () => {
      const result = await createManualOffer(current.id)
      if (!result.ok) {
        if (result.message !== '已断开') workspace.setSessionStatus(current.id, result.message, false)
        return
      }
      setLocalSdp(result.sdp)
    })
  }

  async function applyRemote(): Promise<void> {
    await runExclusive(async () => {
      const result = await applyManualSdp(current.id, remoteSdp)
      if (!result.ok) {
        if (result.message !== '已断开') workspace.setSessionStatus(current.id, result.message, false)
        return
      }
      setLocalSdp(result.sdp)
    })
  }

  return (
    <div className="stage-fill">
      <div className="stage-band">
        <label className="field session-name">
          <span>名称</span>
          <Input
            value={current.title}
            onChange={(value) => workspace.renameSession(current.id, value)}
            onBlur={(value) => workspace.renameSession(current.id, value.trim() || '未命名会话')}
          />
        </label>
        <label className="field">
          <span>信令</span>
          <Select
            popupProps={menuProps}
            value={signaling}
            options={[
              { label: 'WHEP', value: 'whep' },
              { label: 'WHIP', value: 'whip' },
              { label: '手动 SDP', value: 'manual' }
            ]}
            onChange={(value) => workspace.updateConnection(current.id, { signaling: readSignaling(String(value)) })}
          />
        </label>
        {signaling === 'manual' ? null : (
          <label className="field field-grow">
            <span>{signaling === 'whip' ? 'WHIP 地址' : 'WHEP 地址'}</span>
            <Input
              value={current.connection?.url ?? ''}
              placeholder={signaling === 'whip' ? 'http://127.0.0.1:8889/live/whip' : 'http://127.0.0.1:8889/live/whep'}
              onChange={(url) => workspace.updateConnection(current.id, { url })}
            />
          </label>
        )}
        <div className="stage-actions">
          {signaling === 'manual' ? (
            <>
              <Button theme="primary" disabled={busy} onClick={() => void makeOffer()}>
                生成本机 Offer
              </Button>
              <Button disabled={busy} onClick={() => void applyRemote()}>
                应用远端 SDP
              </Button>
            </>
          ) : (
            <Button theme="primary" disabled={busy} onClick={() => void (runtime.connected || connecting ? workspace.disconnect() : connect())}>
              {runtime.connected || connecting ? '断开' : '连接'}
            </Button>
          )}
          {signaling === 'manual' ? (
            <Button disabled={busy} onClick={() => void workspace.disconnect()}>
              断开
            </Button>
          ) : null}
          <Tag theme={runtime.connected ? 'success' : 'default'} variant="light">
            {runtime.status}
          </Tag>
        </div>
      </div>
      {signaling === 'manual' ? <p className="hint">手动 SDP 不访问 WHIP 或 WHEP。先生成本机 Offer，或直接粘贴远端 Offer。</p> : null}
      <div className="log-toolbar">
        <Radio.Group size="small" variant="default-filled" value={page} onChange={(value) => setPage(value === 'data' ? 'data' : 'picture')}>
          <Radio.Button value="picture">画面</Radio.Button>
          <Radio.Button value="data">数据</Radio.Button>
        </Radio.Group>
      </div>
      {signaling === 'manual' && page === 'picture' ? (
        <div className="sdp-grid">
          <label className="field">
            <span>本机 SDP</span>
            <textarea className="sdp-input" readOnly value={localSdp} />
          </label>
          <label className="field">
            <span>远端 SDP</span>
            <textarea className="sdp-input" value={remoteSdp} placeholder="在这里粘贴对端的 Offer 或 Answer" onChange={(event) => setRemoteSdp(event.target.value)} />
          </label>
        </div>
      ) : null}
      <div className="media-view" hidden={page !== 'picture'}>
        <video ref={videoRef} autoPlay playsInline muted={signaling === 'whip'} />
        {pictureMessage ? <div className="media-wait">{pictureMessage}</div> : !runtime.connected ? <div className="media-wait">连接后显示画面</div> : null}
        <div className="media-overlay">
          <span>丢包 {stats ? stats.packetsLost : '—'}</span>
          <span>抖动 {stats ? `${stats.jitterMs} ms` : '—'}</span>
          <span>解码帧 {stats ? stats.framesDecoded : '—'}</span>
          <span>卡顿 {stats ? stats.freezeCount : '—'}</span>
        </div>
      </div>
      <div className="media-data" hidden={page !== 'data'}>
        {stats ? (
          <dl className="device-meta">
            <div>
              <dt>丢包</dt>
              <dd>{stats.packetsLost}</dd>
            </div>
            <div>
              <dt>抖动</dt>
              <dd>{stats.jitterMs} ms</dd>
            </div>
            <div>
              <dt>解码帧</dt>
              <dd>{stats.framesDecoded}</dd>
            </div>
            <div>
              <dt>卡顿</dt>
              <dd>{stats.freezeCount}</dd>
            </div>
          </dl>
        ) : (
          <p className="hint log-empty">还没有统计。连接后从 getStats() 读取。</p>
        )}
      </div>
    </div>
  )
}
