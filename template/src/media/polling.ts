export interface PollableTask {
  readonly status: string
  readonly createdAt?: number
}

export const TERMINAL_MEDIA_STATUSES: ReadonlySet<string> = new Set(['succeeded', 'failed', 'canceled'])
export const POLL_FAST_MS = 3_000
export const POLL_STEADY_MS = 8_000
export const POLL_BACKGROUND_MS = 15_000
export const POLL_IDLE_FOREGROUND_MS = 60_000
export const POLL_FAST_WINDOW_MS = 60_000
export const POLL_RECOVERY_MS = 4_000

export function isTaskActive(task: Pick<PollableTask, 'status'>): boolean {
  return !TERMINAL_MEDIA_STATUSES.has(task.status)
}

export function summarizeActiveTasks(tasks: readonly PollableTask[]) {
  let hasActive = false
  let earliestActiveCreatedAt: number | null = null
  for (const task of tasks) {
    if (!isTaskActive(task)) continue
    hasActive = true
    if (typeof task.createdAt === 'number' && Number.isFinite(task.createdAt)) {
      if (earliestActiveCreatedAt === null || task.createdAt < earliestActiveCreatedAt) {
        earliestActiveCreatedAt = task.createdAt
      }
    }
  }
  return { hasActive, earliestActiveCreatedAt }
}

export interface PollScheduleInput {
  readonly hasActive: boolean
  readonly earliestActiveCreatedAt: number | null
  readonly now: number
  readonly hidden: boolean
  /** True after a transient failure (5xx, network error, timeout) so polling recovers quickly. */
  readonly needsInitialRecovery?: boolean
  /** True after an auth or scope failure (401/403/409) so polling stops until sign-in or scope change. */
  readonly paused?: boolean
}

/**
 * Pure adaptive polling cadence rule:
 * - Auth/scope paused (`paused === true`): `null` (0 polls until explicit recovery)
 * - Idle + background tab (`hidden === true`): `null` (0 polls)
 * - Idle + foreground tab: 60s check so external/MCP tasks and balance changes surface within a minute
 * - Transient failure while visible (`needsInitialRecovery === true`): 4s recovery retry
 * - Active + background tab (`hidden === true`): 15s low-frequency polling
 * - Active + foreground tab: 3s during the first minute, then 8s afterwards
 */
export function computeNextPollDelayMs(input: PollScheduleInput): number | null {
  if (input.paused) {
    return null
  }
  if (!input.hasActive) {
    if (input.hidden) {
      return null
    }
    return input.needsInitialRecovery ? POLL_RECOVERY_MS : POLL_IDLE_FOREGROUND_MS
  }
  if (input.hidden) {
    return POLL_BACKGROUND_MS
  }
  if (input.needsInitialRecovery) {
    return POLL_RECOVERY_MS
  }
  const elapsed =
    typeof input.earliestActiveCreatedAt === 'number' && Number.isFinite(input.earliestActiveCreatedAt)
      ? Math.max(0, input.now - input.earliestActiveCreatedAt)
      : 0
  return elapsed < POLL_FAST_WINDOW_MS ? POLL_FAST_MS : POLL_STEADY_MS
}

export interface AdaptivePollerState {
  readonly hasActive: boolean
  readonly earliestActiveCreatedAt: number | null
  readonly needsInitialRecovery: boolean
  readonly hidden: boolean
  readonly paused?: boolean
  /** When true (e.g. after 403/409), periodic polling stays off while returning focus attempts one refresh. */
  readonly retryOnFocusWhenPaused?: boolean
}

export interface AdaptivePollerOptions {
  readonly refresh: (options?: { force?: boolean }) => Promise<void>
  readonly getState: () => AdaptivePollerState
  readonly now?: () => number
  readonly setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  readonly clearTimer?: (id: ReturnType<typeof setTimeout>) => void
}

/**
 * Single-timer adaptive poller (SOLID, testable with fake clocks/timers).
 * Never overlaps in-flight refreshes; stops completely when idle; immediately refreshes
 * on tab return/focus or explicit action so cross-tab/MCP tasks appear right away.
 */
export function createAdaptivePoller({
  refresh,
  getState,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = id => clearTimeout(id),
}: AdaptivePollerOptions) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  function cancelTimer() {
    if (timer !== null) {
      clearTimer(timer)
      timer = null
    }
  }

  function schedule() {
    cancelTimer()
    if (disposed) return
    const state = getState()
    const delay = computeNextPollDelayMs({
      hasActive: state.hasActive,
      earliestActiveCreatedAt: state.earliestActiveCreatedAt,
      now: now(),
      hidden: state.hidden,
      needsInitialRecovery: state.needsInitialRecovery,
      paused: state.paused,
    })
    if (delay === null) return
    timer = setTimer(() => {
      timer = null
      if (disposed) return
      void runRefresh()
    }, delay)
  }

  async function runRefresh(options?: { force?: boolean }) {
    if (disposed) return
    cancelTimer()
    try {
      await refresh(options)
    } finally {
      schedule()
    }
  }

  function handleVisibilityChange() {
    if (disposed) return
    const state = getState()
    if (state.paused && !state.retryOnFocusWhenPaused) {
      cancelTimer()
      return
    }
    if (!state.hidden) {
      // Returning to foreground always refreshes immediately (including one recovery retry after 403/409).
      void runRefresh()
    } else {
      // Moving to background immediately cancels any 3s/8s foreground timer and reschedules at 15s (or 0 if idle/paused).
      schedule()
    }
  }

  function handleFocus() {
    if (disposed) return
    const state = getState()
    if (state.hidden) return
    if (state.paused && !state.retryOnFocusWhenPaused) return
    void runRefresh()
  }

  function dispose() {
    disposed = true
    cancelTimer()
  }

  return {
    schedule,
    triggerNow: runRefresh,
    handleVisibilityChange,
    handleFocus,
    dispose,
  }
}
