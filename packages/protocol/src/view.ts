import type { ByteEncoding } from '@aiotdebug/shared'

export function encodePayload(text: string, encoding: ByteEncoding): Uint8Array {
  if (encoding === 'utf8') return new TextEncoder().encode(text)
  if (encoding === 'ascii') {
    const bytes = new Uint8Array(text.length)
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index)
      if (code > 255) throw new Error('ASCII 只能包含单字节字符')
      bytes[index] = code
    }
    return bytes
  }
  const cleaned = text.replace(/\s+/g, '')
  if (!cleaned) return new Uint8Array()
  if (cleaned.length % 2 !== 0 || /[^0-9a-fA-F]/.test(cleaned)) throw new Error('Hex 格式无效')
  const bytes = new Uint8Array(cleaned.length / 2)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(cleaned.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}

export function formatBytes(bytes: Uint8Array, encoding: ByteEncoding): string {
  if (encoding === 'hex') {
    const parts: string[] = []
    for (const byte of bytes) parts.push(byte.toString(16).padStart(2, '0').toUpperCase())
    return parts.join(' ')
  }
  if (encoding === 'ascii') {
    let text = ''
    for (const byte of bytes) text += byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.'
    return text
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

export function formatTimestamp(timestampMs: number): string {
  const date = new Date(timestampMs)
  const pad = (value: number, size = 2): string => value.toString().padStart(size, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

/** 正则只判断这一行要不要高亮。无效正则返回 null，调用方必须保留原行。 */
export function matchLine(pattern: string, line: string): boolean | null {
  if (!pattern) return false
  try {
    return new RegExp(pattern, 'u').test(line)
  } catch {
    return null
  }
}
