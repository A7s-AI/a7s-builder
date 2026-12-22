import type { MediaInput, MediaView } from './contracts'

export type RetryDraft = MediaInput & { scope: string; taskKey: string; savedAt: number }
const storageKey = 'starter.mediaDrafts'
const lifetime = 24 * 60 * 60_000

export function clearDrafts() {
  try { sessionStorage.removeItem(storageKey) } catch { /* Storage is optional. */ }
}

// A window opened by another tab can inherit a snapshot of its sessionStorage.
if (typeof window !== 'undefined' && window.opener &&
    (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type !== 'reload') {
  clearDrafts()
}

function write(entries: RetryDraft[]) {
  try {
    if (entries.length) sessionStorage.setItem(storageKey, JSON.stringify(entries.slice(0, 30)))
    else clearDrafts()
  } catch { clearDrafts() }
}

function read(scope: string): RetryDraft[] {
  try {
    const entries: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]')
    const now = Date.now()
    return Array.isArray(entries) ? entries.filter(entry => entry?.scope === scope &&
      typeof entry.taskKey === 'string' && typeof entry.intro === 'string' && entry.intro.length <= 500 &&
      typeof entry.music === 'boolean' && entry.savedAt <= now && now - entry.savedAt < lifetime) : []
  } catch { return [] }
}

export function rememberDraft(scope: string, taskKey: string, input: MediaInput) {
  write([{ scope, taskKey, ...input, savedAt: Date.now() }, ...read(scope).filter(entry => entry.taskKey !== taskKey)])
}

export function currentDrafts(scope: string, tasks: MediaView[]) {
  const entries = read(scope).filter(entry => !tasks.some(task => task.taskKey === entry.taskKey &&
    (task.kind !== entry.kind || task.status === 'succeeded' || task.status === 'canceled')))
  write(entries)
  return entries
}
