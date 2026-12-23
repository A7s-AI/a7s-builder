import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'

export const DEFAULT_PREVIEW_PORT = 5173
export const DEFAULT_INSPECTOR_PORT = 9229
export const MAX_DEV_PORT_RETRIES = 5

const ANSI_ESCAPE_RE = /\x1B\[[0-9;]*[A-Za-z]/g

function probeSingleHost(port, bindHost) {
  return new Promise(resolve => {
    const server = createServer()
    server.unref()
    server.once('error', error => {
      resolve({ free: false, code: error?.code ?? 'ERROR' })
    })
    server.once('listening', () => {
      server.close(() => resolve({ free: true, code: null }))
    })
    server.listen(port, bindHost)
  })
}

const IPV6_UNAVAILABLE_CODES = new Set(['EADDRNOTAVAIL', 'EAFNOSUPPORT', 'ENETUNREACH', 'EINVAL'])

/**
 * Probes whether a TCP port is free on loopback. For `127.0.0.1` / `localhost` / `::1`,
 * probes BOTH IPv4 (`127.0.0.1`) and IPv6 (`::1`) so a process bound only on `::1`
 * (such as another `localhost` dev server on macOS) is never missed.
 */
export async function isPortFree(port, host = '127.0.0.1') {
  const normalized = String(host ?? '127.0.0.1').trim().toLowerCase()
  if (normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '0.0.0.0' || normalized === '') {
    const ipv4 = await probeSingleHost(port, '127.0.0.1')
    if (!ipv4.free) return false
    const ipv6 = await probeSingleHost(port, '::1')
    if (!ipv6.free && !IPV6_UNAVAILABLE_CODES.has(ipv6.code)) return false
    return true
  }
  if (normalized === '::1' || normalized === '[::1]') {
    const ipv6 = await probeSingleHost(port, '::1')
    if (!ipv6.free) return false
    const ipv4 = await probeSingleHost(port, '127.0.0.1')
    if (!ipv4.free && !IPV6_UNAVAILABLE_CODES.has(ipv4.code)) return false
    return true
  }
  const direct = await probeSingleHost(port, host)
  return direct.free
}

/**
 * Finds the first available loopback TCP port starting from `startPort`,
 * skipping any ports listed in `excludePorts`.
 */
export async function findAvailablePort({
  startPort = DEFAULT_INSPECTOR_PORT,
  host = '127.0.0.1',
  maxAttempts = 50,
  probe = isPortFree,
  excludePorts,
} = {}) {
  const excluded = excludePorts instanceof Set ? excludePorts : new Set(excludePorts ?? [])
  for (let offset = 0; offset < maxAttempts; offset += 1) {
    const candidate = startPort + offset
    if (candidate > 65535) break
    if (excluded.has(candidate)) continue
    if (await probe(candidate, host)) {
      return candidate
    }
  }
  throw new Error(`No available loopback TCP port found starting from ${startPort}.`)
}

/**
 * Resolves a non-conflicting Cloudflare Workers inspector port so multiple local
 * `pnpm dev` servers never crash with `EADDRINUSE 127.0.0.1:9229`.
 */
export async function resolveInspectorPort({
  env = process.env,
  startPort = DEFAULT_INSPECTOR_PORT,
  host = '127.0.0.1',
  probe = isPortFree,
  excludePorts,
  ignoreEnv = false,
} = {}) {
  const excluded = excludePorts instanceof Set ? excludePorts : new Set(excludePorts ?? [])
  if (!ignoreEnv) {
    const raw = typeof env?.STARTER_INSPECTOR_PORT === 'string' ? env.STARTER_INSPECTOR_PORT.trim() : ''
    if (/^\d+$/.test(raw)) {
      const parsed = Number(raw)
      if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535 && !excluded.has(parsed)) {
        return { port: parsed, reassigned: false }
      }
    }
  }
  const port = await findAvailablePort({ startPort, host, probe, excludePorts: excluded })
  return { port, reassigned: port !== startPort }
}

/**
 * Extracts preview port, host, and `--strictPort` from normalized Vite CLI args.
 */
export function extractVitePortOptions(viteArgs = []) {
  let explicitPort = null
  let host = '127.0.0.1'
  let strictPort = false
  for (let i = 0; i < viteArgs.length; i += 1) {
    const token = viteArgs[i]
    if (token === '--strictPort') {
      strictPort = true
    } else if (token === '--port' || token === '-p') {
      const next = viteArgs[i + 1]
      if (next && /^\d+$/.test(next)) {
        explicitPort = Number(next)
        i += 1
      }
    } else if (token.startsWith('--port=')) {
      const val = token.slice('--port='.length)
      if (/^\d+$/.test(val)) explicitPort = Number(val)
    } else if (token === '--host') {
      const next = viteArgs[i + 1]
      if (next && !next.startsWith('-')) {
        host = next
        i += 1
      }
    } else if (token.startsWith('--host=')) {
      const val = token.slice('--host='.length)
      if (val) host = val
    }
  }
  return { explicitPort, host, strictPort }
}

/**
 * Returns a copy of `viteArgs` with `--port <port>` set or replaced.
 */
export function withVitePortArg(viteArgs = [], port) {
  const out = []
  let replaced = false
  for (let i = 0; i < viteArgs.length; i += 1) {
    const token = viteArgs[i]
    if (token === '--port' || token === '-p') {
      out.push('--port', String(port))
      replaced = true
      if (viteArgs[i + 1] && !viteArgs[i + 1].startsWith('-')) i += 1
    } else if (token.startsWith('--port=')) {
      out.push('--port', String(port))
      replaced = true
    } else {
      out.push(token)
    }
  }
  if (!replaced) out.push('--port', String(port))
  return out
}

/**
 * Classifies startup output to detect port-in-use collisions (`EADDRINUSE` / `Port ... is already in use`)
 * and distinguish preview port vs inspector port conflicts.
 */
export function classifyPortConflict(output, { previewPort, inspectorPort } = {}) {
  const text = String(output ?? '').replace(ANSI_ESCAPE_RE, '')
  const hasPortError =
    /\bEADDRINUSE\b/i.test(text) ||
    /\bPort\s+\d+\s+is\s+(?:already\s+)?in\s+use\b/i.test(text) ||
    /\baddress\s+already\s+in\s+use\b/i.test(text) ||
    /\binspector\s+port\b[^\n]*\b(?:in\s+use|unavailable|already\s+bound)\b/i.test(text)

  if (!hasPortError) return null

  const portMatches = []
  for (const match of text.matchAll(/(?:\bPort\s+|:(?=\d{2,5}\b))(\d{2,5})\b/gi)) {
    const parsed = Number(match[1])
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
      portMatches.push(parsed)
    }
  }

  const bound = /EADDRINUSE[^\n]*:(\d{2,5})\b/.exec(text)
  if (bound && typeof previewPort === 'number' && Number(bound[1]) !== previewPort) {
    return { kind: 'inspector', conflictPort: Number(bound[1]) }
  }

  const mentionsInspector = /\binspector\b/i.test(text)
  const matchedInspectorPort =
    typeof inspectorPort === 'number' && portMatches.includes(inspectorPort)
  const matchedPreviewPort =
    typeof previewPort === 'number' && portMatches.includes(previewPort)

  if (matchedInspectorPort && !matchedPreviewPort) {
    return { kind: 'inspector', conflictPort: inspectorPort }
  }
  if (matchedPreviewPort && !matchedInspectorPort) {
    return { kind: 'preview', conflictPort: previewPort }
  }
  if (matchedInspectorPort && matchedPreviewPort) {
    return { kind: 'both', conflictPort: previewPort }
  }
  if (mentionsInspector) {
    return { kind: 'inspector', conflictPort: portMatches[0] ?? inspectorPort ?? null }
  }
  if (/\bPort\s+(\d+)\s+is\s+(?:already\s+)?in\s+use\b/i.test(text)) {
    return { kind: 'preview', conflictPort: portMatches[0] ?? previewPort ?? null }
  }
  return { kind: 'both', conflictPort: portMatches[0] ?? null }
}

/**
 * Computes a short staggered backoff (in ms) so two concurrent `pnpm dev`
 * processes that collide on startup do not repeatedly select the exact same next port.
 */
export function computePortRetryDelayMs(attempt = 1, pid = process.pid) {
  const safeAttempt = Math.max(1, Number(attempt) || 1)
  const jitter = (Math.abs(Number(pid) || 0) % 7) * 20
  return 50 + safeAttempt * 45 + jitter
}

/**
 * Formats a clear bilingual notice whenever port auto-switching causes local preview
 * to bind an isolated local D1 database for the new port.
 */
export function formatPortDbNotice({ requestedPort, activePort }) {
  return (
    `[dev] 注意：原端口 ${requestedPort} 已被占用，已自动切换至 ${activePort}，本次将使用端口 ${activePort} 对应的独立本地数据库（若首次在此端口启动会是新空库）。如需回到原端口的本地数据，请释放端口 ${requestedPort} 后重跑 \`pnpm dev -- --port ${requestedPort}\`。\n` +
    `[dev] Notice: Port ${requestedPort} is occupied, so preview switched to ${activePort} with an isolated local D1 database for port ${activePort} (empty on first use). To return to your previous local data, free port ${requestedPort} and run \`pnpm dev -- --port ${requestedPort}\`.`
  )
}

/**
 * Lists user-owned `app-migrations/*.sql` files in deterministic lexical order.
 */
export function listAppMigrationFiles(root = process.cwd(), dir = 'app-migrations') {
  const abs = join(root, dir)
  if (!existsSync(abs)) return []
  try {
    return readdirSync(abs)
      .filter(name => name.endsWith('.sql'))
      .sort()
  } catch {
    return []
  }
}

/**
 * Computes a deterministic SHA-256 stamp across `app-migrations/*.sql` (empty string when none exist).
 */
export function computeAppMigrationStamp(root = process.cwd(), dir = 'app-migrations') {
  const files = listAppMigrationFiles(root, dir)
  if (files.length === 0) return ''
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(`${dir}/${file}\0`)
    hash.update(readFileSync(join(root, dir, file)))
    hash.update('\0')
  }
  return hash.digest('hex')
}

/**
 * Creates a non-blocking slow-step heartbeat timer that warns the user if a local
 * setup step (such as D1 migration/seed) stays silent past `thresholdMs`.
 */
export function createSlowStepHeartbeat({
  label,
  thresholdMs = 30_000,
  intervalMs = 30_000,
  onSlow = message => process.stderr.write(`${message}\n`),
} = {}) {
  const startedAt = Date.now()
  let lastActivityAt = startedAt
  let closed = false
  let timer = null

  const scheduleNext = delay => {
    if (closed) return
    timer = setTimeout(() => {
      if (closed) return
      const silentMs = Date.now() - lastActivityAt
      if (silentMs >= thresholdMs - 50) {
        const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
        onSlow(
          `[dev] Still waiting on "${label}" (${elapsedSec}s). If multiple previews are starting at once, they may contend on local SQLite locks — wait a moment or press Ctrl+C and re-run \`pnpm dev\`. / 「${label}」已等待 ${elapsedSec} 秒，若同时启动多个预览可能正在争抢本地 SQLite 锁，请稍候或按 Ctrl+C 重跑 \`pnpm dev\`。`,
        )
        lastActivityAt = Date.now()
        scheduleNext(intervalMs)
      } else {
        scheduleNext(Math.max(50, thresholdMs - silentMs))
      }
    }, delay)
    timer.unref?.()
  }

  scheduleNext(thresholdMs)

  return {
    touch() {
      lastActivityAt = Date.now()
    },
    stop() {
      closed = true
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
    },
  }
}
