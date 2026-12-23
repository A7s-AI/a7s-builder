import { isUtf8 } from 'node:buffer'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { lstat, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { checkPath } from './upgrade-files.mjs'
import { accountFile, contractIssue } from './upgrade-contract.mjs'

export const LOCKFILE_REFRESH_TIMEOUT_MS = 20_000

const hash = value => createHash('sha256').update(value).digest('hex')
const fingerprint = value => hash(JSON.stringify(value))
const normalize = bytes => bytes.toString('utf8').replaceAll('\r\n', '\n')
const text = bytes => isUtf8(bytes) && !bytes.includes(0)

function git(dir, args) {
  return spawnSync('git', args, {
    cwd: dir, encoding: 'utf8', timeout: 10_000, maxBuffer: 16 * 1024 * 1024,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' },
  })
}

// Coordinates are one-based and inclusive. An empty side is the insertion
// point immediately before the next line, including one past end-of-file.
function range(start, length) {
  return length ? { start, end: start + length - 1 } : { before: start + 1 }
}

function edits(dir, a, b) {
  const diff = git(dir, ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--minimal',
    '--no-indent-heuristic', '--no-color', '--unified=0', '--', a, b])
  if (diff.status === 0) return []
  if (diff.status !== 1) throw new Error('Unable to compare files.')
  const hunks = [...diff.stdout.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)]
  if (!hunks.length) throw new Error('Unable to identify changes.')
  return hunks.map(([, oldStart, oldSize = 1, newStart, newSize = 1]) => ({
    from: range(Number(oldStart), Number(oldSize)), to: range(Number(newStart), Number(newSize)),
  }))
}

const touches = (a, b) => {
  if (a.before && b.before) return a.before === b.before
  if (a.before) return b.start < a.before && a.before <= b.end
  if (b.before) return a.start < b.before && b.before <= a.end
  return a.start <= b.end && b.start <= a.end
}

function includesManifest(expected, actual) {
  if (expected === actual) return true
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object') return false
  if (Array.isArray(expected) || Array.isArray(actual)) return JSON.stringify(expected) === JSON.stringify(actual)
  return Object.keys(expected).every(key => Object.hasOwn(actual, key) && includesManifest(expected[key], actual[key]))
}

function stripOwnerPackageVersion(pkg) {
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return pkg
  const copy = { ...pkg }
  delete copy.version
  return copy
}

export function compareMerge(base, current, expected, file, sameRelease = false) {
  if (!base) return { complete: false, reason: 'Same-name file without a generated ancestor.', ranges: [] }
  if (![base, current, expected].every(text)) return { complete: false, reason: 'Compare the binary files manually.', ranges: [] }
  const [old, owner, next] = [base, current, expected].map(normalize)
  if (owner === next) return { complete: true }
  const dir = mkdtempSync(join(tmpdir(), 'starter-diff-'))
  try {
    for (const [name, data] of Object.entries({ base: old, owner, upstream: next })) {
      writeFileSync(join(dir, name), data, { flag: 'wx', mode: 0o600 })
    }
    const upstream = edits(dir, 'base', 'upstream')
    const site = edits(dir, 'upstream', 'owner')
    const delta = upstream.filter(hunk => site.some(edit => touches(hunk.to, edit.from)))
    const ranges = delta.length ? delta : upstream
    const evidence = {
      ranges: ranges.length ? ranges : site.map(edit => ({ from: edit.from, to: edit.from })),
      current: site.map(edit => edit.to),
    }
    if (file === 'package.json') {
      // package.json `version` belongs to the site owner and never blocks or marks release changes missing.
      const before = stripOwnerPackageVersion(JSON.parse(old))
      const after = stripOwnerPackageVersion(JSON.parse(next))
      const actual = stripOwnerPackageVersion(JSON.parse(owner))
      const removed = (a, b, c) => a && b && c && [a, b, c].every(v => typeof v === 'object') &&
        Object.keys(a).some(key => Object.hasOwn(c, key) &&
          (!Object.hasOwn(b, key) || removed(a[key], b[key], c[key])))
      if (includesManifest(after, actual) && !removed(before, after, actual)) return { complete: true }
    }
    // Require a clean, byte-identical three-way result. Adjacent owner
    // insertions can conflict in Git even when the full target survives.
    // Only allow that fallback for exact insertions with no removed block
    // reintroduced and no edits inside a changed release block.
    const merge = git(dir, ['merge-file', '-p', '--diff3', 'owner', 'base', 'upstream'])
    const additions = site.every(edit => edit.from.before)
    const lines = old.split('\n')
    const restored = upstream.some(({ from }) => !from.before &&
      ('\n' + owner + '\n').includes('\n' + lines.slice(from.start - 1, from.end).join('\n') + '\n'))
    if (merge.status === 0 && merge.stdout === owner && !sameRelease && !delta.length) return { complete: true }
    if (additions && !delta.length && !restored) return { complete: true }
    if (upstream.length && merge.status === 0 && merge.stdout !== owner &&
        edits(dir, 'base', 'owner').every(edit => edit.from.before)) {
      return { complete: false, blocked: true, ...evidence, reason: 'Release changes are still unapplied. Merge the proposed file with your additions first.' }
    }
    return { complete: false, ...evidence, reason: 'Missing or rewritten release changes. Compare the indicated lines and the full diff.' }
  } catch {
    return { complete: false, ranges: [], reason: 'No reliable text comparison. Review both files manually.' }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function lineMultiset(sourceText) {
  const map = new Map()
  for (const raw of sourceText.split('\n')) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    map.set(trimmed, (map.get(trimmed) ?? 0) + 1)
  }
  return map
}

function isSubstantiveCodeLine(trimmed) {
  return trimmed.length >= 2 && !/^[\[\]{}(),;]+$/.test(trimmed)
}

/**
 * Inspects how many upstream release hunks (`base -> expected`) have actually been merged into
 * `current`, and lists the exact missing upstream line ranges + summaries.
 * Used to reject `--confirm-merged` when the file is byte-identical to pre-upgrade state or
 * contains ZERO applied upstream changes.
 */
export function analyzeMergeProgress(base, current, expected, file, initialOwnerSha = null) {
  const unchangedSinceStart = Boolean(initialOwnerSha && hash(current) === initialOwnerSha)
  if (!base || ![base, current, expected].every(text)) {
    return {
      unchangedSinceStart,
      totalUpstreamHunks: 0,
      appliedHunkCount: 0,
      missingHunks: [],
      hasUpstreamProgress: !unchangedSinceStart,
    }
  }
  const [old, owner, next] = [base, current, expected].map(normalize)
  if (owner === next) {
    return {
      unchangedSinceStart: false,
      totalUpstreamHunks: 0,
      appliedHunkCount: 0,
      missingHunks: [],
      hasUpstreamProgress: true,
    }
  }
  if (old === next) {
    // Same-release comparison has no upstream release delta to merge.
    return {
      unchangedSinceStart,
      totalUpstreamHunks: 0,
      appliedHunkCount: 0,
      missingHunks: [],
      hasUpstreamProgress: false,
    }
  }

  const dir = mkdtempSync(join(tmpdir(), 'starter-progress-'))
  try {
    writeFileSync(join(dir, 'base'), old, { flag: 'wx', mode: 0o600 })
    writeFileSync(join(dir, 'upstream'), next, { flag: 'wx', mode: 0o600 })
    const diff = git(dir, [
      'diff', '--no-index', '--no-ext-diff', '--no-textconv', '--minimal',
      '--no-indent-heuristic', '--no-color', '--unified=0', '--', 'base', 'upstream',
    ])
    if (diff.status !== 1) {
      return {
        unchangedSinceStart,
        totalUpstreamHunks: 0,
        appliedHunkCount: 0,
        missingHunks: [],
        hasUpstreamProgress: false,
      }
    }

    const hunks = []
    let active = null
    for (const line of diff.stdout.split('\n')) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
      if (m) {
        if (active) hunks.push(active)
        const oldStart = Number(m[1])
        const oldSize = m[2] === undefined ? 1 : Number(m[2])
        const newStart = Number(m[3])
        const newSize = m[4] === undefined ? 1 : Number(m[4])
        active = {
          oldStart,
          oldEnd: oldSize ? oldStart + oldSize - 1 : oldStart,
          start: newStart,
          end: newSize ? newStart + newSize - 1 : newStart,
          added: [],
          removed: [],
        }
        continue
      }
      if (!active) continue
      if (line.startsWith('+') && !line.startsWith('+++')) active.added.push(line.slice(1))
      else if (line.startsWith('-') && !line.startsWith('---')) active.removed.push(line.slice(1))
    }
    if (active) hunks.push(active)

    const baseCounts = lineMultiset(old)
    const ownerCounts = lineMultiset(owner)
    const upstreamCounts = lineMultiset(next)
    const ownerWrapped = '\n' + owner + '\n'

    let appliedHunkCount = 0
    const missingHunks = []

    for (const hunk of hunks) {
      const addedTrimmed = hunk.added.map(l => l.trim()).filter(Boolean)
      const removedTrimmed = hunk.removed.map(l => l.trim()).filter(Boolean)
      const substantiveAdded = addedTrimmed.filter(isSubstantiveCodeLine)
      const checkAdded = substantiveAdded.length ? substantiveAdded : addedTrimmed

      if (checkAdded.length > 0) {
        let matchedAny = false
        let missingCount = 0
        for (const line of checkAdded) {
          const inBase = baseCounts.get(line) ?? 0
          const inOwner = ownerCounts.get(line) ?? 0
          const inUpstream = upstreamCounts.get(line) ?? 0
          if (inOwner > inBase) {
            matchedAny = true
          }
          if (inOwner < inUpstream) {
            missingCount++
          }
        }
        if (matchedAny) appliedHunkCount++
        if (missingCount > 0) {
          const sample = (substantiveAdded[0] ?? addedTrimmed[0] ?? '').slice(0, 90)
          missingHunks.push({
            start: hunk.start,
            end: hunk.end,
            kind: matchedAny ? 'partial' : 'missing',
            summary: `L${hunk.start}${hunk.end > hunk.start ? '-' + hunk.end : ''}: + ${sample}`,
          })
        }
      } else if (removedTrimmed.length > 0) {
        // Pure deletion hunk
        const removedBlock = '\n' + hunk.removed.join('\n') + '\n'
        const stillPresent = ownerWrapped.includes(removedBlock)
        if (!stillPresent) {
          appliedHunkCount++
        } else {
          const sample = removedTrimmed[0].slice(0, 90)
          missingHunks.push({
            start: hunk.oldStart,
            end: hunk.oldEnd,
            kind: 'missing',
            summary: `L${hunk.oldStart}${hunk.oldEnd > hunk.oldStart ? '-' + hunk.oldEnd : ''}: - ${sample}`,
          })
        }
      }
    }

    const totalUpstreamHunks = hunks.length
    const hasUpstreamProgress =
      !unchangedSinceStart && totalUpstreamHunks > 0 && appliedHunkCount > 0

    return {
      unchangedSinceStart,
      totalUpstreamHunks,
      appliedHunkCount,
      missingHunks,
      hasUpstreamProgress,
    }
  } catch {
    return {
      unchangedSinceStart,
      totalUpstreamHunks: 0,
      appliedHunkCount: 0,
      missingHunks: [],
      hasUpstreamProgress: false,
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// Pure UI pages, copy dictionaries, stylesheets, and documentation are safe for conflict-free
// three-way auto-merge even when their filename mentions billing/payment/auth terms.
// Guarded security/auth boundaries (src/routes/admin/route.tsx, src/admin/ui/{api,context,dirty-guard}.tsx?)
// and security skill docs are explicitly excluded here so they stay sensitive.
function isPlainUiCopyOrDoc(file) {
  if (/^\.agents\/skills\//i.test(file)) return false
  if (/\.(?:css|md)$/i.test(file)) return true
  if (/^src\/(?:i18n|marketing\/locales)\//i.test(file)) return true
  if (/(?:-copy|owner-copy|review-reasons)\.tsx?$/i.test(file)) return true
  if (/^src\/routes\/admin\/(?!route\.tsx$).+\.tsx?$/i.test(file)) return true
  if (/^src\/admin\/ui\/(?!(?:api|context|dirty-guard)\.tsx?$).+\.tsx?$/i.test(file)) return true
  if (/^src\/routes\/(?:sign-in|sign-up|forgot-password|reset-password|verify-email|account(?:\.[^/]+)?)\.tsx$/i.test(file)) return true
  if (file === 'src/media/MediaStudio.tsx') return true
  return false
}

function warning(file) {
  if (isPlainUiCopyOrDoc(file)) return undefined
  if (/^(?:src\/(?:commerce|admin|kernel)\/|commerce\/|src\/server\.|src\/starter-combined\.ts$|src\/marketing\/waitlist-(?:api|store)\.ts$|cloudflare\.config\.)|(?:^|\/)waitlist-store\.ts$|(?:billing|auth|permission|credit|payment|refund|ledger|dispute|webhook|session|role)/i.test(file)) {
    return 'Check server access, private data isolation, credit ownership, payment deduplication and refund handling. Missing changes can expose data or misapply balances.'
  }
}

const protectedFile = file => /\.sql$/i.test(file) || [
  'commerce/preflight.mjs', 'commerce/settlement-preflight.mjs', 'scripts/resources.mjs',
  'scripts/cloudflare.mjs', 'scripts/cf-bin.mjs',
].includes(file)

const SENSITIVE_SERVER_OR_SECURITY_RE =
  /^(?:src\/(?:turnstile|rate-limit|request|mcp|starter-combined)\.ts$|src\/(?:sandbox|media)\/|sandbox\/|media\/|src\/routes\/admin\/route\.tsx$|src\/admin\/ui\/(?:api|context|dirty-guard)\.tsx?$|src\/marketing\/(?:admin-operations|waitlist-api|waitlist-store)\.ts$|scripts\/(?:asset-headers\.ts|bundle-budget\.mjs|secret-paths\.mjs|deploy(?:ment)?\.mjs|db-pull-local\.mjs|db-pull\/)|\.agents\/skills\/(?:a7s-site-admin|security-scan)\/|\.github\/workflows\/|vite\.config\.ts$)|(?:^|\/)waitlist-store\.ts$/i

export function isSensitiveFile(file) {
  if (isPlainUiCopyOrDoc(file)) return false
  return Boolean(warning(file)) || protectedFile(file) || SENSITIVE_SERVER_OR_SECURITY_RE.test(file)
}

export const AUTO_MERGE_WITH_NOTICE_FILES = new Set(['src/server.ts'])

/**
 * Checks whether a project's pnpm-lock.yaml root importer (`.`) already covers every
 * dependency and devDependency specifier required by the upstream package.json.
 */
export function lockfileCoversManifest(lockText, expectedPkgBytes) {
  if (!expectedPkgBytes || !/^lockfileVersion:/m.test(lockText)) return false
  let expectedPkg
  try {
    expectedPkg = JSON.parse(expectedPkgBytes.toString('utf8'))
  } catch {
    return false
  }
  const lines = lockText.replaceAll('\r\n', '\n').split('\n')
  const sections = { dependencies: new Map(), devDependencies: new Map() }
  let inImporters = false
  let inRoot = false
  let activeSection = null
  let currentDep = null

  const unquote = raw => {
    const t = raw.trim()
    if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
      return t.slice(1, -1)
    }
    return t
  }

  for (const line of lines) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    const indent = line.length - line.trimStart().length
    const trimmed = line.trim()
    if (indent === 0) {
      inImporters = trimmed === 'importers:'
      inRoot = false
      activeSection = null
      currentDep = null
      continue
    }
    if (!inImporters) continue
    if (indent === 2) {
      inRoot = trimmed === "'.':" || trimmed === '. :' || trimmed === '.:"' || trimmed === '.":' || trimmed === '.:'
      activeSection = null
      currentDep = null
      continue
    }
    if (!inRoot) continue
    if (indent === 4) {
      if (trimmed === 'dependencies:') activeSection = 'dependencies'
      else if (trimmed === 'devDependencies:') activeSection = 'devDependencies'
      else activeSection = null
      currentDep = null
      continue
    }
    if (!activeSection) continue
    if (indent === 6 && trimmed.endsWith(':')) {
      currentDep = unquote(trimmed.slice(0, -1))
      continue
    }
    if (indent === 8 && currentDep && trimmed.startsWith('specifier:')) {
      sections[activeSection].set(currentDep, unquote(trimmed.slice('specifier:'.length)))
    }
  }

  for (const field of ['dependencies', 'devDependencies']) {
    const req = expectedPkg[field] ?? {}
    const actual = sections[field]
    for (const [name, spec] of Object.entries(req)) {
      if (actual.get(name) !== spec) return false
    }
  }
  return true
}

/**
 * Checks safety boundaries before attempting isolated lockfile regeneration.
 * Any custom pnpm hook, patched dependencies, workspace file, or custom/authenticated
 * `.npmrc` falls back safely to manual `pnpm install`.
 */
export function checkLockfileAutoRefreshBlockers(target, mergedPkgBytes) {
  for (const hook of ['.pnpmfile.cjs', '.pnpmfile.mjs']) {
    if (existsSync(join(target, hook))) {
      return { blocker: 'pnpmfile', reason: `Project uses ${hook}; refresh pnpm-lock.yaml manually with pnpm install.` }
    }
  }
  if (existsSync(join(target, 'pnpm-workspace.yaml'))) {
    return { blocker: 'workspace', reason: 'Project uses pnpm-workspace.yaml; refresh pnpm-lock.yaml manually with pnpm install.' }
  }
  try {
    const pkg = JSON.parse(mergedPkgBytes.toString('utf8'))
    const patched = pkg?.pnpm?.patchedDependencies
    if (patched && typeof patched === 'object' && Object.keys(patched).length > 0) {
      return { blocker: 'patchedDependencies', reason: 'package.json declares pnpm.patchedDependencies; refresh pnpm-lock.yaml manually with pnpm install.' }
    }
  } catch {
    return { blocker: 'invalid_manifest', reason: 'Could not parse merged package.json; refresh pnpm-lock.yaml manually.' }
  }
  const npmrcPath = join(target, '.npmrc')
  if (existsSync(npmrcPath)) {
    try {
      const lines = readFileSync(npmrcPath, 'utf8').split(/\r?\n/)
      for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line || line.startsWith('#') || line.startsWith(';')) continue
        if (/^\/\/|[:_](?:authToken|auth|password|username)\s*=|@[^:\s]+:registry\s*=/i.test(line)) {
          return { blocker: 'private_npmrc', reason: 'Project .npmrc configures a scoped or authenticated registry; refresh pnpm-lock.yaml manually with pnpm install.' }
        }
        const regMatch = /^registry\s*=\s*(.+)$/i.exec(line)
        if (regMatch) {
          const val = regMatch[1].trim().replace(/^['"]|['"]$/g, '').replace(/\/+$/, '')
          if (val !== 'https://registry.npmjs.org') {
            return { blocker: 'private_npmrc', reason: 'Project .npmrc configures a custom registry; refresh pnpm-lock.yaml manually with pnpm install.' }
          }
        }
      }
    } catch {
      return { blocker: 'private_npmrc', reason: 'Could not inspect .npmrc safely; refresh pnpm-lock.yaml manually with pnpm install.' }
    }
  }
  return null
}

/**
 * Refreshes `pnpm-lock.yaml` in an isolated temporary directory using only the merged
 * `package.json` and the project's existing `pnpm-lock.yaml`, with scripts and pnpmfiles disabled.
 * Defaults to a strict 20-second timeout so offline/unreachable registries fail fast.
 */
export function tryAutoRefreshLockfile(target, mergedPkgBytes, currentLockBytes, expectedPkgBytes, options = {}) {
  const blocker = checkLockfileAutoRefreshBlockers(target, mergedPkgBytes)
  if (blocker) return { ok: false, ...blocker }

  if (options.offline || process.env.A7S_UPGRADE_LOCKFILE_OFFLINE === '1') {
    return { ok: false, blocker: 'offline', reason: 'Offline environment; run pnpm install in the project directory to refresh pnpm-lock.yaml.' }
  }

  const timeoutMs = options.timeoutMs ?? LOCKFILE_REFRESH_TIMEOUT_MS
  const scratch = mkdtempSync(join(tmpdir(), 'starter-lock-'))
  try {
    writeFileSync(join(scratch, 'package.json'), mergedPkgBytes, { flag: 'wx', mode: 0o600 })
    if (currentLockBytes) {
      writeFileSync(join(scratch, 'pnpm-lock.yaml'), currentLockBytes, { flag: 'wx', mode: 0o600 })
    }
    const args = ['install', '--lockfile-only', '--ignore-scripts', '--ignore-pnpmfile']
    const windows = process.platform === 'win32'
    const run = options.spawn
      ? options.spawn(scratch, args, timeoutMs)
      : spawnSync(
          windows ? 'cmd.exe' : 'pnpm',
          windows ? ['/d', '/c', 'pnpm', ...args] : args,
          {
            cwd: scratch,
            encoding: 'utf8',
            timeout: timeoutMs,
            maxBuffer: 16 * 1024 * 1024,
            env: { ...process.env, CI: 'true', npm_config_manage_package_manager_versions: 'false' },
          },
        )
    if (run.error?.code === 'ETIMEDOUT' || run.signal === 'SIGTERM' || run.signal === 'SIGKILL') {
      const secs = Math.round(timeoutMs / 1000)
      return {
        ok: false,
        blocker: 'timeout',
        reason: `Updating pnpm-lock.yaml timed out after ${secs}s; run pnpm install manually to refresh pnpm-lock.yaml.`,
      }
    }
    if (run.status !== 0) {
      return { ok: false, blocker: 'command_failed', reason: 'Isolated pnpm --lockfile-only failed; run pnpm install manually to refresh pnpm-lock.yaml.' }
    }
    const lockPath = join(scratch, 'pnpm-lock.yaml')
    if (!existsSync(lockPath)) {
      return { ok: false, blocker: 'missing_output', reason: 'Isolated lockfile refresh did not produce pnpm-lock.yaml; run pnpm install manually.' }
    }
    const nextLockBytes = readFileSync(lockPath)
    const nextLockText = normalize(nextLockBytes)
    if (!lockfileCoversManifest(nextLockText, mergedPkgBytes) || !lockfileCoversManifest(nextLockText, expectedPkgBytes)) {
      return { ok: false, blocker: 'verification_failed', reason: 'Refreshed lockfile did not cover all required specifiers; run pnpm install manually.' }
    }
    return { ok: true, lockBytes: nextLockBytes }
  } catch {
    return { ok: false, blocker: 'command_failed', reason: 'Isolated lockfile refresh failed; run pnpm install manually to refresh pnpm-lock.yaml.' }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const jsonEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Cleanly three-way merges JSON objects (e.g. package.json): applies upstream updates
 * while preserving every owner addition/customization on untouched keys. Returns
 * `{ ok: false }` whenever both sides modified the same key differently.
 */
function mergeJsonObject(base, owner, upstream) {
  if (!isPlainObject(base) || !isPlainObject(owner) || !isPlainObject(upstream)) {
    if (jsonEqual(owner, upstream)) return { ok: true, value: owner }
    if (jsonEqual(owner, base)) return { ok: true, value: upstream }
    if (jsonEqual(upstream, base)) return { ok: true, value: owner }
    return { ok: false }
  }
  const merged = {}
  const keys = new Set([...Object.keys(upstream), ...Object.keys(owner), ...Object.keys(base)])
  for (const key of keys) {
    const inBase = Object.hasOwn(base, key)
    const inOwner = Object.hasOwn(owner, key)
    const inUpstream = Object.hasOwn(upstream, key)
    const bVal = base[key]
    const oVal = owner[key]
    const uVal = upstream[key]

    if (inUpstream && !inBase) {
      if (!inOwner || jsonEqual(oVal, uVal)) {
        merged[key] = uVal
        continue
      }
      if (isPlainObject(oVal) && isPlainObject(uVal)) {
        const sub = mergeJsonObject({}, oVal, uVal)
        if (!sub.ok) return { ok: false }
        merged[key] = sub.value
        continue
      }
      return { ok: false }
    }
    if (!inUpstream && inBase) {
      // Upstream deleted this key. Only delete if owner left it unchanged.
      if (!inOwner || jsonEqual(oVal, bVal)) continue
      return { ok: false }
    }
    if (!inUpstream && !inBase && inOwner) {
      // Pure owner addition (e.g. nanoid dependency): preserve verbatim.
      merged[key] = oVal
      continue
    }
    // Present in both base and upstream.
    if (!inOwner) {
      if (jsonEqual(bVal, uVal)) continue
      return { ok: false }
    }
    if (jsonEqual(bVal, uVal)) {
      merged[key] = oVal
      continue
    }
    if (jsonEqual(bVal, oVal)) {
      merged[key] = uVal
      continue
    }
    if (jsonEqual(oVal, uVal)) {
      merged[key] = oVal
      continue
    }
    if (isPlainObject(bVal) && isPlainObject(oVal) && isPlainObject(uVal)) {
      const sub = mergeJsonObject(bVal, oVal, uVal)
      if (!sub.ok) return { ok: false }
      merged[key] = sub.value
      continue
    }
    return { ok: false }
  }
  return { ok: true, value: merged }
}

/**
 * Attempts a provably conflict-free three-way auto-merge for non-sensitive text files
 * (and `src/server.ts`, which emits an explicit post-merge review notice).
 * Never runs for billing/auth/permission/SQL/preflight/security files, when there are
 * no upstream changes (`sameRelease`), or when any conflict exists.
 */
export function tryCleanAutoMerge(base, current, expected, file, outputs, sameRelease = false) {
  const allowWithNotice = AUTO_MERGE_WITH_NOTICE_FILES.has(file)
  if (!base || sameRelease || (isSensitiveFile(file) && !allowWithNotice) || file === accountFile || file === 'src/routeTree.gen.ts' || file === 'pnpm-lock.yaml') {
    return null
  }
  if (![base, current, expected].every(text)) return null
  const [old, owner, next] = [base, current, expected].map(normalize)
  if (old === next || owner === next) return null

  if (file === 'package.json') {
    try {
      const baseObj = JSON.parse(old)
      const ownerObj = JSON.parse(owner)
      const nextObj = JSON.parse(next)
      const merged = mergeJsonObject(
        stripOwnerPackageVersion(baseObj),
        stripOwnerPackageVersion(ownerObj),
        stripOwnerPackageVersion(nextObj),
      )
      if (!merged.ok) return null
      // Preserve owner's custom `version` whenever owner diverged from base; otherwise follow upstream.
      const ownerCustomizedVersion =
        Object.hasOwn(ownerObj, 'version') && ownerObj.version !== baseObj.version
      const chosenVersion = ownerCustomizedVersion
        ? ownerObj.version
        : (nextObj.version ?? ownerObj.version)
      const ordered = {}
      const preferredOrder = new Set([...Object.keys(nextObj), ...Object.keys(merged.value)])
      for (const k of preferredOrder) {
        if (k === 'version') {
          if (chosenVersion !== undefined) ordered.version = chosenVersion
        } else if (Object.hasOwn(merged.value, k)) {
          ordered[k] = merged.value[k]
        }
      }
      const serialized = JSON.stringify(ordered, null, 2) + '\n'
      if (serialized === owner) return null
      if (contractIssue(file, serialized, next, outputs)) return null
      const candidate = Buffer.from(serialized, 'utf8')
      if (!compareMerge(base, candidate, expected, file, false).complete) return null
      return { merged: candidate, strategy: 'package-json-3way', reviewNotice: false }
    } catch {
      return null
    }
  }

  const dir = mkdtempSync(join(tmpdir(), 'starter-automerge-'))
  try {
    for (const [name, data] of Object.entries({ base: old, owner, upstream: next })) {
      writeFileSync(join(dir, name), data, { flag: 'wx', mode: 0o600 })
    }
    const merge = git(dir, ['merge-file', '-p', '--diff3', 'owner', 'base', 'upstream'])
    if (merge.status !== 0 || typeof merge.stdout !== 'string' || !merge.stdout) return null
    const serialized = merge.stdout
    if (serialized === owner) return null
    if (contractIssue(file, serialized, next, outputs)) return null
    const candidate = Buffer.from(serialized, 'utf8')
    if (!compareMerge(base, candidate, expected, file, false).complete) return null
    return { merged: candidate, strategy: 'git-merge-file', reviewNotice: allowWithNotice }
  } catch {
    return null
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function ancestor(state, root, file) {
  if (state.composed.has(file)) return state.composed.get(file)
  const oid = state.historical.get(file)
  return oid && execFileSync('git', ['-C', root, '--no-replace-objects', 'cat-file', 'blob', oid], {
    maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
  })
}

async function scopeFor(state) {
  const { target, report, starterMeta } = state
  const dir = await lstat(target, { bigint: true })
  const scope = fingerprint([target, String(dir.dev), String(dir.ino), starterMeta.generator, starterMeta.name,
    report.installedModules, report.starterMetaPatch.starterJson.source, report.toVersion])
  const realHome = await realpath(homedir())
  const records = join(realHome, '.a7s-builder', 'upgrades', 'reviews-' + scope)
  const rel = relative(target, records)
  if (!rel || (!rel.startsWith('..' + sep) && rel !== '..')) throw new Error('Review records must be outside the project.')
  await checkPath(realHome, '.a7s-builder/upgrades/reviews-' + scope)
  return { scope, records }
}

async function ensureScopeMarker(records, target, scope) {
  await mkdir(records, { recursive: true, mode: 0o700 })
  const markerPath = join(records, 'scope.json')
  const existing = await lstat(markerPath).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)))
  if (existing?.isFile()) return
  const temp = markerPath + '.' + randomUUID()
  await writeFile(temp, JSON.stringify({ target, scope }, null, 2) + '\n', { flag: 'wx', flush: true, mode: 0o600 })
  await rename(temp, markerPath)
}

async function saveBaselineSnapshot(records, target, scope, file, baseCommit, baseBytes, expectedSha, initialOwnerSha) {
  if (!baseBytes) return
  await ensureScopeMarker(records, target, scope)
  const dir = join(records, 'baselines')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const filePath = join(dir, hash(file) + '.json')
  // Keep the earliest pre-upgrade baseline and initialOwnerSha so post-upgrade checks compare
  // against the true original pre-upgrade state instead of looping or accepting zero-merge.
  const existing = await lstat(filePath).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)))
  if (existing?.isFile()) return
  const temp = filePath + '.' + randomUUID()
  const payload = JSON.stringify({
    file,
    baseCommit,
    expectedSha,
    initialOwnerSha: initialOwnerSha ?? null,
    baseB64: baseBytes.toString('base64'),
  }) + '\n'
  await writeFile(temp, payload, { flag: 'wx', flush: true, mode: 0o600 })
  await rename(temp, filePath)
}

async function loadBaselineSnapshot(records, file, expectedSha) {
  const filePath = join(records, 'baselines', hash(file) + '.json')
  try {
    if (!(await lstat(filePath)).isFile()) return null
    const data = JSON.parse(await readFile(filePath, 'utf8'))
    if (data.file !== file || data.expectedSha !== expectedSha || typeof data.baseB64 !== 'string') return null
    return {
      baseCommit: data.baseCommit,
      initialOwnerSha: typeof data.initialOwnerSha === 'string' ? data.initialOwnerSha : null,
      base: Buffer.from(data.baseB64, 'base64'),
    }
  } catch {
    return null
  }
}

async function savedReview(records, key, base, advanced) {
  const path = join(records, key + '.json')
  try {
    if (!(await lstat(path)).isFile()) return null
    const data = JSON.parse(await readFile(path))
    if (data.key === key && (data.base === base || advanced) && ['confirmed', 'complete', 'merged'].includes(data.status)) {
      const resolution =
        data.resolution ??
        (data.status === 'merged' ? 'merged' : data.status === 'confirmed' ? 'skipped' : 'complete')
      return { status: data.status, resolution, base: data.base }
    }
    return null
  } catch { return null }
}

export async function inspectMerges(state, root) {
  const { target, report, outputs, baseCommit } = state
  const files = report.needsAgentMerge
  const advanced = baseCommit === report.starterMetaPatch.starterJson.source
  const { scope, records } = await scopeFor(state)
  const entries = []
  const autoMergedChanges = []
  const autoMergedNotices = []
  const missingReleaseChanges = []
  const ownerConfirmedMerged = []
  const baselinesToPersist = []

  for (const file of files) {
    await checkPath(target, file)
    const path = join(target, file)
    const stat = await lstat(path).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    const expected = outputs.get(file)
    if (!stat?.isFile() || stat.nlink !== 1 || !expected || protectedFile(file)) {
      entries.push({ file, status: 'blocked', sensitive: isSensitiveFile(file), reason: 'Restore or regenerate the exact required file. Preserve all historical SQL.' })
      continue
    }
    const current = await readFile(path)
    const currentSha = hash(current)
    const expectedSha = hash(expected)
    const key = fingerprint([scope, file, currentSha, expectedSha])
    let base = ancestor(state, root, file)
    let sameRelease = advanced
    const savedBase = await loadBaselineSnapshot(records, file, expectedSha)
    if (advanced && savedBase?.base) {
      base = savedBase.base
      sameRelease = false
    }
    const initialOwnerSha = savedBase?.initialOwnerSha ?? null
    const sensitive = isSensitiveFile(file)
    const issue = text(current) && text(expected)
      ? contractIssue(file, normalize(current), normalize(expected), outputs)
      : file === accountFile || text(expected) ? 'Invalid source bytes.' : null
    if (issue) {
      const autoMerged = tryCleanAutoMerge(base, current, expected, file, outputs, sameRelease)
      if (autoMerged) {
        autoMergedChanges.push({ file, before: current, after: autoMerged.merged })
        if (autoMerged.reviewNotice) autoMergedNotices.push(file)
        entries.push({
          file,
          key,
          status: 'auto_merge',
          sensitive,
          strategy: autoMerged.strategy,
          reviewNotice: autoMerged.reviewNotice,
          reason: autoMerged.reviewNotice
            ? 'Clean three-way merge available for src/server.ts; owner edits preserved (review recommended).'
            : 'Clean non-sensitive three-way merge available; owner edits preserved.',
        })
        continue
      }
      entries.push({ file, status: 'blocked', sensitive, reason: issue })
      continue
    }
    const saved = await savedReview(records, key, baseCommit, advanced)
    if (saved) {
      if (saved.resolution === 'merged') {
        // Never blindly reuse a stale `merged` record if the file actually has ZERO upstream merge progress.
        const progress = analyzeMergeProgress(base, current, expected, file, initialOwnerSha)
        if (progress.hasUpstreamProgress) {
          ownerConfirmedMerged.push(file)
          entries.push({
            file,
            key,
            status: 'merged',
            resolution: 'merged',
            sensitive,
            mergeProgress: progress,
            remainingDiffCount: progress.missingHunks.length,
          })
          continue
        }
      } else if (saved.status === 'confirmed' && file !== accountFile) {
        const recheck = compareMerge(base, current, expected, file, sameRelease)
        if (recheck.complete) {
          entries.push({ file, key, status: 'complete', sensitive })
          continue
        }
        const progress = analyzeMergeProgress(base, current, expected, file, initialOwnerSha)
        missingReleaseChanges.push(file)
        entries.push({
          file,
          key,
          status: 'confirmed',
          resolution: 'skipped',
          sensitive,
          warning: warning(file),
          missingReleaseChanges: true,
          mergeProgress: progress,
        })
        continue
      } else if (saved.status === 'complete') {
        entries.push({ file, key, status: saved.status, sensitive })
        continue
      }
    }
    if (file === 'pnpm-lock.yaml') {
      if (text(current) && lockfileCoversManifest(normalize(current), outputs.get('package.json'))) {
        entries.push({ file, key, status: 'complete', sensitive: false })
        continue
      }
      entries.push({
        file,
        key,
        status: 'blocked',
        sensitive: false,
        reason: 'Lockfile does not yet match the updated package.json. Run pnpm install in the project directory to refresh pnpm-lock.yaml, then rerun --plan.',
      })
      continue
    }
    const comparison = file === accountFile ? { complete: true }
      : file === 'src/routeTree.gen.ts' ? { complete: false, reason: 'Generated route bytes differ. Regenerate or review the owner edits.', ranges: [] }
        : compareMerge(base, current, expected, file, sameRelease)
    if (comparison.complete) {
      entries.push({ file, key, status: 'complete', sensitive })
      continue
    }
    const autoMerged = tryCleanAutoMerge(base, current, expected, file, outputs, sameRelease)
    if (autoMerged) {
      autoMergedChanges.push({ file, before: current, after: autoMerged.merged })
      if (autoMerged.reviewNotice) autoMergedNotices.push(file)
      entries.push({
        file,
        key,
        status: 'auto_merge',
        sensitive,
        strategy: autoMerged.strategy,
        reviewNotice: autoMerged.reviewNotice,
        reason: autoMerged.reviewNotice
          ? 'Clean three-way merge available for src/server.ts; owner edits preserved (review recommended).'
          : 'Clean non-sensitive three-way merge available; owner edits preserved.',
      })
      continue
    }
    if (!advanced && base) {
      baselinesToPersist.push({ file, baseCommit, base, expectedSha, initialOwnerSha: currentSha })
    }
    const effectiveInitialSha = initialOwnerSha ?? (!advanced ? currentSha : null)
    const mergeProgress = analyzeMergeProgress(base, current, expected, file, effectiveInitialSha)
    entries.push({
      file,
      key,
      status: comparison.blocked ? 'blocked' : 'review',
      sensitive,
      warning: warning(file),
      mergeProgress,
      ...comparison,
    })
  }

  // Persist true pre-upgrade baselines + initialOwnerSha outside the project so post-upgrade verification
  // and follow-up manual merges compare against the original release ancestor instead of looping.
  for (const snap of baselinesToPersist) {
    await saveBaselineSnapshot(records, target, scope, snap.file, snap.baseCommit, snap.base, snap.expectedSha, snap.initialOwnerSha)
  }

  // A custom billing facade can be reviewed only when the matching ledger
  // files themselves have passed their independent byte and pairing gates.
  const facade = 'src/commerce/billing.ts'
  if (entries.some(entry => entry.file === facade && entry.status !== 'blocked') &&
      !entries.some(entry => entry.file.endsWith('.sql')) &&
      ['0007_integrity_and_verification.sql', '0008_consistency_and_hardening.sql'].every(name =>
        !report.autoUpgrade.includes('commerce/migrations/' + name))) {
    report.conflicts = report.conflicts.filter(item => item.path !== facade ||
      !item.missing?.some(reason => reason.startsWith('exact SHA-256 match for current official ')))
  }
  report.mergeChecks = entries.map(({ key, ...detail }) => detail)
  report.autoMerged = autoMergedChanges.map(item => item.file).sort()
  report.autoMergedNotices = autoMergedNotices.sort()
  report.missingReleaseChanges = missingReleaseChanges.sort()
  report.ownerConfirmedMerged = ownerConfirmedMerged.sort()
  report.partialConfirmedMerged = entries
    .filter(entry => entry.status === 'merged' && (entry.mergeProgress?.missingHunks?.length ?? 0) > 0)
    .map(entry => ({
      file: entry.file,
      remainingCount: entry.mergeProgress.missingHunks.length,
      missingHunks: entry.mergeProgress.missingHunks,
    }))
    .sort((a, b) => a.file.localeCompare(b.file))
  report.blockedMerges = entries.filter(entry => entry.status === 'blocked')
  report.needsAgentMerge = entries.filter(entry => ['blocked', 'review'].includes(entry.status)).map(entry => entry.file)

  state.autoMergedChanges = autoMergedChanges
  state.review = {
    scope,
    records,
    entries,
    baseCommit,
    missingReleaseChanges: report.missingReleaseChanges,
    ownerConfirmedMerged: report.ownerConfirmedMerged,
    partialConfirmedMerged: report.partialConfirmedMerged,
  }
  buildConfirmationState(state)
}

export function buildConfirmationState(state) {
  const { report, review } = state
  if (!review) return
  const entries = review.entries
  const pending = entries.filter(entry => entry.status === 'review')
  const skippedEntries = entries.filter(entry => entry.status === 'confirmed' && entry.missingReleaseChanges)
  report.confirmation = undefined
  report.mergedConfirmation = undefined

  // Always determine sensitive files using `isSensitiveFile()` (never the narrower `warning()` regex).
  if (pending.length && !report.blockedMerges.length && !report.conflicts.length) {
    const allHaveProgress = pending.every(entry => entry.mergeProgress?.hasUpstreamProgress === true)
    report.confirmation = {
      digest: fingerprint([review.scope, review.baseCommit, pending.map(entry => entry.key)]),
      sensitive: pending.filter(entry => isSensitiveFile(entry.file)).map(entry => entry.file),
      files: pending.map(entry => entry.file),
      kind: 'pending',
      canConfirmMerged: allHaveProgress,
      warning: 'Confirming without merging means these files will miss new release changes: ' + pending.map(entry => entry.file).join(', '),
    }
  } else if (skippedEntries.length && !report.blockedMerges.length && !report.conflicts.length && !pending.length) {
    const allHaveProgress = skippedEntries.every(entry => entry.mergeProgress?.hasUpstreamProgress === true)
    report.mergedConfirmation = {
      digest: fingerprint([review.scope, review.baseCommit, skippedEntries.map(entry => entry.key)]),
      sensitive: skippedEntries.filter(entry => isSensitiveFile(entry.file)).map(entry => entry.file),
      files: skippedEntries.map(entry => entry.file),
      kind: 'skipped',
      canConfirmMerged: allHaveProgress,
    }
  }
}

/**
 * Persists review records outside the project.
 * `mode`:
 *   - `'complete'`: automatic completion records for clean merges
 *   - `'skipped'` (or legacy `true`): `--confirm-merge` explicit skip (still reported as missing release changes in `--verify`)
 *   - `'merged'`: `--confirm-merged` explicit owner-confirmed merge keeping local edits at overlap (`--verify` passes after typecheck)
 */
export async function saveReviews(state, mode = 'complete') {
  const normalizedMode = mode === true ? 'skipped' : mode === false ? 'complete' : mode
  const { scope, records, entries, baseCommit } = state.review
  let selected
  if (normalizedMode === 'complete') {
    selected = entries.filter(entry => entry.status === 'complete')
  } else if (normalizedMode === 'skipped') {
    selected = entries.filter(entry => entry.status === 'review')
  } else if (normalizedMode === 'merged') {
    const pending = entries.filter(entry => entry.status === 'review')
    selected = pending.length
      ? pending
      : entries.filter(entry => entry.status === 'confirmed' && entry.missingReleaseChanges)
  } else {
    selected = []
  }
  if (!selected.length) return
  await ensureScopeMarker(records, state.target, scope)
  for (const { file, key, mergeProgress } of selected) {
    const path = join(records, key + '.json')
    const temp = path + '.' + randomUUID()
    const status = normalizedMode === 'merged' ? 'merged' : normalizedMode === 'skipped' ? 'confirmed' : 'complete'
    const remainingHunkCount = normalizedMode === 'merged' ? (mergeProgress?.missingHunks?.length ?? 0) : 0
    const data =
      JSON.stringify({
        key,
        file,
        base: baseCommit,
        status,
        resolution: normalizedMode,
        ...(remainingHunkCount > 0 ? { remainingHunkCount } : {}),
      }) + '\n'
    await writeFile(temp, data, { flag: 'wx', flush: true, mode: 0o600 })
    await rename(temp, path)
  }
}

export async function saveAutoMergeState(state, { autoMergedFiles, backupDir, restoreCommand, fromVersion, lockfileChanged }) {
  const { scope, records } = await scopeFor(state)
  await ensureScopeMarker(records, state.target, scope)
  const path = join(records, 'auto-merged.json')
  let prev = { autoMergedFiles: [] }
  try {
    if ((await lstat(path)).isFile()) {
      prev = JSON.parse(await readFile(path, 'utf8'))
    }
  } catch {
    // Ignore missing previous record.
  }
  const mergedSet = new Set([...(prev.autoMergedFiles ?? []), ...(autoMergedFiles ?? [])])
  const payload = {
    autoMergedFiles: [...mergedSet].sort(),
    backupDir: backupDir ?? prev.backupDir ?? null,
    restoreCommand: restoreCommand ?? prev.restoreCommand ?? null,
    fromVersion: prev.fromVersion ?? fromVersion ?? null,
    lockfileChanged: Boolean(prev.lockfileChanged || lockfileChanged),
    updatedAt: new Date().toISOString(),
  }
  const temp = path + '.' + randomUUID()
  await writeFile(temp, JSON.stringify(payload, null, 2) + '\n', { flag: 'wx', flush: true, mode: 0o600 })
  await rename(temp, path)
}

export async function loadAutoMergeState(state) {
  try {
    const { records } = await scopeFor(state)
    const path = join(records, 'auto-merged.json')
    if (!(await lstat(path)).isFile()) return null
    const data = JSON.parse(await readFile(path, 'utf8'))
    if (!Array.isArray(data.autoMergedFiles)) return null
    return data
  } catch {
    return null
  }
}

/**
 * Persists upgrade session continuity state (latest full backup directory, original fromVersion,
 * and pre-merge snapshots of manual merge files) so `--migrate` / final `--apply-safe` can build
 * ONE unified backup that reverts safe files + auto-merged files + manual merges + metadata in one shot.
 */
export async function saveUpgradeSessionState(state, patch) {
  const { scope, records } = await scopeFor(state)
  await ensureScopeMarker(records, state.target, scope)
  const path = join(records, 'upgrade-state.json')
  let prev = { manualFiles: [] }
  try {
    if ((await lstat(path)).isFile()) {
      prev = JSON.parse(await readFile(path, 'utf8'))
    }
  } catch {
    // Ignore missing previous state.
  }
  const manualSet = new Set([...(prev.manualFiles ?? []), ...(patch.manualFiles ?? [])])
  const manualExpectedHashes = {
    ...(prev.manualExpectedHashes ?? {}),
    ...(patch.manualExpectedHashes ?? {}),
  }
  const dependenciesInstallPending =
    patch.dependenciesInstallPending !== undefined
      ? Boolean(patch.dependenciesInstallPending)
      : Boolean(prev.dependenciesInstallPending)
  const dependenciesLockChanged =
    dependenciesInstallPending
      ? Boolean(
          patch.dependenciesLockChanged !== undefined
            ? patch.dependenciesLockChanged
            : prev.dependenciesLockChanged,
        )
      : false
  const staleModulesSnapshot =
    dependenciesInstallPending
      ? (patch.staleModulesSnapshot !== undefined ? patch.staleModulesSnapshot : prev.staleModulesSnapshot ?? null)
      : null
  const payload = {
    latestBackupDir: patch.latestBackupDir ?? prev.latestBackupDir ?? null,
    fromVersion: prev.fromVersion ?? patch.fromVersion ?? null,
    lockfileChanged: Boolean(prev.lockfileChanged || patch.lockfileChanged),
    dependenciesInstallPending,
    dependenciesLockChanged,
    dependenciesUpdatedAt: patch.dependenciesUpdatedAt ?? prev.dependenciesUpdatedAt ?? null,
    dependenciesInstalledAt: patch.dependenciesInstalledAt ?? prev.dependenciesInstalledAt ?? null,
    staleModulesSnapshot,
    lastGeneratedRouteTreeSha: patch.lastGeneratedRouteTreeSha ?? prev.lastGeneratedRouteTreeSha ?? null,
    databaseMigrated: Boolean(prev.databaseMigrated || patch.databaseMigrated),
    hadCodeChanges: Boolean(prev.hadCodeChanges || patch.hadCodeChanges),
    manualFiles: [...manualSet].sort(),
    manualExpectedHashes,
    updatedAt: new Date().toISOString(),
  }
  const temp = path + '.' + randomUUID()
  await writeFile(temp, JSON.stringify(payload, null, 2) + '\n', { flag: 'wx', flush: true, mode: 0o600 })
  await rename(temp, path)
}

export async function loadUpgradeSessionState(state) {
  try {
    const { records } = await scopeFor(state)
    const path = join(records, 'upgrade-state.json')
    if (!(await lstat(path)).isFile()) return null
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
}
