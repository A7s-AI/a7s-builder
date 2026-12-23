import { spawnSync } from 'node:child_process'

export const FFMPEG_INSTALL_COMMANDS = Object.freeze({
  macos: 'brew install ffmpeg',
  linux: 'sudo apt install ffmpeg',
  windows: 'winget install Gyan.FFmpeg',
})

export function formatMissingFfmpegMessage() {
  return [
    '未检测到 ffmpeg，无法运行媒体/视频合成测试。',
    'Missing required dependency: ffmpeg (needed for media and video rendering tests).',
    '',
    '请先安装 ffmpeg 后重试 (Install ffmpeg and re-run):',
    `  macOS:   ${FFMPEG_INSTALL_COMMANDS.macos}`,
    `  Linux:   ${FFMPEG_INSTALL_COMMANDS.linux}`,
    `  Windows: ${FFMPEG_INSTALL_COMMANDS.windows}`,
  ].join('\n')
}

export function checkFfmpegAvailable({ env = process.env, probe } = {}) {
  if (typeof probe === 'function') {
    return Boolean(probe())
  }
  const result = spawnSync('ffmpeg', ['-version'], {
    env,
    stdio: 'ignore',
    windowsHide: true,
  })
  return !result.error && result.status === 0
}

export function requireFfmpeg({ env = process.env, probe, writeError = text => process.stderr.write(text) } = {}) {
  if (checkFfmpegAvailable({ env, probe })) return true
  writeError(formatMissingFfmpegMessage() + '\n')
  return false
}
