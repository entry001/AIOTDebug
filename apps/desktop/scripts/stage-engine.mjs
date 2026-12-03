import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(desktopRoot, '../..')
const dest = join(desktopRoot, 'resources', 'engine')
const cacheRoot = join(desktopRoot, 'third_party', 'ffmpeg')
const manifest = JSON.parse(readFileSync(join(desktopRoot, 'third_party', 'ffmpeg-lgpl.json'), 'utf8'))

rmSync(dest, { recursive: true, force: true })
mkdirSync(dest, { recursive: true })
mkdirSync(cacheRoot, { recursive: true })

function walkFiles(dir, predicate, depth = 0, found = []) {
  if (depth > 6 || !existsSync(dir)) return found
  let names
  try {
    names = readdirSync(dir)
  } catch {
    return found
  }
  for (const name of names) {
    if (name === 'node_modules' || name === '.git' || name === 'release' || name === 'out' || name === 'dist') continue
    const full = join(dir, name)
    let info
    try {
      info = statSync(full)
    } catch {
      continue
    }
    if (info.isDirectory()) walkFiles(full, predicate, depth + 1, found)
    else if (predicate(name)) found.push(full)
  }
  return found
}

function download(url, file) {
  if (existsSync(file)) rmSync(file)
  const result = spawnSync(
    'curl.exe',
    ['-L', '--fail', '-sS', '--retry', '2', '--connect-timeout', '20', '--max-time', '300', '-A', 'AIOTDebug-pack', '-o', file, url],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
  )
  if (result.status !== 0 || !existsSync(file) || statSync(file).size < 128) {
    if (existsSync(file)) rmSync(file)
    throw new Error((result.stderr || '').trim() || `下载失败 ${url}`)
  }
}

async function downloadFirst(urls, file) {
  const errors = []
  for (const url of urls) {
    try {
      download(url, file)
      return url
    } catch (error) {
      errors.push(`${url}：${error instanceof Error ? error.message : error}`)
    }
  }
  throw new Error(errors.join('\n'))
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function findChildDir(root, name) {
  if (existsSync(join(root, name))) return join(root, name)
  for (const entry of readdirSync(root)) {
    const candidate = join(root, entry, name)
    if (existsSync(candidate)) return candidate
  }
  return null
}

async function stageFfmpeg() {
  const zipPath = join(cacheRoot, 'ffmpeg-lgpl-shared.zip')
  const extractRoot = join(cacheRoot, 'extracted')
  const sources = [...(manifest.mirrors ?? []), manifest.buildUrl]
  let fetchedFrom = manifest.buildUrl
  if (!existsSync(zipPath) || statSync(zipPath).size < 1000000) {
    console.log('正在下载 LGPL 版 FFmpeg')
    fetchedFrom = await downloadFirst(sources, zipPath)
  }
  rmSync(extractRoot, { recursive: true, force: true })
  mkdirSync(extractRoot, { recursive: true })
  const extracted = spawnSync('tar', ['-xf', zipPath, '-C', extractRoot], { encoding: 'utf8' })
  if (extracted.status !== 0) {
    throw new Error(extracted.stderr || '解压 FFmpeg 失败')
  }

  const binDir = findChildDir(extractRoot, 'bin')
  if (!binDir) throw new Error('FFmpeg 压缩包里没有 bin 目录')
  const ffmpegExe = join(binDir, 'ffmpeg.exe')
  const version = spawnSync(ffmpegExe, ['-version'], { encoding: 'utf8' })
  if (version.status !== 0) throw new Error(version.stderr || '无法读取 FFmpeg 版本')
  const versionText = version.stdout
  const configuration = versionText.split(/\r?\n/).find((line) => line.startsWith('configuration:')) ?? ''
  if (configuration.includes('--enable-gpl') || configuration.includes('--enable-nonfree')) {
    throw new Error('拒绝打包启用了 GPL 或非自由组件的 FFmpeg')
  }

  const dlls = readdirSync(binDir).filter((name) => name.toLowerCase().endsWith('.dll'))
  if (!dlls.some((name) => name.toLowerCase().startsWith('avcodec-'))) {
    throw new Error('FFmpeg 运行库里没有 avcodec')
  }
  for (const name of dlls) copyFileSync(join(binDir, name), join(dest, name))

  const licenseDir = join(dest, 'licenses')
  mkdirSync(licenseDir, { recursive: true })
  await downloadFirst([`https://gh-proxy.com/${manifest.licenseUrl}`, manifest.licenseUrl], join(licenseDir, 'COPYING.LGPLv2.1.txt'))
  await downloadFirst([`https://gh-proxy.com/${manifest.licenseNoteUrl}`, manifest.licenseNoteUrl], join(licenseDir, 'FFmpeg-LICENSE.md'))

  const buildInfo = {
    name: manifest.name,
    license: manifest.license,
    versionText: versionText.split(/\r?\n/).slice(0, 4).join('\n'),
    configuration,
    source: manifest.source,
    buildProject: manifest.buildProject,
    buildUrl: manifest.buildUrl,
    fetchedFrom,
    zipSha256: sha256(zipPath),
    files: dlls.sort()
  }
  writeFileSync(join(dest, 'ffmpeg-build.json'), `${JSON.stringify(buildInfo, null, 2)}\n`, 'utf8')
  console.log(`已放入 FFmpeg LGPL 运行库 ${dlls.length} 个。`)
}

const envExe = process.env.AIOTDEBUG_ENGINE || process.env.MEDIA_ENGINE_EXE
let exe = envExe && existsSync(envExe) ? envExe : null
if (!exe) {
  const hits = walkFiles(repoRoot, (name) => name.toLowerCase() === 'media-engine.exe')
  exe = hits[0] ?? null
}
if (exe) {
  copyFileSync(exe, join(dest, 'media-engine.exe'))
  console.log('已放入 media-engine.exe')
} else {
  console.warn('未找到 media-engine.exe。安装包只带 FFmpeg 运行库，不带引擎程序。')
}

try {
  await stageFfmpeg()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
