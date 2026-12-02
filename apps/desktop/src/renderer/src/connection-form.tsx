import { Input, Select } from 'tdesign-react'
import type { SessionConnection, SessionKind } from '@aiotdebug/shared'

const BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]
const menuProps = { attach: () => document.body, overlayInnerStyle: { maxHeight: 320 } }

function TextField(props: { label: string; value: string; wide?: boolean; onChange: (value: string) => void }) {
  return (
    <label className={props.wide ? 'field field-grow' : 'field'}>
      <span>{props.label}</span>
      <Input value={props.value} onChange={props.onChange} />
    </label>
  )
}

function PortField(props: { label: string; value: number | undefined; onChange: (value: number | undefined) => void }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <Input
        value={props.value === undefined ? '' : String(props.value)}
        onChange={(value) => {
          if (value === '') {
            props.onChange(undefined)
            return
          }
          const parsed = Number(value)
          if (Number.isInteger(parsed)) props.onChange(parsed)
        }}
      />
    </label>
  )
}

export function ConnectionForm(props: {
  kind: SessionKind
  connection: SessionConnection
  onChange: (patch: Partial<SessionConnection>) => void
}) {
  const { kind, connection, onChange } = props
  const baudRates = connection.baudRate !== undefined && !BAUD_RATES.includes(connection.baudRate) ? [connection.baudRate, ...BAUD_RATES] : BAUD_RATES

  return (
    <div className="conn-grid">
      {kind === 'serial' && (
        <>
          <TextField label="串口" value={connection.path ?? ''} onChange={(path) => onChange({ path })} />
          <label className="field">
            <span>波特率</span>
            <Select
              popupProps={menuProps}
              value={connection.baudRate ?? 115200}
              options={baudRates.map((rate) => ({ label: String(rate), value: rate }))}
              onChange={(value) => onChange({ baudRate: Number(value) })}
            />
          </label>
          <label className="field">
            <span>RTS 方向</span>
            <Select
              popupProps={menuProps}
              value={connection.rts ? 'tx' : 'rx'}
              options={[
                { label: '接收', value: 'rx' },
                { label: '发送', value: 'tx' }
              ]}
              onChange={(value) => onChange({ rts: value === 'tx' })}
            />
          </label>
        </>
      )}
      {(kind === 'tcp-client' || kind === 'tcp-server') && (
        <>
          <TextField label={kind === 'tcp-client' ? '远端地址' : '监听地址'} value={connection.host ?? ''} onChange={(host) => onChange({ host })} />
          <PortField label={kind === 'tcp-client' ? '远端端口' : '监听端口'} value={connection.port} onChange={(port) => onChange({ port })} />
        </>
      )}
      {kind === 'udp' && (
        <>
          <label className="field">
            <span>角色</span>
            <Select
              popupProps={menuProps}
              value={connection.role ?? 'client'}
              options={[
                { label: '客户端', value: 'client' },
                { label: '服务端', value: 'server' }
              ]}
              onChange={(value) => onChange({ role: value === 'server' ? 'server' : 'client' })}
            />
          </label>
          <TextField label={connection.role === 'server' ? '监听地址' : '远端地址'} value={connection.host ?? ''} onChange={(host) => onChange({ host })} />
          <PortField label={connection.role === 'server' ? '监听端口' : '远端端口'} value={connection.port} onChange={(port) => onChange({ port })} />
          {connection.role !== 'server' && <PortField label="本地端口" value={connection.localPort} onChange={(localPort) => onChange({ localPort })} />}
        </>
      )}
      {kind === 'ws-client' && <TextField wide label="地址" value={connection.url ?? ''} onChange={(url) => onChange({ url })} />}
      {kind === 'ws-server' && (
        <>
          <TextField label="监听地址" value={connection.host ?? ''} onChange={(host) => onChange({ host })} />
          <PortField label="监听端口" value={connection.port} onChange={(port) => onChange({ port })} />
        </>
      )}
      {kind === 'mqtt' && (
        <>
          <TextField wide label="Broker 地址" value={connection.url ?? ''} onChange={(url) => onChange({ url })} />
          <TextField label="主题" value={connection.topic ?? ''} onChange={(topic) => onChange({ topic })} />
          <TextField label="客户端编号" value={connection.clientId ?? ''} onChange={(clientId) => onChange({ clientId })} />
        </>
      )}
    </div>
  )
}
