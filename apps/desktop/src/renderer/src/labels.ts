import { SESSION_KINDS, type SessionKind } from '@aiotdebug/shared'

export const SESSION_KIND_LABEL: Record<SessionKind, string> = {
  serial: '串口',
  'tcp-client': 'TCP 客户端',
  'tcp-server': 'TCP 服务端',
  udp: 'UDP',
  'ws-client': 'WebSocket 客户端',
  'ws-server': 'WebSocket 服务端',
  mqtt: 'MQTT',
  rtsp: 'RTSP',
  rtmp: 'RTMP',
  webrtc: 'WebRTC',
  onvif: 'ONVIF'
}

export const SESSION_KIND_OPTIONS = SESSION_KINDS

export const AI_ENTRIES = ['解析报文', '生成指令', '压测脚本', '视频诊断'] as const
