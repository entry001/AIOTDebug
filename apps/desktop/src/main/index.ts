import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, type OpenDialogOptions, type SaveDialogOptions } from 'electron'
import { IPC, toWorkspaceFile, type OpenWorkspaceResult, type SaveWorkspaceResult } from '@aiotdebug/shared'
import { readWorkspaceFile, writeWorkspaceFile } from '@aiotdebug/shared/node'
import { loadDesktopPluginSnapshot } from './plugins'

const pluginSnapshot = loadDesktopPluginSnapshot()
let mainWindow: BrowserWindow | null = null

function ensureWorkspacePath(filePath: string): string {
  const lower = filePath.toLowerCase()
  if (lower.endsWith('.aiotws.json.json')) return filePath.slice(0, -'.json'.length)
  if (lower.endsWith('.aiotws.json')) return filePath
  if (lower.endsWith('.json')) return `${filePath.slice(0, -'.json'.length)}.aiotws.json`
  return `${filePath}.aiotws.json`
}

function registerIpc(): void {
  ipcMain.handle(IPC.saveWorkspace, async (_event, payload: unknown): Promise<SaveWorkspaceResult> => {
    try {
      const file = toWorkspaceFile(payload)
      const options: SaveDialogOptions = {
        title: '保存工程',
        defaultPath: '未命名.aiotws.json',
        filters: [{ name: 'AIOT 工程文件', extensions: ['json'] }]
      }
      const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { ok: false }
      const filePath = ensureWorkspacePath(result.filePath)
      writeWorkspaceFile(filePath, file)
      return { ok: true, filePath }
    } catch (error) {
      const message = error instanceof Error ? error.message : '工程保存失败'
      return { ok: false, message }
    }
  })

  ipcMain.handle(IPC.openWorkspace, async (): Promise<OpenWorkspaceResult> => {
    try {
      const options: OpenDialogOptions = {
        title: '打开工程',
        filters: [{ name: 'AIOT 工程文件', extensions: ['json'] }],
        properties: ['openFile']
      }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      const filePath = result.filePaths[0]
      if (result.canceled || !filePath) return { ok: false }
      return { ok: true, file: readWorkspaceFile(filePath) }
    } catch (error) {
      const message = error instanceof Error ? error.message : '工程打开失败'
      return { ok: false, message }
    }
  })

  ipcMain.handle(IPC.pluginStatus, () => pluginSnapshot)
}

function createWindow(): void {
  const rootDir = dirname(fileURLToPath(import.meta.url))
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: 'AIOT 调试工作站',
    backgroundColor: '#020617',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(rootDir, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  const rendererUrl = process.env.ELECTRON_RENDERER_URL
  if (rendererUrl) {
    void mainWindow.loadURL(rendererUrl)
    return
  }
  void mainWindow.loadFile(join(rootDir, '../renderer/index.html'))
}

app.whenReady().then(() => {
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
