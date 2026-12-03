import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(desktopRoot, '../..')
const sourceDir = join(repoRoot, 'native', 'media-engine')
const buildDir = join(sourceDir, 'build')
const ffmpegDir = join(desktopRoot, 'third_party', 'ffmpeg', 'extracted', 'ffmpeg-master-latest-win64-lgpl-shared')
const cmake = 'C:\\Program Files (x86)\\Microsoft Visual Studio\\2022\\BuildTools\\Common7\\IDE\\CommonExtensions\\Microsoft\\CMake\\CMake\\bin\\cmake.exe'
const vcvars = 'C:\\Program Files (x86)\\Microsoft Visual Studio\\2022\\BuildTools\\VC\\Auxiliary\\Build\\vcvars64.bat'

if (!existsSync(join(ffmpegDir, 'include', 'libavformat', 'avformat.h'))) {
  console.error('还没有 FFmpeg 开发文件。先完成运行库下载。')
  process.exit(1)
}

mkdirSync(buildDir, { recursive: true })
const scriptPath = join(buildDir, 'compile.cmd')
writeFileSync(
  scriptPath,
  [
    '@echo off',
    `call "${vcvars}"`,
    `if errorlevel 1 exit /b 1`,
    `"${cmake}" -S "${sourceDir}" -B "${buildDir}" -G "Visual Studio 17 2022" -A x64 -T v141 -DFFMPEG_DIR="${ffmpegDir}"`,
    `if errorlevel 1 exit /b 1`,
    `"${cmake}" --build "${buildDir}" --config Release`,
    `if errorlevel 1 exit /b 1`
  ].join('\r\n'),
  'utf8'
)
const result = spawnSync('cmd.exe', ['/d', '/c', scriptPath], {
  cwd: sourceDir,
  encoding: 'utf8',
  maxBuffer: 20 * 1024 * 1024
})
if (result.stdout) process.stdout.write(result.stdout)
if (result.stderr) process.stderr.write(result.stderr)
if (result.status !== 0) process.exit(result.status ?? 1)

const exe = join(buildDir, 'Release', 'media-engine.exe')
if (!existsSync(exe)) {
  console.error(`没有生成 ${exe}`)
  process.exit(1)
}
copyFileSync(exe, join(desktopRoot, 'resources', 'engine', 'media-engine.exe'))
console.log('已编译并放入 media-engine.exe')
