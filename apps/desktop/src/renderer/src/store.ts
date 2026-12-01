import { useEffect, useState } from 'react'
import { createEmptyWorkspace, type PluginSnapshot, type Session, type SessionKind, type WorkspaceFile } from '@aiotdebug/shared'
import { SESSION_KIND_LABEL } from './labels'

const NOT_INSTALLED: PluginSnapshot = {
  licenseLabel: '未安装',
  exporterLabel: '未安装'
}

function clampWidth(width: number): number {
  return Math.min(480, Math.max(220, Math.round(width)))
}

export function useWorkspace() {
  const [file, setFile] = useState<WorkspaceFile>(() => createEmptyWorkspace())
  const [kind, setKind] = useState<SessionKind>('serial')
  const [plugins, setPlugins] = useState<PluginSnapshot>(NOT_INSTALLED)
  const [status, setStatus] = useState('尚未打开工程')

  useEffect(() => {
    let cancelled = false
    window.desktop
      .getPluginStatus()
      .then((snapshot) => {
        if (!cancelled) setPlugins(snapshot)
      })
      .catch(() => {
        if (!cancelled) setPlugins(NOT_INSTALLED)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const active = file.sessions.find((session) => session.id === file.layout.activeSessionId) ?? null

  function createSession(): void {
    setFile((current) => {
      const count = current.sessions.filter((session) => session.kind === kind).length + 1
      const session: Session = {
        id: crypto.randomUUID(),
        title: `${SESSION_KIND_LABEL[kind]} ${count}`,
        kind
      }
      return {
        ...current,
        sessions: [...current.sessions, session],
        layout: { ...current.layout, activeSessionId: session.id }
      }
    })
    setStatus('已新建占位会话')
  }

  function activate(id: string): void {
    setFile((current) => ({
      ...current,
      layout: { ...current.layout, activeSessionId: id }
    }))
  }

  function renameSession(id: string, title: string): void {
    setFile((current) => ({
      ...current,
      sessions: current.sessions.map((session) => (session.id === id ? { ...session, title } : session))
    }))
  }

  function closeSession(id: string): void {
    setFile((current) => {
      const index = current.sessions.findIndex((session) => session.id === id)
      const sessions = current.sessions.filter((session) => session.id !== id)
      let activeSessionId = current.layout.activeSessionId
      if (activeSessionId === id) {
        activeSessionId = sessions[index - 1]?.id ?? sessions[index]?.id ?? null
      }
      return {
        ...current,
        sessions,
        layout: { ...current.layout, activeSessionId }
      }
    })
  }

  function setWidth(side: 'left' | 'right', width: number): void {
    const next = clampWidth(width)
    setFile((current) => ({
      ...current,
      layout: {
        ...current.layout,
        leftWidth: side === 'left' ? next : current.layout.leftWidth,
        rightWidth: side === 'right' ? next : current.layout.rightWidth
      }
    }))
  }

  async function save(): Promise<void> {
    const payload: WorkspaceFile = {
      ...file,
      sessions: file.sessions.map((session) => ({
        ...session,
        title: session.title.trim() || '未命名会话'
      }))
    }
    setFile(payload)
    const result = await window.desktop.saveWorkspace(payload)
    if (result.ok && result.filePath) {
      setStatus(`已保存 ${result.filePath}`)
      return
    }
    setStatus(result.message ?? '已取消保存')
  }

  async function open(): Promise<void> {
    const result = await window.desktop.openWorkspace()
    if (result.ok && result.file) {
      setFile(result.file)
      setStatus('已打开工程')
      return
    }
    if (result.message) setStatus(result.message)
  }

  return {
    file,
    kind,
    setKind,
    plugins,
    status,
    active,
    createSession,
    activate,
    renameSession,
    closeSession,
    setWidth,
    save,
    open
  }
}
