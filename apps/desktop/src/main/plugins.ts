import { createRequire } from 'node:module'
import { loadPlugins, toPluginSnapshot } from '@aiotdebug/plugin-api'
import type { Plugin, PluginSnapshot } from '@aiotdebug/shared'

const NOT_INSTALLED: PluginSnapshot = {
  licenseLabel: '未安装',
  exporterLabel: '未安装'
}

/** 只按包名解析可选 Pro，禁止 import pro/ 目录。 */
function resolveProPackage(): Plugin | null {
  try {
    const require = createRequire(import.meta.url)
    const packageName = '@aiotdebug/pro'
    const loaded = require(packageName) as { plugin?: Plugin } | Plugin | null
    if (!loaded || typeof loaded !== 'object') return null
    if ('plugin' in loaded && loaded.plugin) return loaded.plugin
    if ('id' in loaded && typeof loaded.id === 'string') return loaded as Plugin
    return null
  } catch {
    return null
  }
}

export function loadDesktopPluginSnapshot(): PluginSnapshot {
  try {
    return toPluginSnapshot(loadPlugins(resolveProPackage))
  } catch {
    return NOT_INSTALLED
  }
}
