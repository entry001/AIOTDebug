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

export const AI_ENTRIES = [
  { name: '解析报文', detail: '把选中字节读成字段' },
  { name: '生成指令', detail: '按描述写出可发送的一帧' },
  { name: '压测脚本', detail: '先预览，再重复发送' },
  { name: '视频诊断', detail: '用最近十秒的信令找卡顿' }
] as const
