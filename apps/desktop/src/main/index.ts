import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, type OpenDialogOptions, type SaveDialogOptions } from 'electron'
import { IPC, toWorkspaceFile, type OpenWorkspaceResult, type SaveWorkspaceResult } from '@aiotdebug/shared'
import { readWorkspaceFile, writeWorkspaceFile } from '@aiotdebug/shared/node'
import { loadMediaEnginePath } from './engine-path'
import { loadDesktopPluginSnapshot } from './plugins'
import { registerOnvif } from './onvif'
import { registerSessionHub } from './sessions'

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
  ipcMain.handle(IPC.openSourceNotices, () => {
    const file = app.isPackaged
      ? join(process.resourcesPath, 'notices', 'OPEN-SOURCE-NOTICES.txt')
      : join(dirname(fileURLToPath(import.meta.url)), '../../build/notices/OPEN-SOURCE-NOTICES.txt')
    if (!existsSync(file)) return '还没有生成开源声明。安装包里的 resources\\notices\\OPEN-SOURCE-NOTICES.txt 会包含这份说明。'
    return readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  })
  ipcMain.on(IPC.windowMinimize, () => mainWindow?.minimize())
  ipcMain.on(IPC.windowToggleMaximize, () => {
    if (!mainWindow) return
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
  })
  ipcMain.on(IPC.windowClose, () => mainWindow?.close())
  ipcMain.handle(IPC.windowIsMaximized, () => mainWindow?.isMaximized() ?? false)
}

function createWindow(): void {
  const rootDir = dirname(fileURLToPath(import.meta.url))
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: 'AIOT 调试工作站',
    backgroundColor: '#07131c',
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(rootDir, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  const publishMaximized = (maximized: boolean): void => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.windowMaximized, maximized)
  }
  mainWindow.on('maximize', () => publishMaximized(true))
  mainWindow.on('unmaximize', () => publishMaximized(false))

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
  loadMediaEnginePath()
  registerIpc()
  registerOnvif()
  const sessions = registerSessionHub()
  let enginesStopped = false
  app.on('before-quit', (event) => {
    if (enginesStopped) return
    event.preventDefault()
    enginesStopped = true
    void sessions.closeAll().finally(() => app.quit())
  })
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
