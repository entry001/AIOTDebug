import { ipcMain } from 'electron'
import { discoverOnvifDevices, readOnvifDevice, readOnvifStream, requestOnvifKeyFrame } from '@aiotdebug/protocol/onvif'
import { IPC, type OnvifActionResult, type OnvifDeviceResult, type OnvifDiscoveryResult, type OnvifStreamResult } from '@aiotdebug/shared'

const HTTP_TIMEOUT_MS = 8000

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(HTTP_TIMEOUT_MS) })
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

/** 发现和 SOAP 在主进程调用，避免渲染进程发组播，也避开页面的跨域限制。 */
export function registerOnvif(): void {
  ipcMain.handle(IPC.onvifDiscover, async (): Promise<OnvifDiscoveryResult> => {
    try {
      return await discoverOnvifDevices()
    } catch (error) {
      const detail = error instanceof Error && error.message ? error.message : '请检查本机网络'
      return { ok: false, devices: [], message: `设备发现失败：${detail}` }
    }
  })

  ipcMain.handle(IPC.onvifDevice, async (_event, xaddr: unknown): Promise<OnvifDeviceResult> => {
    try {
      return await readOnvifDevice(text(xaddr), fetchWithTimeout)
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : '设备请求失败' }
    }
  })

  ipcMain.handle(IPC.onvifStream, async (_event, input: unknown): Promise<OnvifStreamResult> => {
    const source = record(input)
    try {
      return await readOnvifStream(text(source.mediaXAddr), text(source.profileToken), fetchWithTimeout)
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : '设备请求失败' }
    }
  })

  ipcMain.handle(IPC.onvifKeyFrame, async (_event, input: unknown): Promise<OnvifActionResult> => {
    const source = record(input)
    try {
      return await requestOnvifKeyFrame(text(source.mediaXAddr), text(source.profileToken), source.forceIFrameSupported === true, fetchWithTimeout)
    } catch (error) {
      const detail = error instanceof Error && error.message ? error.message : '网络不可达'
      return { ok: false, message: `强制 I 帧失败：${detail}` }
    }
  })
}
