import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { uptime } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { isPortFree } from './dev-ports.mjs'

export const DEV_INSTANCE_LOCK_RELATIVE_PATH = '.cloudflare/dev-instance.json'
const STARTING_STALE_MS = 180_000
const FRESH_EMPTY_LOCK_GRACE_MS = 2_000
const FRESH_EMPTY_RETRY_DELAY_MS = 50
const FRESH_EMPTY_MAX_RETRIES = 6

function safeRealpath(dir) {
  const abs = resolve(dir)
  try {
    return realpathSync(abs)
  } catch {
    return abs
  }
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code !== 'ESRCH'
  }
}

export async function probeLoopbackHttp(url, timeoutMs = 800) {
  if (typeof url !== 'string' || !/^http:\/\/(?:127\.0\.0\.1|localhost):\d+(?:\/|$)/i.test(url)) {
    return false
  }
  try {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
    return typeof response?.status === 'number'
  } catch (error) {
    // The first page can take several seconds. A slow answer still means the preview is there.
    return error?.name === 'TimeoutError'
  }
}

function parseDevInstanceLockContent(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const pid = Number(parsed.pid)
    const port = Number(parsed.port)
    if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(port) || port < 1 || port > 65535) {
      return null
    }
    const host = typeof parsed.host === 'string' && parsed.host.trim() ? parsed.host.trim() : '127.0.0.1'
    const url = typeof parsed.url === 'string' && parsed.url.trim() ? parsed.url.trim() : `http://${host}:${port}/`
    return {
      pid,
      childPid: Number.isInteger(Number(parsed.childPid)) && Number(parsed.childPid) > 0 ? Number(parsed.childPid) : null,
      port,
      host,
      url,
      mode: typeof parsed.mode === 'string' ? parsed.mode : 'base',
      state: parsed.state === 'listening' ? 'listening' : 'starting',
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : 0,
      cwd: typeof parsed.cwd === 'string' ? parsed.cwd : '',
    }
  } catch {
    return null
  }
}

export function readDevInstanceLock(cwd = process.cwd()) {
  const lockPath = join(resolve(cwd), DEV_INSTANCE_LOCK_RELATIVE_PATH)
  if (!existsSync(lockPath)) return null
  try {
    return parseDevInstanceLockContent(readFileSync(lockPath, 'utf8'))
  } catch {
    return null
  }
}

export function writeDevInstanceLock({
  cwd = process.cwd(),
  pid = process.pid,
  childPid = null,
  port,
  host = '127.0.0.1',
  url,
  mode = 'base',
  state = 'starting',
  exclusive = false,
} = {}) {
  const realCwd = safeRealpath(cwd)
  const lockPath = join(realCwd, DEV_INSTANCE_LOCK_RELATIVE_PATH)
  mkdirSync(dirname(lockPath), { recursive: true })
  const payload = {
    pid,
    childPid,
    port: Number(port),
    host,
    url: url || `http://${host}:${port}/`,
    mode,
    state,
    startedAt: Date.now(),
    cwd: realCwd,
  }
  writeFileSync(lockPath, `${JSON.stringify(payload, null, 2)}\n`, {
    mode: 0o600,
    ...(exclusive ? { flag: 'wx' } : {}),
  })
  return payload
}

/**
 * Atomically claims the project dev-instance lock using exclusive creation (`wx`).
 * When two terminals start `pnpm dev` in the same folder concurrently, the second
 * caller fails with `EEXIST`, re-reads the lock, verifies liveness, and reuses the
 * winner instead of overwriting the lock or launching a duplicate database/server.
 */
export async function acquireDevInstanceLock({
  cwd = process.cwd(),
  pid = process.pid,
  childPid = null,
  port,
  host = '127.0.0.1',
  url,
  mode = 'base',
  state = 'starting',
  requestedPort = null,
  explicitPort = false,
  probePort = isPortFree,
  probeHttp = probeLoopbackHttp,
  checkAlive = isProcessAlive,
  now = Date.now,
  uptimeSeconds = uptime,
  sleep = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms)),
  statImpl = statSync,
} = {}) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const record = writeDevInstanceLock({
        cwd,
        pid,
        childPid,
        port,
        host,
        url,
        mode,
        state,
        exclusive: true,
      })
      return { acquired: true, active: false, record }
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      const check = await inspectActiveDevInstance({
        cwd,
        requestedPort,
        explicitPort,
        probePort,
        probeHttp,
        checkAlive,
        now,
        uptimeSeconds,
        sleep,
        statImpl,
      })
      if (check.active && check.record) {
        return { acquired: false, active: true, record: check.record }
      }
      if (check.otherPortInstance) {
        return { acquired: false, active: false, otherPortInstance: check.otherPortInstance, record: null }
      }
      if (!check.cleanedStale) {
        return { acquired: false, active: false, record: null }
      }
    }
  }
  const finalCheck = await inspectActiveDevInstance({
    cwd,
    requestedPort,
    explicitPort,
    probePort,
    probeHttp,
    checkAlive,
    now,
    uptimeSeconds,
    sleep,
    statImpl,
  })
  if (finalCheck.active && finalCheck.record) {
    return { acquired: false, active: true, record: finalCheck.record }
  }
  return { acquired: false, active: false, otherPortInstance: finalCheck.otherPortInstance, record: null }
}

export function releaseDevInstanceLock({ cwd = process.cwd(), pid = process.pid } = {}) {
  const realCwd = safeRealpath(cwd)
  const lockPath = join(realCwd, DEV_INSTANCE_LOCK_RELATIVE_PATH)
  if (!existsSync(lockPath)) return false
  const current = readDevInstanceLock(realCwd)
  if (current && current.pid !== pid) return false
  try {
    rmSync(lockPath, { force: true })
    return true
  } catch {
    return false
  }
}

/**
 * Re-reads the lock file right before unlinking and deletes it ONLY when its bytes
 * still match the exact stale snapshot we inspected — preventing a stale cleanup
 * from accidentally removing a brand-new lock written concurrently by another process.
 */
function removeStaleLockIfUnchanged(lockPath, expectedRaw) {
  try {
    if (!existsSync(lockPath)) return false
    const currentRaw = readFileSync(lockPath, 'utf8')
    if (currentRaw !== expectedRaw) return false
    rmSync(lockPath, { force: true })
    return true
  } catch {
    return false
  }
}

/**
 * Inspects whether this exact project directory already has a live local preview instance.
 * - Verifies PID liveness + realpath(cwd) + OS boot time + loopback port/HTTP reachability.
 * - Waits briefly and re-reads when observing a freshly created (< 2s) empty lock file so a
 *   concurrent exclusive writer mid-flush is never mistaken for a corrupt lock.
 * - Re-reads lock content right before unlinking stale locks to avoid deleting a concurrent winner.
 * - Never blocks callers that explicitly request a different `--port <otherPort>` (e.g. dual-server E2E tests).
 */
export async function inspectActiveDevInstance({
  cwd = process.cwd(),
  requestedPort = null,
  explicitPort = false,
  probePort = isPortFree,
  probeHttp = probeLoopbackHttp,
  checkAlive = isProcessAlive,
  now = Date.now,
  uptimeSeconds = uptime,
  sleep = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms)),
  statImpl = statSync,
} = {}) {
  const realCwd = safeRealpath(cwd)
  const lockPath = join(realCwd, DEV_INSTANCE_LOCK_RELATIVE_PATH)
  if (!existsSync(lockPath)) {
    return { active: false, cleanedStale: false, record: null }
  }

  let raw = ''
  try {
    raw = readFileSync(lockPath, 'utf8')
  } catch {
    return { active: false, cleanedStale: false, record: null }
  }

  // Race guard #2: if another `pnpm dev` just created the lock via `wx` and has not finished flushing bytes,
  // wait briefly and re-read instead of treating a < 2s empty file as corrupt and deleting it.
  if (raw.length === 0) {
    let isFreshEmpty = false
    for (let retry = 0; retry < FRESH_EMPTY_MAX_RETRIES; retry += 1) {
      let mtimeMs = 0
      try {
        mtimeMs = Number(statImpl(lockPath)?.mtimeMs ?? 0)
      } catch {
        return { active: false, cleanedStale: false, record: null }
      }
      const ageMs = now() - mtimeMs
      if (ageMs >= FRESH_EMPTY_LOCK_GRACE_MS) {
        isFreshEmpty = false
        break
      }
      isFreshEmpty = true
      await sleep(FRESH_EMPTY_RETRY_DELAY_MS)
      if (!existsSync(lockPath)) {
        return { active: false, cleanedStale: false, record: null }
      }
      try {
        raw = readFileSync(lockPath, 'utf8')
      } catch {
        return { active: false, cleanedStale: false, record: null }
      }
      if (raw.length > 0) {
        isFreshEmpty = false
        break
      }
    }
    if (raw.length === 0 && isFreshEmpty) {
      // Still empty within the 2s creation window — leave it untouched rather than deleting an in-flight writer.
      return { active: false, cleanedStale: false, record: null }
    }
  }

  const cleanIfUnchanged = () => {
    const cleaned = removeStaleLockIfUnchanged(lockPath, raw)
    return { active: false, cleanedStale: cleaned, record: null }
  }

  const record = parseDevInstanceLockContent(raw)
  if (!record || record.cwd !== realCwd) {
    return cleanIfUnchanged()
  }

  // Reject any lock written before the current OS boot to prevent PID-reuse false positives after reboot/power loss.
  const bootTimeMs = now() - Math.max(0, Number(uptimeSeconds()) || 0) * 1000
  if (!record.startedAt || record.startedAt < bootTimeMs) {
    return cleanIfUnchanged()
  }

  const parentAlive = checkAlive(record.pid)
  const childAlive = record.childPid !== null && checkAlive(record.childPid)
  if (!parentAlive && !childAlive) {
    return cleanIfUnchanged()
  }
  const activePid = parentAlive ? record.pid : record.childPid

  const portFree = await probePort(record.port, record.host)
  let verifiedLive = false
  if (!portFree) {
    verifiedLive = probeHttp ? await probeHttp(record.url) : true
    // If the port is bound by our live process while Vite is mid-boot, treat a fresh starting lock as active too.
    if (!verifiedLive && record.state === 'starting' && now() - record.startedAt < STARTING_STALE_MS) {
      verifiedLive = true
    }
  } else if (record.state === 'starting' && now() - record.startedAt < STARTING_STALE_MS) {
    // Process is alive and currently running initial migrations before binding the HTTP port.
    verifiedLive = true
  }

  if (!verifiedLive) {
    return cleanIfUnchanged()
  }

  const liveRecord = { ...record, activePid }

  // Honor explicit requests for a different port (e.g. side-by-side comparison test servers).
  if (explicitPort && requestedPort !== null && Number(requestedPort) !== record.port) {
    return { active: false, cleanedStale: false, otherPortInstance: liveRecord, record: null }
  }

  return { active: true, cleanedStale: false, record: liveRecord }
}

export function formatActiveInstanceMessage(record) {
  const statusZh = record.state === 'listening' ? '正在运行' : '正在启动'
  const statusEn = record.state === 'listening' ? 'already running' : 'already starting'
  const livePid = record.activePid ?? record.pid
  return [
    `[dev] 当前项目已有本地预览${statusZh}（PID ${livePid}）：${record.url}`,
    '[dev] 已直接复用当前预览实例，未切换端口、未切换数据库、未重复执行迁移。想换端口，先在原来的窗口按 Ctrl+C 停止预览再重新启动。',
    `[dev] Local preview is ${statusEn} for this project (PID ${livePid}): ${record.url}`,
    '[dev] Reusing the existing preview instance without switching ports, switching databases, or re-running migrations. To use another port, press Ctrl+C in the original terminal first and start again.',
  ].join('\n')
}
