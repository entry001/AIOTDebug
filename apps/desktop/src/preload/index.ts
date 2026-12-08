import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type DesktopBridge, type SessionBatch, type SessionRuntimeState } from '@aiotdebug/shared'

const desktop: DesktopBridge = {
  saveWorkspace: (input) => ipcRenderer.invoke(IPC.saveWorkspace, input),
  openWorkspace: () => ipcRenderer.invoke(IPC.openWorkspace),
  getPluginStatus: () => ipcRenderer.invoke(IPC.pluginStatus),
  openSession: (input) => ipcRenderer.invoke(IPC.sessionOpen, input),
  closeSession: (sessionId, clearBuffer) => ipcRenderer.invoke(IPC.sessionClose, sessionId, clearBuffer),
  sendSession: (input) => ipcRenderer.invoke(IPC.sessionSend, input),
  setSessionRts: (sessionId, rts) => ipcRenderer.invoke(IPC.sessionRts, sessionId, rts),
  onSessionBatch: (listener) => {
    const channel = (_event: unknown, payload: SessionBatch[]): void => listener(payload)
    ipcRenderer.on(IPC.sessionBatch, channel)
    return () => ipcRenderer.removeListener(IPC.sessionBatch, channel)
  },
  onSessionState: (listener) => {
    const channel = (_event: unknown, payload: SessionRuntimeState): void => listener(payload)
    ipcRenderer.on(IPC.sessionState, channel)
    return () => ipcRenderer.removeListener(IPC.sessionState, channel)
  },
  minimizeWindow: () => ipcRenderer.send(IPC.windowMinimize),
  toggleMaximizeWindow: () => ipcRenderer.send(IPC.windowToggleMaximize),
  closeWindow: () => ipcRenderer.send(IPC.windowClose),
  isWindowMaximized: () => ipcRenderer.invoke(IPC.windowIsMaximized),
  getOpenSourceNotices: () => ipcRenderer.invoke(IPC.openSourceNotices),
  discoverOnvif: () => ipcRenderer.invoke(IPC.onvifDiscover),
  readOnvifDevice: (xaddr) => ipcRenderer.invoke(IPC.onvifDevice, xaddr),
  readOnvifStream: (input) => ipcRenderer.invoke(IPC.onvifStream, input),
  requestOnvifKeyFrame: (input) => ipcRenderer.invoke(IPC.onvifKeyFrame, input),
  onWindowMaximized: (listener) => {
    const channel = (_event: unknown, maximized: boolean): void => listener(maximized)
    ipcRenderer.on(IPC.windowMaximized, channel)
    return () => ipcRenderer.removeListener(IPC.windowMaximized, channel)
  }
}

contextBridge.exposeInMainWorld('desktop', desktop)
