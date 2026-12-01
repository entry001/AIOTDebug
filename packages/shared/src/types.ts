/** 占位会话可选的协议。这一阶段不建立真实连接。 */
export const SESSION_KINDS = [
  'serial',
  'tcp-client',
  'tcp-server',
  'udp',
  'ws-client',
  'ws-server',
  'mqtt',
  'rtsp',
  'rtmp',
  'webrtc',
  'onvif'
] as const

export type SessionKind = (typeof SESSION_KINDS)[number]

export interface Session {
  id: string
  title: string
  kind: SessionKind
}

export interface WorkspaceLayout {
  leftWidth: number
  rightWidth: number
  activeSessionId: string | null
}

export interface WorkspaceModel {
  name: string
  ollamaBaseUrl: string
}

/** 工程文件只允许这些字段。密钥和 License 不能出现在这里。 */
export interface WorkspaceFile {
  version: 1
  sessions: Session[]
  layout: WorkspaceLayout
  model: WorkspaceModel
}

/** 密钥只放在用户目录，不进入工程文件。 */
export interface UserSecrets {
  apiKey: string
  license: string
}

export interface PromptSlot {
  id: string
  title: string
  content: string
}

export interface ExporterSlot {
  id: string
  title: string
}

export interface LicenseState {
  installed: boolean
  label: string
}

export interface Plugin {
  id: string
  prompts?: PromptSlot[]
  exporters?: ExporterSlot[]
  license?: () => LicenseState
}

export interface PluginSnapshot {
  licenseLabel: string
  exporterLabel: string
}

export interface SaveWorkspaceResult {
  ok: boolean
  filePath?: string
  message?: string
}

export interface OpenWorkspaceResult {
  ok: boolean
  file?: WorkspaceFile
  message?: string
}

export interface DesktopBridge {
  saveWorkspace(input: unknown): Promise<SaveWorkspaceResult>
  openWorkspace(): Promise<OpenWorkspaceResult>
  getPluginStatus(): Promise<PluginSnapshot>
}

export const IPC = {
  saveWorkspace: 'workspace:save',
  openWorkspace: 'workspace:open',
  pluginStatus: 'plugins:status'
} as const
