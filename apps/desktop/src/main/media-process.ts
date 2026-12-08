import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { dirname } from 'node:path'
import { admitMediaPlayback, parseReadyLine, type MediaTransport, type SessionActionResult } from '@aiotdebug/shared'

const READY_TIMEOUT_MS = 20_000

export interface MediaEngineStart {
  executable: string
  url: string
  transport: MediaTransport
  allowBFrames: boolean
  /** 在第一次等待之前调用，关闭会话时可以立刻结束进程树。 */
  attachStop: (stop: () => Promise<void>) => void
  onUnexpectedExit: (message: string) => void
}

interface RunningEngine {
  ok: true
  port: number
  stop: () => Promise<void>
}

export function isRunningEngine(result: RunningEngine | SessionActionResult): result is RunningEngine {
  return result.ok === true && 'stop' in result && typeof result.stop === 'function' && typeof result.port === 'number'
}

/** 拉起一路 media-engine。只读 stdout 的 ready 行，不读取、不转发 Annex-B。 */
export function startMediaEngine(input: MediaEngineStart): Promise<RunningEngine | SessionActionResult> {
  const executable = input.executable.trim()
  if (!executable) return Promise.resolve(admitMediaPlayback({ activeCount: 0, enginePath: null }))

  return new Promise((resolve) => {
    let child: ChildProcess | null = null
    let phase: 'starting' | 'ready' | 'stopping' | 'done' = 'starting'
    let stderr = ''
    let settled = false
    let exitWait: Promise<void> = Promise.resolve()
    let markExited: () => void = () => {}
    exitWait = new Promise((done) => {
      markExited = done
    })

    const finish = (result: RunningEngine | SessionActionResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    const failureText = (prefix: string, code: number | null): string => {
      const detail = stderr
        .trim()
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(-3)
        .join('；')
      if (detail) return `${prefix}：${detail}`
      return `${prefix}（代码 ${code ?? '未知'}）`
    }

    const killTree = (): void => {
      if (!child) return
      const pid = child.pid
      if (pid === undefined) {
        child.kill()
        return
      }
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
        return
      }
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // 进程已经退出时不再抛。
      }
    }

    const waitExit = async (): Promise<void> => {
      if (!child || child.exitCode !== null || child.signalCode !== null) {
        markExited()
        return
      }
      await Promise.race([exitWait, new Promise<void>((done) => setTimeout(done, 3000))])
    }

    const stop = async (): Promise<void> => {
      if (phase === 'stopping' || phase === 'done') {
        await waitExit()
        return
      }
      const duringStart = phase === 'starting'
      phase = 'stopping'
      killTree()
      await waitExit()
      if (duringStart) finish({ ok: false, message: '会话已关闭' })
    }

    input.attachStop(stop)

    const timer = setTimeout(() => {
      if (phase !== 'starting') return
      phase = 'stopping'
      killTree()
      void waitExit().finally(() => finish({ ok: false, message: '媒体引擎没有在时限内就绪' }))
    }, READY_TIMEOUT_MS)

    const args = ['--url', input.url, '--transport', input.transport]
    if (input.allowBFrames) args.push('--b-frames')

    try {
      child = spawn(executable, args, {
        cwd: dirname(executable),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (error) {
      phase = 'done'
      const message = error instanceof Error ? error.message : '无法启动'
      finish({ ok: false, message: `无法启动媒体引擎：${message}` })
      return
    }

    const engine = child
    engine.stdout?.setEncoding('utf8')
    engine.stderr?.setEncoding('utf8')
    engine.stdout?.on('error', () => {})
    engine.stderr?.on('error', () => {})
    engine.on('error', (error: Error) => {
      if (phase === 'starting') {
        phase = 'done'
        finish({ ok: false, message: `无法启动媒体引擎：${error.message}` })
        return
      }
      if (phase === 'ready') {
        phase = 'done'
        input.onUnexpectedExit(`媒体引擎已退出：${error.message}`)
      }
    })

    let stdout = ''
    engine.stdout?.on('data', (chunk: string) => {
      stdout += chunk
      let newline = stdout.indexOf('\n')
      while (newline >= 0) {
        const line = stdout.slice(0, newline)
        stdout = stdout.slice(newline + 1)
        const port = parseReadyLine(line)
        if (port !== null && phase === 'starting') {
          phase = 'ready'
          finish({ ok: true, port, stop })
        }
        newline = stdout.indexOf('\n')
      }
    })
    engine.stderr?.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-2000)
    })
    engine.on('exit', (code) => {
      markExited()
      if (phase === 'starting') {
        phase = 'done'
        finish({ ok: false, message: failureText('媒体引擎启动失败', code) })
        return
      }
      if (phase === 'ready') {
        phase = 'done'
        const message = failureText('媒体引擎已退出', code)
        setImmediate(() => input.onUnexpectedExit(message))
      }
    })
  })
}
