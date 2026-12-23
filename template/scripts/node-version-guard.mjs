// Zero-dependency Node.js version guard safe to parse & execute on legacy Node (16/18/20/22).
export const MIN_NODE_MAJOR = 24

export function parseNodeMajor(versionString) {
  const cleaned = String(versionString == null ? '' : versionString).trim().replace(/^v/i, '')
  const match = /^(\d+)/.exec(cleaned)
  return match ? Number(match[1]) : 0
}

export function checkNodeVersion(options) {
  const opts = options || {}
  const version = opts.version === undefined ? process.versions.node : opts.version
  const minMajor = opts.minMajor === undefined ? MIN_NODE_MAJOR : opts.minMajor
  const major = parseNodeMajor(version)
  if (major >= minMajor) {
    return { ok: true, major, version: String(version) }
  }
  const display = String(version || 'unknown').replace(/^v/i, '')
  const message =
    `当前 Node.js 版本为 v${display}，A7s Builder 需要 Node.js ${minMajor}+（LTS）。\n` +
    `请先升级后再重试，例如：nvm install ${minMajor} && nvm use ${minMajor}（或前往 https://nodejs.org 下载）。\n` +
    `Node.js v${display} is not supported; A7s Builder requires Node.js ${minMajor}+ (LTS).`
  return { ok: false, major, version: display, message }
}

export function ensureSupportedNodeOrExit(options) {
  const result = checkNodeVersion(options)
  if (!result.ok) {
    process.stderr.write(result.message + '\n')
    process.exit(1)
  }
  return result
}
