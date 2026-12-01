export {
  IPC,
  SESSION_KINDS,
  type DesktopBridge,
  type ExporterSlot,
  type LicenseState,
  type OpenWorkspaceResult,
  type Plugin,
  type PluginSnapshot,
  type PromptSlot,
  type SaveWorkspaceResult,
  type Session,
  type SessionKind,
  type UserSecrets,
  type WorkspaceFile,
  type WorkspaceLayout,
  type WorkspaceModel
} from './types'
export { WORKSPACE_VERSION, assertNoSecretFields, createEmptyWorkspace, serializeWorkspace, toWorkspaceFile } from './workspace'
