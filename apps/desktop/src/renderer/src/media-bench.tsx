import { useEffect, useRef, useState } from 'react'
import { Button, Input, Radio, Select, Tag } from 'tdesign-react'
import { defaultConnection, isMediaKind } from '@aiotdebug/shared'
import { bindMediaCanvas, formatBitrate, formatTimestampUs, type MediaNoteKind } from './media-playback'
import type { WorkspaceController } from './store'

const menuProps = { attach: () => document.body, overlayInnerStyle: { maxHeight: 320 } }

const NOTE_LABEL: Record<MediaNoteKind, string> = {
  signal: '信令',
  stats: '统计',
  codec: '编码',
  error: '错误',
  decoder: '解码'
}

function formatClock(at: number): string {
  const date = new Date(at)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function quietStatus(status: string): boolean {
  return status === '未连接' || status === '正在连接' || status === '已连接' || status === '已断开'
}

export function MediaBench({ workspace }: { workspace: WorkspaceController }) {
  const session = workspace.active
  const sessionId = session?.id
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [page, setPage] = useState<'picture' | 'data'>('picture')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!sessionId || !canvas) return
    return bindMediaCanvas(sessionId, canvas)
  }, [sessionId])

  if (!session || !isMediaKind(session.kind)) return null
  const currentSession = session
  const connection = currentSession.connection ?? defaultConnection(currentSession.kind) ?? {}
  const runtime = workspace.activeRuntime
  const stats = runtime.mediaStats
  const pictureMessage =
    runtime.mediaFailure ??
    (!runtime.connected && !quietStatus(runtime.status) ? runtime.status : null) ??
    (runtime.connected && runtime.awaitingKeyframe ? '等待关键帧' : null)

  return (
    <div className="stage-fill">
      <div className="stage-band">
        <label className="field session-name">
          <span>名称</span>
          <Input
            value={currentSession.title}
            onChange={(value) => workspace.renameSession(currentSession.id, value)}
            onBlur={(value) => workspace.renameSession(currentSession.id, value.trim() || '未命名会话')}
          />
        </label>
        <label className="field field-grow">
          <span>地址</span>
          <Input value={connection.url ?? ''} onChange={(url) => workspace.updateConnection(currentSession.id, { url })} />
        </label>
        <label className="field">
          <span>传输</span>
          <Select
            popupProps={menuProps}
            value={connection.transport === 'udp' ? 'udp' : 'tcp'}
            options={[
              { label: 'TCP', value: 'tcp' },
              { label: 'UDP', value: 'udp' }
            ]}
            onChange={(value) => workspace.updateConnection(currentSession.id, { transport: value === 'udp' ? 'udp' : 'tcp' })}
          />
        </label>
        <label className="field">
          <span>B 帧</span>
          <Select
            popupProps={menuProps}
            value={connection.allowBFrames ? 'on' : 'off'}
            options={[
              { label: '关闭（低延迟）', value: 'off' },
              { label: '打开', value: 'on' }
            ]}
            onChange={(value) => workspace.updateConnection(currentSession.id, { allowBFrames: value === 'on' })}
          />
        </label>
        <div className="stage-actions">
          <Button
            theme="primary"
            disabled={runtime.status === '正在连接'}
            onClick={() => void (runtime.connected ? workspace.disconnect() : workspace.connect())}
          >
            {runtime.connected ? '断开' : '连接'}
          </Button>
          <Tag theme={runtime.connected ? 'success' : 'default'} variant="light">
            {runtime.status}
          </Tag>
        </div>
      </div>
      <div className="log-toolbar">
        <Radio.Group size="small" variant="default-filled" value={page} onChange={(value) => setPage(value === 'data' ? 'data' : 'picture')}>
          <Radio.Button value="picture">画面</Radio.Button>
          <Radio.Button value="data">数据</Radio.Button>
        </Radio.Group>
      </div>
      <div className="media-view" hidden={page !== 'picture'}>
        <canvas ref={canvasRef} />
        {pictureMessage ? <div className="media-wait">{pictureMessage}</div> : !runtime.connected ? <div className="media-wait">连接后显示画面</div> : null}
        <div className="media-overlay">
          <span>FPS {stats?.fps ?? '—'}</span>
          <span>码率 {formatBitrate(stats?.bitrate ?? null)}</span>
          <span>GOP {stats?.gopSize ?? '—'}</span>
          <span>关键帧间隔 {stats?.keyframeIntervalMs === null || stats?.keyframeIntervalMs === undefined ? '—' : `${stats.keyframeIntervalMs} ms`}</span>
          <span>PTS {formatTimestampUs(stats?.pts ?? null)}</span>
          <span>DTS {formatTimestampUs(stats?.dts ?? null)}</span>
        </div>
      </div>
      <div className="media-data" hidden={page !== 'data'}>
        {runtime.mediaNotes.length === 0 ? (
          <p className="hint log-empty">还没有信令、统计或错误。</p>
        ) : (
          runtime.mediaNotes.map((note) => (
            <div key={note.id} className={note.kind === 'error' ? 'media-note is-error' : 'media-note'}>
              <span>{formatClock(note.at)}</span>
              <span>{NOTE_LABEL[note.kind]}</span>
              <span>{note.text}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
