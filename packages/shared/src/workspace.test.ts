import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readUserSecrets, readWorkspaceFile, writeUserSecrets, writeWorkspaceFile } from './node'
import type { WorkspaceFile } from './types'
import { createEmptyWorkspace, serializeWorkspace, toWorkspaceFile } from './workspace'

const sample = (): WorkspaceFile => ({
  ...createEmptyWorkspace(),
  sessions: [
    { id: 'serial-1', title: '串口 1', kind: 'serial' },
    { id: 'mqtt-1', title: 'MQTT 1', kind: 'mqtt' }
  ],
  layout: {
    leftWidth: 300,
    rightWidth: 360,
    activeSessionId: 'mqtt-1'
  },
  model: {
    name: 'qwen',
    ollamaBaseUrl: 'http://127.0.0.1:11434'
  }
})

describe('工程文件读写', () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  function tempDir(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'aiotws-'))
    dirs.push(dir)
    return dir
  }

  it('保存后再打开，会话和布局保持不变', () => {
    const dir = tempDir()
    const filePath = path.join(dir, '现场.aiotws.json')
    const file = sample()

    writeWorkspaceFile(filePath, file)

    expect(readWorkspaceFile(filePath)).toEqual(file)
  })

  it('落盘内容只包含允许的字段', () => {
    const dir = tempDir()
    const filePath = path.join(dir, '现场.aiotws.json')
    writeWorkspaceFile(filePath, {
      ...sample(),
      note: '多余说明',
      sessions: [{ ...sample().sessions[0], host: '127.0.0.1' }, sample().sessions[1]]
    })

    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>
    expect(Object.keys(raw).sort()).toEqual(['layout', 'model', 'sessions', 'version'])
    expect(Object.keys(raw.model as object).sort()).toEqual(['name', 'ollamaBaseUrl'])
    expect(Object.keys(raw.layout as object).sort()).toEqual(['activeSessionId', 'leftWidth', 'rightWidth'])
    expect(raw.sessions).toEqual(sample().sessions)
    expect(readFileSync(filePath, 'utf8')).not.toMatch(/apiKey|license|host|note/i)
  })

  it('拒绝把 API Key 或 License 写入工程文件', () => {
    const dir = tempDir()
    const filePath = path.join(dir, '非法.aiotws.json')
    const file = sample()

    expect(() => writeWorkspaceFile(filePath, { ...file, apiKey: 'sk-live' })).toThrow(/拒绝写入密钥字段：apiKey/)
    expect(() => serializeWorkspace({ ...file, api_key: 'sk-live' })).toThrow(/api_key/)
    expect(() => toWorkspaceFile({ ...file, 'API Key': 'sk-live' })).toThrow(/API Key/)
    expect(() => toWorkspaceFile({ ...file, 'x-api-key': 'sk-live' })).toThrow(/x-api-key/)
    expect(() => toWorkspaceFile({ ...file, license: 'LIC-1' })).toThrow(/license/)
    expect(() => toWorkspaceFile({ ...file, model: { ...file.model, licenseKey: 'LIC-1' } })).toThrow(/licenseKey/)
    expect(() =>
      toWorkspaceFile({
        ...file,
        sessions: [{ ...file.sessions[0], 'license key': 'LIC-1' }, file.sessions[1]]
      })
    ).toThrow(/license key/)
    expect(existsSync(filePath)).toBe(false)
  })

  it('打开带密钥字段的工程文件时拒绝载入', () => {
    const dir = tempDir()
    const filePath = path.join(dir, '带密钥.aiotws.json')
    writeFileSync(filePath, JSON.stringify({ ...sample(), license: 'LIC-1' }), 'utf8')

    expect(() => readWorkspaceFile(filePath)).toThrow(/拒绝写入密钥字段/)
  })

  it('密钥写入用户目录，不进入工程文件', () => {
    const dir = tempDir()
    const workspacePath = path.join(dir, '现场.aiotws.json')
    writeUserSecrets(dir, { apiKey: 'sk-live', license: 'pro-license' })
    writeWorkspaceFile(workspacePath, sample())

    expect(readUserSecrets(dir)).toEqual({ apiKey: 'sk-live', license: 'pro-license' })
    const text = readFileSync(workspacePath, 'utf8')
    expect(text).not.toContain('sk-live')
    expect(text).not.toContain('pro-license')
    expect(text).not.toContain('apiKey')
  })

  it('保存连接参数后再打开，参数还在，密钥仍然拒绝', () => {
    const dir = tempDir()
    const filePath = path.join(dir, '连接.aiotws.json')
    const file: WorkspaceFile = {
      ...sample(),
      sessions: [
        {
          id: 'tcp-1',
          title: 'TCP 1',
          kind: 'tcp-client',
          connection: {
            host: '127.0.0.1',
            port: 9000,
            localPort: 0,
            path: 'COM3',
            baudRate: 9600,
            rts: true,
            url: 'mqtt://127.0.0.1:1883',
            topic: 'aiot/bytes',
            clientId: 'bench',
            role: 'client',
            encoding: 'hex'
          }
        },
        { id: 'mqtt-1', title: 'MQTT 1', kind: 'mqtt' }
      ],
      layout: {
        ...sample().layout,
        activeSessionId: 'mqtt-1'
      }
    }

    writeWorkspaceFile(filePath, {
      ...file,
      note: '多余说明',
      sessions: [
        { ...file.sessions[0], connection: { ...file.sessions[0].connection, note: '忽略' } },
        { ...file.sessions[1], host: '127.0.0.1' }
      ]
    })

    expect(readWorkspaceFile(filePath)).toEqual(file)
    const text = readFileSync(filePath, 'utf8')
    expect(text).toContain('127.0.0.1')
    expect(text).toContain('COM3')
    expect(text).not.toMatch(/note|apiKey|license/i)
    expect(() =>
      toWorkspaceFile({
        ...file,
        sessions: [{ ...file.sessions[0], connection: { ...file.sessions[0].connection, apiKey: 'sk-live' } }, file.sessions[1]]
      })
    ).toThrow(/拒绝写入密钥字段/)
  })
})
