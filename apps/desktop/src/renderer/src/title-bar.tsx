import { useEffect, useState } from 'react'
import { CloseIcon, FullscreenExitIcon, MinusIcon, ModeDarkIcon, RectangleIcon, SunnyIcon } from 'tdesign-icons-react'
import { Button, Tag } from 'tdesign-react'
import { Logo } from './mark'
import type { ThemeMode } from './theme'

export function TitleBar(props: {
  status: string
  theme: ThemeMode
  onOpen: () => void
  onSave: () => void
  onToggleTheme: () => void
}) {
  const [maximized, setMaximized] = useState(false)
  const nextThemeLabel = props.theme === 'dark' ? '切换到浅色' : '切换到深色'

  useEffect(() => {
    if (!window.desktop) return
    let cancelled = false
    void window.desktop.isWindowMaximized().then((value) => {
      if (!cancelled) setMaximized(value)
    })
    return window.desktop.onWindowMaximized((value) => {
      if (!cancelled) setMaximized(value)
    })
  }, [])

  return (
    <header className="titlebar">
      <div className="brand" onDoubleClick={() => window.desktop?.toggleMaximizeWindow()}>
        <Logo />
        <span>AIOT 调试工作站</span>
      </div>
      <div className="title-status" onDoubleClick={() => window.desktop?.toggleMaximizeWindow()}>
        <Tag theme="primary" variant="light" size="small">
          {props.status}
        </Tag>
      </div>
      <div className="title-actions no-drag">
        <Button size="small" variant="outline" onClick={props.onOpen}>
          打开工程
        </Button>
        <Button size="small" theme="primary" onClick={props.onSave}>
          保存工程
        </Button>
      </div>
      <div className="window-controls no-drag">
        <button type="button" aria-label={nextThemeLabel} onClick={props.onToggleTheme}>
          {props.theme === 'dark' ? <SunnyIcon size="16" /> : <ModeDarkIcon size="16" />}
        </button>
        <button type="button" aria-label="最小化" onClick={() => window.desktop?.minimizeWindow()}>
          <MinusIcon size="16" />
        </button>
        <button type="button" aria-label={maximized ? '还原' : '最大化'} onClick={() => window.desktop?.toggleMaximizeWindow()}>
          {maximized ? <FullscreenExitIcon size="14" /> : <RectangleIcon size="12" />}
        </button>
        <button type="button" className="close" aria-label="关闭" onClick={() => window.desktop?.closeWindow()}>
          <CloseIcon size="16" />
        </button>
      </div>
    </header>
  )
}
