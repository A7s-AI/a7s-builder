import { parseArgs } from 'node:util'

export const MIN_NODE_MAJOR = 24

export const CREATE_OPTIONS = Object.freeze({
  target: { type: 'string' },
  name: { type: 'string' },
  preset: { type: 'string' },
  design: { type: 'string' },
  theme: { type: 'string' },
  add: { type: 'string', multiple: true },
  modules: { type: 'string' },
  brief: { type: 'string' },
  'product-config': { type: 'string' },
  plan: { type: 'boolean' },
  help: { type: 'boolean' },
})

export const VALID_CREATE_FLAGS = Object.freeze(Object.keys(CREATE_OPTIONS).map(key => `--${key}`))
export const VALID_PRESETS = Object.freeze(['launch-assistant'])
export const VALID_MODULES = Object.freeze([
  'launch-assistant',
  'image',
  'video',
  'tts',
  'agent-api',
  'media',
  'a7s',
  'marketing',
  'sandbox',
  'commerce',
  'credit-packs',
])
export const VALID_THEMES = Object.freeze([
  'vercel',
  'apple',
  'claude',
  'airbnb',
  'supabase',
  'wise',
  'ibm',
  'clickhouse',
  'posthog',
  'resend',
  'editorial-paper',
  'light',
  'dark',
  'system',
])

export class CliUsageError extends Error {
  constructor(message, { exitCode = 1 } = {}) {
    super(message)
    this.name = 'CliUsageError'
    this.exitCode = exitCode
  }
}

export function parseNodeMajor(versionString) {
  const cleaned = String(versionString ?? '').trim().replace(/^v/i, '')
  const match = /^(\d+)/.exec(cleaned)
  return match ? Number(match[1]) : 0
}

export function checkNodeVersion({ version = process.versions.node, minMajor = MIN_NODE_MAJOR } = {}) {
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

export function assertSupportedNodeVersion(options = {}) {
  const result = checkNodeVersion(options)
  if (!result.ok) throw new CliUsageError(result.message)
  return result
}

export function levenshtein(a, b) {
  const s = String(a)
  const t = String(b)
  if (s === t) return 0
  if (!s.length) return t.length
  if (!t.length) return s.length
  let prev = Array.from({ length: t.length + 1 }, (_, idx) => idx)
  for (let i = 1; i <= s.length; i++) {
    const curr = [i]
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    prev = curr
  }
  return prev[t.length]
}

export function suggestClosest(input, candidates, { maxDistance } = {}) {
  const needle = String(input ?? '').trim().toLowerCase()
  if (!needle) return null
  const limit = maxDistance ?? Math.max(2, Math.min(3, Math.ceil(needle.length * 0.45)))
  let best = null
  let bestDist = Infinity
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase()
    const dist = levenshtein(needle, lower)
    if (dist <= limit && dist < bestDist) {
      best = candidate
      bestDist = dist
    }
  }
  return best
}

function formatUnknownOptionMessage(flag) {
  const suggestion = suggestClosest(flag, VALID_CREATE_FLAGS)
  if (suggestion) {
    return `没有 ${flag}，是不是 ${suggestion}？（Unknown flag ${flag}. Did you mean ${suggestion}?）`
  }
  return `不支持的参数：${flag}。运行 --help 查看全部可用参数。（Unknown flag ${flag}. Run with --help to see supported flags.）`
}

function extractUnknownFlag(error, argv) {
  const fromMsg = /Unknown option '([^']+)'/i.exec(error?.message ?? '')?.[1]
  if (fromMsg) return fromMsg
  for (const token of argv) {
    if (!token.startsWith('-')) continue
    const flag = token.split('=')[0]
    if (!VALID_CREATE_FLAGS.includes(flag)) return flag
  }
  return '--unknown'
}

export function parseCreateArgs(argv = process.argv.slice(2)) {
  try {
    const parsed = parseArgs({
      args: argv,
      options: CREATE_OPTIONS,
      strict: true,
      allowPositionals: false,
    })
    return parsed.values
  } catch (error) {
    if (error?.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
      const flag = extractUnknownFlag(error, argv)
      throw new CliUsageError(formatUnknownOptionMessage(flag))
    }
    if (error?.code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
      const match = /Option '([^']+)'/i.exec(error.message ?? '')
      const flag = match?.[1] ?? '参数'
      throw new CliUsageError(
        `参数 ${flag} 缺少取值或格式不正确。运行 --help 查看用法。（Option ${flag} requires a valid value. Run with --help for usage.）`,
      )
    }
    if (error?.code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL') {
      const token = /Unexpected argument '([^']+)'/i.exec(error.message ?? '')?.[1] ?? ''
      const suggestion = token ? suggestClosest(`--${token.replace(/^-+/, '')}`, VALID_CREATE_FLAGS) : null
      if (suggestion) {
        throw new CliUsageError(
          `参数位置不正确：${token}，是不是想写 ${suggestion}？（Unexpected argument "${token}". Did you mean ${suggestion}?）`,
        )
      }
      throw new CliUsageError(
        `存在未识别的位置参数：${token || '(empty)'}。请使用 --target 等具名参数，运行 --help 查看用法。（Unexpected positional argument "${token}". Run with --help for usage.）`,
      )
    }
    throw new CliUsageError(error?.message || '参数解析失败。（Failed to parse CLI arguments.）')
  }
}

export function validatePresetArg(preset) {
  if (preset === undefined) return
  if (VALID_PRESETS.includes(preset)) return
  const suggestion = suggestClosest(preset, VALID_PRESETS)
  if (suggestion) {
    throw new CliUsageError(
      `没有预设 "${preset}"，是不是 "${suggestion}"？（Unknown preset "${preset}". Did you mean "${suggestion}"?）`,
    )
  }
  throw new CliUsageError(
    `未知预设："${preset}"。可用预设：${VALID_PRESETS.join(', ')}。（Unknown preset "${preset}". Available: ${VALID_PRESETS.join(', ')}.）`,
  )
}

export function validateModuleName(feature) {
  if (VALID_MODULES.includes(feature)) return
  const suggestion = suggestClosest(feature, VALID_MODULES)
  if (suggestion) {
    throw new CliUsageError(
      `没有模块 "${feature}"，是不是 "${suggestion}"？（Unknown module "${feature}". Did you mean "${suggestion}"?）`,
    )
  }
  throw new CliUsageError(
    `未知模块："${feature}"。可用模块：${VALID_MODULES.join(', ')}。（Unknown module: ${feature}.）`,
  )
}

export function validateThemeArg(theme) {
  if (theme === undefined) return
  const normalized = theme.trim().toLowerCase()
  if (VALID_THEMES.includes(normalized)) return normalized
  const suggestion = suggestClosest(normalized, VALID_THEMES)
  if (suggestion) {
    throw new CliUsageError(
      `没有主题 "${theme}"，是不是 "${suggestion}"？（Unknown theme "${theme}". Did you mean "${suggestion}"?）`,
    )
  }
  throw new CliUsageError(
    `未知主题："${theme}"。可用主题：${VALID_THEMES.join(', ')}。（Unknown theme "${theme}". Available: ${VALID_THEMES.join(', ')}.）`,
  )
}
