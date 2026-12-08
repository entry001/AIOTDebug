/** ONVIF 发现和取流的结果。只描述设备和 RTSP 地址，不包含云台或录像。 */

export interface OnvifDevice {
  endpoint: string
  name: string
  xaddr: string
  scopes: string
}

export interface OnvifDeviceInfo {
  manufacturer: string
  model: string
  firmwareVersion: string
  serialNumber: string
  hardwareId: string
}

export interface OnvifProfile {
  token: string
  name: string
  forceIFrameSupported: boolean
}

export interface OnvifDiscoveryResult {
  ok: boolean
  devices: OnvifDevice[]
  message?: string
}

export interface OnvifDeviceResult {
  ok: boolean
  message?: string
  info?: OnvifDeviceInfo
  mediaXAddr?: string
  profiles?: OnvifProfile[]
  forceIFrameSupported?: boolean
  /** 未声明支持，或暂时无法确认时的可读原因。支持时不带这个字段。 */
  forceIFrameNote?: string
}

export interface OnvifStreamResult {
  ok: boolean
  message?: string
  rtspUrl?: string
  forceIFrameSupported?: boolean
}

export interface OnvifActionResult {
  ok: boolean
  message: string
}
