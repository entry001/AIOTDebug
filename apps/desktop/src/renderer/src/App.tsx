import type { PointerEvent as ReactPointerEvent } from 'react'
import { AI_ENTRIES, SESSION_KIND_LABEL, SESSION_KIND_OPTIONS } from './labels'
import { useWorkspace } from './store'

export function App() {
  const workspace = useWorkspace()
  const { file, active } = workspace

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
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <header className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
        <h1 className="text-base font-semibold">AIOT 调试工作站</h1>
        <button type="button" className="rounded bg-slate-800 px-3 py-1.5 text-sm hover:bg-slate-700" onClick={() => void workspace.open()}>
          打开工程
        </button>
        <button type="button" className="rounded bg-sky-700 px-3 py-1.5 text-sm hover:bg-sky-600" onClick={() => void workspace.save()}>
          保存工程
        </button>
        <p className="truncate text-sm text-slate-400" aria-live="polite">
          {workspace.status}
        </p>
      </header>

      <div className="flex min-h-0 flex-1 overflow-x-auto">
        <section className="flex shrink-0 flex-col gap-4 border-r border-slate-800 bg-slate-900 p-4" style={{ width: file.layout.leftWidth }}>
          <h2 className="text-sm font-semibold text-slate-300">连接中心</h2>
          <label className="flex flex-col gap-2 text-sm">
            协议
            <select
              className="rounded border border-slate-700 bg-slate-950 px-2 py-2"
              value={workspace.kind}
              onChange={(event) => workspace.setKind(event.target.value as typeof workspace.kind)}
            >
              {SESSION_KIND_OPTIONS.map((item) => (
                <option key={item} value={item}>
                  {SESSION_KIND_LABEL[item]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="rounded bg-sky-700 px-3 py-2 text-sm hover:bg-sky-600" onClick={workspace.createSession}>
            新建会话
          </button>
          <p className="text-xs leading-5 text-slate-400">占位连接，只记录协议和标题，不会真正收发。</p>
        </section>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="调整连接中心宽度"
          className="w-1 shrink-0 cursor-col-resize bg-slate-800 hover:bg-sky-500"
          onPointerDown={(event) => startResize('left', event)}
        />

        <main className="flex min-w-60 flex-1 flex-col">
          <div className="border-b border-slate-800 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-300">工作台</h2>
          </div>
          <div className="flex gap-2 overflow-x-auto border-b border-slate-800 px-3 py-2" role="tablist" aria-label="会话标签">
            {file.sessions.length === 0 && <span className="text-sm text-slate-500">还没有会话</span>}
            {file.sessions.map((session) => {
              const selected = session.id === file.layout.activeSessionId
              return (
                <div key={session.id} className={`flex items-center rounded ${selected ? 'bg-slate-800' : 'bg-slate-900'}`}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className="px-3 py-1.5 text-sm"
                    onClick={() => workspace.activate(session.id)}
                  >
                    {session.title.trim() || '未命名会话'}
                  </button>
                  <button type="button" className="px-2 text-slate-400 hover:text-white" aria-label={`关闭${session.title.trim() || '未命名会话'}`} onClick={() => workspace.closeSession(session.id)}>
                    ×
                  </button>
                </div>
              )
            })}
          </div>
          <div className="flex flex-1 flex-col gap-4 p-6">
            {active ? (
              <>
                <label className="flex max-w-md flex-col gap-2 text-sm">
                  会话名称
                  <input
                    className="rounded border border-slate-700 bg-slate-900 px-3 py-2"
                    value={active.title}
                    onChange={(event) => workspace.renameSession(active.id, event.target.value)}
                    onBlur={(event) => workspace.renameSession(active.id, event.currentTarget.value.trim() || '未命名会话')}
                  />
                </label>
                <p className="text-sm text-slate-300">协议：{SESSION_KIND_LABEL[active.kind]}</p>
                <div className="rounded border border-dashed border-slate-700 p-6 text-sm leading-6 text-slate-400">
                  当前会话尚未连接。这一阶段只保留占位，不会收发数据。
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-400">在左侧选择协议并新建会话。</p>
            )}
          </div>
        </main>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="调整 AI 面板宽度"
          className="w-1 shrink-0 cursor-col-resize bg-slate-800 hover:bg-sky-500"
          onPointerDown={(event) => startResize('right', event)}
        />

        <aside className="flex shrink-0 flex-col gap-3 border-l border-slate-800 bg-slate-900 p-4" style={{ width: file.layout.rightWidth }}>
          <h2 className="text-sm font-semibold text-slate-300">AI 面板</h2>
          {AI_ENTRIES.map((entry) => (
            <button key={entry} type="button" className="rounded border border-slate-700 px-3 py-2 text-left text-sm text-slate-500" disabled>
              {entry}
            </button>
          ))}
          <p className="text-xs text-slate-500">这些入口当前不可用。</p>
          <dl className="mt-2 space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt>报告导出</dt>
              <dd>{workspace.plugins.exporterLabel}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>License</dt>
              <dd>{workspace.plugins.licenseLabel}</dd>
            </div>
            <div className="flex justify-between gap-3 text-slate-400">
              <dt>模型</dt>
              <dd className="truncate">{file.model.name || '未配置'}</dd>
            </div>
            <div className="flex flex-col gap-1 text-slate-400">
              <dt>Ollama</dt>
              <dd className="truncate">{file.model.ollamaBaseUrl}</dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  )
}
