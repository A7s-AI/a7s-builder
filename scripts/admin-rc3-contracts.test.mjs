import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

registerHooks({
  resolve(specifier, context, next) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-z]+$/i.test(specifier) &&
      context.parentURL?.includes('/template/src/')
    ) {
      return next(`${specifier}.ts`, context)
    }
    return next(specifier, context)
  },
})

const {
  ADMIN_REQUEST_ABORTED_MESSAGES,
  OFFLINE_REPLY_NAV_BLOCKED_MESSAGES,
  STALE_WRITE_DISCARDED_MESSAGES,
  getOfflineReplyNavBlockedMessage,
  getRequestAbortedMessage,
  getStaleWriteDiscardedMessage,
} = await import('../template/src/admin/ui/boot-locale.ts')

const {
  ADMIN_DISCARDED_REPLY_TOAST_PREFIX,
  ADMIN_RECHECK_EVENT,
  ADMIN_SESSION_LOST_EVENT,
  ADMIN_STALE_WRITE_TOAST_PREFIX,
  AdminApiError,
  adminFetch,
  advanceAdminSessionGeneration,
  discardAdminRequests,
  formatAdminError,
  getInFlightAdminWriteCount,
  isAbortError,
  isPreservedAdminSessionToastId,
} = await import('../template/src/admin/ui/api.ts')

const EIGHT_LOCALES = ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']

test('admin operational notices cover all 8 locales with exact Chinese offline reply and stale write wording', () => {
  assert.deepEqual(Object.keys(OFFLINE_REPLY_NAV_BLOCKED_MESSAGES).sort(), [...EIGHT_LOCALES].sort())
  assert.deepEqual(Object.keys(ADMIN_REQUEST_ABORTED_MESSAGES).sort(), [...EIGHT_LOCALES].sort())
  assert.deepEqual(Object.keys(STALE_WRITE_DISCARDED_MESSAGES).sort(), [...EIGHT_LOCALES].sort())
  assert.equal(
    OFFLINE_REPLY_NAV_BLOCKED_MESSAGES.zh,
    '现在没有联网，有回复等待发送，联网后再切换页面',
  )
  assert.equal(
    getStaleWriteDiscardedMessage(1, 'zh'),
    '账号或权限已变化，有 1 项操作的结果没有显示，请到对应页面确认',
  )
  assert.equal(
    getStaleWriteDiscardedMessage(3, 'zh-CN'),
    '账号或权限已变化，有 3 项操作的结果没有显示，请到对应页面确认',
  )
  assert.match(getStaleWriteDiscardedMessage(1, 'en'), /Account or permissions changed/)
  for (const locale of EIGHT_LOCALES) {
    assert.ok(OFFLINE_REPLY_NAV_BLOCKED_MESSAGES[locale].trim().length > 0, `empty offline notice for ${locale}`)
    assert.ok(ADMIN_REQUEST_ABORTED_MESSAGES[locale].trim().length > 0, `empty abort notice for ${locale}`)
    assert.ok(STALE_WRITE_DISCARDED_MESSAGES[locale].includes('{count}'), `missing {count} placeholder for ${locale}`)
    assert.equal(getOfflineReplyNavBlockedMessage(locale), OFFLINE_REPLY_NAV_BLOCKED_MESSAGES[locale])
    assert.equal(getRequestAbortedMessage(locale), ADMIN_REQUEST_ABORTED_MESSAGES[locale])
    assert.ok(getStaleWriteDiscardedMessage(2, locale).includes('2'))
  }
  assert.equal(getOfflineReplyNavBlockedMessage('zh-CN'), OFFLINE_REPLY_NAV_BLOCKED_MESSAGES.zh)
  assert.equal(getOfflineReplyNavBlockedMessage('ja-JP'), OFFLINE_REPLY_NAV_BLOCKED_MESSAGES.ja)
})

test('session toast preservation keeps stale-write and discarded-reply prefixes while dismissing business toasts', () => {
  assert.equal(isPreservedAdminSessionToastId(`${ADMIN_STALE_WRITE_TOAST_PREFIX}1`), true)
  assert.equal(isPreservedAdminSessionToastId(`${ADMIN_DISCARDED_REPLY_TOAST_PREFIX}2`), true)
  assert.equal(isPreservedAdminSessionToastId('order-refund-success'), false)
  assert.equal(isPreservedAdminSessionToastId(42), false)
  assert.equal(isPreservedAdminSessionToastId(undefined), false)
})

test('formatAdminError suppresses raw AbortError and signal-aborted strings while preserving API errors', () => {
  const domAbort = new DOMException('signal is aborted without reason', 'AbortError')
  assert.equal(isAbortError(domAbort), true)
  assert.equal(formatAdminError(domAbort), ADMIN_REQUEST_ABORTED_MESSAGES.en)
  assert.doesNotMatch(formatAdminError(domAbort), /signal is aborted|AbortError/i)

  const rawStringError = new Error('signal is aborted without reason')
  assert.equal(isAbortError(rawStringError), true)
  assert.doesNotMatch(formatAdminError(rawStringError), /signal is aborted/i)

  const apiErr = new AdminApiError(409, 'conflict', 'Order already refunded')
  assert.equal(isAbortError(apiErr), false)
  assert.equal(formatAdminError(apiErr), 'Order already refunded')
})

test('discardAdminRequests aborts only GET reads with localized text and never aborts in-flight writes', async t => {
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })

  let releaseWrite
  let writeSignal
  globalThis.fetch = (_input, init = {}) => {
    const method = init.method ?? 'GET'
    if (method === 'POST') {
      writeSignal = init.signal
      return new Promise(resolve => {
        releaseWrite = () => resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      })
    }
    return new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        reject(new DOMException('signal is aborted without reason', 'AbortError'))
      }, { once: true })
    })
  }

  const readPromise = adminFetch('/api/admin/orders')
  const writePromise = adminFetch('/api/admin/tickets/q1/reply', { method: 'POST', body: { body: 'hi' } })

  discardAdminRequests()

  await assert.rejects(readPromise, err => {
    assert.equal(err.name, 'AbortError')
    assert.doesNotMatch(err.message, /signal is aborted/i)
    assert.equal(err.message, ADMIN_REQUEST_ABORTED_MESSAGES.en)
    return true
  })

  assert.equal(writeSignal, undefined, 'write mutations must not attach the shared read abort signal')
  releaseWrite()
  assert.deepEqual(await writePromise, { ok: true })
  assert.equal(getInFlightAdminWriteCount(), 0)
})

test('advanceAdminSessionGeneration suppresses stale write results, errors, and 401/403 events without leaking', async t => {
  const originalFetch = globalThis.fetch
  const originalWindow = globalThis.window
  const dispatched = []
  globalThis.window = {
    location: { origin: 'https://admin.example' },
    dispatchEvent(event) {
      dispatched.push(event.type)
      return true
    },
  }
  t.after(() => {
    globalThis.fetch = originalFetch
    globalThis.window = originalWindow
  })

  const resolvers = []
  globalThis.fetch = () => new Promise((resolve, reject) => {
    resolvers.push({ resolve, reject })
  })

  let settled = 0
  const onSettle = () => { settled += 1 }
  const okWrite = adminFetch('/api/admin/orders/ord_1/refund', { method: 'POST', body: { reason: 'ok' } }).then(onSettle, onSettle)
  const deniedWrite = adminFetch('/api/admin/credits/adjust', { method: 'POST', body: { delta: 50 } }).then(onSettle, onSettle)
  const failedWrite = adminFetch('/api/admin/users/u1/roles', { method: 'POST', body: { roleId: 'r1' } }).then(onSettle, onSettle)
  assert.equal(getInFlightAdminWriteCount(), 3)

  const abandoned = advanceAdminSessionGeneration()
  assert.equal(abandoned, 3)
  assert.equal(getInFlightAdminWriteCount(), 0)
  // Advancing again immediately reports 0 so duplicate notices are never emitted.
  assert.equal(advanceAdminSessionGeneration(), 0)

  // Resolve all three stale writes: 200 success, 401 session lost, and network rejection.
  resolvers[0].resolve(new Response(JSON.stringify({ refundRef: 're_secret_1', reclaimedUnits: 99 }), { status: 200 }))
  resolvers[1].resolve(new Response(JSON.stringify({ error: 'unauthorized', status: 'denied' }), { status: 401 }))
  resolvers[2].reject(new TypeError('Failed to fetch'))

  await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(settled, 0, 'stale writes must never settle into the new session')
  assert.deepEqual(dispatched, [], 'stale 401/403 writes must never emit session lost or recheck events')
  void okWrite
  void deniedWrite
  void failedWrite
  void ADMIN_SESSION_LOST_EVENT
  void ADMIN_RECHECK_EVENT
})
