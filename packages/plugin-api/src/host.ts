import type { ExporterSlot, LicenseState, Plugin, PluginSnapshot, PromptSlot } from '@aiotdebug/shared'

const NOT_INSTALLED = '未安装'

export interface PluginHost {
  registerPlugin(plugin: Plugin): void
  prompts(): PromptSlot[]
  exporters(): ExporterSlot[]
  license(): LicenseState
}

/** Pro 不存在时使用。报告导出和 License 都视为未安装。 */
export function createEmptyPlugin(): Plugin {
  return {
    id: 'empty',
    prompts: [],
    exporters: [],
    license: () => ({ installed: false, label: NOT_INSTALLED })
  }
}

export function createPluginHost(): PluginHost {
  const plugins: Plugin[] = []

  return {
    registerPlugin(plugin) {
      plugins.push(plugin)
    },
    prompts() {
      return plugins.flatMap((plugin) => plugin.prompts ?? [])
    },
    exporters() {
      return plugins.flatMap((plugin) => plugin.exporters ?? [])
    },
    license() {
      for (let index = plugins.length - 1; index >= 0; index -= 1) {
        const readLicense = plugins[index]?.license
        if (readLicense) return readLicense()
      }
      return { installed: false, label: NOT_INSTALLED }
    }
  }
}

/**
 * 启动时加载插件。解析函数失败或返回空时注册空插件。
 * 这里不引用 pro 目录，由调用方按包名决定能否解析。
 */
export function loadPlugins(resolvePro?: () => Plugin | null): PluginHost {
  const host = createPluginHost()
  let plugin: Plugin | null = null
  if (resolvePro) {
    try {
      plugin = resolvePro()
    } catch {
      plugin = null
    }
  }
  host.registerPlugin(plugin ?? createEmptyPlugin())
  return host
}

export function toPluginSnapshot(host: PluginHost): PluginSnapshot {
  const license = host.license()
  return {
    licenseLabel: license.installed ? license.label : NOT_INSTALLED,
    exporterLabel: host.exporters().length > 0 ? '已安装' : NOT_INSTALLED
  }
}
