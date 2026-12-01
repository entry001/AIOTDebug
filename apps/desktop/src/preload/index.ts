import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type DesktopBridge } from '@aiotdebug/shared'

const desktop: DesktopBridge = {
  saveWorkspace: (input) => ipcRenderer.invoke(IPC.saveWorkspace, input),
  openWorkspace: () => ipcRenderer.invoke(IPC.openWorkspace),
  getPluginStatus: () => ipcRenderer.invoke(IPC.pluginStatus)
}

contextBridge.exposeInMainWorld('desktop', desktop)
