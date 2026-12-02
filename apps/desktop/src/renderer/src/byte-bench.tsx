import { useEffect, useState } from 'react'
import { Button, Input, Radio, Select, Tag } from 'tdesign-react'
import { BYTE_ENCODINGS, defaultConnection, isByteKind, type ByteEncoding, type ByteRecordView } from '@aiotdebug/shared'
import { formatBytes, formatTimestamp, matchLine } from '@aiotdebug/protocol/view'
import { ConnectionForm } from './connection-form'
import type { WorkspaceController } from './store'
import { VirtualList } from './virtual-list'

const ROW_HEIGHT = 32

const ENCODING_LABEL: Record<ByteEncoding, string> = {
  hex: 'Hex',
  ascii: 'ASCII',
  utf8: 'UTF-8'
}

export function ByteBench({ workspace }: { workspace: WorkspaceController }) {
  const session = workspace.active
  const [view, setView] = useState<ByteEncoding>('hex')
  const [pattern, setPattern] = useState('')
  const [draft, setDraft] = useState('')
  const [remoteId, setRemoteId] = useState('')
  const [anchor, setAnchor] = useState<{ start: number; end: number } | null>(null)
  const sessionId = session?.id

  useEffect(() => {
    setAnchor(null)
    setRemoteId('')
  }, [sessionId])

  if (!session || !isByteKind(session.kind)) return null
  const currentSession = session

  const connection = currentSession.connection ?? defaultConnection(currentSession.kind) ?? {}
  const runtime = workspace.activeRuntime
  const encoding = connection.encoding ?? 'hex'
  const regex = matchLine(pattern, '')
  const regexInvalid = pattern !== '' && regex === null
  const chosenRemote = runtime.remotes.includes(remoteId) ? remoteId : (runtime.remotes[0] ?? '')
  const showRemote = currentSession.kind === 'tcp-server' || currentSession.kind === 'udp' || currentSession.kind === 'ws-server'
  const selection = workspace.selection

  function onRowClick(record: ByteRecordView, shift: boolean): void {
    const start = record.offset
    const end = record.offset + record.bytes.byteLength
    if (shift && anchor) {
      workspace.selectBytes({
        sessionId: currentSession.id,
        startOffset: Math.min(anchor.start, start),
        endOffset: Math.max(anchor.end, end)
      })
      return
    }
    setAnchor({ start, end })
    workspace.selectBytes({ sessionId: currentSession.id, startOffset: start, endOffset: end })
  }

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
        <ConnectionForm kind={currentSession.kind} connection={connection} onChange={(patch) => workspace.updateConnection(currentSession.id, patch)} />
        <div className="stage-actions">
          <Button theme="primary" disabled={runtime.status === '正在连接'} onClick={() => void (runtime.connected ? workspace.disconnect() : workspace.connect())}>
            {runtime.connected ? '断开' : '连接'}
          </Button>
          <Tag theme={runtime.connected ? 'success' : 'default'} variant="light">
            {runtime.status}
          </Tag>
        </div>
      </div>
      <div className="byte-log">
        <div className="log-toolbar">
          <Radio.Group size="small" variant="default-filled" value={view} onChange={(value) => setView(value as ByteEncoding)}>
            {BYTE_ENCODINGS.map((item) => (
              <Radio.Button key={item} value={item}>
                {ENCODING_LABEL[item]}
              </Radio.Button>
            ))}
          </Radio.Group>
          <div className="log-filter">
            <Input
              size="small"
              value={pattern}
              placeholder="正则高亮，不删除数据"
              status={regexInvalid ? 'warning' : 'default'}
              tips={regexInvalid ? '正则无效，原始数据仍全部保留' : undefined}
              onChange={setPattern}
            />
          </div>
          <span className="stage-stat">累计 {runtime.totalBytes}</span>
          <span className="stage-stat">{runtime.records.length} 条</span>
          {runtime.droppedRecords > 0 && (
            <Tag size="small" theme="warning" variant="light">
              已丢弃 {runtime.droppedRecords}
            </Tag>
          )}
        </div>
        <div className="log-columns" aria-hidden="true">
          <span>方向</span>
          <span>时间</span>
          <span>对端</span>
          <span>位置</span>
          <span>内容</span>
        </div>
        <div className="log-body">
          {runtime.records.length === 0 ? (
            <p className="hint log-empty">还没有字节。连接后发送或等待对端数据。</p>
          ) : (
            <VirtualList
              count={runtime.records.length}
              rowHeight={ROW_HEIGHT}
              className="byte-scroll"
              renderRow={(index) => {
                const record = runtime.records[index]
                if (!record) return null
                const direction = record.direction === 'in' ? '接收' : '发送'
                const text = formatBytes(record.bytes, view)
                const line = `${direction} ${formatTimestamp(record.timestampMs)} ${record.remoteId} ${text}`
                const matched = pattern ? matchLine(pattern, line) === true : false
                const end = record.offset + record.bytes.byteLength
                const selected = selection?.sessionId === currentSession.id && record.offset < selection.endOffset && end > selection.startOffset
                return (
                  <button
                    key={record.seq}
                    type="button"
                    className={`byte-row${matched ? ' is-match' : ''}${selected ? ' is-selected' : ''}`}
                    onClick={(event) => onRowClick(record, event.shiftKey)}
                  >
                    <span className={record.direction === 'in' ? 'byte-in' : 'byte-out'}>{direction}</span>
                    <span className="byte-meta">{formatTimestamp(record.timestampMs)}</span>
                    <span className="byte-meta">{record.remoteId}</span>
                    <span className="byte-meta">{end}</span>
                    <span className="byte-payload">{text}</span>
                  </button>
                )
              }}
            />
          )}
        </div>
        <div className="send-bar">
          <div className="send-encoding">
            <Select
              popupProps={{ attach: () => document.body }}
              value={encoding}
              options={BYTE_ENCODINGS.map((item) => ({ label: ENCODING_LABEL[item], value: item }))}
              onChange={(value) => workspace.updateConnection(currentSession.id, { encoding: value as ByteEncoding })}
            />
          </div>
          {showRemote && (
            <div className="send-remote">
              <Select
                popupProps={{ attach: () => document.body }}
                value={chosenRemote}
                placeholder="远端"
                options={runtime.remotes.length === 0 ? [{ label: '等待对端', value: '' }] : runtime.remotes.map((remote) => ({ label: remote, value: remote }))}
                onChange={(value) => setRemoteId(String(value))}
              />
            </div>
          )}
          <div className="send-draft">
            <Input value={draft} placeholder={encoding === 'hex' ? '发送内容，例如 0A 0B 0C' : '发送内容'} onChange={setDraft} />
          </div>
          <Button
            onClick={() =>
              void workspace.sendBytes(draft, encoding, currentSession.kind === 'mqtt' ? connection.topic : showRemote ? chosenRemote || undefined : undefined)
            }
          >
            发送
          </Button>
        </div>
      </div>
    </div>
  )
}
