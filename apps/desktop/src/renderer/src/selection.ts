import type { ByteSelection } from '@aiotdebug/shared'

let current: ByteSelection | null = null

/** 后续 AI 读取这里的选区，不从界面 DOM 反推。 */
export function getByteSelection(): ByteSelection | null {
  return current
}

export function setByteSelection(selection: ByteSelection | null): void {
  current = selection
}
