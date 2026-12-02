export type ThemeMode = 'light' | 'dark'

const STORAGE_KEY = 'aiot-theme'

export function readTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // 浏览器禁止本地存储时，沿用默认深色。
  }
  return 'dark'
}

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.setAttribute('theme-mode', mode)
  document.documentElement.style.colorScheme = mode
}

export function writeTheme(mode: ThemeMode): void {
  applyTheme(mode)
  try {
    localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    // 记不住时，本次窗口仍然保持当前皮肤。
  }
}
