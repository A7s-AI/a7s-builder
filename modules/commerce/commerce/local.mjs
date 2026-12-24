import { spawn } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { link, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertRequiredSchemaContractAsync, runCommerceMigrationPreflightAsync } from './preflight.mjs'

export const D1_STEP_TIMEOUT_MS = 180_000

const LOCAL_OPTIONS_LIST = [
  '--profile',
  '--port',
  '-p',
  '--host',
  '--strictPort',
  '--open',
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

const LOCAL_VALUE_FLAGS = new Set([
  '--profile',
  '--port',
  '-p',
  '--simulate-grant',
  '--simulate-refund',
  '--sku',
])

const LOCAL_OPTIONAL_VALUE_FLAGS = new Set(['--host', '--open'])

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

function suggestLocalFlag(flag) {
  const needle = String(flag ?? '').toLowerCase()
  const limit = Math.max(2, Math.min(3, Math.ceil(needle.length * 0.45)))
  let best = null
  let bestDist = Infinity
  for (const candidate of LOCAL_OPTIONS_LIST) {
    const dist = levenshtein(needle, candidate.toLowerCase())
    if (dist <= limit && dist < bestDist) {
      best = candidate
      bestDist = dist
    }
  }
  return best
}

export function formatLocalHelp() {
  return [
    '用法 / Usage: pnpm dev [-- [options]]  或  node commerce/local.mjs [options]',
    '',
    '可用参数 (Options):',
    '  --port, -p <number>    本地预览端口，1024-65535（默认 5173）',
    '  --host [address]       监听地址，仅限本地回环 127.0.0.1 或 localhost（默认 127.0.0.1）',
    '  --strictPort           端口被占用时直接报错退出，不自动换端口、不跑迁移',
    '  --open [path]          启动后自动打开浏览器',
    '  --profile <name>       Cloudflare CLI 配置档（默认 default）',
    '  --migrate-only         仅检查并应用本地 D1 迁移后退出',
    '  --force-migrate        强制重新执行本地 D1 迁移与初始化',
    '  --teams / --agent / --password   启用对应的本地预览登录或团队能力',
    '  --simulate-grant <n>   本地模拟充值发放积分（仅限本地 test 模式）',
    '  --simulate-refund <id> 本地模拟全额退款（仅限本地 test 模式）',
    '  --sku <sku>            模拟充值使用的 SKU（默认 credits-100）',
    '  --help, -h             显示此帮助信息',
    '',
  ].join('\n')
}

/**
 * Clean, zero-stack-trace CLI argument parser for `commerce/local.mjs`.
 * Fully compatible with v1.5.1 Vite/dev flags (`--port`, `--host`, `--strictPort`, `--open`, `--help`)
 * and leading/stray `--` separators.
 */
export function parseLocalArgs(rawArgv = process.argv.slice(2)) {
  const tokens = rawArgv.filter(token => token !== '--')
  const values = {
    profile: 'default',
    port: '5173',
    explicitPort: false,
    host: '127.0.0.1',
    strictPort: false,
    open: false,
    openTarget: undefined,
    'migrate-only': false,
    'force-migrate': false,
    teams: false,
    agent: false,
    password: false,
    'simulate-grant': undefined,
    'simulate-refund': undefined,
    sku: 'credits-100',
    help: false,
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (!token.startsWith('-')) {
      throw new Error(
        `不支持的位置参数：${token}。运行 \`pnpm dev -- --help\` 查看全部可用参数。（Unexpected argument "${token}". Run \`pnpm dev -- --help\` for usage.）`,
      )
    }
    const eqIdx = token.indexOf('=')
    const flag = eqIdx >= 0 ? token.slice(0, eqIdx) : token
    const inlineValue = eqIdx >= 0 ? token.slice(eqIdx + 1) : undefined

    if (flag === '--help' || flag === '-h') {
      values.help = true
      continue
    }

    if (!LOCAL_OPTIONS_LIST.includes(flag)) {
      const suggestion = suggestLocalFlag(flag)
      const msg = suggestion
        ? `没有 ${flag}，是不是 ${suggestion}？（Unknown option ${flag}. Did you mean ${suggestion}? Run \`pnpm dev -- --help\` for usage.）`
        : `不支持的参数：${flag}。运行 \`pnpm dev -- --help\` 查看全部可用参数。（Unknown option ${flag}. Run \`pnpm dev -- --help\` for usage.）`
      throw new Error(msg)
    }

    let value = inlineValue
    if (LOCAL_VALUE_FLAGS.has(flag)) {
      if (value === undefined) {
        const next = tokens[i + 1]
        if (next === undefined || next.startsWith('-')) {
          throw new Error(
            `参数 ${flag} 缺少取值。运行 \`pnpm dev -- --help\` 查看用法。（Option ${flag} requires a value.）`,
          )
        }
        value = next
        i += 1
      }
      if (!value.trim()) {
        throw new Error(`参数 ${flag} 的取值不能为空。（Option ${flag} cannot be empty.）`)
      }
    } else if (LOCAL_OPTIONAL_VALUE_FLAGS.has(flag)) {
      if (value === undefined) {
        const next = tokens[i + 1]
        if (next !== undefined && !next.startsWith('-')) {
          value = next
          i += 1
        }
      }
    } else if (inlineValue !== undefined) {
      throw new Error(`布尔参数 ${flag} 不需要取值。（Flag ${flag} does not accept a value.）`)
    }

    switch (flag) {
      case '--port':
      case '-p':
        values.port = value
        values.explicitPort = true
        break
      case '--host':
        values.host = value ?? '127.0.0.1'
        break
      case '--strictPort':
        values.strictPort = true
        break
      case '--open':
        values.open = true
        if (value !== undefined) values.openTarget = value
        break
      case '--profile':
        values.profile = value
        break
      case '--migrate-only':
        values['migrate-only'] = true
        break
      case '--force-migrate':
        values['force-migrate'] = true
        break
      case '--teams':
        values.teams = true
        break
      case '--agent':
        values.agent = true
        break
      case '--password':
        values.password = true
        break
      case '--simulate-grant':
        values['simulate-grant'] = value
        break
      case '--simulate-refund':
        values['simulate-refund'] = value
        break
      case '--sku':
        values.sku = value
        break
      default:
        break
    }
  }

  const port = Number(values.port)
  if (!/^\d+$/.test(values.port) || !Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('端口必须是 1024 到 65535 之间的整数。（Use --port with a number between 1024 and 65535.）')
  }
  if (!['127.0.0.1', 'localhost'].includes(values.host)) {
    throw new Error(
      `隔离本地预览因开启了一键本地测试登录，默认仅允许绑定本地回环地址（127.0.0.1 或 localhost），不支持 --host ${values.host}。想在手机上安全查看页面，请选择：① 先部署到 Cloudflare 预览环境后用 HTTPS 链接打开（推荐：\`pnpm run deploy\`）；② 若仅预览静态/非账户页面，可显式运行 \`STARTER_DEV_RAW_CF=1 pnpm dev -- --host ${values.host}\`（不会启用一键本地测试登录）。\n` +
        `Isolated local preview enables passwordless local test sign-in and therefore only binds to loopback (127.0.0.1 or localhost), refusing --host ${values.host}. To preview safely on a phone: (1) deploy a Cloudflare preview URL via \`pnpm run deploy\`, or (2) run \`STARTER_DEV_RAW_CF=1 pnpm dev -- --host ${values.host}\` without isolated test sign-in.`,
    )
  }

  return { ...values, port }
}

/**
 * Formats the startup banner for local Commerce preview so `--host localhost`
 * prints ONLY the reachable `http://localhost:<port>` address (never an unreachable 127.0.0.1 URL).
 */
export function formatLocalPreviewBanner({ host = '127.0.0.1', port, stepPrefix = '[dev 4/4]' } = {}) {
  const localhostOrigin = `http://localhost:${port}`
  if (String(host).trim().toLowerCase() === 'localhost') {
    return `${stepPrefix} Starting local preview server on ${localhostOrigin}. Open ${localhostOrigin}/account for local test sign-in. Real checkout stays off.`
  }
  const ipv4Origin = `http://127.0.0.1:${port}`
  return `${stepPrefix} Starting local preview server on ${ipv4Origin} (also ${localhostOrigin}). Open ${ipv4Origin}/account or ${localhostOrigin}/account for local test sign-in. Real checkout stays off.`
}

function cleanD1LogLine(rawLine) {
  let line = String(rawLine ?? '')
    // Strip box-drawing borders and leading pipes (e.g. `│ "message": "..."`)
    .replace(/^[\s│┃┆┇┊┋|┌┐└┘├┤┬┴┼─━═]+/, '')
    .replace(/[\s│┃┆┇┊┋|]+$/, '')
    .trim()
  // Unwrap JSON error fields like `"message": "SQLITE_ERROR: ..."` or `"error": "..."`
  const jsonFieldMatch = /^"(?:message|error|detail|cause)"\s*:\s*"([\s\S]*?)",?$/i.exec(line)
  if (jsonFieldMatch) {
    line = jsonFieldMatch[1].replace(/\\"/g, '"').replace(/\\n/g, ' ').replace(/\\\\/g, '\\').trim()
  }
  line = line
    .replace(/^(?:✘\s*\[ERROR\]\s*|ERROR:\s*|Error:\s*|D1_ERROR:\s*)/i, '')
    .replace(/^"(.*)",?$/, '$1')
    .replace(/\\"/g, '"')
    .trim()
  return line
}

/**
 * Formats a local `cf d1` failure cleanly, surfacing the failing migration SQL file
 * and concise SQLite/D1 error reason without box borders, `│ "message":`, or raw stacks.
 */
export function formatD1MigrationError({
  operation = ['migrations', 'apply'],
  stdout = '',
  stderr = '',
  migrationDir = '',
  pendingFiles = [],
} = {}) {
  const stripAnsi = text => String(text ?? '').replace(/\x1B\[[0-9;]*[A-Za-z]/g, '')
  const combined = [stripAnsi(stderr), stripAnsi(stdout)].filter(Boolean).join('\n')
  const rawLines = combined
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)

  // Identify the failing migration SQL file if mentioned anywhere in stdout/stderr.
  // When CLI output omits a filename, name a single pending file directly; when multiple
  // files were pending, list up to 5 candidates as "likely one of these" instead of guessing one.
  let failingFile = null
  let candidateLocations = []
  const cleanDir = String(migrationDir ?? '').replace(/\/+$/, '')
  const formatLoc = file => {
    const s = String(file)
    return cleanDir && !s.includes('/') ? `${cleanDir}/${s}` : s
  }

  const explicitFailMatch =
    /(?:Migration|file|applying)\s+['"`]?([\w./-]*\d{3,4}_[A-Za-z0-9_.-]+\.sql)['"`]?\s+(?:failed|error)/i.exec(combined) ||
    /([\w./-]*\d{3,4}_[A-Za-z0-9_.-]+\.sql)[^\n]*(?:failed|error|SQLITE)/i.exec(combined)
  if (explicitFailMatch?.[1]) {
    failingFile = explicitFailMatch[1]
  } else {
    const numberedSqlMatches = combined.match(/\b\d{3,4}_[A-Za-z0-9_.-]+\.sql\b/g)
    if (numberedSqlMatches && numberedSqlMatches.length > 0) {
      failingFile = numberedSqlMatches[numberedSqlMatches.length - 1]
    } else {
      const anySqlMatches = combined.match(/\b[A-Za-z0-9_.-]+\.sql\b/g)
      if (anySqlMatches && anySqlMatches.length > 0) {
        failingFile = anySqlMatches[anySqlMatches.length - 1]
      } else if (operation.join(' ') === 'migrations apply' && Array.isArray(pendingFiles) && pendingFiles.length > 0) {
        if (pendingFiles.length === 1) {
          failingFile = String(pendingFiles[0])
        } else {
          candidateLocations = pendingFiles.map(formatLoc)
        }
      }
    }
  }
  const failingLocation = failingFile ? formatLoc(failingFile) : null

  const cleanedLines = rawLines.map(cleanD1LogLine).filter(Boolean)

  // Pick the most informative error line (avoiding "About to apply...", box borders, JSON punctuation, or stack frames).
  const isNoiseLine = line =>
    !line ||
    /^[{}[\],]+$/.test(line) ||
    /^"(?:errors|messages|result|success|code)"\s*:/.test(line) ||
    /^About to apply\b/i.test(line) ||
    /^at\s+\S+/.test(line) ||
    /^[─━═│┌┐└┘├┤┬┴┼\-_=]{2,}$/.test(line) ||
    /^🍊|^⛅|^Checking local|^Applying \d+/.test(line)

  const priorityLine =
    cleanedLines.find(line =>
      /SQLITE_[A-Z_]+|syntax error|no such (?:table|column)|already exists|constraint failed|FOREIGN KEY|UNIQUE constraint/i.test(
        line,
      ),
    ) ||
    cleanedLines.find(line => !isNoiseLine(line) && /(?:failed|error|invalid|cannot|unable|timeout)/i.test(line)) ||
    cleanedLines.find(line => !isNoiseLine(line)) ||
    ''

  const cleanedReason = priorityLine.slice(0, 280)

  const opLabel = operation.join(' ')
  if (failingLocation) {
    return (
      `本地 D1 迁移失败（文件：${failingLocation}）：${cleanedReason || `cf d1 ${opLabel} exited with an error.`}\n` +
      `Local D1 ${opLabel} failed in ${failingLocation}: ${cleanedReason || 'see SQL migration file.'}`
    )
  }
  if (candidateLocations.length > 1) {
    // Migrations run in name order and older ones are usually applied already, so show the newest.
    const shown = candidateLocations.slice(-5)
    const extraCount = candidateLocations.length - shown.length
    const zhList = extraCount > 0 ? `${shown.join('、')} 等共 ${candidateLocations.length} 个文件` : shown.join('、')
    const enList = extraCount > 0 ? `${shown.join(', ')} (and ${extraCount} more, ${candidateLocations.length} total)` : shown.join(', ')
    return (
      `本地 D1 迁移失败（可能是这几个文件之一：${zhList}）：${cleanedReason || `cf d1 ${opLabel} exited with an error.`}\n` +
      `Local D1 ${opLabel} failed (likely one of these files: ${enList}): ${cleanedReason || 'see SQL migration files.'}`
    )
  }
  return (
    `本地 D1 执行失败（cf d1 ${opLabel}）：${cleanedReason || '未知错误'}\n` +
    `Local cf D1 ${opLabel} failed.${cleanedReason ? ' ' + cleanedReason : ''}`
  )
}

/**
 * Executes a single local `cf d1` subprocess asynchronously with both:
 * - a non-blocking 30s silent heartbeat so the user knows SQLite lock wait is alive;
 * - a hard per-step timeout (default 3 minutes) that cleanly terminates the hung child
 *   and reports an actionable recovery command.
 */
export function runD1Subprocess({
  cfCli,
  database,
  profile = 'default',
  operation,
  args = [],
  env = process.env,
  apply = false,
  stepLabel = `cf d1 ${operation.join(' ')}`,
  migrationDir = '',
  pendingFiles = [],
  timeoutMs = D1_STEP_TIMEOUT_MS,
  heartbeatThresholdMs = 30_000,
  heartbeatIntervalMs = 30_000,
  createHeartbeat,
  onSlow = message => process.stderr.write(`${message}\n`),
  spawnImpl = spawn,
  killGraceMs = 2_000,
} = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawnImpl(
      process.execPath,
      [cfCli, 'd1', ...operation, database, '--profile', profile, '--local', ...args],
      { stdio: ['ignore', 'pipe', 'pipe'], env: apply ? { ...env, CI: 'true' } : env },
    )
    let stdout = ''
    let stderr = ''
    let settled = false
    let timedOut = false
    let killTimer = null

    const heartbeat = createHeartbeat
      ? createHeartbeat({ label: stepLabel, thresholdMs: heartbeatThresholdMs, intervalMs: heartbeatIntervalMs, onSlow })
      : null

    const clearAllTimers = () => {
      heartbeat?.stop()
      clearTimeout(timeoutTimer)
      if (killTimer) {
        clearTimeout(killTimer)
        killTimer = null
      }
    }

    const timeoutTimer = setTimeout(() => {
      if (settled) return
      timedOut = true
      try {
        child.kill('SIGTERM')
      } catch {
        // ignore
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // ignore
        }
      }, killGraceMs)
      killTimer.unref?.()
      clearAllTimers()
      settled = true
      const minutes = Math.max(1, Math.round(timeoutMs / 60_000))
      const secText = timeoutMs < 60_000 ? `${Math.max(1, Math.round(timeoutMs / 1000))} 秒` : `${minutes} 分钟`
      const enDuration = timeoutMs < 60_000 ? `${Math.max(1, Math.round(timeoutMs / 1000))}s` : `${minutes} minute(s)`
      rejectPromise(
        new Error(
          `本地 D1 步骤「${stepLabel}」超时（已超过 ${secText} 上限）并已终止子进程。常见原因是其他并发 \`pnpm dev\` 正在占用本地 SQLite 锁；请先结束卡住的预览进程，再执行 \`pnpm dev -- --force-migrate\` 重试。\n` +
            `Local D1 step "${stepLabel}" timed out after ${enDuration} and was terminated. Stop any stalled \`pnpm dev\` holding the local SQLite lock, then re-run \`pnpm dev -- --force-migrate\`.`,
        ),
      )
    }, timeoutMs)
    timeoutTimer.unref?.()

    child.stdout?.on('data', chunk => {
      heartbeat?.touch()
      stdout += String(chunk)
    })
    child.stderr?.on('data', chunk => {
      heartbeat?.touch()
      stderr += String(chunk)
    })
    child.once('error', err => {
      if (settled) return
      settled = true
      clearAllTimers()
      rejectPromise(err)
    })
    child.once('close', code => {
      if (settled || timedOut) return
      settled = true
      clearAllTimers()
      if (code !== 0) {
        rejectPromise(new Error(formatD1MigrationError({ operation, stdout, stderr, migrationDir, pendingFiles })))
        return
      }
      const jsonStart = stdout.indexOf('[')
      if (jsonStart < 0) {
        rejectPromise(new Error('Expected JSON array output from local cf D1 ' + operation.join(' ') + '.'))
        return
      }
      try {
        resolvePromise(JSON.parse(stdout.slice(jsonStart)))
      } catch (err) {
        rejectPromise(err)
      }
    })
  })
}

/**
 * Hard multi-layer safety gate for local payment simulation.
 * Must NEVER run in production, live mode, official demo, protected deployments, or non-loopback origins.
 */
export function assertLocalSimulationSafe({ site = {}, env = process.env, origin }) {
  if (site.officialDemo === true || env.OFFICIAL_DEMO === 'true') {
    throw new Error('Local payment simulation is forbidden in official demo mode.')
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('Local payment simulation is forbidden when NODE_ENV=production.')
  }
  if (env.STARTER_COMMERCE_MODE === 'live' || env.COMMERCE_MODE === 'live') {
    throw new Error('Local payment simulation is forbidden in live commerce mode.')
  }
  if (site.testProtection === true || env.TEST_PROTECTION === 'true' || site.media?.enabled === true || env.MEDIA_OWNER_MODE === 'true') {
    throw new Error('Run local payment simulation only on an unprotected local preview with live media disabled.')
  }
  let parsed
  try {
    parsed = new URL(origin)
  } catch {
    throw new Error('Local payment simulation requires an explicit loopback origin.')
  }
  if (parsed.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(parsed.hostname)) {
    throw new Error('Local payment simulation is restricted to http://127.0.0.1 or http://localhost.')
  }
}

/**
 * Strict CLI-boundary parameter serializer for locked cf 1.0.0 `cf d1 raw --batch`.
 * cf 1.0.0 rejects non-string JSON numbers inside statement params with `[10001] Invalid input`.
 * Keep numeric validation inside builders, then serialize strictly at the CLI boundary.
 */
export function serializeD1Param(value) {
  if (typeof value === 'string') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Invalid non-finite numeric SQL parameter.')
    return String(value)
  }
  throw new Error(`Unsupported D1 CLI SQL parameter type: ${typeof value}`)
}

export function serializeD1Batch(statements) {
  return statements.map(statement => ({
    sql: statement.sql,
    params: (statement.params ?? []).map(serializeD1Param),
  }))
}

/**
 * Pure SQL-statement builder for local payment grant simulation (verifiable in unit tests and D1 CLI).
 */
export function buildLocalGrantSimulation({
  units,
  sku = 'credits-100',
  amount = 500,
  currency = 'USD',
  loginHash = 'starter-local-preview-user',
  nowEpoch = Math.floor(Date.now() / 1000),
}) {
  const parsedUnits = Number(units)
  if (!Number.isSafeInteger(parsedUnits) || parsedUnits <= 0 || parsedUnits > 1_000_000) {
    throw new Error('Simulation units must be a positive integer between 1 and 1,000,000.')
  }
  if (typeof sku !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/.test(sku)) {
    throw new Error('Simulation SKU is invalid.')
  }
  const userId = 'local-preview-' + randomUUID().slice(0, 8)
  const accountId = randomUUID()
  const orderId = 'local-ord-' + randomUUID()
  const chargeId = 'local-chg-' + randomUUID()
  const paymentRef = 'local-pay-' + randomUUID()
  const eventRef = 'local-evt-grant-' + randomUUID()
  return {
    orderId,
    chargeId,
    paymentRef,
    eventRef,
    units: parsedUnits,
    statements: [
      {
        sql: 'INSERT INTO starter_users(id, login_hash, email_verified) VALUES (?, ?, 1) ON CONFLICT(login_hash) DO NOTHING',
        params: [userId, loginHash],
      },
      {
        sql: `INSERT INTO starter_accounts(id, kind, personal_user)
          SELECT ?, 'personal', id FROM starter_users WHERE login_hash = ?
          ON CONFLICT(personal_user) DO NOTHING`,
        params: [accountId, loginHash],
      },
      {
        sql: `INSERT OR IGNORE INTO starter_members(account_id, user_id, role)
          SELECT a.id, u.id, 'owner' FROM starter_users u JOIN starter_accounts a ON a.personal_user = u.id
          WHERE u.login_hash = ?`,
        params: [loginHash],
      },
      {
        sql: `INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku,
          product_ref, kind, units, minor_amount, currency, status, created)
          SELECT ?, a.id, u.id, ?, 'stripe', 'test', ?, 'local_sim_price', 'pack', ?, ?, ?, 'paid', ?
          FROM starter_users u JOIN starter_accounts a ON a.personal_user = u.id WHERE u.login_hash = ?`,
        params: [orderId, 'local-sim-' + orderId, sku, parsedUnits, amount, currency, nowEpoch, loginHash],
      },
      {
        sql: `INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref,
          minor_amount, currency, units)
          VALUES (?, ?, 'stripe', 'test', ?, 'one', ?, ?, ?)`,
        params: [chargeId, orderId, paymentRef, amount, currency, parsedUnits],
      },
      {
        sql: `INSERT INTO starter_credit_batches(id, account_id, units, starts)
          SELECT ?, account_id, ?, ? FROM starter_orders WHERE id = ?`,
        params: [chargeId, parsedUnits, nowEpoch, orderId],
      },
      {
        sql: "INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('stripe', 'test', ?, ?)",
        params: [eventRef, nowEpoch],
      },
    ],
  }
}

/**
 * Pure SQL-statement builder for local full refund simulation (triggers reclaim + review visibility).
 */
export function buildLocalRefundSimulation({
  orderId,
  nowEpoch = Math.floor(Date.now() / 1000),
}) {
  if (typeof orderId !== 'string' || !orderId.trim()) {
    throw new Error('Provide an order ID (or "latest") for local refund simulation.')
  }
  const refundRef = 'local-ref-' + randomUUID()
  const eventRef = 'local-evt-refund-' + randomUUID()
  const targetCondition = orderId === 'latest'
    ? `(SELECT id FROM starter_orders WHERE environment = 'test' AND status = 'paid' AND provider <> 'admin' ORDER BY created DESC LIMIT 1)`
    : '?'
  const targetParams = orderId === 'latest' ? [] : [orderId]
  return {
    refundRef,
    eventRef,
    statements: [
      {
        sql: `INSERT INTO starter_refunds(provider, environment, refund_ref, payment_ref, amount, currency, full_confirmed, status, created)
          SELECT c.provider, c.environment, ?, c.payment_ref, c.minor_amount, c.currency, 1, 'review', ?
          FROM starter_charges c WHERE c.order_id = ${targetCondition} AND c.refunded = 0 LIMIT 1`,
        params: [refundRef, nowEpoch, ...targetParams],
      },
      {
        sql: `UPDATE starter_charges SET refunded = 1
          WHERE order_id = ${targetCondition} AND refunded = 0
            AND EXISTS (SELECT 1 FROM starter_refunds r WHERE r.refund_ref = ? AND r.payment_ref = starter_charges.payment_ref)`,
        params: [...targetParams, refundRef],
      },
      {
        sql: `UPDATE starter_refunds SET status = 'applied'
          WHERE refund_ref = ?
            AND EXISTS (SELECT 1 FROM starter_charges c WHERE c.payment_ref = starter_refunds.payment_ref AND c.refunded = 1)`,
        params: [refundRef],
      },
      {
        sql: `UPDATE starter_orders SET status = 'refunded'
          WHERE id = ${targetCondition} AND kind <> 'subscription'
            AND EXISTS (SELECT 1 FROM starter_charges c WHERE c.order_id = starter_orders.id AND c.refunded = 1)`,
        params: [...targetParams],
      },
      {
        sql: "INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('stripe', 'test', ?, ?)",
        params: [eventRef, nowEpoch],
      },
    ],
  }
}

/**
 * Pure readback query builder for local refund verification.
 * Uses LEFT JOIN on `starter_credit_batches` so one-time `feature` unlocks (which create no credit batch)
 * return their refunded order + refund status row without failing.
 */
export function buildLocalRefundReadbackQuery({ chargeId, refundRef, orderId }) {
  return {
    sql: `SELECT o.status AS order_status, b.revoked AS batch_revoked, COALESCE(l.units, 0) AS reclaimed_units, r.status AS refund_status,
        (SELECT COALESCE(SUM(bb.available), 0) FROM starter_batch_balance bb
          JOIN starter_charges cc ON cc.id = bb.id JOIN starter_orders oo ON oo.id = cc.order_id
          WHERE bb.account_id = o.account_id AND oo.environment = 'test' AND bb.revoked = 0
            AND bb.starts <= unixepoch() AND (bb.expires IS NULL OR bb.expires > unixepoch())) AS balance,
        o.kind AS order_kind
      FROM starter_orders o
      LEFT JOIN starter_credit_batches b ON b.id = ?
      LEFT JOIN starter_credit_ledger l ON l.batch_id = b.id AND l.action = 'reclaim'
      JOIN starter_refunds r ON r.refund_ref = ?
      WHERE o.id = ?`,
    params: [chargeId, refundRef, orderId],
  }
}

/**
 * Validates the readback row from `buildLocalRefundReadbackQuery`:
 * - Refund record must be `'applied'`.
 * - One-time `feature` unlocks have no credit batch, so `revoked` is not checked; the order must be `'refunded'`.
 * - Credit packs and subscriptions must have their credit batch marked `revoked = 1`.
 */
export function isLocalRefundReadbackValid(row) {
  if (row?.[3] !== 'applied') return false
  if (row[5] === 'feature') return row[0] === 'refunded'
  return Number(row[1]) === 1
}

function formatPendingReplayNames(dir, replay) {
  const names = (Array.isArray(replay) ? replay : [])
    .map(item => String(item?.Name ?? item?.name ?? '').trim())
    .filter(Boolean)
    .map(name => (dir && !name.includes('/') ? `${dir}/${name}` : name))
  return names.length > 0 ? `: ${names.join(', ')}` : '.'
}

// Marketing shares the preview database but has its own numbered migration history.
export function applyLocalMarketingMigrations(d1, root = process.cwd()) {
  const dir = 'marketing/migrations'
  if (!existsSync(join(root, dir, '0001_waitlist.sql'))) return
  const args = ['--dir', dir, '--table', 'starter_marketing_migrations']
  d1(['migrations', 'apply'], args, true)
  const replay = d1(['migrations', 'apply'], args, true)
  if (replay.length !== 0) throw new Error(`Local Marketing replay still has pending migrations${formatPendingReplayNames(dir, replay)}`)
}

export const APP_MIGRATIONS_TABLE = 'app_migrations'

// User-owned `app-migrations/*.sql` tables run locally in lexical order with the canonical `app_migrations` ledger,
// never touching built-in `0001..0015` migrations or any remote D1 database.
export async function applyLocalAppMigrations(d1Async, root = process.cwd()) {
  const files = listExpectedMigrationFiles(root, 'app-migrations')
  if (files.length === 0) return []
  const args = ['--dir', 'app-migrations', '--table', APP_MIGRATIONS_TABLE]
  await d1Async(['migrations', 'apply'], args, {
    apply: true,
    stepLabel: `Applying ${files.length} local app migration(s)`,
    migrationDir: 'app-migrations',
    pendingFiles: files,
  })
  const replay = await d1Async(['migrations', 'apply'], args, {
    apply: true,
    stepLabel: 'Verifying local app migration replay',
    migrationDir: 'app-migrations',
    pendingFiles: files,
  })
  if (replay.length !== 0) {
    throw new Error(`Local app-migrations replay still has pending migrations${formatPendingReplayNames('app-migrations', replay)}`)
  }
  return files
}

/**
 * Lists expected numbered SQL migration filenames in a project directory.
 */
export function listExpectedMigrationFiles(root = process.cwd(), dir = 'commerce/migrations') {
  const abs = join(root, dir)
  if (!existsSync(abs)) return []
  try {
    return readdirSync(abs).filter(name => name.endsWith('.sql')).sort()
  } catch {
    return []
  }
}

/**
 * Computes a deterministic SHA-256 fingerprint across all local commerce, marketing, and app SQL migrations.
 */
export function computeLocalMigrationStamp(root = process.cwd()) {
  const hash = createHash('sha256')
  for (const dir of ['commerce/migrations', 'marketing/migrations', 'app-migrations']) {
    const abs = join(root, dir)
    if (!existsSync(abs)) continue
    const files = readdirSync(abs).filter(name => name.endsWith('.sql')).sort()
    for (const file of files) {
      hash.update(`${dir}/${file}\0`)
      hash.update(readFileSync(join(abs, file)))
      hash.update('\0')
    }
  }
  return hash.digest('hex')
}

/**
 * Lists all non-empty `.sqlite` files under `.cloudflare/`.
 */
export function listLocalD1SqliteFiles(root = process.cwd()) {
  const base = join(root, '.cloudflare')
  if (!existsSync(base)) return []
  const found = []
  function walk(dir, depth) {
    if (depth > 6) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full, depth + 1)
      } else if (entry.isFile() && entry.name.endsWith('.sqlite')) {
        try {
          const st = statSync(full)
          if (st.size > 0) found.push({ path: full, mtimeMs: st.mtimeMs })
        } catch {
          // Ignore vanished files
        }
      }
    }
  }
  walk(base, 0)
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs).map(item => item.path)
}

/**
 * Checks whether local Cloudflare D1 SQLite persistence files exist under `.cloudflare/`.
 */
export function hasLocalD1SqliteFiles(root = process.cwd()) {
  return listLocalD1SqliteFiles(root).length > 0
}

/**
 * Inspects a specific target D1 SQLite file (read-only via `node:sqlite`) to verify that
 * THIS exact database has the expected `starter_environment` marker and every required
 * Commerce (and optional Marketing) migration recorded in `d1_migrations`.
 */
export async function inspectD1Sqlite(
  sqlitePath,
  {
    origin,
    requiredCommerceMigrations = [],
    requiredMarketingMigrations = [],
    requiredAppMigrations = [],
  } = {},
) {
  if (!sqlitePath || !existsSync(sqlitePath)) {
    return { ok: false, reason: 'missing_sqlite_file' }
  }
  try {
    if (statSync(sqlitePath).size <= 0) {
      return { ok: false, reason: 'empty_sqlite_file' }
    }
  } catch {
    return { ok: false, reason: 'unreadable_sqlite_file' }
  }

  let db
  try {
    const { DatabaseSync } = await import('node:sqlite')
    db = new DatabaseSync(sqlitePath, { readOnly: true })
    const envRow = db
      .prepare('SELECT origin, mode FROM starter_environment WHERE slot = 1')
      .get()
    if (!envRow || envRow.origin !== origin || envRow.mode !== 'test') {
      return { ok: false, reason: 'environment_marker_mismatch' }
    }

    if (requiredCommerceMigrations.length > 0) {
      const applied = new Set(
        db
          .prepare('SELECT name FROM d1_migrations')
          .all()
          .map(row => String(row.name)),
      )
      for (const file of requiredCommerceMigrations) {
        if (!applied.has(file)) {
          return { ok: false, reason: `missing_commerce_migration:${file}` }
        }
      }
    }

    if (requiredMarketingMigrations.length > 0) {
      const appliedMkt = new Set(
        db
          .prepare('SELECT name FROM starter_marketing_migrations')
          .all()
          .map(row => String(row.name)),
      )
      for (const file of requiredMarketingMigrations) {
        if (!appliedMkt.has(file)) {
          return { ok: false, reason: `missing_marketing_migration:${file}` }
        }
      }
    }

    if (requiredAppMigrations.length > 0) {
      const hasAppTable = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(APP_MIGRATIONS_TABLE)
      if (!hasAppTable) {
        return { ok: false, reason: `missing_app_migration:${requiredAppMigrations[0]}` }
      }
      const appliedApp = new Set(
        db
          .prepare(`SELECT name FROM ${APP_MIGRATIONS_TABLE}`)
          .all()
          .map(row => String(row.name)),
      )
      for (const file of requiredAppMigrations) {
        if (!appliedApp.has(file)) {
          return { ok: false, reason: `missing_app_migration:${file}` }
        }
      }
    }

    return { ok: true, reason: 'verified' }
  } catch (error) {
    return { ok: false, reason: `sqlite_inspect_error:${error instanceof Error ? error.message : String(error)}` }
  } finally {
    try {
      db?.close()
    } catch {
      // ignore close errors
    }
  }
}

/**
 * Finds the exact `.sqlite` file under `.cloudflare/` belonging to `origin` after migrations succeed.
 */
export async function locateTargetD1Sqlite({
  root = process.cwd(),
  origin,
  requiredCommerceMigrations = listExpectedMigrationFiles(root, 'commerce/migrations'),
  requiredMarketingMigrations = listExpectedMigrationFiles(root, 'marketing/migrations'),
  requiredAppMigrations = listExpectedMigrationFiles(root, 'app-migrations'),
} = {}) {
  for (const candidate of listLocalD1SqliteFiles(root)) {
    const check = await inspectD1Sqlite(candidate, {
      origin,
      requiredCommerceMigrations,
      requiredMarketingMigrations,
      requiredAppMigrations,
    })
    if (check.ok) {
      return relative(root, candidate)
    }
  }
  return null
}

/**
 * Sets up a database that this run just created, so there is no earlier data to check first.
 * Writes still go through `cf`; reads go straight to the new SQLite file, because every extra
 * `cf d1` call starts another Workers runtime (about 0.6 s each).
 * Returns `null` when the new file cannot be verified or throws during read-only inspection,
 * so the caller cleanly falls back to the full step-by-step path.
 */
export async function setupNewLocalD1({ d1Async, origin, root = process.cwd() }) {
  const before = new Set(listLocalD1SqliteFiles(root))
  const required = {
    requiredCommerceMigrations: listExpectedMigrationFiles(root, 'commerce/migrations'),
    requiredMarketingMigrations: listExpectedMigrationFiles(root, 'marketing/migrations'),
    requiredAppMigrations: listExpectedMigrationFiles(root, 'app-migrations'),
  }
  for (const [dir, files, args, label] of [
    ['commerce/migrations', required.requiredCommerceMigrations, ['--dir', 'commerce/migrations'], 'D1'],
    ['marketing/migrations', required.requiredMarketingMigrations, ['--dir', 'marketing/migrations', '--table', 'starter_marketing_migrations'], 'Marketing D1'],
    ['app-migrations', required.requiredAppMigrations, ['--dir', 'app-migrations', '--table', APP_MIGRATIONS_TABLE], 'app'],
  ]) {
    if (files.length > 0) {
      await d1Async(['migrations', 'apply'], args, {
        apply: true,
        stepLabel: `Applying ${files.length} local ${label} migration(s)`,
        migrationDir: dir,
        pendingFiles: files,
      })
    }
  }
  await d1Async(['raw'], ['--sql', "INSERT OR IGNORE INTO starter_environment VALUES (1, ?, 'test')", '--params', origin], {
    stepLabel: 'Seeding local preview environment',
  })
  for (const file of listLocalD1SqliteFiles(root)) {
    // The environment marker and every migration name must be recorded in this new file.
    if (before.has(file)) continue
    try {
      if (!(await inspectD1Sqlite(file, { origin, ...required })).ok) continue
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(file, { readOnly: true })
      try {
        await assertRequiredSchemaContractAsync(async (query, params = []) =>
          db.prepare(query).all(...params).map(row => Object.values(row)))
      } finally {
        db.close()
      }
      return { sqlitePath: relative(root, file), appMigrations: required.requiredAppMigrations }
    } catch {
      // Unreadable or schema-mismatched candidate; try the next file or fall back.
    }
  }
  return null
}

/**
 * Returns true if the local preview identity file already carries a completion marker
 * proving this local database finished initial setup and may hold user data.
 * Completed databases must NEVER be rotated to a new UUID or deleted automatically.
 */
export function hasCompletedLocalDbSetup(identity) {
  if (!identity || typeof identity !== 'object') return false
  return Boolean(
    identity.setupCompleted === true ||
      (typeof identity.migrationStamp === 'string' && identity.migrationStamp.trim().length > 0) ||
      (typeof identity.sqlitePath === 'string' && identity.sqlitePath.trim().length > 0),
  )
}

const INTERRUPTED_NEW_DB_ERROR_RE =
  /APIError|migrations\s+list\s+failed|SQLITE_CORRUPT|SQLITE_NOTADB|SQLITE_CANTOPEN|unable to open database|database disk image is malformed|no such table/i

export function isIncompleteInterruptedLocalDbError(error) {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return INTERRUPTED_NEW_DB_ERROR_RE.test(message)
}

/**
 * Allows rotating the local preview database UUID ONLY when all three invariants hold:
 * 1. The identity file has NO completion marker (never finished initial setup).
 * 2. The target database is confirmed not yet initialized (`!sqliteOpenable`).
 * 3. Opening or listing migrations failed with an incomplete/interrupted DB error (or file unreadable).
 */
export function shouldRecoverInterruptedNewLocalDb({ identity, error, sqliteOpenable = false } = {}) {
  if (hasCompletedLocalDbSetup(identity)) return false
  // Files written before v1.8.0 carry no marker at all, even for a finished database with real data.
  if (identity?.setupStarted !== true) return false
  if (sqliteOpenable) return false
  return Boolean(error === undefined || isIncompleteInterruptedLocalDbError(error))
}

const HARD_LINK_UNSUPPORTED_CODES = new Set(['ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'ENOSYS'])

/** The database number exists only in this file, so it is never left half written. */
export async function writeIdentityFile(
  path,
  content,
  {
    create = false,
    linkImpl = link,
    writeFileImpl = writeFile,
    renameImpl = rename,
    rmImpl = rm,
  } = {},
) {
  const temporary = `${path}.${process.pid}.tmp`
  await writeFileImpl(temporary, content, { mode: 0o600 })
  try {
    if (create) {
      try {
        await linkImpl(temporary, path)
      } catch (error) {
        // Filesystems such as exFAT/FAT32 reject hard links; fall back to exclusive write (`wx`)
        // while strictly preserving EEXIST so an existing identity file is NEVER overwritten.
        if (HARD_LINK_UNSUPPORTED_CODES.has(error?.code)) {
          await writeFileImpl(path, content, { mode: 0o600, flag: 'wx' })
        } else {
          throw error
        }
      }
    } else {
      await renameImpl(temporary, path)
    }
  } finally {
    await rmImpl(temporary, { force: true })
  }
}

export async function recoverInterruptedNewLocalDb({
  identityPath,
  identity,
  error,
  sqliteOpenable = false,
  makeId = randomUUID,
} = {}) {
  if (hasCompletedLocalDbSetup(identity)) {
    return { recovered: false, protectedCompletedDb: true, identity }
  }
  if (!shouldRecoverInterruptedNewLocalDb({ identity, error, sqliteOpenable })) {
    return { recovered: false, protectedCompletedDb: false, identity }
  }
  const nextIdentity = {
    ...identity,
    database: makeId(),
  }
  await writeIdentityFile(identityPath, JSON.stringify(nextIdentity))
  return { recovered: true, protectedCompletedDb: false, identity: nextIdentity }
}

/**
 * Verifies the exact target D1 SQLite database recorded in `identity.sqlitePath`.
 * Deleting the target `.sqlite` file while leaving unrelated `.sqlite` files beside it
 * ALWAYS returns `{ ok: false }` so local preview re-runs migrations instead of starting with 503s.
 */
export async function verifyTargetLocalD1({ identity, root = process.cwd(), origin } = {}) {
  if (!identity || typeof identity.sqlitePath !== 'string' || !identity.sqlitePath.trim()) {
    return { ok: false, reason: 'missing_recorded_sqlite_path' }
  }
  const absPath = resolve(root, identity.sqlitePath)
  const expectedCommerce = listExpectedMigrationFiles(root, 'commerce/migrations')
  const expectedMarketing = listExpectedMigrationFiles(root, 'marketing/migrations')
  const expectedApp = listExpectedMigrationFiles(root, 'app-migrations')
  return inspectD1Sqlite(absPath, {
    origin,
    requiredCommerceMigrations: expectedCommerce,
    requiredMarketingMigrations: expectedMarketing,
    requiredAppMigrations: expectedApp,
  })
}

/**
 * Pure fast-path decision: skips expensive local cf D1 migration/seed subprocesses ONLY when
 * all SQL migrations, environment markers, AND the exact target `.sqlite` file itself are verified.
 */
export function shouldSkipLocalMigrations({
  identity,
  currentStamp,
  origin,
  targetSqliteValid,
  hasSqlite,
  migrateOnly = false,
  forceMigrate = false,
} = {}) {
  if (migrateOnly || forceMigrate) return false
  const sqliteReady = targetSqliteValid !== undefined ? Boolean(targetSqliteValid) : Boolean(hasSqlite)
  if (!sqliteReady || !currentStamp) return false
  return (
    identity?.migrationStamp === currentStamp &&
    identity?.migrationOrigin === origin &&
    identity?.migrationMode === 'test'
  )
}

/**
 * Checks preview port availability BEFORE running D1 migrations:
 * - with `--strictPort`: fails fast with a clear message before running any migration;
 * - without `--strictPort`: picks the next free port upfront so migrations bind to the actual port.
 */
export async function resolvePreviewPortBeforeSetup({
  requestedPort,
  host = '127.0.0.1',
  strictPort = false,
  probe,
  findFree,
} = {}) {
  const free = await probe(requestedPort, host)
  if (free) {
    return { port: requestedPort, reassigned: false }
  }
  if (strictPort) {
    throw new Error(
      `端口 ${requestedPort} 已被占用（已启用 --strictPort），已中止启动，未执行数据库迁移。 / Port ${requestedPort} is already in use (--strictPort). Aborted before running D1 migrations.`,
    )
  }
  const nextPort = await findFree({ startPort: requestedPort + 1, host })
  return { port: nextPort, reassigned: true }
}

async function main() {
  const { ensureSupportedNodeOrExit } = await import('../scripts/node-version-guard.mjs')
  ensureSupportedNodeOrExit()

  const values = parseLocalArgs(process.argv.slice(2))
  if (values.help) {
    process.stdout.write(formatLocalHelp())
    return
  }

  const {
    classifyPortConflict,
    computePortRetryDelayMs,
    createSlowStepHeartbeat,
    findAvailablePort,
    formatPortDbNotice,
    isPortFree,
    MAX_DEV_PORT_RETRIES,
  } = await import('../scripts/dev-ports.mjs')
  const { attachCleanShutdown, createFirstPageWarmer } = await import('../scripts/dev-impl.mjs')
  const {
    acquireDevInstanceLock,
    formatActiveInstanceMessage,
    inspectActiveDevInstance,
    releaseDevInstanceLock,
    writeDevInstanceLock,
  } = await import('../scripts/dev-instance-lock.mjs')

  const isSimulating = Boolean(values['simulate-grant'] || values['simulate-refund'])
  const willStartServer = !values['migrate-only'] && !isSimulating

  let ownsInstanceLock = false
  if (willStartServer) {
    const activeCheck = await inspectActiveDevInstance({
      cwd: process.cwd(),
      requestedPort: values.explicitPort ? Number(values.port) : null,
      explicitPort: values.explicitPort === true,
      probePort: isPortFree,
    })
    if (activeCheck.active && activeCheck.record) {
      process.stdout.write(`${formatActiveInstanceMessage(activeCheck.record)}\n`)
      return
    }
    ownsInstanceLock = !activeCheck.otherPortInstance
  }

  await readFile('commerce/migrations/0001_identity.sql')
  const site = JSON.parse(await readFile('site.config.json', 'utf8'))
  if (site.testProtection || site.media?.enabled) {
    throw new Error('Run this isolated preview on an unprotected project with live media disabled.')
  }
  await mkdir('.cloudflare', { recursive: true })
  const { resolveCfBinOrThrow } = await import('../scripts/cf-bin.mjs')
  const { cli: cfCli } = resolveCfBinOrThrow()

  const excludedPreviewPorts = new Set()

  let port = values.port
  let announcedPortDbSwitch = false
  if (willStartServer) {
    const portPlan = await resolvePreviewPortBeforeSetup({
      requestedPort: values.port,
      host: values.host,
      strictPort: values.strictPort,
      probe: isPortFree,
      findFree: findAvailablePort,
    })
    if (portPlan.reassigned) {
      excludedPreviewPorts.add(values.port)
      process.stderr.write(`${formatPortDbNotice({ requestedPort: values.port, activePort: portPlan.port })}\n`)
      announcedPortDbSwitch = true
    }
    port = portPlan.port
    if (ownsInstanceLock) {
      const claimed = await acquireDevInstanceLock({
        cwd: process.cwd(),
        pid: process.pid,
        port,
        host: values.host,
        url: `http://${values.host}:${port}/`,
        mode: 'commerce-local',
        state: 'starting',
        requestedPort: values.explicitPort ? Number(values.port) : null,
        explicitPort: values.explicitPort === true,
        probePort: isPortFree,
      })
      if (!claimed.acquired && claimed.active && claimed.record) {
        process.stdout.write(`${formatActiveInstanceMessage(claimed.record)}\n`)
        return
      }
      ownsInstanceLock = claimed.acquired
      if (ownsInstanceLock) {
        process.once('exit', () => {
          releaseDevInstanceLock({ cwd: process.cwd(), pid: process.pid })
        })
      }
    }
  }

  async function prepareLocalDbForPort(activePort) {
    const origin = 'http://127.0.0.1:' + activePort
    const path = '.cloudflare/commerce-preview-' + activePort + '.json'
    if (isSimulating) {
      assertLocalSimulationSafe({ site, env: process.env, origin })
    }
    const makeSecret = () => randomBytes(32).toString('hex')
    let isNewDatabase = false
    // An empty file means an earlier start stopped before any database number was saved.
    if ((await stat(path).catch(() => null))?.size === 0) await rm(path)
    try {
      await writeIdentityFile(path, JSON.stringify({ database: randomUUID(), auth: makeSecret(), demo: makeSecret(), session: makeSecret(), setupStarted: true }), { create: true })
      isNewDatabase = true
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
    let identity = JSON.parse(await readFile(path, 'utf8'))
    if (!/^[0-9a-f-]{36}$/.test(identity.database ?? '') ||
        ![identity.auth, identity.demo, identity.session].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value))) {
      throw new Error('Invalid local preview state. Choose another port to start an isolated preview.')
    }
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
      !/^(?:STARTER_(?:COMMERCE|STRIPE|DODO|WAFFO)_|CLOUDFLARE_API_TOKEN$|COMMERCE_|STRIPE_|DODO_|WAFFO_|BF16_|EVOLINK_|OPENROUTER_|FAL_)/.test(name)))
    delete env.STARTER_INSPECTOR_PORT
    Object.assign(env, {
      CLOUDFLARE_CF_FETCH_ENABLED: 'false',
      CF_SEND_TELEMETRY: process.env.CF_SEND_TELEMETRY ?? 'false',
      STARTER_COMMERCE_ACTIVE: 'true', STARTER_COMMERCE_MODE: 'test', STARTER_COMMERCE_LOCAL_PREVIEW: 'true',
      STARTER_COMMERCE_DB_ID: identity.database, STARTER_COMMERCE_ORIGIN: origin,
      STARTER_COMMERCE_TEAMS: String(values.teams === true), STARTER_COMMERCE_AGENT: String(values.agent === true),
      STARTER_COMMERCE_PASSWORD: String(values.password === true),
      COMMERCE_AUTH_SECRET: identity.auth, DEMO_ACCESS_CODE: identity.demo, SESSION_SECRET: identity.session,
    })

    function d1Async(
      operation,
      args,
      { apply = false, stepLabel = `cf d1 ${operation.join(' ')}`, migrationDir = '', pendingFiles = [] } = {},
    ) {
      return runD1Subprocess({
        cfCli,
        database: identity.database,
        profile: values.profile,
        operation,
        args,
        env,
        apply,
        stepLabel,
        migrationDir,
        pendingFiles,
        timeoutMs: D1_STEP_TIMEOUT_MS,
        createHeartbeat: createSlowStepHeartbeat,
      })
    }

    const queryLocalD1Async = async (query, params = []) => {
      const result = await d1Async(
        ['raw'],
        ['--sql', query, ...params.flatMap(value => ['--params', serializeD1Param(value)])],
        { stepLabel: 'Running local D1 preflight/schema query' },
      )
      if (!Array.isArray(result) || !result[0]?.success || !Array.isArray(result[0].results?.rows)) {
        throw new Error('Local D1 preflight query failed.')
      }
      return result[0].results.rows
    }

    const currentStamp = computeLocalMigrationStamp()
    const targetDbCheck = !isSimulating
      ? await verifyTargetLocalD1({ identity, root: process.cwd(), origin })
      : { ok: false, reason: 'simulating' }
    const skipMigrations =
      !isSimulating &&
      shouldSkipLocalMigrations({
        identity,
        currentStamp,
        origin,
        targetSqliteValid: targetDbCheck.ok,
        migrateOnly: Boolean(values['migrate-only']),
        forceMigrate: Boolean(values['force-migrate']),
      })

    if (skipMigrations) {
      console.log('[dev 1/2] Local D1 migrations already up to date (skipping migration apply and environment seed).')
    } else {
      let created = null
      if (isNewDatabase) {
        console.log('[dev 1/4] 正在创建本地预览数据库… / Creating a new local database...')
        console.log(
          '[dev 2/4] 正在初始化本地数据库表结构，安装后第一次启动会久一点，请稍候… / Applying all local D1 migrations. The first start after installing takes longer...',
        )
        created = await setupNewLocalD1({ d1Async, origin })
      }
      if (!created) {
        const migrations = ['--dir', 'commerce/migrations']
        console.log('[dev 1/4] Checking local D1 migrations...')
        let pending
        try {
          pending = await d1Async(['migrations', 'list'], migrations, { stepLabel: 'Checking local D1 migrations' })
        } catch (listError) {
          // Data-safety invariant: completed databases are NEVER rotated or deleted.
          // Only an incomplete database whose initial setup was interrupted (no completion marker)
          // may be assigned a fresh UUID and rebuilt cleanly on the same port.
          const recovery = await recoverInterruptedNewLocalDb({
            identityPath: path,
            identity,
            error: listError,
            sqliteOpenable: targetDbCheck.ok,
          })
          if (!recovery.recovered) {
            if (recovery.protectedCompletedDb) {
              throw new Error(
                `本地预览数据库此前已完成初始化，为保护已有数据不会自动换号或删库。原始错误：${listError instanceof Error ? listError.message : String(listError)} / ` +
                  `Completed local preview database is protected and will not be rotated or deleted automatically. Original error: ${listError instanceof Error ? listError.message : String(listError)}`,
              )
            }
            throw listError
          }
          identity = recovery.identity
          env.STARTER_COMMERCE_DB_ID = identity.database
          console.log(
            '[dev 1/4] 检测到上次首次建库未完成即中断，正在以全新空库编号重新初始化… / Detected an interrupted first-time DB setup (no completion marker); recreating with a fresh empty database ID...',
          )
          created = await setupNewLocalD1({ d1Async, origin })
          if (!created) {
            pending = await d1Async(['migrations', 'list'], migrations, { stepLabel: 'Checking local D1 migrations' })
          }
        }
        if (!created) {
          const pendingNames = pending.map(item => String(item.Name ?? item.name ?? '').trim()).filter(Boolean)
          console.log('Local D1 pending migrations ' + (pendingNames.join(', ') || 'none'))
          if (pending.length > 0) {
            console.log(`[dev 2/4] Applying ${pending.length} pending local D1 migration(s)...`)
            await runCommerceMigrationPreflightAsync(queryLocalD1Async)
            await d1Async(['migrations', 'apply'], migrations, {
              apply: true,
              stepLabel: `Applying ${pending.length} local D1 migrations`,
              migrationDir: 'commerce/migrations',
              pendingFiles: pendingNames,
            })
            const replay = await d1Async(['migrations', 'apply'], migrations, {
              apply: true,
              stepLabel: 'Verifying local D1 migration replay',
              migrationDir: 'commerce/migrations',
              pendingFiles: pendingNames,
            })
            if (replay.length !== 0) {
              throw new Error(`Local D1 replay still has pending migrations${formatPendingReplayNames('commerce/migrations', replay)}`)
            }
          } else {
            console.log('[dev 2/4] No pending Commerce D1 migrations to apply.')
          }
          console.log('[dev 3/4] Seeding local test environment and verifying schema...')
          await assertRequiredSchemaContractAsync(queryLocalD1Async)
          await d1Async(['raw'], ['--sql', "INSERT OR IGNORE INTO starter_environment VALUES (1, ?, 'test')", '--params', origin], {
            stepLabel: 'Seeding local preview environment',
          })
          const marker = await d1Async(['raw'], ['--sql', 'SELECT origin, mode FROM starter_environment WHERE slot = 1'], {
            stepLabel: 'Verifying local environment marker',
          })
          if (marker[0]?.results?.rows?.[0]?.join(' ') !== origin + ' test') throw new Error('Local D1 is bound to another environment.')
          if (existsSync(join(process.cwd(), 'marketing/migrations/0001_waitlist.sql'))) {
            const mktFiles = listExpectedMigrationFiles(process.cwd(), 'marketing/migrations')
            const mktArgs = ['--dir', 'marketing/migrations', '--table', 'starter_marketing_migrations']
            await d1Async(['migrations', 'apply'], mktArgs, {
              apply: true,
              stepLabel: 'Applying local Marketing D1 migrations',
              migrationDir: 'marketing/migrations',
              pendingFiles: mktFiles,
            })
            const mktReplay = await d1Async(['migrations', 'apply'], mktArgs, {
              apply: true,
              stepLabel: 'Verifying local Marketing migration replay',
              migrationDir: 'marketing/migrations',
              pendingFiles: mktFiles,
            })
            if (mktReplay.length !== 0) {
              throw new Error(`Local Marketing replay still has pending migrations${formatPendingReplayNames('marketing/migrations', mktReplay)}`)
            }
          }
          const appApplied = await applyLocalAppMigrations(d1Async, process.cwd())
          if (appApplied.length > 0) {
            console.log(`Local app-migrations verified (${appApplied.join(', ')}).`)
          }
        } else {
          console.log('[dev 3/4] Local test environment and schema verified.')
          if (created.appMigrations.length > 0) console.log(`Local app-migrations verified (${created.appMigrations.join(', ')}).`)
        }
      } else {
        console.log('[dev 3/4] Local test environment and schema verified.')
        if (created.appMigrations.length > 0) console.log(`Local app-migrations verified (${created.appMigrations.join(', ')}).`)
      }
      const locatedSqlitePath = created?.sqlitePath ?? await locateTargetD1Sqlite({ root: process.cwd(), origin })
      await writeIdentityFile(
        path,
        JSON.stringify({
          ...identity,
          ...(locatedSqlitePath ? { sqlitePath: locatedSqlitePath } : {}),
          setupCompleted: true,
          migrationStamp: currentStamp,
          migrationOrigin: origin,
          migrationMode: 'test',
        }),
      )
      console.log('Local D1 migration and replay verified.')
    }

    const d1 = (operation, args, apply = false) =>
      d1Async(operation, args, { apply, stepLabel: `cf d1 ${operation.join(' ')}` })

    return { origin, env, d1, skipMigrations }
  }

  let prepared = await prepareLocalDbForPort(port)
  const { d1 } = prepared

  if (values['simulate-grant']) {
    const sim = buildLocalGrantSimulation({ units: Number(values['simulate-grant']), sku: values.sku })
    const results = await d1(['raw'], ['--batch', JSON.stringify(serializeD1Batch(sim.statements))])
    if (!Array.isArray(results) || results.length !== sim.statements.length || results.some(item => !item?.success)) {
      throw new Error('Local payment grant simulation failed during D1 batch execution.')
    }
    const orderChanges = Number(results[3]?.meta?.changes ?? 0)
    const chargeChanges = Number(results[4]?.meta?.changes ?? 0)
    const batchChanges = Number(results[5]?.meta?.changes ?? 0)
    if (orderChanges < 1 || chargeChanges < 1 || batchChanges < 1) {
      throw new Error(`Local payment grant wrote unexpected row counts (order=${orderChanges}, charge=${chargeChanges}, batch=${batchChanges}).`)
    }
    const readback = await d1(['raw'], ['--sql', `SELECT o.status, COALESCE(b.available, 0),
        (SELECT COALESCE(SUM(bb.available), 0) FROM starter_batch_balance bb
          JOIN starter_charges cc ON cc.id = bb.id JOIN starter_orders oo ON oo.id = cc.order_id
          WHERE bb.account_id = o.account_id AND oo.environment = 'test' AND bb.revoked = 0
            AND bb.starts <= unixepoch() AND (bb.expires IS NULL OR bb.expires > unixepoch()))
      FROM starter_orders o
      JOIN starter_charges c ON c.order_id = o.id
      JOIN starter_batch_balance b ON b.id = c.id
      WHERE o.id = ?`, '--params', sim.orderId])
    const row = readback[0]?.results?.rows?.[0]
    if (row?.[0] !== 'paid' || Number(row[1]) !== sim.units) {
      throw new Error('Local payment grant readback verification failed.')
    }
    console.log(`Simulated local payment grant: order=${sim.orderId} units=${sim.units} sku=${values.sku} status=${row[0]} balance=${row[2]}`)
    return
  }

  if (values['simulate-refund']) {
    const target = values['simulate-refund']
    const candidateQuery = target === 'latest'
      ? await d1(['raw'], ['--sql', `SELECT o.id, c.id FROM starter_orders o
          JOIN starter_charges c ON c.order_id = o.id
          WHERE o.environment = 'test' AND o.status = 'paid' AND o.provider <> 'admin' AND c.refunded = 0
          ORDER BY o.created DESC, o.id DESC LIMIT 1`])
      : await d1(['raw'], ['--sql', `SELECT o.id, c.id FROM starter_orders o
          JOIN starter_charges c ON c.order_id = o.id
          WHERE o.id = ? AND o.environment = 'test' AND o.provider <> 'admin' AND c.refunded = 0
          LIMIT 1`, '--params', target])
    const targetRow = candidateQuery[0]?.results?.rows?.[0]
    if (!targetRow?.[0]) {
      throw new Error(`No refundable paid test order found for target=${target}. Run --simulate-grant first or pass a valid paid order ID.`)
    }
    const resolvedOrderId = String(targetRow[0])
    const resolvedChargeId = String(targetRow[1])
    const sim = buildLocalRefundSimulation({ orderId: resolvedOrderId })
    const results = await d1(['raw'], ['--batch', JSON.stringify(serializeD1Batch(sim.statements))])
    if (!Array.isArray(results) || results.length !== sim.statements.length || results.some(item => !item?.success)) {
      throw new Error('Local refund simulation failed during D1 batch execution.')
    }
    const refundChanges = Number(results[0]?.meta?.changes ?? 0)
    const chargeChanges = Number(results[1]?.meta?.changes ?? 0)
    if (refundChanges < 1 || chargeChanges < 1) {
      throw new Error(`Local refund simulation did not update expected rows (refund=${refundChanges}, charge=${chargeChanges}).`)
    }
    const readbackQuery = buildLocalRefundReadbackQuery({
      chargeId: resolvedChargeId,
      refundRef: sim.refundRef,
      orderId: resolvedOrderId,
    })
    const readback = await d1(['raw'], [
      '--sql',
      readbackQuery.sql,
      ...readbackQuery.params.flatMap(value => ['--params', serializeD1Param(value)]),
    ])
    const row = readback[0]?.results?.rows?.[0]
    if (!isLocalRefundReadbackValid(row)) {
      throw new Error('Local refund readback verification failed.')
    }
    console.log(`Simulated local full refund: refund=${sim.refundRef} order=${resolvedOrderId} status=${row[0]} revoked=${row[1] ?? 0} reclaimed=${row[2]} balance=${row[4]}`)
    return
  }

  if (!values['migrate-only']) {
    let userRequestedShutdown = false
    const onParentSignal = () => {
      userRequestedShutdown = true
    }
    process.on('SIGINT', onParentSignal)
    process.on('SIGTERM', onParentSignal)

    try {
      for (let attempt = 0; attempt <= MAX_DEV_PORT_RETRIES; attempt += 1) {
        // Re-check preview port right before spawn in case a concurrent process claimed it during D1 setup.
        if (!values.strictPort && !(await isPortFree(port, values.host))) {
          const claimedPort = port
          excludedPreviewPorts.add(claimedPort)
          port = await findAvailablePort({
            startPort: claimedPort + 1,
            host: values.host,
            excludePorts: excludedPreviewPorts,
          })
          process.stderr.write(`${formatPortDbNotice({ requestedPort: values.port, activePort: port })}\n`)
          announcedPortDbSwitch = true
          prepared = await prepareLocalDbForPort(port)
        }

        const runEnv = {
          ...prepared.env,
          STARTER_COMMERCE_LOCAL_DEV_SERVER: 'true',
        }
        delete runEnv.STARTER_INSPECTOR_PORT
        const stepPrefix = prepared.skipMigrations ? '[dev 2/2]' : '[dev 4/4]'
        console.log(formatLocalPreviewBanner({ host: values.host, port, stepPrefix }))
        const viteForwardArgs = ['--host', values.host, '--port', String(port), '--strictPort']
        if (values.open) {
          viteForwardArgs.push('--open')
          if (values.openTarget) viteForwardArgs.push(values.openTarget)
        }

        const runResult = await new Promise(resolveRun => {
          let captured = ''
          const maxCapture = 16_384
          let spawnError = null
          let markedListening = false
          const dev = spawn(
            process.execPath,
            [cfCli, 'dev', '--profile', values.profile, '--', ...viteForwardArgs],
            { env: runEnv, stdio: ['inherit', 'pipe', 'pipe'] },
          )
          const warmFirstPage = createFirstPageWarmer?.()
          const append = chunk => {
            const text = String(chunk)
            warmFirstPage?.(text)
            captured += text
            if (captured.length > maxCapture) captured = captured.slice(captured.length - maxCapture)
            if (ownsInstanceLock && !markedListening) {
              const plain = captured.replace(/\x1b\[[0-9;]*m/g, '')
              const listenUrl = /Local:\s+(http:\/\/(?:localhost|127\.0\.0\.1):\d+\/)/.exec(plain)?.[1]
              if (listenUrl) {
                markedListening = true
                const parsedUrl = new URL(listenUrl)
                writeDevInstanceLock({
                  cwd: process.cwd(),
                  pid: process.pid,
                  childPid: dev.pid ?? null,
                  port: Number(parsedUrl.port) || Number(port),
                  host: parsedUrl.hostname,
                  url: listenUrl,
                  mode: 'commerce-local',
                  state: 'listening',
                })
              }
            }
          }
          dev.stdout?.on('data', chunk => {
            process.stdout.write(chunk)
            append(chunk)
          })
          dev.stderr?.on('data', chunk => {
            process.stderr.write(chunk)
            append(chunk)
          })
          const shutdown = attachCleanShutdown(dev, {
            onExit: code => resolveRun({ code, output: captured, error: spawnError }),
          })
          dev.once('error', error => {
            spawnError = error
            shutdown.cleanup()
            process.stderr.write(`${error.message}\n`)
            resolveRun({ code: 1, output: captured, error })
          })
        })

        if (userRequestedShutdown || runResult.error || runResult.code === 0) {
          process.exitCode = userRequestedShutdown ? 0 : runResult.code ?? 0
          return
        }

        const conflict = classifyPortConflict(runResult.output, {
          previewPort: port,
        })
        if (!conflict || (values.strictPort && (conflict.kind === 'preview' || conflict.kind === 'both'))) {
          process.exitCode = runResult.code ?? 1
          return
        }

        if (attempt >= MAX_DEV_PORT_RETRIES) {
          process.stderr.write(
            `[dev] 端口冲突重试 ${MAX_DEV_PORT_RETRIES} 次后仍未能绑定，请手动指定空闲端口（例如 \`pnpm dev -- --port 5200\`）。 / Exhausted ${MAX_DEV_PORT_RETRIES} port-conflict retries; pass an explicit free port (e.g. \`pnpm dev -- --port 5200\`).\n`,
          )
          process.exitCode = runResult.code ?? 1
          return
        }

        await new Promise(resolve => setTimeout(resolve, computePortRetryDelayMs(attempt + 1)))

        if (conflict.kind === 'preview' || conflict.kind === 'both') {
          const oldPort = port
          excludedPreviewPorts.add(oldPort)
          if (typeof conflict.conflictPort === 'number') excludedPreviewPorts.add(conflict.conflictPort)
          port = await findAvailablePort({
            startPort: oldPort + 1,
            host: values.host,
            excludePorts: excludedPreviewPorts,
          })
          process.stderr.write(
            `[dev] 端口 ${oldPort} 在启动时被并发进程占用，自动切换到空闲端口 ${port} 重试（第 ${attempt + 1}/${MAX_DEV_PORT_RETRIES} 次）。 / Port ${oldPort} was claimed during startup; retrying on available port ${port} (attempt ${attempt + 1}/${MAX_DEV_PORT_RETRIES}).\n`,
          )
          if (!announcedPortDbSwitch || port !== values.port) {
            process.stderr.write(`${formatPortDbNotice({ requestedPort: values.port, activePort: port })}\n`)
            announcedPortDbSwitch = true
          }
          prepared = await prepareLocalDbForPort(port)
        } else if (conflict.kind === 'inspector') {
          process.stderr.write(
            `[dev] 调试端口在启动时发生瞬时冲突，正在重试（第 ${attempt + 1}/${MAX_DEV_PORT_RETRIES} 次）。 / Inspector port encountered a startup race; retrying (attempt ${attempt + 1}/${MAX_DEV_PORT_RETRIES}).\n`,
          )
        }
      }
    } finally {
      process.off('SIGINT', onParentSignal)
      process.off('SIGTERM', onParentSignal)
      if (ownsInstanceLock) {
        releaseDevInstanceLock({ cwd: process.cwd(), pid: process.pid })
      }
    }
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
