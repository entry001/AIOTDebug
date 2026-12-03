import { createRequire } from 'node:module'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(desktopRoot, 'package.json'))
const desktopPackage = JSON.parse(readFileSync(join(desktopRoot, 'package.json'), 'utf8'))
const noticesRoot = join(desktopRoot, 'build', 'notices')
const licenseRoot = join(noticesRoot, 'licenses')
const bundledUi = ['react', 'react-dom', 'tdesign-react', 'tdesign-icons-react']

mkdirSync(licenseRoot, { recursive: true })

function licenseOf(pkg) {
  if (typeof pkg.license === 'string') return pkg.license
  if (pkg.license && typeof pkg.license === 'object' && typeof pkg.license.type === 'string') return pkg.license.type
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((item) => item.type).filter(Boolean).join(' OR ')
  return '未标明'
}

function homepageOf(pkg) {
  if (typeof pkg.homepage === 'string') return pkg.homepage
  const repo = pkg.repository
  if (typeof repo === 'string') return repo
  if (repo && typeof repo.url === 'string') return repo.url.replace(/^git\+/, '').replace(/\.git$/, '')
  return ''
}

function findLicenseFile(dir) {
  const names = readdirSync(dir)
  const preferred = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'LICENCE.md', 'COPYING', 'COPYING.txt']
  for (const name of preferred) {
    if (names.includes(name)) return join(dir, name)
  }
  const fallback = names.find((name) => /^(license|licence|copying)/i.test(name) && !name.endsWith('.html'))
  return fallback ? join(dir, fallback) : null
}

function copyrightLines(file) {
  if (!file) return []
  const text = readFileSync(file, 'utf8')
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^copyright\b/i.test(line))
    .slice(0, 4)
}

const records = []
const seen = new Set()

function visit(name, recurse) {
  if (!name || seen.has(name) || name.startsWith('@aiotdebug/')) return
  let packageJson
  try {
    packageJson = require.resolve(`${name}/package.json`)
  } catch {
    return
  }
  seen.add(name)
  const dir = dirname(packageJson)
  const pkg = JSON.parse(readFileSync(packageJson, 'utf8'))
  const licenseFile = findLicenseFile(dir)
  let copied = ''
  if (licenseFile) {
    const info = readFileSync(licenseFile)
    if (info.length > 0 && info.length < 120000) {
      const dot = licenseFile.lastIndexOf('.')
      const ext = dot > licenseFile.length - 8 ? licenseFile.slice(dot) : '.txt'
      copied = `${name.replace(/[\\/]/g, '__')}${ext}`
      copyFileSync(licenseFile, join(licenseRoot, copied))
    }
  }
  records.push({
    name: pkg.name || name,
    version: pkg.version || '未知',
    license: licenseOf(pkg),
    homepage: homepageOf(pkg),
    copyright: copyrightLines(licenseFile),
    licenseFile: copied
  })
  if (!recurse) return
  for (const dependency of Object.keys(pkg.dependencies ?? {})) visit(dependency, true)
}

for (const name of Object.keys(desktopPackage.dependencies ?? {})) visit(name, true)
for (const name of bundledUi) visit(name, true)
visit('electron', false)

records.sort((a, b) => a.name.localeCompare(b.name))

const ffmpegInfoPath = join(desktopRoot, 'resources', 'engine', 'ffmpeg-build.json')
if (!existsSync(ffmpegInfoPath)) {
  console.error('缺少 FFmpeg 构建信息，无法写开源声明。')
  process.exit(1)
}
const ffmpeg = JSON.parse(readFileSync(ffmpegInfoPath, 'utf8'))
const hasEngine = existsSync(join(desktopRoot, 'resources', 'engine', 'media-engine.exe'))

const lines = [
  'AIOT 调试工作站开源组件声明',
  '',
  '本安装包包含下列第三方开源软件。每条写明名称、版本、许可证和来源。',
  '许可证原文在安装目录的 resources\\notices\\licenses。',
  'Electron 附带的 Chromium 许可证原文在主程序同目录的 LICENSES.chromium.html，Electron 自身许可证在 LICENSE.electron.txt。',
  '',
  '这些许可证只约束对应组件，不是本工作站自身代码的许可证。',
  '',
  'FFmpeg 以动态链接库放在 resources\\engine，许可证是 LGPL-2.1-or-later。',
  '这次使用 BtbN 的 LGPL 共享库构建：未启用 GPL，已关闭 libx264 和 libx265，并启用 --enable-version3，因此可以包含 LGPL-3.0 的依赖。',
  'FFmpeg 库本身是 DLL，可以按 LGPL 替换。构建配置里还有一些被静态链进这些 DLL 的第三方库，名称都写在下面的 configuration 中。',
  'FFmpeg 源代码：https://github.com/FFmpeg/FFmpeg',
  hasEngine
    ? '同目录中的 media-engine.exe 是本工作站调用上述库的程序，不是 FFmpeg 本身。'
    : '本次安装包没有附带 media-engine.exe。FFmpeg 运行库已放入 resources\\engine，供以后的媒体引擎按 LGPL 动态链接。',
  '',
  '一、FFmpeg',
  `名称：${ffmpeg.name}`,
  `许可证：${ffmpeg.license}`,
  '版本与构建信息：',
  ffmpeg.versionText,
  ffmpeg.configuration,
  `源代码：${ffmpeg.source}`,
  `上游构建：${ffmpeg.buildUrl}`,
  `构建项目：${ffmpeg.buildProject}`,
  `本次下载：${ffmpeg.fetchedFrom}`,
  `压缩包 SHA-256：${ffmpeg.zipSha256}`,
  `运行库：${ffmpeg.files.join(', ')}`,
  '许可证原文：resources\\engine\\licenses\\COPYING.LGPLv2.1.txt',
  'FFmpeg 许可证说明：resources\\engine\\licenses\\FFmpeg-LICENSE.md',
  '',
  '二、随包分发或编进界面的其他组件'
]

for (const record of records) {
  lines.push('')
  lines.push(`${record.name} ${record.version}`)
  lines.push(`许可证：${record.license}`)
  if (record.homepage) lines.push(`来源：${record.homepage}`)
  if (record.copyright.length > 0) lines.push(...record.copyright)
  if (record.licenseFile) lines.push(`许可证原文：resources\\notices\\licenses\\${record.licenseFile}`)
}

lines.push('')
writeFileSync(join(noticesRoot, 'OPEN-SOURCE-NOTICES.txt'), `\uFEFF${lines.join('\r\n')}`, 'utf8')
console.log(`已写入开源声明，共 ${records.length} 个组件，另加 FFmpeg。`)
