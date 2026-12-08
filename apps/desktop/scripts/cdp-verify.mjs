import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktopRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(desktopRoot, '../..')
const defaultExpects = ['AIOT 调试工作站', '连接中心', '新建会话']

const help = `用 CDP 启动桌面端，截取界面并收集运行日志。

用法
  node scripts/cdp-verify.mjs [选项]

选项
  --mode dev|packaged   启动方式，默认 dev。packaged 使用 release/win-unpacked/AIOTDebug.exe
  --port <端口>         远程调试端口，默认自动选择空闲端口
  --timeout <秒>        等待界面就绪的最长时间，默认 90
  --expect <文字>       页面可见文字必须包含这一段，可重复。不传时检查标题、连接中心和新建会话
  --no-expect           不做默认文字检查
  --assert <表达式>     在页面里执行表达式，结果必须是 true，可重复
  --eval <表达式>       在页面里执行表达式，并把结果写入日志，可重复
  --log-has <文字>      运行日志必须包含这一段，可重复
  --log-lacks <文字>    运行日志不能包含这一段，可重复
  --fail-on-exception   页面出现未捕获异常时判定失败
  --out <目录>          截图和日志输出目录，默认 apps/desktop/test-results/<时间>
  --keep                检查结束后保持程序打开，直到 Ctrl+C
  -h, --help            显示此说明

开发模式会执行 electron-vite dev --remoteDebuggingPort。安装包模式会给 AIOTDebug.exe 加上 --remote-debugging-port。
截图来自页面本身，不依赖窗口是否在前台。进程输出、页面 console 和未捕获异常写入 run.log。
`

function fail(message) {
  const error = new Error(message)
  error.expected = true
  throw error
}

function parseArgs(argv) {
  const options = {
    mode: 'dev',
    port: 0,
    timeout: 90,
    expects: [],
    expectSet: false,
    asserts: [],
    evals: [],
    logHas: [],
    logLacks: [],
    failOnException: false,
    outDir: '',
    keep: false,
    help: false
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const next = () => {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) fail(`参数 ${arg} 缺少取值`)
      index += 1
      return value
    }
    if (arg === '-h' || arg === '--help') options.help = true
    else if (arg === '--mode') options.mode = next()
    else if (arg === '--port') options.port = Number(next())
    else if (arg === '--timeout') options.timeout = Number(next())
    else if (arg === '--expect') {
      options.expectSet = true
      options.expects.push(next())
    } else if (arg === '--no-expect') options.expectSet = true
    else if (arg === '--assert') options.asserts.push(next())
    else if (arg === '--eval') options.evals.push(next())
    else if (arg === '--log-has') options.logHas.push(next())
    else if (arg === '--log-lacks') options.logLacks.push(next())
    else if (arg === '--fail-on-exception') options.failOnException = true
    else if (arg === '--out') options.outDir = next()
    else if (arg === '--keep') options.keep = true
    else fail(`未知参数：${arg}`)
  }
  if (!options.expectSet) options.expects = [...defaultExpects]
  if (options.mode !== 'dev' && options.mode !== 'packaged') fail('--mode 只能是 dev 或 packaged')
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) fail('--port 必须是 0 到 65535 的整数')
  if (!Number.isFinite(options.timeout) || options.timeout <= 0) fail('--timeout 必须是正数')
  return options
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function stamp() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close((error) => (error ? reject(error) : resolve(port)))
    })
  })
}

function findElectronVite() {
  const candidates = [
    join(desktopRoot, 'node_modules/electron-vite/bin/electron-vite.js'),
    join(repoRoot, 'node_modules/electron-vite/bin/electron-vite.js')
  ]
  return candidates.find((file) => existsSync(file)) ?? ''
}

function launch(options, port, userData) {
  const dataDir = userData.replaceAll('\\', '/')
  if (options.mode === 'packaged') {
    const exe = join(desktopRoot, 'release', 'win-unpacked', 'AIOTDebug.exe')
    if (!existsSync(exe)) fail(`未找到目录包：${exe}\n先执行 npm run pack，或去掉 --mode packaged 用开发模式。`)
    const env = { ...process.env, ELECTRON_ENABLE_LOGGING: '1' }
    delete env.ELECTRON_RENDERER_URL
    return spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${dataDir}`], {
      cwd: dirname(exe),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: false
    })
  }

  const bin = findElectronVite()
  if (!bin) fail('没有找到 electron-vite。请先在仓库根目录执行 npm install。')
  return spawn(
    process.execPath,
    [bin, 'dev', `--remoteDebuggingPort=${port}`, '--', `--user-data-dir=${dataDir}`],
    {
      cwd: desktopRoot,
      env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: false
    }
  )
}

function stopProcess(child) {
  if (!child?.pid || child.exitCode !== null) return Promise.resolve()
  if (process.platform === 'win32') {
    return new Promise((resolve) => {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      killer.on('exit', () => resolve())
      killer.on('error', () => resolve())
    })
  }
  child.kill('SIGTERM')
  return Promise.resolve()
}

async function removeDir(dir) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true })
      return
    } catch {
      await sleep(200)
    }
  }
  console.warn(`临时数据目录仍被占用：${dir}`)
}

function attachStream(stream, source, record) {
  let pending = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk) => {
    pending += chunk
    const parts = pending.split(/\r?\n/)
    pending = parts.pop() ?? ''
    for (const line of parts) {
      if (line.trim()) record(source, line)
    }
  })
  stream.on('end', () => {
    if (pending.trim()) record(source, pending)
  })
}

function describeRemote(value) {
  if (!value) return ''
  if (Object.hasOwn(value, 'value')) return typeof value.value === 'string' ? value.value : JSON.stringify(value.value)
  return value.description || value.unserializableValue || value.type || ''
}

class CdpSession {
  constructor(ws) {
    this.ws = ws
    this.nextId = 1
    this.pending = new Map()
    this.closed = false
    ws.addEventListener('message', (event) => {
      void this.onMessage(event.data)
    })
    ws.addEventListener('close', () => {
      this.closed = true
      for (const pending of this.pending.values()) pending.reject(new Error('CDP 连接已关闭'))
      this.pending.clear()
    })
  }

  async onMessage(data) {
    let raw = data
    if (typeof raw !== 'string') {
      if (typeof raw?.text === 'function') raw = await raw.text()
      else raw = Buffer.from(raw).toString('utf8')
    }
    const message = JSON.parse(raw)
    if (message.id && this.pending.has(message.id)) {
      const pending = this.pending.get(message.id)
      this.pending.delete(message.id)
      if (message.error) pending.reject(new Error(message.error.message || 'CDP 调用失败'))
      else pending.resolve(message.result ?? {})
      return
    }
    if (message.method) this.onEvent?.(message.method, message.params ?? {})
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error('CDP 连接已关闭'))
    const id = this.nextId
    this.nextId += 1
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  close() {
    if (this.closed) return
    this.ws.close()
  }
}

function openCdp(webSocketUrl) {
  if (typeof WebSocket !== 'function') fail('当前 Node.js 没有 WebSocket。请使用 Node.js 22 或更高版本。')
  const ws = new WebSocket(webSocketUrl)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.close()
      reject(new Error('连接 CDP 超时'))
    }, 10000)
    ws.addEventListener('open', () => {
      clearTimeout(timer)
      resolve(new CdpSession(ws))
    })
    ws.addEventListener('error', () => {
      clearTimeout(timer)
      reject(new Error(`无法连接 CDP：${webSocketUrl}`))
    })
  })
}

function pickPage(list) {
  return list.find((item) => {
    const url = String(item.url ?? '')
    return item.type === 'page' && item.webSocketDebuggerUrl && !url.startsWith('devtools://')
  })
}

async function waitForPage(port, deadline, exitInfo, lines) {
  let lastError = '调试端口还没有响应'
  while (Date.now() < deadline) {
    if (exitInfo.code !== undefined) {
      fail(`程序在界面就绪前退出，代码 ${exitInfo.code ?? '未知'}\n${lines.slice(-40).join('\n')}`)
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      if (response.ok) {
        const page = pickPage(await response.json())
        if (page) return page
        lastError = '调试端口已打开，但页面还没有出现'
      } else lastError = `调试端口返回 ${response.status}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await sleep(250)
  }
  fail(`等待 CDP 页面超时。${lastError}\n${lines.slice(-40).join('\n')}`)
}

async function pageText(cdp) {
  const result = await cdp.send('Runtime.evaluate', {
    expression: 'document.body ? document.body.innerText : ""',
    returnByValue: true
  })
  if (result.exceptionDetails) {
    fail(result.exceptionDetails.exception?.description || result.exceptionDetails.text || '读取页面文字失败')
  }
  return typeof result.result?.value === 'string' ? result.result.value : ''
}

async function waitForContent(cdp, expects, deadline, lines, exitInfo) {
  let text = ''
  while (Date.now() < deadline) {
    if (exitInfo.code !== undefined) fail(`程序在界面就绪前退出，代码 ${exitInfo.code ?? '未知'}`)
    text = await pageText(cdp)
    const pending = expects.filter((item) => !text.includes(item))
    if (text.trim() && pending.length === 0) return text
    await sleep(200)
  }
  const missing = expects.filter((item) => !text.includes(item))
  const preview = text.trim().slice(0, 400) || '（页面没有文字）'
  fail(`界面在超时前没有就绪。缺少：${missing.join('、') || '可见文字'}\n页面文字：\n${preview}\n${lines.slice(-20).join('\n')}`)
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true
  })
  if (result.exceptionDetails) {
    const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text || '表达式执行失败'
    fail(`${expression}\n${detail}`)
  }
  return result.result ?? {}
}

async function captureScreenshot(cdp) {
  try {
    await cdp.send('Page.bringToFront')
  } catch {
    // 截图不依赖窗口是否在前台。
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = await cdp.send('Page.captureScreenshot', { format: 'png' })
    if (result.data) return Buffer.from(result.data, 'base64')
    await sleep(200)
  }
  fail('CDP 没有返回截图数据')
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(help.trim())
    return
  }

  const port = options.port || (await freePort())
  const userData = join(tmpdir(), `aiotdebug-cdp-${Date.now()}`)
  const outDir = options.outDir || join(desktopRoot, 'test-results', stamp())
  await mkdir(outDir, { recursive: true })
  await mkdir(userData, { recursive: true })

  const lines = []
  const exceptions = []
  const checks = []
  const record = (source, text) => {
    lines.push(`[${source}] ${text}`)
    if (source === 'exception') exceptions.push(text)
  }

  let child = null
  const exitInfo = { code: undefined }
  let stopping = false
  const shutdown = async () => {
    if (stopping) return
    stopping = true
    await stopProcess(child)
  }
  const onSignal = () => {
    void shutdown().finally(() => process.exit(130))
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)

  const deadline = Date.now() + options.timeout * 1000
  let cdp = null
  let page = null
  let failure = null
  const screenshotFile = join(outDir, 'ui.png')
  const logFile = join(outDir, 'run.log')
  const reportFile = join(outDir, 'report.json')

  try {
    child = launch(options, port, userData)
    child.once('exit', (code) => {
      exitInfo.code = code ?? '未知'
    })
    child.once('error', (error) => {
      record('stderr', error.message)
      exitInfo.code ??= 1
    })
    if (child.stdout) attachStream(child.stdout, 'stdout', record)
    if (child.stderr) attachStream(child.stderr, 'stderr', record)
    console.log(`正在以 ${options.mode === 'dev' ? '开发模式' : '安装包'} 启动，CDP 端口 ${port}`)
    page = await waitForPage(port, deadline, exitInfo, lines)
    cdp = await openCdp(page.webSocketDebuggerUrl)
    cdp.onEvent = (method, params) => {
      if (method === 'Runtime.consoleAPICalled') {
        const text = (params.args ?? []).map(describeRemote).join(' ')
        record(`console.${params.type || 'log'}`, text)
      } else if (method === 'Runtime.exceptionThrown') {
        const details = params.exceptionDetails ?? {}
        record('exception', details.exception?.description || details.text || '未捕获异常')
      } else if (method === 'Log.entryAdded') {
        const entry = params.entry ?? {}
        if (entry.source === 'javascript' || entry.source === 'console-api') return
        record(`browser.${entry.level || 'info'}`, entry.text || '')
      }
    }
    await cdp.send('Runtime.enable')
    await cdp.send('Log.enable')
    await cdp.send('Page.enable')

    const text = await waitForContent(cdp, options.expects, deadline, lines, exitInfo)
    for (const item of options.expects) {
      checks.push({ kind: 'expect', text: item, ok: text.includes(item) })
    }
    for (const expression of options.evals) {
      const value = describeRemote(await evaluate(cdp, expression))
      record('eval', `${expression} => ${value}`)
      checks.push({ kind: 'eval', text: expression, ok: true, value })
    }
    for (const expression of options.asserts) {
      const value = await evaluate(cdp, expression)
      const ok = value.value === true
      checks.push({ kind: 'assert', text: expression, ok, value: describeRemote(value) })
      if (!ok) fail(`断言不为 true：${expression}\n实际结果：${describeRemote(value) || '无法序列化的对象，请改成布尔表达式'}`)
    }
    await sleep(300)
    for (const item of options.logHas) {
      const ok = lines.some((line) => line.includes(item))
      checks.push({ kind: 'log-has', text: item, ok })
      if (!ok) fail(`运行日志里没有：${item}`)
    }
    for (const item of options.logLacks) {
      const ok = !lines.some((line) => line.includes(item))
      checks.push({ kind: 'log-lacks', text: item, ok })
      if (!ok) fail(`运行日志里出现了不应存在的内容：${item}`)
    }
    if (options.failOnException && exceptions.length > 0) fail(`页面有未捕获异常 ${exceptions.length} 条`)

    const image = await captureScreenshot(cdp)
    await writeFile(screenshotFile, image)
  } catch (error) {
    failure = error
    if (cdp) {
      try {
        const image = await captureScreenshot(cdp)
        await writeFile(screenshotFile, image)
      } catch {
        // 失败时能截到就留下，截不到不覆盖原来的错误。
      }
    }
  } finally {
    cdp?.close()
  }

  const passed = !failure && checks.every((item) => item.ok)
  const report = {
    ok: passed,
    mode: options.mode,
    port,
    url: page?.url ?? '',
    title: page?.title ?? '',
    screenshot: existsSync(screenshotFile) ? screenshotFile : '',
    log: logFile,
    checks,
    exceptions
  }
  await writeFile(logFile, `${lines.join('\n')}${lines.length ? '\n' : ''}`, 'utf8')
  await writeFile(reportFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8')

  if (existsSync(screenshotFile)) console.log(`截图：${screenshotFile}`)
  console.log(`运行日志：${logFile}`)
  if (exceptions.length > 0) {
    console.log(`页面异常 ${exceptions.length} 条，详见运行日志。`)
    for (const item of exceptions.slice(0, 5)) console.log(item)
  }
  for (const item of checks) {
    const label = item.kind === 'expect' ? `文字「${item.text}」` : `${item.kind} ${item.text}`
    console.log(`${item.ok ? '通过' : '失败'}：${label}`)
  }

  process.off('SIGINT', onSignal)
  process.off('SIGTERM', onSignal)

  if (!options.keep || !child) {
    await shutdown()
    await removeDir(userData)
  }

  if (failure) {
    console.error(failure instanceof Error ? failure.message : failure)
    process.exitCode = 1
  } else if (passed) {
    console.log('功能检查通过。')
  }

  if (options.keep && child && !stopping) {
    console.log('程序保持打开。按 Ctrl+C 结束。')
    console.log(`CDP：http://127.0.0.1:${port}/json/list`)
    await new Promise((resolve) => {
      const finish = () => resolve()
      child.once('exit', finish)
      process.once('SIGINT', finish)
      process.once('SIGTERM', finish)
    })
    await shutdown()
    await removeDir(userData)
  }
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
