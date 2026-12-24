import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveCfBinOrThrow } from './cf-bin.mjs'
import {
  acquireDevInstanceLock,
  formatActiveInstanceMessage,
  inspectActiveDevInstance,
  releaseDevInstanceLock,
  writeDevInstanceLock,
} from './dev-instance-lock.mjs'
import { recordWishMoment } from './wish-timing.mjs'
import {
  classifyPortConflict,
  computePortRetryDelayMs,
  DEFAULT_PREVIEW_PORT,
  extractVitePortOptions,
  findAvailablePort,
  isPortFree,
  MAX_DEV_PORT_RETRIES,
  withVitePortArg,
} from './dev-ports.mjs'
import { ensureLocalAppDb, ensureLocalSecrets } from './local-setup.mjs'

const KNOWN_DEV_FLAGS = [
  '--port',
  '-p',
  '--host',
  '--strictPort',
  '--open',
  '--profile',
  '--mode',
  '-m',
  '--local',
  '--persist-to',
  '--quiet',
  '-q',
  '--dry-run',
  '--zone',
  '-z',
  '--migrate-only',
  '--force-migrate',
  '--teams',
  '--agent',
  '--password',
  '--simulate-grant',
  '--simulate-refund',
  '--sku',
  '--help',
  '-h',
]

const VALUE_REQUIRED_FLAGS = new Set([
  '--port',
  '-p',
  '--profile',
  '--mode',
  '-m',
  '--persist-to',
  '--zone',
  '-z',
  '--simulate-grant',
  '--simulate-refund',
  '--sku',
])

const OPTIONAL_VALUE_FLAGS = new Set(['--host', '--open'])
const VITE_FLAGS = new Set(['--port', '-p', '--host', '--strictPort', '--open'])
const CF_ONLY_FLAGS = new Set(['--mode', '-m', '--local', '--persist-to', '--quiet', '-q', '--dry-run', '--zone', '-z'])
const COMMERCE_FLAGS = new Set([
  '--migrate-only',
  '--force-migrate',
  '--teams',
  '--agent',
  '--password',
  '--simulate-grant',
  '--simulate-refund',
  '--sku',
])

function levenshtein(a, b) {
  const s = String(a)
  const t = String(b)
  if (s === t) return 0
  if (!s.length) return t.length
  if (!t.length) return s.length
  let prev = Array.from({ length: t.length + 1 }, (_, i) => i)
  for (let i = 1; i <= s.length; i += 1) {
    const curr = [i]
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    prev = curr
  }
  return prev[t.length]
}

function suggestFlag(flag) {
  const needle = String(flag ?? '').toLowerCase()
  const limit = Math.max(2, Math.min(3, Math.ceil(needle.length * 0.45)))
  let best = null
  let bestDist = Infinity
  for (const candidate of KNOWN_DEV_FLAGS) {
    const dist = levenshtein(needle, candidate.toLowerCase())
    if (dist <= limit && dist < bestDist) {
      best = candidate
      bestDist = dist
    }
  }
  return best
}

export class DevCliError extends Error {
  constructor(message) {
    super(message)
    this.name = 'DevCliError'
  }
}

export function formatDevHelp({ hasCommerceLocal = false } = {}) {
  const lines = [
    '用法 / Usage: pnpm dev [-- [options]]',
    '',
    '常用本地预览参数 (Preview options):',
    '  --port, -p <number>    指定预览端口 (Port between 1024 and 65535, default 5173)',
    '  --host [address]       监听地址 (Host address, e.g. 127.0.0.1 or localhost)',
    '  --strictPort           端口被占用时直接报错退出，不自动切换端口',
    '  --open [path]          启动后自动在浏览器打开预览',
    '  --profile <name>       Cloudflare CLI 配置档 (default: default)',
    '  --help, -h             显示此帮助信息',
  ]
  if (hasCommerceLocal) {
    lines.push(
      '',
      '账户与本地数据库参数 (Commerce local preview options):',
      '  --migrate-only         仅检查并应用本地 D1 迁移后退出',
      '  --force-migrate        强制重新执行本地 D1 迁移与初始化检查',
      '  --teams / --agent / --password   启用对应的本地预览登录/团队能力',
      '  --simulate-grant <n>   本地模拟充值发放积分（仅限本地 test 模式）',
      '  --simulate-refund <id> 本地模拟全额退款（仅限本地 test 模式）',
    )
  }
  return lines.join('\n') + '\n'
}

/**
 * Parses `pnpm dev` CLI arguments cleanly, preserving full compatibility with
 * `pnpm dev -- --port 4342 --strictPort --host 127.0.0.1`, `--open`, and `--help`,
 * and turning unknown flags into concise single-line suggestions with zero stack traces.
 */
export function parseDevArgs(rawArgv = []) {
  const tokens = rawArgv.filter(token => token !== '--')
  let help = false
  const cfArgs = []
  const viteArgs = []
  const normalizedArgs = []
  let hasCfOnlyFlags = false
  let hasCommerceFlags = false

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (!token.startsWith('-')) {
      throw new DevCliError(
        `不支持的位置参数：${token}。运行 \`pnpm dev -- --help\` 查看全部可用参数。（Unexpected argument "${token}". Run \`pnpm dev -- --help\` for usage.）`,
      )
    }
    const eqIndex = token.indexOf('=')
    const flag = eqIndex >= 0 ? token.slice(0, eqIndex) : token
    const inlineValue = eqIndex >= 0 ? token.slice(eqIndex + 1) : undefined

    if (flag === '--help' || flag === '-h') {
      help = true
      continue
    }

    if (!KNOWN_DEV_FLAGS.includes(flag)) {
      const suggestion = suggestFlag(flag)
      const hint = suggestion
        ? `没有 ${flag}，是不是 ${suggestion}？（Unknown option ${flag}. Did you mean ${suggestion}? Run \`pnpm dev -- --help\` for usage.）`
        : `不支持的参数：${flag}。运行 \`pnpm dev -- --help\` 查看全部可用参数。（Unknown option ${flag}. Run \`pnpm dev -- --help\` for usage.）`
      throw new DevCliError(hint)
    }

    let value = inlineValue
    if (VALUE_REQUIRED_FLAGS.has(flag)) {
      if (value === undefined) {
        const next = tokens[i + 1]
        if (next === undefined || next.startsWith('-')) {
          throw new DevCliError(
            `参数 ${flag} 缺少取值。运行 \`pnpm dev -- --help\` 查看用法。（Option ${flag} requires a value. Run \`pnpm dev -- --help\` for usage.）`,
          )
        }
        value = next
        i += 1
      }
      if (!value.trim()) {
        throw new DevCliError(
          `参数 ${flag} 的取值不能为空。（Option ${flag} cannot be empty.）`,
        )
      }
      if (flag === '--port' || flag === '-p') {
        const num = Number(value)
        if (!/^\d+$/.test(value) || !Number.isInteger(num) || num < 1024 || num > 65535) {
          throw new DevCliError(
            `参数 ${flag} 必须是 1024 到 65535 之间的整数。（Option ${flag} must be a port number between 1024 and 65535.）`,
          )
        }
      }
    } else if (OPTIONAL_VALUE_FLAGS.has(flag)) {
      if (value === undefined) {
        const next = tokens[i + 1]
        if (next !== undefined && !next.startsWith('-')) {
          value = next
          i += 1
        }
      }
    } else if (inlineValue !== undefined) {
      throw new DevCliError(
        `布尔参数 ${flag} 不需要取值。（Flag ${flag} does not accept a value.）`,
      )
    }

    const canonicalFlag = flag === '-p' ? '--port' : flag
    const pair = value !== undefined ? [canonicalFlag, value] : [canonicalFlag]
    normalizedArgs.push(...pair)

    if (VITE_FLAGS.has(flag)) {
      viteArgs.push(...pair)
    } else if (COMMERCE_FLAGS.has(flag)) {
      hasCommerceFlags = true
    } else {
      if (CF_ONLY_FLAGS.has(flag)) hasCfOnlyFlags = true
      cfArgs.push(...pair)
    }
  }

  return { help, cfArgs, viteArgs, normalizedArgs, hasCfOnlyFlags, hasCommerceFlags }
}

function readSiteConfig(cwd) {
  const path = join(cwd, 'site.config.json')
  if (!existsSync(path)) return {}
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * Detects whether the caller explicitly configured `STARTER_COMMERCE_DB_ID` via process
 * environment variables. Intentionally ignores `.dev.vars` / `.dev.vars.local` so a D1 ID
 * recorded in local dotenv files never accidentally bypasses `commerce/local.mjs` and leaves
 * `/api/account` returning 503. Never logs or mutates secrets.
 */
export function detectCustomCommerceDbId({ env = process.env } = {}) {
  if (typeof env?.STARTER_COMMERCE_DB_ID === 'string' && env.STARTER_COMMERCE_DB_ID.trim().length > 0) {
    return { configured: true, source: 'env' }
  }
  return { configured: false, source: null }
}

/**
 * Decides whether `pnpm dev` should launch `commerce/local.mjs` (for Commerce projects in
 * normal local preview mode) or run `cf dev` directly (for lightweight non-Commerce projects,
 * protected/live-media projects, or projects where the owner explicitly pinned
 * `STARTER_COMMERCE_DB_ID`).
 */
export function resolveDevCommand({
  cwd = process.cwd(),
  argv = process.argv.slice(2),
  env = process.env,
  site = readSiteConfig(cwd),
  resolveCf = () => resolveCfBinOrThrow().cli,
} = {}) {
  const commerceLocal = join(cwd, 'commerce', 'local.mjs')
  const hasCommerceLocal = existsSync(commerceLocal)
  const parsed = parseDevArgs(argv)

  if (parsed.help) {
    return {
      mode: 'help',
      helpText: formatDevHelp({ hasCommerceLocal }),
    }
  }

  const rawCfRequested = env.STARTER_DEV_RAW_CF === 'true' || env.STARTER_DEV_RAW_CF === '1'
  const customDb = hasCommerceLocal ? detectCustomCommerceDbId({ cwd, env }) : { configured: false, source: null }

  if (hasCommerceLocal && customDb.configured && !rawCfRequested && !parsed.hasCommerceFlags) {
    const cfDevArgs = [
      resolveCf(),
      'dev',
      ...parsed.cfArgs,
      ...(parsed.viteArgs.length > 0 ? ['--', ...parsed.viteArgs] : []),
    ]
    return {
      mode: 'cf-dev',
      reason: 'custom-commerce-db-id',
      notice:
        `[dev] 检测到已通过 STARTER_COMMERCE_DB_ID 指定本地库（来源：${customDb.source}），沿用直接启动模式以保留现有数据库，不新建空库、不修改配置。 / Detected STARTER_COMMERCE_DB_ID (${customDb.source}); launching \`cf dev\` directly to preserve your configured local database.`,
      command: process.execPath,
      args: cfDevArgs,
    }
  }

  const canAutoCommerce =
    hasCommerceLocal &&
    !rawCfRequested &&
    !parsed.hasCfOnlyFlags &&
    site.testProtection !== true &&
    site.media?.enabled !== true

  if (canAutoCommerce) {
    return {
      mode: 'commerce-local',
      command: process.execPath,
      args: [commerceLocal, ...parsed.normalizedArgs],
    }
  }

  const cfDevArgs = [
    resolveCf(),
    'dev',
    ...parsed.cfArgs,
    ...(parsed.viteArgs.length > 0 ? ['--', ...parsed.viteArgs] : []),
  ]
  return {
    mode: 'cf-dev',
    command: process.execPath,
    args: cfDevArgs,
  }
}

/**
 * Attaches clean signal handling so pressing Ctrl-C exits with a single clean status (0)
 * instead of forwarding duplicate SIGINTs and printing a multi-kilobyte crash stack trace.
 */
export function attachCleanShutdown(
  child,
  {
    isTTY = Boolean(process.stdin.isTTY && process.stdout.isTTY),
    fallbackMs = 2500,
    onExit = code => {
      process.exitCode = code
    },
  } = {},
) {
  let shuttingDown = false
  let fallbackTimer = null

  const clearTimer = () => {
    if (fallbackTimer) {
      clearTimeout(fallbackTimer)
      fallbackTimer = null
    }
  }

  const terminateChild = () => {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      try {
        child.kill('SIGTERM')
      } catch {
        // Child already exited
      }
    }
  }

  const onSigint = () => {
    if (shuttingDown) return
    shuttingDown = true
    if (isTTY) {
      // In an interactive terminal the OS already delivered SIGINT to the foreground process group.
      // Do not double-forward SIGINT; only send a gentle SIGTERM fallback if the child lingers.
      fallbackTimer = setTimeout(terminateChild, fallbackMs)
      fallbackTimer.unref?.()
    } else {
      terminateChild()
    }
  }

  const onSigterm = () => {
    if (shuttingDown) return
    shuttingDown = true
    terminateChild()
  }

  process.on('SIGINT', onSigint)
  process.on('SIGTERM', onSigterm)

  child.once('exit', (code, signal) => {
    clearTimer()
    process.off('SIGINT', onSigint)
    process.off('SIGTERM', onSigterm)
    if (shuttingDown) {
      onExit(0)
      return
    }
    if (signal) {
      onExit(0)
      return
    }
    onExit(code ?? 0)
  })

  return {
    cleanup() {
      clearTimer()
      process.off('SIGINT', onSigint)
      process.off('SIGTERM', onSigterm)
    },
  }
}

function rebuildCfDevArgs(planArgs, viteArgs) {
  const sepIdx = planArgs.indexOf('--')
  const base = sepIdx >= 0 ? planArgs.slice(0, sepIdx) : [...planArgs]
  return viteArgs.length > 0 ? [...base, '--', ...viteArgs] : base
}

/**
 * Requests the home page once as soon as the server prints its local address, so the first
 * server render (about 3 s) is already running before the user opens the browser.
 * Carries `Purpose: prefetch` so server analytics can ignore preview warmups.
 * It never delays the printed address, and failures are ignored.
 */
// `onReady` runs once the home page has really answered. By default it notes the first time for `pnpm wish:card`.
export function createFirstPageWarmer({
  request = fetch,
  onReady = () => recordWishMoment(process.cwd(), 'previewReadyAt'),
} = {}) {
  let seen = ''
  let done = false
  return text => {
    if (done) return
    seen = (seen + text).slice(-2048).replace(/\x1b\[[0-9;]*m/g, '')
    const url = /Local:\s+(http:\/\/(?:localhost|127\.0\.0\.1):\d+\/)\s/.exec(seen)?.[1]
    if (!url) return
    done = true
    void request(url, {
      headers: { Accept: 'text/html', Purpose: 'prefetch' },
      signal: AbortSignal.timeout(60_000),
    })
      .then(async response => {
        await response.arrayBuffer()
        if (response.ok) onReady()
      })
      .catch(() => {})
  }
}

export function isFirstLocalPreviewStart(cwd = process.cwd()) {
  return !existsSync(join(cwd, '.cloudflare')) && !existsSync(join(cwd, 'node_modules/.vite'))
}

/**
 * Runs a dev child process with automatic port-conflict retry on startup races
 * (both preview port and Workers inspector port), while strictly honoring `--strictPort`.
 */
export async function runDevProcessWithPortRetry({
  command,
  baseArgs,
  initialViteArgs = [],
  baseEnv = process.env,
  strictPort = false,
  host = '127.0.0.1',
  initialPreviewPort = DEFAULT_PREVIEW_PORT,
  explicitPreviewPort = false,
  cwd = process.cwd(),
  useInstanceLock = false,
  prepare,
  maxRetries = MAX_DEV_PORT_RETRIES,
  probe = isPortFree,
  findFree = findAvailablePort,
  spawnChild = spawn,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  writeStdout = chunk => process.stdout.write(chunk),
  writeStderr = chunk => process.stderr.write(chunk),
} = {}) {
  let ownsInstanceLock = false
  let otherPreviewRuns = false
  if (useInstanceLock) {
    const activeCheck = await inspectActiveDevInstance({
      cwd,
      requestedPort: explicitPreviewPort ? initialPreviewPort : null,
      explicitPort: explicitPreviewPort,
      probePort: probe,
    })
    if (activeCheck.active && activeCheck.record) {
      writeStdout(`${formatActiveInstanceMessage(activeCheck.record)}\n`)
      return 0
    }
    otherPreviewRuns = Boolean(activeCheck.otherPortInstance)
    ownsInstanceLock = !otherPreviewRuns
  }

  if (useInstanceLock && isFirstLocalPreviewStart(cwd)) {
    writeStdout(
      '[dev] 安装后第一次启动会久一点，正在准备本地预览，请稍候… / The first start after installing takes longer while Vite and the local Workers runtime warm up...\n',
    )
  }

  const excludedPreviewPorts = new Set()

  let previewPort = initialPreviewPort
  const previewFree = await probe(previewPort, host)
  if (!previewFree) {
    if (strictPort) {
      writeStderr(
        `端口 ${previewPort} 已被占用（已启用 --strictPort），已中止启动。 / Port ${previewPort} is already in use (--strictPort).\n`,
      )
      return 1
    }
    excludedPreviewPorts.add(previewPort)
    const nextPort = await findFree({
      startPort: previewPort + 1,
      host,
      probe,
      excludePorts: excludedPreviewPorts,
    })
    writeStderr(
      `[dev] 端口 ${previewPort} 已被占用，自动切换到空闲端口 ${nextPort}。 / Port ${previewPort} is in use; switching to available port ${nextPort}.\n`,
    )
    previewPort = nextPort
  }

  if (useInstanceLock && ownsInstanceLock) {
    const claimed = await acquireDevInstanceLock({
      cwd,
      pid: process.pid,
      port: previewPort,
      host,
      url: `http://${host}:${previewPort}/`,
      mode: 'base',
      state: 'starting',
      requestedPort: explicitPreviewPort ? initialPreviewPort : null,
      explicitPort: explicitPreviewPort,
      probePort: probe,
    })
    if (!claimed.acquired && claimed.active && claimed.record) {
      writeStdout(`${formatActiveInstanceMessage(claimed.record)}\n`)
      return 0
    }
    ownsInstanceLock = claimed.acquired
  }

  let viteArgs =
    explicitPreviewPort || previewPort !== initialPreviewPort
      ? withVitePortArg(initialViteArgs, previewPort)
      : [...initialViteArgs]

  let userRequestedShutdown = false
  let activeChild = null
  const onParentSignal = () => {
    userRequestedShutdown = true
  }
  process.on('SIGINT', onParentSignal)
  process.on('SIGTERM', onParentSignal)

  try {
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (ownsInstanceLock && attempt > 0) {
        writeDevInstanceLock({
          cwd,
          pid: process.pid,
          port: previewPort,
          host,
          url: `http://${host}:${previewPort}/`,
          mode: 'base',
          state: 'starting',
        })
      }
      // The record above already tells a second `pnpm dev` to wait. While another preview of this folder
      // runs on its own port, its secrets and database are in use, so nothing is prepared again.
      if (attempt === 0 && prepare && !otherPreviewRuns) {
        await prepare()
        if (userRequestedShutdown) return 0
      }
      const attemptArgs = rebuildCfDevArgs(baseArgs, viteArgs)
      const attemptEnv = {
        ...baseEnv,
        CF_SEND_TELEMETRY: baseEnv.CF_SEND_TELEMETRY ?? 'false',
      }
      delete attemptEnv.STARTER_INSPECTOR_PORT

      const result = await new Promise(resolveRun => {
        let captured = ''
        const maxCapture = 16_384
        let spawnError = null
        let markedListening = false

        const child = spawnChild(command, attemptArgs, {
          stdio: ['inherit', 'pipe', 'pipe'],
          env: attemptEnv,
        })
        activeChild = child

        const warmFirstPage = createFirstPageWarmer({ onReady: () => recordWishMoment(cwd, 'previewReadyAt') })
        const appendCaptured = chunk => {
          const text = String(chunk)
          warmFirstPage(text)
          captured += text
          if (captured.length > maxCapture) {
            captured = captured.slice(captured.length - maxCapture)
          }
          if (ownsInstanceLock && !markedListening) {
            const plain = captured.replace(/\x1b\[[0-9;]*m/g, '')
            const listenUrl = /Local:\s+(http:\/\/(?:localhost|127\.0\.0\.1):\d+\/)/.exec(plain)?.[1]
            if (listenUrl) {
              markedListening = true
              const parsedUrl = new URL(listenUrl)
              writeDevInstanceLock({
                cwd,
                pid: process.pid,
                childPid: child.pid ?? null,
                port: Number(parsedUrl.port) || previewPort,
                host: parsedUrl.hostname,
                url: listenUrl,
                mode: 'base',
                state: 'listening',
              })
            }
          }
        }

        child.stdout?.on('data', chunk => {
          writeStdout(chunk)
          appendCaptured(chunk)
        })
        child.stderr?.on('data', chunk => {
          writeStderr(chunk)
          appendCaptured(chunk)
        })

        const shutdown = attachCleanShutdown(child, {
          onExit: code => {
            resolveRun({ code, output: captured, error: spawnError })
          },
        })

        child.once('error', error => {
          spawnError = error
          shutdown.cleanup()
          writeStderr(`${error.message}\n`)
          resolveRun({ code: 1, output: captured, error })
        })
      })

      activeChild = null
      if (userRequestedShutdown || result.error || result.code === 0) {
        return userRequestedShutdown ? 0 : result.code ?? 0
      }

      const conflict = classifyPortConflict(result.output, {
        previewPort,
      })
      if (!conflict) {
        return result.code ?? 1
      }

      // Strictly preserve --strictPort for preview port collisions.
      if (strictPort && (conflict.kind === 'preview' || conflict.kind === 'both')) {
        return result.code ?? 1
      }

      if (attempt >= maxRetries) {
        writeStderr(
          `[dev] 端口冲突重试 ${maxRetries} 次后仍未能绑定，请手动指定空闲端口（例如 \`pnpm dev -- --port 5200\`）。 / Exhausted ${maxRetries} port-conflict retries; pass an explicit free port (e.g. \`pnpm dev -- --port 5200\`).\n`,
        )
        return result.code ?? 1
      }

      await sleep(computePortRetryDelayMs(attempt + 1))

      if (conflict.kind === 'preview' || conflict.kind === 'both') {
        const oldPort = previewPort
        excludedPreviewPorts.add(oldPort)
        if (typeof conflict.conflictPort === 'number') excludedPreviewPorts.add(conflict.conflictPort)
        previewPort = await findFree({
          startPort: oldPort + 1,
          host,
          probe,
          excludePorts: excludedPreviewPorts,
        })
        viteArgs = withVitePortArg(viteArgs, previewPort)
        writeStderr(
          `[dev] 端口 ${oldPort} 在启动时被并发进程占用，自动切换到空闲端口 ${previewPort} 重试（第 ${attempt + 1}/${maxRetries} 次）。 / Port ${oldPort} was claimed during startup; retrying on available port ${previewPort} (attempt ${attempt + 1}/${maxRetries}).\n`,
        )
      } else if (conflict.kind === 'inspector') {
        writeStderr(
          `[dev] 调试端口在启动时发生瞬时冲突，正在重试（第 ${attempt + 1}/${maxRetries} 次）。 / Inspector port encountered a startup race; retrying (attempt ${attempt + 1}/${maxRetries}).\n`,
        )
      }
    }
    return 1
  } finally {
    process.off('SIGINT', onParentSignal)
    process.off('SIGTERM', onParentSignal)
    if (ownsInstanceLock) {
      releaseDevInstanceLock({ cwd, pid: process.pid })
    }
    if (activeChild?.pid && activeChild.exitCode === null) {
      try {
        activeChild.kill('SIGTERM')
      } catch {
        // Ignore already-exited child.
      }
    }
  }
}

export async function runDevCli(argv = process.argv.slice(2)) {
  let plan
  try {
    plan = resolveDevCommand({ argv })
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
    return
  }

  if (plan.mode === 'help') {
    process.stdout.write(plan.helpText)
    return
  }

  if (plan.notice) {
    process.stderr.write(`${plan.notice}\n`)
  }

  if (plan.mode === 'commerce-local') {
    const env = {
      ...process.env,
      CF_SEND_TELEMETRY: process.env.CF_SEND_TELEMETRY ?? 'false',
    }
    const child = spawn(plan.command, plan.args, { stdio: 'inherit', env })
    attachCleanShutdown(child)
    child.once('error', error => {
      process.stderr.write(`${error.message}\n`)
      process.exitCode = 1
    })
    return
  }

  const parsed = parseDevArgs(argv)
  // Missing local secrets and tables are prepared only for a preview that really starts.
  const prepare = async () => {
    if (parsed.cfArgs.includes('--dry-run')) return
    const cwd = process.cwd()
    const modeIndex = parsed.cfArgs.findIndex(arg => arg === '--mode' || arg === '-m')
    ensureLocalSecrets({
      cwd,
      site: readSiteConfig(cwd),
      mode: modeIndex >= 0 ? parsed.cfArgs[modeIndex + 1] : undefined,
      withCommerce: existsSync(join(cwd, 'commerce', 'local.mjs')),
    })
    if (!parsed.cfArgs.includes('--persist-to')) {
      await ensureLocalAppDb({ cwd, resolveCf: () => resolveCfBinOrThrow().cli })
    }
  }
  const vitePortOpts = extractVitePortOptions(parsed.viteArgs)
  const exitCode = await runDevProcessWithPortRetry({
    command: plan.command,
    baseArgs: plan.args,
    initialViteArgs: parsed.viteArgs,
    baseEnv: process.env,
    strictPort: vitePortOpts.strictPort,
    host: vitePortOpts.host,
    initialPreviewPort: vitePortOpts.explicitPort ?? DEFAULT_PREVIEW_PORT,
    explicitPreviewPort: vitePortOpts.explicitPort !== null,
    useInstanceLock: true,
    prepare,
  })
  if (exitCode !== 0) {
    process.exitCode = exitCode
  }
}
