import type { PointerEvent as ReactPointerEvent } from 'react'
import { useEffect, useState } from 'react'
import { Button, Dialog, Empty, Input, Select, Tabs } from 'tdesign-react'
import { isByteKind, isMediaKind } from '@aiotdebug/shared'
import { ByteBench } from './byte-bench'
import { MediaBench } from './media-bench'
import { OnvifBench } from './onvif-bench'
import { WebrtcBench } from './webrtc-bench'
import { AI_ENTRIES, SESSION_KIND_LABEL, SESSION_KIND_OPTIONS } from './labels'
import { Logo, ScopeBackdrop } from './mark'
import { useWorkspace } from './store'
import { applyTheme, readTheme, writeTheme, type ThemeMode } from './theme'
import { TitleBar } from './title-bar'

export function App() {
  const workspace = useWorkspace()
  const { file, active } = workspace
  const [theme, setTheme] = useState<ThemeMode>(() => readTheme())
  const [noticesOpen, setNoticesOpen] = useState(false)
  const [notices, setNotices] = useState('')

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  async function showNotices(): Promise<void> {
    const text = window.desktop ? await window.desktop.getOpenSourceNotices() : '当前环境读不到开源声明。'
    setNotices(text)
    setNoticesOpen(true)
  }

  function toggleTheme(): void {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    writeTheme(next)
  }

  function startResize(side: 'left' | 'right', event: ReactPointerEvent<HTMLDivElement>): void {
    const startX = event.clientX
    const startWidth = side === 'left' ? file.layout.leftWidth : file.layout.rightWidth
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)

    const onMove = (moveEvent: PointerEvent): void => {
      const delta = moveEvent.clientX - startX
      const width = side === 'left' ? startWidth + delta : startWidth - delta
      workspace.setWidth(side, width)
    }
    const onUp = (): void => {
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onUp)
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onUp)
  }

  return (
    <div className="app-shell">
      <TitleBar
        status={workspace.status}
        theme={theme}
        onOpen={() => void workspace.open()}
        onSave={() => void workspace.save()}
        onToggleTheme={toggleTheme}
      />
      <div className="workbench">
        <ScopeBackdrop />
        <section className="pane pane-side" style={{ width: file.layout.leftWidth }}>
          <h2 className="pane-title">连接中心</h2>
          <label className="field">
            <span>协议</span>
            <Select
              value={workspace.kind}
              popupProps={{ attach: () => document.body, overlayInnerStyle: { maxHeight: 420 } }}
              options={SESSION_KIND_OPTIONS.map((item) => ({ label: SESSION_KIND_LABEL[item], value: item }))}
              onChange={(value) => workspace.setKind(value as typeof workspace.kind)}
            />
          </label>
          <Button theme="primary" block onClick={workspace.createSession}>
            新建会话
          </Button>
          <p className="hint">串口、TCP、UDP、WebSocket 和 MQTT 可以收发。RTSP、RTMP 和 WebRTC 可以播放。ONVIF 扫描后把地址写入 RTSP 会话。连接参数会写入工程，重新打开后不会自动重连。</p>
        </section>
        <div role="separator" aria-orientation="vertical" aria-label="调整连接中心宽度" className="splitter" onPointerDown={(event) => startResize('left', event)} />
        <main className="pane pane-main">
          {file.sessions.length > 0 && (
            <div className="session-tabs">
              <Tabs
                value={file.layout.activeSessionId ?? file.sessions[0]?.id}
                onChange={(value) => workspace.activate(String(value))}
                onRemove={({ value }) => workspace.closeSession(String(value))}
              >
                {file.sessions.map((session) => (
                  <Tabs.TabPanel key={session.id} value={session.id} label={session.title.trim() || '未命名会话'} removable destroyOnHide={false} />
                ))}
              </Tabs>
            </div>
          )}
          <div className="stage">
            {active ? (
              isByteKind(active.kind) ? (
                <ByteBench workspace={workspace} />
              ) : isMediaKind(active.kind) ? (
                <MediaBench key={active.id} workspace={workspace} />
              ) : active.kind === 'onvif' ? (
                <OnvifBench key={active.id} workspace={workspace} />
              ) : active.kind === 'webrtc' ? (
                <WebrtcBench key={active.id} workspace={workspace} />
              ) : (
                <>
                  <label className="inline-field">
                    <span>名称</span>
                    <Input
                      value={active.title}
                      onChange={(value) => workspace.renameSession(active.id, value)}
                      onBlur={(value) => workspace.renameSession(active.id, value.trim() || '未命名会话')}
                    />
                  </label>
                  <Empty title="当前协议尚未接入" description="选择后不会建立连接。" />
                </>
              )
            ) : (
              <Empty title="还没有会话" description="在左侧选择协议，然后新建会话。" />
            )}
          </div>
        </main>
        <div role="separator" aria-orientation="vertical" aria-label="调整 AI 面板宽度" className="splitter" onPointerDown={(event) => startResize('right', event)} />
        <aside className="pane pane-side pane-ai" style={{ width: file.layout.rightWidth }}>
          <header className="ai-head">
            <Logo size={36} />
            <div>
              <h2 className="pane-title">AI 副驾驶</h2>
              <p className="hint">选中中间的字节，这里负责读懂它。</p>
            </div>
          </header>
          <svg className="ai-trace" viewBox="0 0 280 28" aria-hidden="true">
            <path d="M0 16h36l14-10 16 18 14-12 18 8h182" />
          </svg>
          <p className="ai-selection">
            {workspace.selection
              ? `待解析：${workspace.file.sessions.find((item) => item.id === workspace.selection?.sessionId)?.title.trim() || '未命名会话'}，第 ${workspace.selection.startOffset} 到 ${workspace.selection.endOffset} 字节`
              : '先在中间点一行字节，这里才会有东西可解析。'}
          </p>
          <div className="ai-list">
            {AI_ENTRIES.map((entry) => (
              <button key={entry.name} type="button" className="ai-entry" disabled>
                <span>{entry.name}</span>
                <small>{entry.detail}</small>
              </button>
            ))}
          </div>
          <p className="hint">入口还没接上。选区会留在这里，接上之后直接用。</p>
          <dl className="meta-list">
            <div>
              <dt>报告导出</dt>
              <dd>{workspace.plugins.exporterLabel}</dd>
            </div>
            <div>
              <dt>License</dt>
              <dd>{workspace.plugins.licenseLabel}</dd>
            </div>
            <div>
              <dt>模型</dt>
              <dd>{file.model.name || '未配置'}</dd>
            </div>
            <div>
              <dt>Ollama</dt>
              <dd>{file.model.ollamaBaseUrl}</dd>
            </div>
            <div>
              <dt>开源组件</dt>
              <dd>
                <button type="button" className="text-button" onClick={() => void showNotices()}>
                  查看声明
                </button>
              </dd>
            </div>
          </dl>
        </aside>
      </div>
      <Dialog header="开源声明" visible={noticesOpen} width="720px" footer={false} placement="center" onClose={() => setNoticesOpen(false)}>
        <pre className="notices-body">{notices}</pre>
      </Dialog>
    </div>
  )
}
