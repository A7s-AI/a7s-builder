/**
 * Local-only timing notes for the wish card (`pnpm wish:card`).
 *
 * `.wish-timing.json` (gitignored) keeps three moments: when work on this project started,
 * when `first-draft:check` first passed, and when the preview first opened. Each is written
 * once by the tools themselves and never changed afterwards. Nothing leaves this computer.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export const TIMING_FILE = '.wish-timing.json'
export const FRESH_SOURCE_LIMIT_MS = 15 * 60_000
export const MAX_WISH_MS = 3 * 60 * 60_000

function readJson(path) {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

function writeJson(path, value) {
  const temporary = `${path}.${process.pid}.tmp`
  writeFileSync(temporary, JSON.stringify(value) + '\n')
  renameSync(temporary, path)
}

/** Work starts when the A7s Builder download did, unless that was more than 15 minutes before or no times are given. */
export function resolveWishStart({ sourceTimes, generatedAt }) {
  const fresh = sourceTimes.filter(time => Number.isFinite(time) && time > 0 && time <= generatedAt && generatedAt - time <= FRESH_SOURCE_LIMIT_MS)
  return Math.round(Math.min(generatedAt, ...fresh))
}

/**
 * When this copy of A7s Builder arrived. Works for `git clone` and for the unpacked archive, which has no `.git`
 * and gives its files the date of the release: their change time (ctime) is still the moment they were unpacked.
 */
export function readSourceTimes(builderRoot) {
  const read = (path, key) => {
    try {
      return statSync(path)[key]
    } catch {
      return Number.NaN
    }
  }
  return [
    read(join(dirname(builderRoot), 'a7s-builder.tgz'), 'birthtimeMs'),
    read(builderRoot, 'birthtimeMs'),
    read(join(builderRoot, 'LICENSE'), 'ctimeMs'),
  ]
}

/**
 * Empty note in the system temp folder: this copy of A7s Builder has already made a project. It stays out of the
 * copy itself so `git status` remains clean. The folder's creation time tells a new download at the same path apart.
 */
function usedMarker(builderRoot, markerDir) {
  try {
    const folder = realpathSync(builderRoot)
    const id = createHash('sha256').update(`${folder}\n${statSync(folder).birthtimeMs}`).digest('hex').slice(0, 32)
    return join(markerDir, `a7s-builder-used-${id}`)
  } catch {
    return null
  }
}

/** Called by the generator for brand-new projects only. Only the first one counts from the download. */
export function recordWishStart({ target, builderRoot, generatedAt, markerDir = tmpdir() }) {
  try {
    const marker = usedMarker(builderRoot, markerDir)
    const sourceTimes = marker && existsSync(marker) ? [] : readSourceTimes(builderRoot)
    const startedAt = resolveWishStart({ sourceTimes, generatedAt })
    writeFileSync(join(target, TIMING_FILE), JSON.stringify({ startedAt }) + '\n', { flag: 'wx' })
    if (marker && sourceTimes.length) writeFileSync(marker, '', { flag: 'wx' })
  } catch {
    // Timing is optional: without it the card simply shows no duration.
  }
}

/** Writes one moment the first time only. Projects without a recorded start are left alone. */
export function recordWishMoment(target, key, now = Date.now()) {
  const path = join(target, TIMING_FILE)
  const timing = readJson(path)
  if (!Number.isFinite(timing?.startedAt) || timing[key] !== undefined) return false
  try {
    writeJson(path, { ...timing, [key]: now })
    return true
  } catch {
    return false
  }
}

/** Milliseconds from start until both checks were met once, or null when unknown or implausible. */
export function wishDuration(timing) {
  const { startedAt, draftPassedAt, previewReadyAt } = timing ?? {}
  if (![startedAt, draftPassedAt, previewReadyAt].every(Number.isFinite)) return null
  const duration = Math.max(draftPassedAt, previewReadyAt) - startedAt
  return Math.min(draftPassedAt, previewReadyAt) >= startedAt && duration >= 1000 && duration <= MAX_WISH_MS
    ? duration
    : null
}

export function readWishDuration(target) {
  return wishDuration(readJson(join(target, TIMING_FILE)))
}
