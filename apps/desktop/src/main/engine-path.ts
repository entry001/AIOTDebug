import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

const ENGINE_FILE = 'media-engine.exe'

function existingFile(filePath: string | undefined): string | null {
  if (!filePath || !existsSync(filePath)) return null
  return filePath
}

function readUserConfig(): string | null {
  const fromEnv = existingFile(process.env.AIOTDEBUG_ENGINE)
  if (fromEnv) return fromEnv
  try {
    const file = join(app.getPath('userData'), 'engine-path.json')
    if (!existsSync(file)) return null
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!parsed || typeof parsed !== 'object') return null
    const executable = (parsed as { executable?: unknown }).executable
    if (typeof executable !== 'string') return null
    return existingFile(executable)
  } catch {
    return null
  }
}

function readPackagedEngine(): string | null {
  if (!app.isPackaged) return null
  return existingFile(join(process.resourcesPath, 'engine', ENGINE_FILE))
}

export let mediaEnginePath: string | null = null

/** 用户配置优先，其次是安装包内的 resources/engine。 */
export function loadMediaEnginePath(): void {
  mediaEnginePath = readUserConfig() ?? readPackagedEngine()
}
