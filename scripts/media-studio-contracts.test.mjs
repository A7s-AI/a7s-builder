import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  computeNextPollDelayMs,
  createAdaptivePoller,
  POLL_BACKGROUND_MS,
  POLL_FAST_MS,
  POLL_IDLE_FOREGROUND_MS,
  POLL_RECOVERY_MS,
  POLL_STEADY_MS,
  summarizeActiveTasks,
} from '../template/src/media/polling.ts'
import {
  computeClockOffsetMs,
  computeElapsedMs,
  computeTaskProgressPercent,
  describeActiveProgress,
  detectNewlyCompletedTasks,
  detectNewlyFinishedTasks,
  estimateMedianDuration,
  formatElapsedClock,
  formatEstimatedDuration,
  progressCopy,
} from '../template/src/media/progress.ts'
import {
  buildStudioSignInHref,
  buildStudioTopUpHref,
  clearAllStudioDrafts,
  DRAFT_ACCOUNT_KEY,
  DRAFT_OWNER_KEY,
  DRAFT_REAUTH_KEY,
  draftKeyScope,
  draftStorageKey,
  markDraftsPendingReauth,
  migrateAllGuestDraftsOnce,
  migrateGuestDraftOnce,
  readDraftValue,
  reconcileSignedInAccountIdentity,
  reconcileSignedInDrafts,
  sanitizeStudioReturnTo,
  writeDraftValue,
} from '../template/src/studio/draft-store.ts'
import '../template/tests/media/ts-resolution.mjs'

const { mediaHttp, scopeTag } = await import('../template/src/media/http.ts')

const root = fileURLToPath(new URL('../', import.meta.url))

function createMemoryStorage() {
  const map = new Map()
  return {
    get length() { return map.size },
    key(index) { return [...map.keys()][index] ?? null },
    getItem(k) { return map.has(k) ? map.get(k) : null },
    setItem(k, v) { map.set(k, String(v)) },
    removeItem(k) { map.delete(k) },
    snapshot() { return Object.fromEntries(map.entries()) },
  }
}

test('media tasks endpoint merges usage and serverNow in one private no-store response with strict X-Media-Scope isolation', async () => {
  const account = {
    kind: 'personal',
    role: 'owner',
    permission: 'media',
    userId: 'u-1',
    accountId: 'acc-1',
    scopeVersion: 3,
  }
  const job = {
    id: 'job-1',
    taskId: 'task-1',
    accountId: 'acc-1',
    taskKey: 'task-key-000001',
    inputHash: 'hash-1',
    status: 'processing',
    units: 10,
    revision: 1,
    nextAt: 1_750_000_050_000,
    createdAt: 1_750_000_000_000,
    details: {
      input: { kind: 'launch-assistant', intro: 'Demo', music: false },
      step: 2,
      total: 7,
      files: {},
      source: {},
      account,
    },
  }
  let usageCalls = 0
  let historyCalls = 0
  const fakeService = {
    rateLimitEnv: {},
    async account() { return account },
    store: {
      async history(accountId) {
        assert.equal(accountId, 'acc-1')
        historyCalls += 1
        return [job]
      },
      async heldTeamReviews() { return [] },
    },
    async usage(ctx) {
      assert.equal(ctx.accountId, 'acc-1')
      usageCalls += 1
      return { availableUnits: 90, reservedUnits: 10, settledUnits: 20 }
    },
    async accountView(j) {
      return {
        taskId: j.taskId,
        taskKey: j.taskKey,
        mode: 'live',
        kind: j.details.input.kind,
        status: j.status,
        completedSteps: j.details.step,
        totalSteps: j.details.total,
        units: j.units,
        createdAt: j.createdAt,
        assets: [],
        canCancel: true,
      }
    },
  }

  const expectedScope = await scopeTag(account)
  const before = Date.now()
  const combinedRes = await mediaHttp(
    new Request('https://app.example/api/media/tasks?include=usage', {
      headers: { 'X-Media-Scope': expectedScope },
    }),
    fakeService,
    async () => null,
  )
  const after = Date.now()
  assert.equal(combinedRes.status, 200)
  assert.equal(combinedRes.headers.get('Cache-Control'), 'private, no-store')
  const combined = await combinedRes.json()
  assert.equal(combined.scope, expectedScope)
  assert.equal(combined.tasks.length, 1)
  assert.equal(combined.tasks[0].createdAt, 1_750_000_000_000)
  assert.equal(typeof combined.serverNow, 'number')
  assert.ok(combined.serverNow >= before - 50 && combined.serverNow <= after + 50)
  assert.deepEqual(combined.usage, { availableUnits: 90, reservedUnits: 10, settledUnits: 20 })
  assert.equal(historyCalls, 1)
  assert.equal(usageCalls, 1)

  const legacyRes = await mediaHttp(
    new Request('https://app.example/api/media/tasks'),
    fakeService,
    async () => null,
  )
  assert.equal(legacyRes.status, 200)
  const legacy = await legacyRes.json()
  assert.equal('usage' in legacy, false)
  assert.equal(typeof legacy.serverNow, 'number')
  assert.equal(usageCalls, 1)

  const staleRes = await mediaHttp(
    new Request('https://app.example/api/media/tasks?include=usage', {
      headers: { 'X-Media-Scope': 'stale-other-account-scope' },
    }),
    fakeService,
    async () => null,
  )
  assert.equal(staleRes.status, 409)
  assert.deepEqual(await staleRes.json(), { error: 'scope_changed' })
})

test('adaptive poller uses 60s foreground idle cadence, 0 background idle polls, 4s transient recovery, and stops when paused', async () => {
  const nowBase = 1_750_000_000_000
  assert.equal(
    computeNextPollDelayMs({ hasActive: false, earliestActiveCreatedAt: null, now: nowBase, hidden: false }),
    POLL_IDLE_FOREGROUND_MS,
  )
  assert.equal(
    computeNextPollDelayMs({ hasActive: false, earliestActiveCreatedAt: null, now: nowBase, hidden: true }),
    null,
  )
  assert.equal(
    computeNextPollDelayMs({ hasActive: true, earliestActiveCreatedAt: nowBase - 20_000, now: nowBase, hidden: false }),
    POLL_FAST_MS,
  )
  assert.equal(
    computeNextPollDelayMs({ hasActive: true, earliestActiveCreatedAt: nowBase - 65_000, now: nowBase, hidden: false }),
    POLL_STEADY_MS,
  )
  assert.equal(
    computeNextPollDelayMs({ hasActive: true, earliestActiveCreatedAt: nowBase - 10_000, now: nowBase, hidden: true }),
    POLL_BACKGROUND_MS,
  )
  assert.equal(
    computeNextPollDelayMs({
      hasActive: false,
      earliestActiveCreatedAt: null,
      now: nowBase,
      hidden: false,
      needsInitialRecovery: true,
    }),
    POLL_RECOVERY_MS,
  )
  assert.equal(
    computeNextPollDelayMs({
      hasActive: true,
      earliestActiveCreatedAt: nowBase - 120_000,
      now: nowBase,
      hidden: false,
      needsInitialRecovery: true,
    }),
    POLL_RECOVERY_MS,
  )
  assert.equal(
    computeNextPollDelayMs({
      hasActive: true,
      earliestActiveCreatedAt: nowBase - 5_000,
      now: nowBase,
      hidden: false,
      paused: true,
    }),
    null,
  )

  let clock = nowBase
  let hidden = false
  let paused = false
  let retryOnFocusWhenPaused = false
  let needsInitialRecovery = false
  let tasks = [{ status: 'succeeded', createdAt: nowBase - 120_000 }]
  let refreshes = 0
  let scheduled = []
  let nextId = 1

  const setTimer = (fn, ms) => {
    const id = nextId++
    scheduled.push({ id, at: clock + ms, ms, fn })
    return id
  }
  const clearTimer = id => {
    scheduled = scheduled.filter(t => t.id !== id)
  }
  const advanceClock = async deltaMs => {
    const target = clock + deltaMs
    while (true) {
      scheduled.sort((a, b) => a.at - b.at)
      const next = scheduled[0]
      if (!next || next.at > target) break
      scheduled.shift()
      clock = next.at
      next.fn()
      await Promise.resolve()
      await Promise.resolve()
    }
    clock = target
  }

  const poller = createAdaptivePoller({
    refresh: async () => { refreshes += 1 },
    getState: () => {
      const s = summarizeActiveTasks(tasks)
      return { ...s, needsInitialRecovery, hidden, paused, retryOnFocusWhenPaused }
    },
    now: () => clock,
    setTimer,
    clearTimer,
  })

  // Initial load while idle in foreground schedules 60s foreground idle poll
  await poller.triggerNow()
  assert.equal(refreshes, 1)
  assert.equal(scheduled.length, 1)
  assert.equal(scheduled[0].ms, POLL_IDLE_FOREGROUND_MS)

  // Foreground idle for 5 full minutes => exactly 5 periodic checks
  await advanceClock(5 * 60_000)
  assert.equal(refreshes, 6, 'Expected ~5 foreground idle polls across 5 minutes')

  // Background idle for 5 full minutes => 0 polls
  hidden = true
  poller.handleVisibilityChange()
  assert.equal(scheduled.length, 0)
  await advanceClock(5 * 60_000)
  assert.equal(refreshes, 6, 'Expected 0 background idle polls across 5 minutes')

  // Return to foreground with an active task -> immediate refresh + 3s fast cadence
  tasks = [{ status: 'processing', createdAt: clock }]
  hidden = false
  poller.handleVisibilityChange()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(refreshes, 7)
  assert.equal(scheduled.length, 1)
  assert.equal(scheduled[0].ms, POLL_FAST_MS)

  // Advance 70 seconds -> transitions to 8s steady cadence
  await advanceClock(70_000)
  assert.equal(scheduled.length, 1)
  assert.equal(scheduled[0].ms, POLL_STEADY_MS)

  // Background while active -> 15s low-frequency background cadence
  hidden = true
  poller.handleVisibilityChange()
  assert.equal(scheduled.length, 1)
  assert.equal(scheduled[0].ms, POLL_BACKGROUND_MS)

  // Task finishes in background -> stops polling (0 background idle timers)
  tasks = [{ status: 'succeeded', createdAt: clock - 90_000 }]
  await advanceClock(POLL_BACKGROUND_MS)
  assert.equal(scheduled.length, 0)

  // Auth (401) pause -> focus and visibility events do not fire any polls
  const callsBeforePause = refreshes
  paused = true
  retryOnFocusWhenPaused = false
  hidden = false
  poller.schedule()
  poller.handleVisibilityChange()
  poller.handleFocus()
  await advanceClock(5 * 60_000)
  assert.equal(refreshes, callsBeforePause)
  assert.equal(scheduled.length, 0)

  // Scope/permission (403/409) pause -> 0 periodic polls, but returning window focus or visibilitychange retries once
  retryOnFocusWhenPaused = true
  poller.schedule()
  await advanceClock(5 * 60_000)
  assert.equal(refreshes, callsBeforePause, '403/409 pause keeps periodic polling at 0')
  assert.equal(scheduled.length, 0)
  poller.handleFocus()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(refreshes, callsBeforePause + 1, 'focus after 403/409 attempts one refresh')
  assert.equal(scheduled.length, 0, 'stays unscheduled when refresh still leaves paused=true')
  hidden = true
  poller.handleVisibilityChange()
  assert.equal(refreshes, callsBeforePause + 1, 'hiding tab while paused fires 0 requests')
  hidden = false
  poller.handleVisibilityChange()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(refreshes, callsBeforePause + 2, 'returning visibility after 403/409 attempts one refresh')
  assert.equal(scheduled.length, 0, 'stays unscheduled when refresh still leaves paused=true')

  // Transient recovery while visible -> 4s recovery cadence
  paused = false
  retryOnFocusWhenPaused = false
  needsInitialRecovery = true
  poller.schedule()
  assert.equal(scheduled.length, 1)
  assert.equal(scheduled[0].ms, POLL_RECOVERY_MS)
  poller.dispose()
})

test('progress copy covers 8 locales, calibrates +-5m client clock skew, detects failures, and simplifies single-step progress', () => {
  const locales = ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']
  for (const loc of locales) {
    const copy = progressCopy[loc]
    assert.ok(copy.submitting.length > 0, `${loc} submitting`)
    assert.ok(copy.canLeave.length > 0, `${loc} canLeave`)
    assert.ok(copy.notifyEnable.length > 0, `${loc} notifyEnable`)
    assert.ok(copy.completedTitle('Poster').includes('✓'), `${loc} completedTitle`)
    assert.ok(copy.failedTitle('Poster').includes('✕'), `${loc} failedTitle`)
    assert.ok(copy.failedNotice('Poster').length > 0, `${loc} failedNotice`)
    if (loc !== 'en') {
      assert.notEqual(copy.submitting, progressCopy.en.submitting, `${loc} submitting localized`)
      assert.notEqual(copy.canLeave, progressCopy.en.canLeave, `${loc} canLeave localized`)
      assert.notEqual(copy.failedNotice('Poster'), progressCopy.en.failedNotice('Poster'), `${loc} failedNotice localized`)
    }
  }

  assert.equal(formatElapsedClock(0), '0:00')
  assert.equal(formatElapsedClock(48_400), '0:48')
  assert.equal(formatElapsedClock(125_000), '2:05')

  // Client clock 5 minutes slow -> calibrated elapsed is still 48s and advances per second
  const serverNow = 1_750_000_000_000
  const taskCreatedAt = serverNow - 48_000
  const slowClientNow = serverNow - 5 * 60_000
  const slowOffset = computeClockOffsetMs(serverNow, null, slowClientNow)
  assert.equal(slowOffset, 5 * 60_000)
  assert.equal(computeElapsedMs(taskCreatedAt, slowClientNow, slowClientNow, slowOffset), 48_000)
  assert.equal(computeElapsedMs(taskCreatedAt, slowClientNow, slowClientNow + 1000, slowOffset), 49_000)

  // Client clock 5 minutes fast -> calibrated elapsed is still 48s
  const fastClientNow = serverNow + 5 * 60_000
  const fastOffset = computeClockOffsetMs(serverNow, null, fastClientNow)
  assert.equal(fastOffset, -5 * 60_000)
  assert.equal(computeElapsedMs(taskCreatedAt, fastClientNow, fastClientNow, fastOffset), 48_000)

  // Fallback to HTTP Date header when serverNow is absent
  const dateHeader = new Date(serverNow).toUTCString()
  const headerOffset = computeClockOffsetMs(undefined, dateHeader, slowClientNow)
  assert.equal(headerOffset, 5 * 60_000)

  // Multi-step task shows step counter and percentage
  const zhMulti = describeActiveProgress(
    { kind: 'image', status: 'processing', completedSteps: 1, totalSteps: 4 },
    48_000,
    'zh',
  )
  assert.equal(zhMulti.isSingleStep, false)
  assert.equal(zhMulti.summaryLine, '正在画主图 · 第 2 步，共 4 步 · 已用 0:48')
  assert.ok(zhMulti.percent !== null && zhMulti.percent > 10 && zhMulti.percent < 95)

  // Single-step task hides "step 1 of 1" and static percentage
  const zhSingle = describeActiveProgress(
    { kind: 'image', status: 'processing', completedSteps: 0, totalSteps: 1 },
    48_000,
    'zh',
  )
  assert.equal(zhSingle.isSingleStep, true)
  assert.equal(zhSingle.stepCounter, null)
  assert.equal(zhSingle.percent, null)
  assert.equal(zhSingle.summaryLine, '正在画主图 · 已用 0:48')
  assert.ok(!zhSingle.summaryLine.includes('第 1 步'))

  const enSingle = describeActiveProgress(
    { kind: 'tts', status: 'queued', completedSteps: 0, totalSteps: 1 },
    15_000,
    'en',
  )
  assert.equal(enSingle.isSingleStep, true)
  assert.equal(enSingle.summaryLine, 'Waiting in queue · Elapsed 0:15')
  assert.ok(!enSingle.summaryLine.includes('Step 1 of 1'))

  assert.equal(computeTaskProgressPercent({ status: 'succeeded', completedSteps: 4, totalSteps: 4 }), 100)

  // Dynamic duration: < 3 completed samples returns null (never fabricated)
  const twoSamples = [
    { kind: 'image', status: 'succeeded', createdAt: 1000, completedAt: 121_000 },
    { kind: 'image', status: 'succeeded', createdAt: 1000, completedAt: 181_000 },
  ]
  assert.equal(estimateMedianDuration(twoSamples, 'image'), null)

  const threeSamples = [
    ...twoSamples,
    { kind: 'image', status: 'succeeded', createdAt: 1000, completedAt: 241_000 },
  ]
  const est = estimateMedianDuration(threeSamples, 'image')
  assert.deepEqual(est, { unit: 'minutes', min: 2, max: 4 })
  assert.equal(formatEstimatedDuration(est, 'zh'), '通常 2–4 分钟')
  assert.equal(formatEstimatedDuration(est, 'en'), 'Usually 2–4 min')

  // Terminal transition detection for both succeeded and failed tasks
  const finished = detectNewlyFinishedTasks(
    [
      { taskKey: 'k1', status: 'processing' },
      { taskKey: 'k2', status: 'processing' },
      { taskKey: 'k3', status: 'failed' },
    ],
    [
      { taskKey: 'k1', taskId: 't1', mode: 'live', kind: 'image', status: 'succeeded', completedSteps: 1, totalSteps: 1, units: 5, assets: [] },
      { taskKey: 'k2', taskId: 't2', mode: 'live', kind: 'video', status: 'failed', completedSteps: 0, totalSteps: 1, units: 10, assets: [] },
      { taskKey: 'k3', taskId: 't3', mode: 'live', kind: 'image', status: 'failed', completedSteps: 0, totalSteps: 1, units: 5, assets: [] },
    ],
  )
  assert.deepEqual(finished.succeeded.map(t => t.taskKey), ['k1'])
  assert.deepEqual(finished.failed.map(t => t.taskKey), ['k2'])
  assert.deepEqual(
    detectNewlyCompletedTasks(
      [{ taskKey: 'k1', status: 'processing' }],
      [{ taskKey: 'k1', taskId: 't1', mode: 'live', kind: 'image', status: 'succeeded', completedSteps: 1, totalSteps: 1, units: 5, assets: [] }],
    ).map(t => t.taskKey),
    ['k1'],
  )
})

test('draft isolation covers multi-kind guest migration, explicit logout, cross-tab switch, and 401 same-account vs different-account re-auth', async () => {
  assert.equal(draftKeyScope('studio.draft:guest:video'), 'guest')
  assert.equal(draftKeyScope('studio.draft:acct:team:v1:image'), 'acct:team:v1')
  assert.equal(draftKeyScope(DRAFT_OWNER_KEY), null)
  assert.equal(draftKeyScope(DRAFT_REAUTH_KEY), null)

  // Case 1: Guest writes video + image drafts -> signs into account A -> all kinds migrate once & guest keys deleted -> explicit logout -> account B sees nothing
  const store1 = createMemoryStorage()
  writeDraftValue(draftStorageKey('guest', 'video'), 'Guest video storyboard', store1)
  writeDraftValue(draftStorageKey('guest', 'image'), 'Guest poster copy', store1)
  const res1 = reconcileSignedInDrafts({ targetScope: 'acc-A', storage: store1 })
  assert.equal(res1.switchedAccount, false)
  assert.deepEqual(res1.migratedKinds.sort(), ['image', 'video'])
  assert.equal(readDraftValue(draftStorageKey('guest', 'video'), store1), '')
  assert.equal(readDraftValue(draftStorageKey('guest', 'image'), store1), '')
  assert.equal(readDraftValue(draftStorageKey('acc-A', 'video'), store1), 'Guest video storyboard')
  assert.equal(readDraftValue(draftStorageKey('acc-A', 'image'), store1), 'Guest poster copy')
  // Explicit logout clears all drafts including owner metadata
  clearAllStudioDrafts(store1)
  assert.deepEqual(store1.snapshot(), {})
  reconcileSignedInDrafts({ targetScope: 'acc-B', storage: store1 })
  assert.equal(readDraftValue(draftStorageKey('acc-B', 'video'), store1), '')
  assert.equal(readDraftValue(draftStorageKey('acc-B', 'image'), store1), '')

  // Case 2: Direct account switch destroys previous account's drafts completely
  const store2 = createMemoryStorage()
  reconcileSignedInDrafts({ targetScope: 'acc-A', storage: store2 })
  writeDraftValue(draftStorageKey('acc-A', 'launch-assistant'), 'Account A secret', store2)
  writeDraftValue(draftStorageKey('acc-A', 'video'), 'Account A video', store2)
  const switchRes = reconcileSignedInDrafts({ targetScope: 'acc-B', storage: store2 })
  assert.equal(switchRes.switchedAccount, true)
  assert.equal(readDraftValue(draftStorageKey('acc-A', 'launch-assistant'), store2), '')
  assert.equal(readDraftValue(draftStorageKey('acc-A', 'video'), store2), '')
  assert.equal(readDraftValue(draftStorageKey('acc-B', 'launch-assistant'), store2), '')
  assert.equal(store2.getItem(DRAFT_OWNER_KEY), 'acc-B')

  // Case 3: Temporary 401 expiry -> same account A signs back in -> draft automatically restores
  const store3 = createMemoryStorage()
  reconcileSignedInDrafts({ targetScope: 'acc-A', storage: store3 })
  writeDraftValue(draftStorageKey('acc-A', 'image'), 'Restore me after 401', store3)
  markDraftsPendingReauth(store3)
  assert.equal(store3.getItem(DRAFT_REAUTH_KEY), '1')
  const sameAccountRes = reconcileSignedInDrafts({ targetScope: 'acc-A', storage: store3 })
  assert.equal(sameAccountRes.switchedAccount, false)
  assert.equal(sameAccountRes.restoredSameAccount, true)
  assert.equal(store3.getItem(DRAFT_REAUTH_KEY), null)
  assert.equal(readDraftValue(draftStorageKey('acc-A', 'image'), store3), 'Restore me after 401')

  // Case 4: Temporary 401 expiry -> sample guest draft written BEFORE expiry is claimed by owner A;
  // new guest draft written AFTER expiry migrates once to B without writing back prevAccount
  const store4 = createMemoryStorage()
  reconcileSignedInAccountIdentity({ accountScope: 'acct-A:1', storage: store4 })
  reconcileSignedInDrafts({ targetScope: 'acc-A', storage: store4 })
  writeDraftValue(draftStorageKey('acc-A', 'image'), 'Private A draft before 401', store4)
  writeDraftValue(draftStorageKey('guest', 'launch-assistant'), 'Private A sample draft before 401', store4)
  markDraftsPendingReauth(store4)
  assert.equal(readDraftValue(draftStorageKey('guest', 'launch-assistant'), store4), '')
  assert.equal(readDraftValue(draftStorageKey('acc-A', 'launch-assistant'), store4), 'Private A sample draft before 401')
  writeDraftValue(draftStorageKey('guest', 'video'), 'Post-expiry guest video draft', store4)
  // Second markDraftsPendingReauth after __reauth=1 must NOT swallow post-expiry guest draft
  markDraftsPendingReauth(store4)
  assert.equal(readDraftValue(draftStorageKey('guest', 'video'), store4), 'Post-expiry guest video draft')
  const diffAccountRes = reconcileSignedInDrafts({ targetScope: 'acc-B', storage: store4 })
  assert.equal(diffAccountRes.switchedAccount, true)
  assert.equal(diffAccountRes.restoredSameAccount, false)
  assert.deepEqual(diffAccountRes.migratedKinds, ['video'])
  assert.equal(store4.getItem(DRAFT_REAUTH_KEY), null)
  assert.equal(store4.getItem(DRAFT_ACCOUNT_KEY), null, 'account switch must NOT write back prior owner account key')
  assert.equal(readDraftValue(draftStorageKey('acc-A', 'image'), store4), '')
  assert.equal(readDraftValue(draftStorageKey('acc-A', 'launch-assistant'), store4), '')
  assert.equal(readDraftValue(draftStorageKey('acc-B', 'image'), store4), '')
  assert.equal(readDraftValue(draftStorageKey('acc-B', 'launch-assistant'), store4), '')
  assert.equal(readDraftValue(draftStorageKey('guest', 'video'), store4), '')
  assert.equal(readDraftValue(draftStorageKey('acc-B', 'video'), store4), 'Post-expiry guest video draft')
  // Subsequent account identity sync for B must NOT wipe B's newly migrated draft
  const followUpIdentity = reconcileSignedInAccountIdentity({ accountScope: 'acct-B:1', storage: store4 })
  assert.equal(followUpIdentity.switchedAccount, false)
  assert.equal(readDraftValue(draftStorageKey('acc-B', 'video'), store4), 'Post-expiry guest video draft')

  // Immediate account-level reconciliation (before opening /studio):
  // switches wipe old owner's drafts immediately while keeping post-expiry guest drafts
  const store4b = createMemoryStorage()
  reconcileSignedInAccountIdentity({ accountScope: 'acct-A:1', storage: store4b })
  reconcileSignedInDrafts({ targetScope: 'scope-A', storage: store4b })
  writeDraftValue(draftStorageKey('scope-A', 'image'), 'Owner A secret draft', store4b)
  writeDraftValue(draftStorageKey('guest', 'tts'), 'Guest post-expiry draft', store4b)
  const immediateSwitch = reconcileSignedInAccountIdentity({ accountScope: 'acct-B:1', storage: store4b })
  assert.equal(immediateSwitch.switchedAccount, true)
  assert.equal(readDraftValue(draftStorageKey('scope-A', 'image'), store4b), '')
  assert.equal(store4b.getItem(DRAFT_OWNER_KEY), null)
  assert.equal(store4b.getItem(DRAFT_ACCOUNT_KEY), 'acct-B:1')
  assert.equal(readDraftValue(draftStorageKey('guest', 'tts'), store4b), 'Guest post-expiry draft')
  // Later opening /studio as B migrates the preserved guest draft once
  const laterStudio = reconcileSignedInDrafts({ targetScope: 'scope-B', storage: store4b })
  assert.deepEqual(laterStudio.migratedKinds, ['tts'])
  assert.equal(readDraftValue(draftStorageKey('guest', 'tts'), store4b), '')
  assert.equal(readDraftValue(draftStorageKey('scope-B', 'tts'), store4b), 'Guest post-expiry draft')

  // Account-only identity without __owner (e.g. /api/media/tasks 500): pre-expiry guest drafts move to studio.draft:held:*
  // so switching to another account wipes them completely, while the same account signing back in restores them to guest.
  const store4c = createMemoryStorage()
  reconcileSignedInAccountIdentity({ accountScope: 'acct-A:1', storage: store4c })
  writeDraftValue(draftStorageKey('guest', 'launch-assistant'), 'Account A sample draft under media 500', store4c)
  markDraftsPendingReauth(store4c)
  assert.equal(readDraftValue(draftStorageKey('guest', 'launch-assistant'), store4c), '')
  assert.equal(store4c.getItem('studio.draft:held:launch-assistant'), 'Account A sample draft under media 500')
  assert.equal(store4c.getItem(DRAFT_REAUTH_KEY), '1')
  // Post-expiry guest typing remains guest while held stays isolated
  writeDraftValue(draftStorageKey('guest', 'image'), 'Post-expiry guest image', store4c)
  // Different user B signs in -> wipes studio.draft:held:* completely while keeping post-expiry guest draft
  const switchBeforeOwner = reconcileSignedInAccountIdentity({ accountScope: 'acct-B:1', storage: store4c })
  assert.equal(switchBeforeOwner.switchedAccount, true)
  assert.equal(store4c.getItem('studio.draft:held:launch-assistant'), null)
  assert.equal(readDraftValue(draftStorageKey('guest', 'image'), store4c), 'Post-expiry guest image')
  // Same user A returning restores studio.draft:held:* back to guest (without overwriting existing guest) and deletes held
  const store4d = createMemoryStorage()
  reconcileSignedInAccountIdentity({ accountScope: 'acct-A:1', storage: store4d })
  writeDraftValue(draftStorageKey('guest', 'launch-assistant'), 'Account A held draft restored', store4d)
  writeDraftValue(draftStorageKey('guest', 'video'), 'Account A held video', store4d)
  markDraftsPendingReauth(store4d)
  writeDraftValue(draftStorageKey('guest', 'video'), 'Newer post-expiry video', store4d)
  const restoredIdentity = reconcileSignedInAccountIdentity({ accountScope: 'acct-A:1', storage: store4d })
  assert.equal(restoredIdentity.restoredSameAccount, true)
  assert.equal(store4d.getItem('studio.draft:held:launch-assistant'), null)
  assert.equal(store4d.getItem('studio.draft:held:video'), null)
  assert.equal(readDraftValue(draftStorageKey('guest', 'launch-assistant'), store4d), 'Account A held draft restored')
  assert.equal(readDraftValue(draftStorageKey('guest', 'video'), store4d), 'Newer post-expiry video')
  const restoredBeforeOwner = reconcileSignedInDrafts({ targetScope: 'scope-A', storage: store4d })
  assert.deepEqual(restoredBeforeOwner.migratedKinds.sort(), ['launch-assistant', 'video'])
  assert.equal(readDraftValue(draftStorageKey('scope-A', 'launch-assistant'), store4d), 'Account A held draft restored')
  assert.equal(readDraftValue(draftStorageKey('scope-A', 'video'), store4d), 'Newer post-expiry video')

  // Legacy single-kind helper remains compatible and consumes all guest slots
  const store5 = createMemoryStorage()
  writeDraftValue(draftStorageKey('guest', 'launch-assistant'), 'Launch brief', store5)
  writeDraftValue(draftStorageKey('guest', 'tts'), 'Podcast brief', store5)
  assert.equal(migrateGuestDraftOnce({ targetScope: 'acc-C', kind: 'launch-assistant', storage: store5 }), 'Launch brief')
  assert.equal(readDraftValue(draftStorageKey('guest', 'tts'), store5), '')
  assert.equal(readDraftValue(draftStorageKey('acc-C', 'tts'), store5), 'Podcast brief')
  assert.deepEqual(migrateAllGuestDraftsOnce({ targetScope: 'acc-D', storage: store5 }), {})

  // account-events.ts: cross-tab reason-only propagation, immediate reconciliation, and fail-closed wipe
  const { announceChange, onOtherTabChange, parseAccountChangeReason, reconcileAccountDrafts } = await import(
    '../modules/commerce/src/commerce/account-events.ts'
  )
  assert.equal(parseAccountChangeReason('sign-in'), 'sign-in')
  assert.equal(parseAccountChangeReason('sign-in:1234-uuid'), 'sign-in')
  assert.equal(parseAccountChangeReason('sign-out'), 'sign-out')
  assert.equal(parseAccountChangeReason('workspace-switch'), 'workspace-switch')
  assert.equal(parseAccountChangeReason('unexpected-payload'), 'reset')
  assert.equal(parseAccountChangeReason(null), 'reset')

  const prevWindow = globalThis.window
  const prevStorage = globalThis.sessionStorage
  const prevLocalStorage = globalThis.localStorage
  const prevChannel = globalThis.BroadcastChannel
  try {
    const tabStorage = createMemoryStorage()
    const tabLocalStorage = createMemoryStorage()
    const dispatchedEvents = []
    const fakeWindow = Object.assign(new EventTarget(), { location: { pathname: '/account' } })
    fakeWindow.addEventListener('starter:account-changed', event => dispatchedEvents.push(event))
    globalThis.window = fakeWindow
    globalThis.sessionStorage = tabStorage
    globalThis.localStorage = tabLocalStorage
    globalThis.BroadcastChannel = undefined

    // Explicit sign-out, workspace-switch, and default reset wipe all studio drafts regardless of pathname
    for (const reason of ['sign-out', 'workspace-switch', 'reset', undefined]) {
      fakeWindow.location.pathname = '/sign-in'
      tabStorage.setItem('starter.mediaDrafts', '[]')
      tabStorage.setItem('studio.draft:guest:video', 'Guest video')
      tabStorage.setItem('studio.draft:acc-A:video', 'Account A draft')
      tabStorage.setItem(DRAFT_OWNER_KEY, 'acc-A')
      tabStorage.setItem(DRAFT_ACCOUNT_KEY, 'acct-A:1')
      tabStorage.setItem(DRAFT_REAUTH_KEY, '1')
      announceChange(reason)
      assert.deepEqual(tabStorage.snapshot(), {}, `reason=${String(reason)} must wipe all studio drafts`)
    }

    // Same-tab sign-in without prior 401 (!expiryNoticed):
    // claims any pre-expiry guest/sample draft into owner A (without overwriting existing owner slot) and clears guest key
    tabStorage.setItem('studio.draft:acc-A:image', 'Owner A draft before Google link')
    tabStorage.setItem('studio.draft:guest:image', 'Owner A sample image should not overwrite live image')
    tabStorage.setItem('studio.draft:guest:video', 'Owner A sample video before expiry')
    tabStorage.setItem('studio.draft:acc-STALE:image', 'Stale unrelated draft')
    tabStorage.setItem(DRAFT_OWNER_KEY, 'acc-A')
    tabStorage.setItem(DRAFT_ACCOUNT_KEY, 'acct-A:1')
    announceChange('sign-in')
    assert.equal(tabStorage.getItem('studio.draft:acc-STALE:image'), null)
    assert.equal(tabStorage.getItem(DRAFT_REAUTH_KEY), '1')
    assert.equal(tabStorage.getItem('studio.draft:acc-A:image'), 'Owner A draft before Google link')
    assert.equal(tabStorage.getItem('studio.draft:acc-A:video'), 'Owner A sample video before expiry')
    assert.equal(tabStorage.getItem('studio.draft:guest:image'), null)
    assert.equal(tabStorage.getItem('studio.draft:guest:video'), null)
    const storedSignal = tabLocalStorage.getItem('starter:account-changed') || ''
    assert.ok(storedSignal.startsWith('sign-in:'))
    assert.ok(!storedSignal.includes('acc-A') && !storedSignal.includes('acct-A'))
    assert.equal(dispatchedEvents.at(-1)?.detail, 'sign-in')

    // Reconciling as same account clears __reauth and keeps A's drafts (including claimed sample draft)
    const sameAcc = reconcileAccountDrafts('acct-A:1')
    assert.equal(sameAcc.switchedAccount, false)
    assert.equal(sameAcc.restoredSameAccount, true)
    assert.equal(tabStorage.getItem(DRAFT_REAUTH_KEY), null)
    assert.equal(tabStorage.getItem('studio.draft:acc-A:image'), 'Owner A draft before Google link')
    assert.equal(tabStorage.getItem('studio.draft:acc-A:video'), 'Owner A sample video before expiry')

    // Reconciling as different account B after prior expiry (__reauth=1) destroys A's drafts while keeping post-expiry guest draft
    tabStorage.setItem(DRAFT_REAUTH_KEY, '1')
    tabStorage.setItem('studio.draft:guest:video', 'Post-expiry guest video')
    announceChange('sign-in')
    const diffAcc = reconcileAccountDrafts('acct-B:1')
    assert.equal(diffAcc.switchedAccount, true)
    assert.equal(tabStorage.getItem('studio.draft:acc-A:image'), null)
    assert.equal(tabStorage.getItem('studio.draft:acc-A:video'), null)
    assert.equal(tabStorage.getItem(DRAFT_OWNER_KEY), null)
    assert.equal(tabStorage.getItem('studio.draft:guest:video'), 'Post-expiry guest video')

    // Account-only (no __owner, e.g. /api/media/tasks 500): sign-in moves guest draft into studio.draft:held:*,
    // same-account reconcile restores held -> guest without overwriting newer guest, while different-account wipes held.
    clearAllStudioDrafts(tabStorage)
    tabStorage.setItem(DRAFT_ACCOUNT_KEY, 'acct-H:1')
    tabStorage.setItem('studio.draft:guest:launch-assistant', 'Held launch draft')
    announceChange('sign-in')
    assert.equal(tabStorage.getItem('studio.draft:guest:launch-assistant'), null)
    assert.equal(tabStorage.getItem('studio.draft:held:launch-assistant'), 'Held launch draft')
    assert.equal(tabStorage.getItem(DRAFT_REAUTH_KEY), '1')
    const sameHeld = reconcileAccountDrafts('acct-H:1')
    assert.equal(sameHeld.restoredSameAccount, true)
    assert.equal(tabStorage.getItem('studio.draft:held:launch-assistant'), null)
    assert.equal(tabStorage.getItem('studio.draft:guest:launch-assistant'), 'Held launch draft')
    // Different account wipes studio.draft:held:*
    announceChange('sign-in')
    assert.equal(tabStorage.getItem('studio.draft:held:launch-assistant'), 'Held launch draft')
    const diffHeld = reconcileAccountDrafts('acct-OTHER:1')
    assert.equal(diffHeld.switchedAccount, true)
    assert.equal(tabStorage.getItem('studio.draft:held:launch-assistant'), null)
    assert.equal(tabStorage.getItem('studio.draft:guest:launch-assistant'), null)

    // Cross-tab 'sign-in' via storage fallback when expiry was already noticed (__reauth=1) preserves post-expiry guest + current owner drafts
    tabStorage.setItem(DRAFT_OWNER_KEY, 'acc-B')
    tabStorage.setItem(DRAFT_ACCOUNT_KEY, 'acct-B:1')
    tabStorage.setItem(DRAFT_REAUTH_KEY, '1')
    tabStorage.setItem('studio.draft:acc-B:image', 'Tab B draft')
    tabStorage.setItem('studio.draft:guest:tts', 'Tab B post-expiry guest tts')
    let receivedReason = null
    const stopSignIn = onOtherTabChange(reason => { receivedReason = reason })
    fakeWindow.dispatchEvent(Object.assign(new Event('storage'), { key: 'starter:account-changed', newValue: 'sign-in:tok-1' }))
    stopSignIn()
    assert.equal(receivedReason, 'sign-in')
    assert.equal(tabStorage.getItem(DRAFT_REAUTH_KEY), '1')
    assert.equal(tabStorage.getItem('studio.draft:acc-B:image'), 'Tab B draft')
    assert.equal(tabStorage.getItem('studio.draft:guest:tts'), 'Tab B post-expiry guest tts')

    // Cross-tab 'sign-out', 'workspace-switch', or unknown payload always wipes every studio draft
    for (const payload of ['sign-out:tok-2', 'workspace-switch:tok-3', 'unknown:tok-4', null]) {
      tabStorage.setItem(DRAFT_OWNER_KEY, 'acc-B')
      tabStorage.setItem(DRAFT_ACCOUNT_KEY, 'acct-B:1')
      tabStorage.setItem(DRAFT_REAUTH_KEY, '1')
      tabStorage.setItem('studio.draft:acc-B:image', 'Tab B draft')
      tabStorage.setItem('studio.draft:guest:tts', 'Tab B guest tts')
      const stop = onOtherTabChange(() => {})
      fakeWindow.dispatchEvent(Object.assign(new Event('storage'), { key: 'starter:account-changed', newValue: payload }))
      stop()
      assert.deepEqual(tabStorage.snapshot(), {}, `Cross-tab payload=${String(payload)} must wipe all studio drafts`)
    }
  } finally {
    globalThis.BroadcastChannel = prevChannel
    if (prevWindow === undefined) delete globalThis.window
    else globalThis.window = prevWindow
    if (prevStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = prevStorage
    if (prevLocalStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = prevLocalStorage
  }

  // returnTo sanitization rejects open redirects and auth/API paths
  assert.equal(sanitizeStudioReturnTo('/studio?lang=zh'), '/studio?lang=zh')
  assert.equal(sanitizeStudioReturnTo('https://evil.test/steal'), '/studio')
  assert.equal(sanitizeStudioReturnTo('//evil.test/steal'), '/studio')
  assert.equal(sanitizeStudioReturnTo('/\\evil.test'), '/studio')
  assert.equal(sanitizeStudioReturnTo('/%2fevil.test'), '/studio')
  assert.equal(sanitizeStudioReturnTo('/api/media/tasks'), '/studio')
  assert.equal(sanitizeStudioReturnTo('/sign-in?returnTo=/'), '/studio')

  assert.equal(buildStudioSignInHref('/studio?tab=1', 'zh'), '/sign-in?lang=zh&returnTo=%2Fstudio%3Ftab%3D1')
  assert.equal(buildStudioSignInHref('https://evil.test', 'zh'), '/sign-in?lang=zh&returnTo=%2Fstudio')
  assert.equal(buildStudioTopUpHref('/studio', 'zh'), '/account/billing?lang=zh&returnTo=%2Fstudio')
  assert.equal(buildStudioTopUpHref('https://evil.test', 'en'), '/account/billing?lang=en&returnTo=%2Fstudio')
})

test('studio media static guard: no auto notification prompts', async () => {
  const mediaStudio = await readFile(join(root, 'template/src/media/MediaStudio.tsx'), 'utf8')
  const reqMatches = [...mediaStudio.matchAll(/Notification\.requestPermission\(\)/g)]
  assert.equal(reqMatches.length, 1, 'Notification.requestPermission() should only exist once inside explicit click handler')
})

test('studio media boundary checks: draft store isolates sessionStorage and keeps migrations and upgrade entrypoint intact', async () => {
  const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
  const draftStore = stripComments(await readFile(join(root, 'template/src/studio/draft-store.ts'), 'utf8'))
  const useDraft = stripComments(await readFile(join(root, 'template/src/studio/useDraft.ts'), 'utf8'))
  assert.doesNotMatch(draftStore, /\blocalStorage\b/, 'draft-store.ts must never persist drafts in localStorage')
  assert.doesNotMatch(useDraft, /\blocalStorage\b/, 'useDraft.ts must never persist drafts in localStorage')
  assert.doesNotMatch(draftStore, /^import\s+.*(?:billing|providers\/|migrations\/)/m, 'draft-store.ts must stay decoupled from payment/migration modules')
  assert.equal(existsSync(join(root, 'scripts/upgrade-impl.mjs')), false, 'scripts/upgrade.mjs must remain a single finalized entrypoint')
  assert.equal(
    existsSync(join(root, 'modules/commerce/commerce/migrations/0015_payment_settlement.sql')),
    true,
    'Canonical Commerce migration 0015 must remain intact',
  )
})

test('markDraftsPendingReauth returns true only on first expiry of a signed-in owner or account, never for guests or repeated 401s', () => {
  // 1. Signed-in owner: first transition returns true and migrates guest draft; second returns false.
  const ownerStorage = createMemoryStorage()
  ownerStorage.setItem(DRAFT_OWNER_KEY, 'scope-alice')
  writeDraftValue(draftStorageKey('guest', 'launch-assistant'), 'alice sample draft', ownerStorage)
  assert.equal(markDraftsPendingReauth(ownerStorage), true)
  assert.equal(ownerStorage.getItem(DRAFT_REAUTH_KEY), '1')
  assert.equal(readDraftValue(draftStorageKey('scope-alice', 'launch-assistant'), ownerStorage), 'alice sample draft')
  assert.equal(readDraftValue(draftStorageKey('guest', 'launch-assistant'), ownerStorage), '')
  assert.equal(markDraftsPendingReauth(ownerStorage), false)

  // 2. Signed-in account without owner scope: first transition returns true and holds guest draft; second returns false.
  const accountStorage = createMemoryStorage()
  accountStorage.setItem(DRAFT_ACCOUNT_KEY, 'acc-alice:1')
  writeDraftValue(draftStorageKey('guest', 'launch-assistant'), 'alice held draft', accountStorage)
  assert.equal(markDraftsPendingReauth(accountStorage), true)
  assert.equal(accountStorage.getItem(DRAFT_REAUTH_KEY), '1')
  assert.equal(accountStorage.getItem('studio.draft:held:launch-assistant'), 'alice held draft')
  assert.equal(readDraftValue(draftStorageKey('guest', 'launch-assistant'), accountStorage), '')
  assert.equal(markDraftsPendingReauth(accountStorage), false)

  // 3. Pure unauthenticated guest: returns false, does not set reauth flag, and keeps guest draft intact.
  const guestStorage = createMemoryStorage()
  writeDraftValue(draftStorageKey('guest', 'launch-assistant'), 'pure guest draft', guestStorage)
  assert.equal(markDraftsPendingReauth(guestStorage), false)
  assert.equal(guestStorage.getItem(DRAFT_REAUTH_KEY), null)
  assert.equal(readDraftValue(draftStorageKey('guest', 'launch-assistant'), guestStorage), 'pure guest draft')
})
