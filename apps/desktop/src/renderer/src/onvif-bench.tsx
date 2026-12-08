import { useRef, useState } from 'react'
import { Button, Input, Tag } from 'tdesign-react'
import type { OnvifDevice, OnvifDeviceInfo, OnvifProfile } from '@aiotdebug/shared'
import type { WorkspaceController } from './store'

export function OnvifBench({ workspace }: { workspace: WorkspaceController }) {
  const session = workspace.active
  const sessionId = session?.id
  const runtime = workspace.activeRuntime
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [devices, setDevices] = useState<OnvifDevice[]>([])
  const [info, setInfo] = useState<OnvifDeviceInfo | null>(null)
  const [profiles, setProfiles] = useState<OnvifProfile[]>([])
  const [mediaXAddr, setMediaXAddr] = useState('')
  const [selected, setSelected] = useState('')
  const [supportNote, setSupportNote] = useState('')

  if (!session || session.kind !== 'onvif' || !sessionId) return null
  const current = session
  const url = current.connection?.url ?? ''

  function status(message: string): void {
    workspace.setSessionStatus(current.id, message)
  }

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

  async function scan(): Promise<void> {
    if (!window.desktop) {
      status('当前环境无法扫描设备')
      return
    }
    await runExclusive(async () => {
      status('正在扫描')
      try {
        const result = await window.desktop.discoverOnvif()
        setDevices(result.devices)
        setProfiles([])
        setInfo(null)
        setSelected('')
        setMediaXAddr('')
        if (!result.ok) {
          status(result.message ?? '设备发现失败')
          return
        }
        status(result.devices.length === 0 ? '未发现设备' : `发现 ${result.devices.length} 台设备`)
      } catch {
        status('设备发现失败：请检查本机网络')
      }
    })
  }

  async function loadDevice(xaddr: string): Promise<void> {
    const target = xaddr.trim()
    if (!window.desktop) {
      status('当前环境无法读取设备')
      return
    }
    if (!target) {
      status('请先填写或选择设备地址')
      return
    }
    await runExclusive(async () => {
      status('正在读取设备')
      try {
        const result = await window.desktop.readOnvifDevice(target)
        if (!result.ok || !result.mediaXAddr || !result.profiles) {
          setProfiles([])
          setInfo(null)
          status(result.message ?? '设备请求失败')
          return
        }
        workspace.updateConnection(current.id, { url: target })
        setInfo(result.info ?? null)
        setProfiles(result.profiles)
        setMediaXAddr(result.mediaXAddr)
        setSelected(result.profiles[0]?.token ?? '')
        setSupportNote(result.forceIFrameNote ?? '')
        status(result.forceIFrameNote ? `已读取设备。${result.forceIFrameNote}` : '已读取设备')
      } catch {
        status('设备请求失败：请检查设备地址')
      }
    })
  }

  async function writeRtsp(): Promise<void> {
    const profile = profiles.find((item) => item.token === selected)
    if (!profile || !mediaXAddr) {
      status('请先选择媒体 Profile')
      return
    }
    if (!window.desktop) {
      status('当前环境无法读取码流')
      return
    }
    await runExclusive(async () => {
      try {
        const result = await window.desktop.readOnvifStream({ mediaXAddr, profileToken: profile.token })
        if (!result.ok || !result.rtspUrl) {
          status(result.message ?? '设备没有返回 RTSP 地址')
          return
        }
        const adopted = workspace.adoptRtspStream(result.rtspUrl)
        status(
          adopted.playing
            ? `已写入 RTSP 会话「${adopted.title}」。它正在播放，断开后重新连接才会换成这个地址。`
            : `已写入 RTSP 会话「${adopted.title}」。打开该页签后点连接，不会自动播放。`
        )
      } catch {
        status('设备没有返回 RTSP 地址')
      }
    })
  }

  async function forceKeyFrame(): Promise<void> {
    const profile = profiles.find((item) => item.token === selected)
    if (!profile || !mediaXAddr) {
      status('请先选择媒体 Profile')
      return
    }
    if (!profile.forceIFrameSupported) {
      status(supportNote || '设备未声明支持强制 I 帧')
      return
    }
    if (!window.desktop) {
      status('当前环境无法请求强制 I 帧')
      return
    }
    await runExclusive(async () => {
      try {
        const result = await window.desktop.requestOnvifKeyFrame({
          mediaXAddr,
          profileToken: profile.token,
          forceIFrameSupported: true
        })
        status(result.message)
      } catch {
        status('强制 I 帧失败：请检查设备地址')
      }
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
        <label className="field field-grow">
          <span>设备地址</span>
          <Input
            value={url}
            placeholder="留空则只扫描本机网段"
            onChange={(value) => workspace.updateConnection(current.id, { url: value })}
          />
        </label>
        <div className="stage-actions">
          <Button theme="primary" disabled={busy} onClick={() => void scan()}>
            扫描设备
          </Button>
          <Button disabled={busy} onClick={() => void loadDevice(url)}>
            读取设备
          </Button>
          <Tag theme="default" variant="light">
            {runtime.status}
          </Tag>
        </div>
      </div>
      {info ? (
        <dl className="device-meta">
          <div>
            <dt>厂商</dt>
            <dd>{info.manufacturer || '—'}</dd>
          </div>
          <div>
            <dt>型号</dt>
            <dd>{info.model || '—'}</dd>
          </div>
          <div>
            <dt>固件</dt>
            <dd>{info.firmwareVersion || '—'}</dd>
          </div>
          <div>
            <dt>序列号</dt>
            <dd>{info.serialNumber || '—'}</dd>
          </div>
          <div>
            <dt>硬件</dt>
            <dd>{info.hardwareId || '—'}</dd>
          </div>
        </dl>
      ) : null}
      <div className="choice-columns">
        <section className="choice-list">
          <p className="hint">设备</p>
          {devices.length === 0 ? (
            <p className="hint">未发现设备</p>
          ) : (
            devices.map((device) => (
              <button
                key={device.xaddr}
                type="button"
                className={url === device.xaddr ? 'choice-row is-selected' : 'choice-row'}
                onClick={() => void loadDevice(device.xaddr)}
              >
                <span>{device.name}</span>
                <small>{device.xaddr}</small>
              </button>
            ))
          )}
        </section>
        <section className="choice-list">
          <p className="hint">媒体 Profile</p>
          {profiles.length === 0 ? (
            <p className="hint">读取设备后选择一路 Profile</p>
          ) : (
            profiles.map((profile) => (
              <button
                key={profile.token}
                type="button"
                className={selected === profile.token ? 'choice-row is-selected' : 'choice-row'}
                onClick={() => setSelected(profile.token)}
              >
                <span>{profile.name}</span>
                <small>{profile.forceIFrameSupported ? '已声明支持强制 I 帧' : '未声明强制 I 帧'}</small>
              </button>
            ))
          )}
        </section>
      </div>
      <div className="stage-actions">
        <Button theme="primary" disabled={busy || profiles.length === 0} onClick={() => void writeRtsp()}>
          写入 RTSP 会话
        </Button>
        <Button disabled={busy || profiles.length === 0} onClick={() => void forceKeyFrame()}>
          强制 I 帧
        </Button>
      </div>
    </div>
  )
}
