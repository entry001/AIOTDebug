import { spawn } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fileURLToPath } from 'node:url'

const desktopRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const unpacked = join(desktopRoot, 'release', 'win-unpacked')
const exe = join(unpacked, 'AIOTDebug.exe')
const releaseDir = join(desktopRoot, 'release')

if (!existsSync(exe)) {
  console.error(`未找到目录包：${exe}`)
  process.exit(1)
}

const banned = []
function walk(dir, depth) {
  if (depth > 8) return
  let names
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const name of names) {
    const full = join(dir, name)
    if (name.toLowerCase() === 'pro') banned.push(full)
    let info
    try {
      info = statSync(full)
    } catch {
      continue
    }
    if (info.isDirectory()) walk(full, depth + 1)
  }
}
walk(unpacked, 0)

const asarFile = join(unpacked, 'resources', 'app.asar')
const asarCandidates = [
  join(desktopRoot, 'node_modules/@electron/asar/lib/asar.js'),
  join(desktopRoot, '../../node_modules/@electron/asar/lib/asar.js'),
  join(desktopRoot, '../../node_modules/app-builder-lib/node_modules/@electron/asar/lib/asar.js')
]
if (existsSync(asarFile)) {
  let listed = false
  for (const candidate of asarCandidates) {
    if (!existsSync(candidate)) continue
    const mod = await import(pathToFileURL(candidate).href)
    const listPackage = mod.listPackage ?? mod.default?.listPackage
    if (!listPackage) continue
    const entries = listPackage(asarFile)
    listed = true
    for (const entry of entries) {
      const parts = entry.split(/[/\\]/)
      if (parts.some((part) => part.toLowerCase() === 'pro')) banned.push(`app.asar:${entry}`)
    }
    break
  }
  if (!listed) console.warn('未能列出 app.asar，只检查了安装目录上的文件。')
}

if (banned.length > 0) {
  console.error('安装包里出现了 pro：')
  for (const item of banned) console.error(item)
  process.exit(1)
}

const engineDir = join(unpacked, 'resources', 'engine')
console.log(`目录包：${unpacked}`)
if (existsSync(releaseDir)) {
  const setups = readdirSync(releaseDir).filter((name) => name.toLowerCase().endsWith('.exe'))
  for (const name of setups) console.log(`安装程序：${join(releaseDir, name)}`)
}
if (!existsSync(engineDir)) {
  console.error('安装包没有 resources/engine。')
  process.exit(1)
}
const engineFiles = readdirSync(engineDir)
const codec = engineFiles.find((name) => /^avcodec-.+\.dll$/i.test(name))
const format = engineFiles.find((name) => /^avformat-.+\.dll$/i.test(name))
if (!codec || !format) {
  console.error('resources/engine 缺少 FFmpeg 的 avcodec 或 avformat 运行库。')
  process.exit(1)
}
if (!engineFiles.includes('media-engine.exe')) {
  console.error('resources/engine 缺少 media-engine.exe。')
  process.exit(1)
}
const noticeFile = join(unpacked, 'resources', 'notices', 'OPEN-SOURCE-NOTICES.txt')
if (!existsSync(noticeFile)) {
  console.error('安装包没有开源声明。')
  process.exit(1)
}
console.log(`引擎文件：${engineFiles.join(', ')}`)
console.log(`开源声明：${noticeFile}`)

const env = { ...process.env }
delete env.ELECTRON_RENDERER_URL
const child = spawn(exe, [], { cwd: unpacked, env, stdio: ['ignore', 'pipe', 'pipe'] })
let output = ''
child.stdout?.on('data', (chunk) => {
  output += chunk.toString()
})
child.stderr?.on('data', (chunk) => {
  output += chunk.toString()
})

let accepted = false
const timer = setTimeout(() => {
  accepted = true
  console.log('目录包已启动，并在不依赖仓库构建目录的情况下保持运行。')
  spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
}, 5000)

child.on('exit', (code) => {
  if (accepted) {
    process.exit(0)
    return
  }
  clearTimeout(timer)
  console.error(`应用提前退出，代码 ${code ?? '未知'}`)
  if (output.trim()) console.error(output.trim())
  process.exit(1)
})
