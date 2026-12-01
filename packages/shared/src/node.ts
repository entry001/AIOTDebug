import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { UserSecrets, WorkspaceFile } from './types'
import { serializeWorkspace, toWorkspaceFile } from './workspace'

export function writeWorkspaceFile(filePath: string, input: unknown): void {
  const text = `${serializeWorkspace(input)}\n`
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, text, 'utf8')
}

export function readWorkspaceFile(filePath: string): WorkspaceFile {
  const text = readFileSync(filePath, 'utf8')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('工程文件无法解析')
  }
  return toWorkspaceFile(raw)
}

function secretFilePath(userDir: string): string {
  return path.join(userDir, 'secrets.json')
}

export function readUserSecrets(userDir: string): UserSecrets {
  const filePath = secretFilePath(userDir)
  if (!existsSync(filePath)) return { apiKey: '', license: '' }

  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    throw new Error('密钥文件无法解析')
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('密钥文件格式无效')
  }

  const record = raw as Record<string, unknown>
  return {
    apiKey: typeof record.apiKey === 'string' ? record.apiKey : '',
    license: typeof record.license === 'string' ? record.license : ''
  }
}

export function writeUserSecrets(userDir: string, secrets: UserSecrets): void {
  mkdirSync(userDir, { recursive: true })
  const payload: UserSecrets = {
    apiKey: secrets.apiKey,
    license: secrets.license
  }
  writeFileSync(secretFilePath(userDir), `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}
