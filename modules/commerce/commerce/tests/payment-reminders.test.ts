import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ADAPTIVE_BASELINE_WINDOW_SECONDS,
  applyEvent,
  buildCheckoutReturnUrl,
  computeAdaptiveSilenceThreshold,
  DEFAULT_ORDER_REMINDER_LIMIT,
  deriveCancelReturnUrl,
  evaluateChannelWebhookHealth,
  evaluatePendingReturnReminders,
  evaluatePendingReturnRemindersPage,
  getPaymentRemindersReport,
  MAX_RETURN_LOOKBACK_DAYS,
  MAX_RETURN_LOOKBACK_SECONDS,
  PAYMENT_RETURN_EVENT_NAME,
  RECENT_HEALTHY_NOTICE_WINDOW_SECONDS,
  recordCheckoutReturn,
  resolveChannelHealthStatus,
  RETURN_REMINDER_DELAY_SECONDS,
  type BillingEnv,
  type Mode,
  type Order,
  type Provider,
} from '../../src/commerce/billing.ts'
import type { AdminDatabase } from '../../src/admin/control-plane/contracts.ts'
import { recordClientEvent } from '../../src/admin/events.ts'
import { getAdminFunnel } from '../../src/commerce/admin-service.ts'
import { commerceAdminOperations } from '../../src/commerce/admin-operations.ts'
import { AdminOperationRegistry } from '../../src/admin/control-plane/registry.ts'
import { executeAdminControlPlane } from '../../src/admin/control-plane/executor.ts'
import { commerce } from '../../src/commerce/worker.ts'
import { resolveCookiePrefix } from '../../src/commerce/cookie-name.ts'
import { fixture, origin, request, seedIdentity } from './fixture.ts'

async function seedBuyer(sqlite: ReturnType<typeof fixture>['sqlite'], suffix: string) {
  const { context, cookie } = await seedIdentity(sqlite, suffix)
  return { userId: context.userId, accountId: context.accountId, context, cookie }
}

function seedOrder(
  sqlite: ReturnType<typeof fixture>['sqlite'],
  {
    id,
    accountId,
    buyerId,
    provider,
    environment = 'test',
    status = 'open',
    kind = 'pack',
    sku = 'credits-100',
    units = 100,
    minorAmount = 1000,
    currency = 'USD',
    allowDiscount = 0,
    created = 1_700_000_000,
    checkoutRef = 'cs_' + id,
    merchantRef,
  }: {
    id: string
    accountId: string
    buyerId: string
    provider: Provider
    environment?: Mode
    status?: string
    kind?: 'pack' | 'subscription' | 'feature'
    sku?: string
    units?: number
    minorAmount?: number
    currency?: string
    allowDiscount?: number
    created?: number
    checkoutRef?: string | null
    merchantRef?: string
  },
) {
  sqlite
    .prepare(
      `INSERT INTO starter_orders(
        id, account_id, buyer_id, request_key, provider, environment, sku, product_ref, kind,
        units, minor_amount, currency, allow_discount, status, created, checkout_ref
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      accountId,
      buyerId,
      'req-' + id + '-pad000000000000',
      provider,
      environment,
      sku,
      'prod_' + sku,
      kind,
      units,
      minorAmount,
      currency,
      allowDiscount,
      status,
      created,
      checkoutRef,
    )
  if (merchantRef) {
    sqlite
      .prepare('INSERT INTO starter_order_merchants(order_id, merchant_ref) VALUES (?, ?)')
      .run(id, merchantRef)
  }
}

function ledgerSnapshot(sqlite: ReturnType<typeof fixture>['sqlite']) {
  const counts = (table: string) => Number((sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n)
  const orderStates = sqlite.prepare('SELECT id, status, revision FROM starter_orders ORDER BY id').all()
  return {
    charges: counts('starter_charges'),
    batches: counts('starter_credit_batches'),
    ledger: counts('starter_credit_ledger'),
    windows: counts('starter_active_service_windows'),
    events: counts('starter_payment_events'),
    orderStates,
  }
}

async function withNoOutboundFetch<T>(fn: () => Promise<T>): Promise<{ result: T; outboundCalls: number }> {
  const originalFetch = globalThis.fetch
  let outboundCalls = 0
  globalThis.fetch = (async () => {
    outboundCalls += 1
    throw new Error('Unexpected outbound fetch during payment reminder flow')
  }) as typeof fetch
  try {
    const result = await fn()
    return { result, outboundCalls }
  } finally {
    globalThis.fetch = originalFetch
  }
}

test('buildCheckoutReturnUrl and deriveCancelReturnUrl separate success/return from cancel across Stripe, Dodo, and Waffo', () => {
  const stripeSuccess = buildCheckoutReturnUrl(origin, 'zh', 'stripe', 'ord-stripe-1')
  const stripeCancel = deriveCancelReturnUrl(stripeSuccess)
  assert.equal(new URL(stripeSuccess).searchParams.get('checkout'), 'success')
  assert.equal(new URL(stripeSuccess).searchParams.get('provider'), 'stripe')
  assert.equal(new URL(stripeSuccess).searchParams.get('order'), 'ord-stripe-1')
  assert.equal(new URL(stripeCancel).searchParams.get('checkout'), 'cancel')

  const dodoReturn = buildCheckoutReturnUrl(origin, 'en', 'dodo', 'ord-dodo-1')
  const dodoCancel = deriveCancelReturnUrl(dodoReturn)
  assert.equal(new URL(dodoReturn).searchParams.get('checkout'), 'return')
  assert.equal(new URL(dodoCancel).searchParams.get('checkout'), 'cancel')

  const waffoSuccess = buildCheckoutReturnUrl(origin, 'ja', 'waffo', 'ord-waffo-1')
  assert.equal(new URL(waffoSuccess).searchParams.get('checkout'), 'success')
  assert.equal(new URL(waffoSuccess).searchParams.get('provider'), 'waffo')
})

test('Module 1 (channel health): sparse orders, single-buyer abandonment, short window, or plain open >30m never alert; real silence alerts, isolates envs/channels/merchants, and auto-recovers', async () => {
  const { sqlite, db, env } = fixture()
  try {
    const u1 = await seedBuyer(sqlite, 'ch1')
    const u2 = await seedBuyer(sqlite, 'ch2')
    const t0 = 1_700_000_000

    // 1. Plain open order older than 30 minutes (even 2 hours) + few orders => NO alert and NO order reminder.
    seedOrder(sqlite, { id: 'ord-open-old', accountId: u1.accountId, buyerId: u1.userId, provider: 'stripe', created: t0 - 7200 })
    seedOrder(sqlite, { id: 'ord-open-2', accountId: u2.accountId, buyerId: u2.userId, provider: 'stripe', created: t0 - 3600 })

    const sparse = await getPaymentRemindersReport(db, env, 'test', { nowSec: t0 })
    const stripeSparse = sparse.channels.find(c => c.provider === 'stripe')!
    assert.equal(stripeSparse.status, 'no_events_yet')
    assert.equal(stripeSparse.lastValidEventAt, null)
    assert.equal(stripeSparse.dedupeKey, null)
    assert.equal(sparse.orderReminders.length, 0)

    // 2. Concentrated abandonment by ONE single buyer (6 orders on Dodo, all u1) => does NOT trigger check_config.
    for (let i = 0; i < 6; i++) {
      seedOrder(sqlite, { id: `ord-dodo-single-${i}`, accountId: u1.accountId, buyerId: u1.userId, provider: 'dodo', created: t0 - 3600 + i * 60 })
    }
    const singleBuyer = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: t0 })
    assert.equal(singleBuyer.find(c => c.provider === 'dodo')!.status, 'no_events_yet')

    // 3. Enough orders across >=2 buyers but time span too short (only 10 minutes) => does NOT trigger.
    for (let i = 0; i < 5; i++) {
      const buyer = i % 2 === 0 ? u1 : u2
      seedOrder(sqlite, { id: `ord-waffo-short-${i}`, accountId: buyer.accountId, buyerId: buyer.userId, provider: 'waffo', created: t0 - 600 + i * 30 })
    }
    const shortSpan = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: t0 })
    assert.equal(shortSpan.find(c => c.provider === 'waffo')!.status, 'no_events_yet')

    // 4. Advance clock so Waffo span reaches >=30m (now = t0 + 1800) with 0 valid notifications => triggers check_config with stable dedupeKey.
    const tAlert = t0 + 1800
    const alert1 = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: tAlert })
    const waffoAlert = alert1.find(c => c.provider === 'waffo')!
    assert.equal(waffoAlert.status, 'check_config')
    assert.equal(waffoAlert.lastValidEventAt, null)
    assert.equal(waffoAlert.configHintOnly, true)
    assert.ok(waffoAlert.dedupeKey)
    // Repeating the evaluation produces the exact same dedupeKey (no duplicate alert storm).
    const alert2 = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: tAlert + 120 })
    assert.equal(alert2.find(c => c.provider === 'waffo')!.dedupeKey, waffoAlert.dedupeKey)

    // 5. Environment isolation: a valid LIVE Waffo event must NOT silence TEST Waffo alert.
    sqlite.prepare("INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('waffo', 'live', 'evt_live_1', ?)").run(tAlert + 10)
    const stillAlert = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: tAlert + 20 })
    assert.equal(stillAlert.find(c => c.provider === 'waffo')!.status, 'check_config')

    // 6. Invalid webhook (signature rejected by adapter) does NOT write starter_payment_events and does NOT clear the alert.
    const badReq = new Request(origin + '/api/commerce/webhooks/waffo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    const badRes = await commerce(badReq, env, () => ({
      waffo: {
        id: 'waffo',
        async create() { throw new Error('unused') },
        async read() { throw Object.assign(new Error('invalid_signature'), { status: 400 }) },
        async portal() { throw new Error('unused') },
      },
    }))
    assert.ok(badRes.status >= 400)
    const afterInvalid = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: tAlert + 30 })
    assert.equal(afterInvalid.find(c => c.provider === 'waffo')!.status, 'check_config')

    // 7. A late valid TEST Waffo notification arrives => immediately recovers to healthy and records lastValidEventAt.
    sqlite.prepare("INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('waffo', 'test', 'evt_test_late', ?)").run(tAlert + 60)
    const recovered = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: tAlert + 90 })
    const waffoHealthy = recovered.find(c => c.provider === 'waffo')!
    assert.equal(waffoHealthy.status, 'healthy')
    assert.equal(waffoHealthy.lastValidEventAt, tAlert + 60)
    assert.equal(waffoHealthy.dedupeKey, null)

    // 8. Merchant-scoped isolation: two distinct merchants on Stripe in same env are tracked separately.
    for (let i = 0; i < 5; i++) {
      const buyer = i % 2 === 0 ? u1 : u2
      seedOrder(sqlite, { id: `ord-st-mA-${i}`, accountId: buyer.accountId, buyerId: buyer.userId, provider: 'stripe', created: tAlert - 2400 + i * 30, merchantRef: 'm_alpha' })
      seedOrder(sqlite, { id: `ord-st-mB-${i}`, accountId: buyer.accountId, buyerId: buyer.userId, provider: 'stripe', created: tAlert - 2400 + i * 30, merchantRef: 'm_beta' })
    }
    // Valid event arrives only for m_alpha; m_beta must still report check_config.
    sqlite.prepare("INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('stripe', 'test', 'evt_alpha_1', ?)").run(tAlert)
    sqlite.prepare("INSERT INTO starter_payment_event_details(provider, environment, event_ref, details, recorded_at) VALUES ('stripe', 'test', 'evt_alpha_1', ?, ?)").run(
      JSON.stringify({ orderId: 'ord-st-mA-0' }),
      new Date(tAlert * 1000).toISOString(),
    )
    const scoped = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: tAlert + 10 })
    const alpha = scoped.find(c => c.provider === 'stripe' && c.merchantScope === 'm_alpha')!
    const beta = scoped.find(c => c.provider === 'stripe' && c.merchantScope === 'm_beta')!
    assert.equal(alpha.status, 'healthy')
    assert.equal(beta.status, 'check_config')
  } finally {
    sqlite.close()
  }
})

test('Module 2 (per-order return): 9m59s vs 10m00s, repeated returns do not reset clock, late webhook clears reminder with <=1 credit grant, zero outbound calls, zero ledger writes', async () => {
  const { sqlite, db, env } = fixture()
  try {
    const buyer = await seedBuyer(sqlite, 'ret1')
    const catalogEnv: BillingEnv = {
      ...env,
      COMMERCE_CATALOG: JSON.stringify({
        defaultProvider: 'waffo',
        products: [
          { sku: 'credits-100', kind: 'pack', units: 100, amount: 1000, currency: 'USD', refs: { waffo: 'prod_credits-100', dodo: 'prod_credits-100', stripe: 'prod_credits-100' } },
          { sku: 'pro-monthly', kind: 'subscription', units: 500, amount: 2900, currency: 'EUR', discount: true, refs: { stripe: 'prod_pro-monthly', dodo: 'prod_pro-monthly', waffo: 'prod_pro-monthly' } },
        ],
      }),
    }

    const tCreated = 1_700_010_000
    const tFirstReturn = tCreated + 120
    seedOrder(sqlite, {
      id: 'ord-waffo-done',
      accountId: buyer.accountId,
      buyerId: buyer.userId,
      provider: 'waffo',
      created: tCreated,
      allowDiscount: 1,
    })
    // Waffo buyer who did NOT click Done -> never returns, must never get a per-order reminder.
    seedOrder(sqlite, {
      id: 'ord-waffo-no-done',
      accountId: buyer.accountId,
      buyerId: buyer.userId,
      provider: 'waffo',
      created: tCreated,
    })
    // Subscription + EUR currency + discount on Stripe + Dodo processing (delayed payment) => both reminder-only.
    seedOrder(sqlite, {
      id: 'ord-stripe-sub',
      accountId: buyer.accountId,
      buyerId: buyer.userId,
      provider: 'stripe',
      kind: 'subscription',
      sku: 'pro-monthly',
      units: 500,
      minorAmount: 2900,
      currency: 'EUR',
      allowDiscount: 1,
      created: tCreated,
    })
    seedOrder(sqlite, {
      id: 'ord-dodo-delayed',
      accountId: buyer.accountId,
      buyerId: buyer.userId,
      provider: 'dodo',
      created: tCreated,
    })

    const before = ledgerSnapshot(sqlite)
    const context = buyer.context

    const { outboundCalls } = await withNoOutboundFetch(async () => {
      // First eligible Waffo Done return, Stripe success return, Dodo processing return.
      const r1 = await recordCheckoutReturn(db, catalogEnv, context, { orderId: 'ord-waffo-done', provider: 'waffo', outcome: 'success' }, tFirstReturn)
      assert.equal(r1.recorded, true)
      assert.equal(r1.firstReturnAt, tFirstReturn)

      // Repeated return 5 minutes later MUST NOT delay the original first-return clock.
      const rDup = await recordCheckoutReturn(db, catalogEnv, context, { orderId: 'ord-waffo-done', provider: 'waffo', outcome: 'success' }, tFirstReturn + 300)
      assert.equal(rDup.recorded, false)
      assert.equal(rDup.duplicate, true)
      assert.equal(rDup.firstReturnAt, tFirstReturn)

      const rStripe = await recordCheckoutReturn(db, catalogEnv, context, { orderId: 'ord-stripe-sub', provider: 'stripe', outcome: 'success' }, tFirstReturn)
      assert.equal(rStripe.recorded, true)

      const rDodo = await recordCheckoutReturn(db, catalogEnv, context, { orderId: 'ord-dodo-delayed', provider: 'dodo', outcome: 'return', status: 'processing' }, tFirstReturn)
      assert.equal(rDodo.recorded, true)

      // At 9m59s (599s), NONE of the orders may trigger a reminder.
      const at599 = await evaluatePendingReturnReminders(db, 'test', { nowSec: tFirstReturn + RETURN_REMINDER_DELAY_SECONDS - 1 })
      assert.equal(at599.length, 0)

      // At exactly 10m00s (600s), all 3 returned orders trigger once each; Waffo no-Done order NEVER appears.
      const at600 = await evaluatePendingReturnReminders(db, 'test', { nowSec: tFirstReturn + RETURN_REMINDER_DELAY_SECONDS })
      const ids = at600.map(r => r.orderId).sort()
      assert.deepEqual(ids, ['ord-dodo-delayed', 'ord-stripe-sub', 'ord-waffo-done'])
      assert.equal(at600.find(r => r.orderId === 'ord-waffo-done')!.elapsedSeconds, 600)
      assert.equal(at600.find(r => r.orderId === 'ord-dodo-delayed')!.returnKind, 'dodo_processing')
      assert.equal(at600.find(r => r.orderId === 'ord-stripe-sub')!.currency, 'EUR')
      assert.equal(at600.find(r => r.orderId === 'ord-stripe-sub')!.kind, 'subscription')
      assert.equal(at600.some(r => r.orderId === 'ord-waffo-no-done'), false)

      // Confirm Dodo detail_json stores only minimal clue (no raw query string).
      const storedRow = sqlite.prepare("SELECT detail_json FROM starter_user_events WHERE id = 'pay_return:test:ord-dodo-delayed'").get() as { detail_json: string }
      const parsedDetail = JSON.parse(storedRow.detail_json)
      assert.deepEqual(Object.keys(parsedDetail).sort(), ['environment', 'orderId', 'provider', 'returnKind'])
    })

    // Zero outbound requests & ZERO ledger/order mutations during the entire reminder flow!
    assert.equal(outboundCalls, 0)
    assert.deepEqual(ledgerSnapshot(sqlite), before)

    // Late webhook arrives for ord-waffo-done (and is replayed once) => grants credits AT MOST ONCE and auto-clears reminder!
    const orderRow = sqlite.prepare("SELECT * FROM starter_orders WHERE id = 'ord-waffo-done'").get() as unknown as Order
    const { paymentProof } = await import('../../src/commerce/billing/catalog.ts')
    const proof = await paymentProof(catalogEnv, orderRow)
    const validEvent = {
      type: 'payment' as const,
      order: { id: 'ord-waffo-done', proof },
      product: 'prod_credits-100',
      productSku: 'credits-100',
      payment: 'pay_waffo_late_1',
      cycle: 'one',
      currency: 'USD',
      amount: 1000,
      list: 1000,
      due: 1000,
      customer: buyer.accountId,
    }
    await applyEvent(db, catalogEnv, 'waffo', 'test', 'order.completed:evt_late_1', validEvent)
    // Duplicate / resent delivery of the same webhook MUST grant at most once.
    await applyEvent(db, catalogEnv, 'waffo', 'test', 'order.completed:evt_late_1', validEvent)

    const grants = sqlite.prepare("SELECT COUNT(*) AS n FROM starter_credit_ledger WHERE action = 'grant'").get() as { n: number }
    assert.equal(Number(grants.n), 1)

    const afterSettle = await evaluatePendingReturnReminders(db, 'test', { nowSec: tFirstReturn + 900 })
    assert.equal(afterSettle.some(r => r.orderId === 'ord-waffo-done'), false)
    assert.deepEqual(afterSettle.map(r => r.orderId).sort(), ['ord-dodo-delayed', 'ord-stripe-sub'])
  } finally {
    sqlite.close()
  }
})

test('Security & edge boundaries: unauthorized, View-As, cross-account, different team, wrong env, cancel, failed, uncreated checkout, ambiguous binding, and early refund never trigger', async () => {
  const { sqlite, db, env } = fixture()
  try {
    const ownerA = await seedBuyer(sqlite, 'secA')
    const ownerB = await seedBuyer(sqlite, 'secB')
    // Seed a separate team account owned by ownerB.
    const teamBId = crypto.randomUUID()
    sqlite.prepare("INSERT INTO starter_accounts(id, kind, personal_user) VALUES (?, 'team', NULL)").run(teamBId)
    sqlite.prepare("INSERT INTO starter_members(account_id, user_id, role) VALUES (?, ?, 'owner')").run(teamBId, ownerB.userId)
    sqlite.prepare("INSERT INTO starter_members(account_id, user_id, role) VALUES (?, ?, 'member')").run(teamBId, ownerA.userId)

    const t0 = 1_700_020_000
    seedOrder(sqlite, { id: 'ord-a-ok', accountId: ownerA.accountId, buyerId: ownerA.userId, provider: 'stripe', created: t0 })
    seedOrder(sqlite, { id: 'ord-b-team', accountId: teamBId, buyerId: ownerB.userId, provider: 'stripe', created: t0 })
    seedOrder(sqlite, { id: 'ord-live-only', accountId: ownerA.accountId, buyerId: ownerA.userId, provider: 'stripe', environment: 'live', created: t0 })
    seedOrder(sqlite, { id: 'ord-no-checkout', accountId: ownerA.accountId, buyerId: ownerA.userId, provider: 'stripe', checkoutRef: null, created: t0 })
    seedOrder(sqlite, { id: 'ord-dodo-fail', accountId: ownerA.accountId, buyerId: ownerA.userId, provider: 'dodo', created: t0 })
    seedOrder(sqlite, { id: 'ord-refunded-first', accountId: ownerA.accountId, buyerId: ownerA.userId, provider: 'stripe', created: t0 })
    sqlite.prepare(
      "INSERT INTO starter_early_refunds(provider, environment, payment_ref, refund_ref, order_id, amount_minor, currency, event_ref, recorded_at) VALUES ('stripe', 'test', 'pi_early_1', 're_early_1', 'ord-refunded-first', 1000, 'USD', 'evt_early_1', ?)",
    ).run(t0 + 10)

    const ctxA = ownerA.context
    const ctxB = ownerB.context
    const ctxATeamMember = { ...ownerA.context, accountId: teamBId, role: 'member' as const, kind: 'team' as const }
    const ctxViewAs = { ...ctxA, source: 'view_as' as const }

    const before = ledgerSnapshot(sqlite)
    const { outboundCalls } = await withNoOutboundFetch(async () => {
      // 1. Unauthenticated HTTP call rejected with 401.
      const unauthRes = await commerce(request('checkout/return', { orderId: 'ord-a-ok', provider: 'stripe', outcome: 'success' }), env)
      assert.equal(unauthRes.status, 401)

      // 2. View-As (impersonation) rejected both in domain function and HTTP layer.
      assert.equal((await recordCheckoutReturn(db, env, ctxViewAs, { orderId: 'ord-a-ok', provider: 'stripe', outcome: 'success' }, t0 + 20)).recorded, false)
      const viewAsHttp = await commerce(
        new Request(origin + '/api/commerce/checkout/return', {
          method: 'POST',
          headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: `${resolveCookiePrefix(env, new URL(origin))}_view_as=fake-token` },
          body: JSON.stringify({ orderId: 'ord-a-ok', provider: 'stripe', outcome: 'success' }),
        }),
        env,
      )
      assert.equal(viewAsHttp.status, 403)

      // 3. Cross-account (ownerB trying ownerA's order) & different team (member trying teamB's order) => silent false, no leak.
      assert.equal((await recordCheckoutReturn(db, env, ctxB, { orderId: 'ord-a-ok', provider: 'stripe', outcome: 'success' }, t0 + 20)).recorded, false)
      assert.equal((await recordCheckoutReturn(db, env, ctxATeamMember, { orderId: 'ord-b-team', provider: 'stripe', outcome: 'success' }, t0 + 20)).recorded, false)

      // 4. Wrong environment (live order returned to test env) => rejected.
      assert.equal((await recordCheckoutReturn(db, env, ctxA, { orderId: 'ord-live-only', provider: 'stripe', outcome: 'success' }, t0 + 20)).recorded, false)

      // 5. Cancel return, failed return, plain refresh (no outcome), Dodo failed/missing status, wrong provider hint => all rejected.
      assert.equal((await recordCheckoutReturn(db, env, ctxA, { orderId: 'ord-a-ok', provider: 'stripe', outcome: 'cancel' }, t0 + 20)).recorded, false)
      assert.equal((await recordCheckoutReturn(db, env, ctxA, { orderId: 'ord-a-ok', provider: 'stripe', outcome: 'failed' }, t0 + 20)).recorded, false)
      assert.equal((await recordCheckoutReturn(db, env, ctxA, { orderId: 'ord-a-ok', provider: 'stripe', outcome: '' }, t0 + 20)).recorded, false)
      assert.equal((await recordCheckoutReturn(db, env, ctxA, { orderId: 'ord-a-ok', provider: 'dodo', outcome: 'success', status: 'succeeded' }, t0 + 20)).recorded, false)
      assert.equal((await recordCheckoutReturn(db, env, ctxA, { orderId: 'ord-dodo-fail', provider: 'dodo', outcome: 'return', status: 'failed' }, t0 + 20)).recorded, false)
      assert.equal((await recordCheckoutReturn(db, env, ctxA, { orderId: 'ord-dodo-fail', provider: 'dodo', outcome: 'return' }, t0 + 20)).recorded, false)

      // 6. Order with no checkout_ref (forged/not started), forged unknown orderId, or already early-refunded => all rejected.
      assert.equal((await recordCheckoutReturn(db, env, ctxA, { orderId: 'ord-no-checkout', provider: 'stripe', outcome: 'success' }, t0 + 20)).recorded, false)
      assert.equal((await recordCheckoutReturn(db, env, ctxA, { orderId: 'ord-nonexistent-999', provider: 'stripe', outcome: 'success' }, t0 + 20)).recorded, false)
      assert.equal((await recordCheckoutReturn(db, env, ctxA, { orderId: 'ord-refunded-first', provider: 'stripe', outcome: 'success' }, t0 + 20)).recorded, false)

      // 7. Even after 1 hour, zero reminders should exist.
      const reminders = await evaluatePendingReturnReminders(db, 'test', { nowSec: t0 + 3600 })
      assert.equal(reminders.length, 0)
    })

    assert.equal(outboundCalls, 0)
    assert.deepEqual(ledgerSnapshot(sqlite), before)
  } finally {
    sqlite.close()
  }
})

test('Admin control plane exposes GET /api/admin/orders/payment-reminders gated by existing admin.orders.read capability', async () => {
  const { sqlite, db, env } = fixture()
  try {
    const op = commerceAdminOperations.find(entry => entry.id === 'orders.payment_reminders.get')
    assert.ok(op, 'orders.payment_reminders.get operation must be registered')
    assert.equal(op.mode, 'read')
    assert.equal(op.capability, 'admin.orders.read')
    assert.equal(op.http.method, 'GET')
    assert.equal(op.http.path, '/api/admin/orders/payment-reminders')
    // Must be registered BEFORE /api/admin/orders/:id so path matching never captures "payment-reminders" as :id.
    const reminderIdx = commerceAdminOperations.findIndex(e => e.id === 'orders.payment_reminders.get')
    const orderGetIdx = commerceAdminOperations.findIndex(e => e.id === 'orders.get')
    assert.ok(reminderIdx >= 0 && orderGetIdx > reminderIdx)

    const registry = new AdminOperationRegistry()
    for (const entry of commerceAdminOperations) registry.register(entry)

    // Principal WITHOUT admin.orders.read must be rejected (403).
    await assert.rejects(
      () =>
        executeAdminControlPlane({
          registry,
          operationId: 'orders.payment_reminders.get',
          input: {},
          channel: 'http',
          db: db as unknown as AdminDatabase,
          env: env as unknown as Record<string, unknown>,
          environment: 'test',
          principal: {
            kind: 'human_admin',
            actorId: 'admin:blog-only',
            userId: 'u-blog',
            roles: ['editor'],
            capabilities: new Set(['admin.access', 'admin.blog.read']),
            authMethod: 'session',
            isEnvOwner: false,
          },
          nowEpoch: 1_700_050_000,
        }),
      (err: unknown) => typeof err === 'object' && err !== null && 'status' in err && (err as { status: unknown }).status === 403,
    )

    // Principal WITH admin.orders.read succeeds read-only.
    const execRes = await executeAdminControlPlane({
      registry,
      operationId: 'orders.payment_reminders.get',
      input: {},
      channel: 'http',
      db: db as unknown as AdminDatabase,
      env: env as unknown as Record<string, unknown>,
      environment: 'test',
      principal: {
        kind: 'human_admin',
        actorId: 'admin:viewer',
        userId: 'u-viewer',
        roles: ['viewer'],
        capabilities: new Set(['admin.access', 'admin.orders.read']),
        authMethod: 'session',
        isEnvOwner: false,
      },
      nowEpoch: 1_700_050_000,
    })

    const report = execRes.data as Awaited<ReturnType<typeof getPaymentRemindersReport>>
    assert.equal(report.environment, 'test')
    assert.deepEqual(report.channels.map(c => c.provider), ['waffo', 'dodo', 'stripe'])
    assert.equal(report.thresholds.delaySeconds, 600)
  } finally {
    sqlite.close()
  }
})

test('client /api/events/track cannot forge return events, funnel activated excludes payment_return_observed, disputed/reviewed/stale orders never false-alert, and EXPLAIN plans stay indexed', async () => {
  const { sqlite, db, env } = fixture()
  try {
    const buyer = await seedBuyer(sqlite, 'sg5')
    const t0 = 1_700_100_000

    // Seed attribution row so getAdminFunnel counts this user in the cohort.
    sqlite.prepare('INSERT INTO starter_user_attributions(user_id, created_at) VALUES (?, ?)').run(buyer.userId, t0 - 300)

    // 1. Client track API (/api/events/track -> recordClientEvent) MUST reject payment_return_observed.
    const forgedTrack = await recordClientEvent(db as unknown as AdminDatabase, {
      userId: buyer.userId,
      accountId: buyer.accountId,
      eventName: PAYMENT_RETURN_EVENT_NAME,
      detail: { orderId: 'ord-forged' },
      nowSec: t0,
    })
    assert.equal(forgedTrack.ok, false)
    assert.equal(forgedTrack.reason, 'event_not_allowed')

    // 2. Server-recorded payment_return_observed MUST NOT pollute admin funnel `activated` counts.
    seedOrder(sqlite, { id: 'ord-funnel-check', accountId: buyer.accountId, buyerId: buyer.userId, provider: 'stripe', created: t0 })
    const rec = await recordCheckoutReturn(db, env, buyer.context, { orderId: 'ord-funnel-check', provider: 'stripe', outcome: 'success' }, t0 + 10)
    assert.equal(rec.recorded, true)

    const funnel = await getAdminFunnel(
      db as unknown as AdminDatabase,
      env as unknown as BillingEnv & Record<string, unknown>,
      'test',
      { days: 7, localOnly: true },
      globalThis.fetch,
      t0 + 60,
    )
    assert.equal(funnel.steps.find(s => s.key === 'signups')?.count, 1)
    assert.equal(funnel.steps.find(s => s.key === 'active')?.count, 0)
    assert.equal(funnel.breakdown.reduce((sum, row) => sum + row.activated, 0), 0)

    // 3. Disputed (even charge_id IS NULL / pre-payment dispute) & billing-reviewed open orders MUST NOT trigger reminders.
    seedOrder(sqlite, { id: 'ord-pre-dispute', accountId: buyer.accountId, buyerId: buyer.userId, provider: 'stripe', created: t0 })
    seedOrder(sqlite, { id: 'ord-in-review', accountId: buyer.accountId, buyerId: buyer.userId, provider: 'dodo', created: t0 })
    seedOrder(sqlite, { id: 'ord-stale-return', accountId: buyer.accountId, buyerId: buyer.userId, provider: 'waffo', created: t0 - MAX_RETURN_LOOKBACK_SECONDS - 3600 })

    // Record return BEFORE dispute / review arrives, then simulate pre-payment dispute & billing review arriving.
    assert.equal((await recordCheckoutReturn(db, env, buyer.context, { orderId: 'ord-pre-dispute', provider: 'stripe', outcome: 'success' }, t0 + 10)).recorded, true)
    assert.equal((await recordCheckoutReturn(db, env, buyer.context, { orderId: 'ord-in-review', provider: 'dodo', outcome: 'return', status: 'succeeded' }, t0 + 10)).recorded, true)
    assert.equal((await recordCheckoutReturn(db, env, buyer.context, { orderId: 'ord-stale-return', provider: 'waffo', outcome: 'success' }, t0 - MAX_RETURN_LOOKBACK_SECONDS - 100)).recorded, true)

    sqlite.prepare(
      `INSERT INTO starter_payment_disputes(
        provider, environment, payment_ref, dispute_ref, charge_id, order_id, account_id,
        status, stage, upstream_status, reclaim_applied, reclaimed_credits, shortfall_credits,
        upstream_at_ms, source_event_ref, created_at, updated_at
      ) VALUES ('stripe', 'test', 'pi_pre_1', 'dp_pre_1', NULL, 'ord-pre-dispute', ?, 'open', 'formal', 'needs_response', 0, 0, 0, ?, 'evt_dp_pre_1', ?, ?)`,
    ).run(buyer.accountId, (t0 + 20) * 1000, t0 + 20, t0 + 20)
    sqlite.prepare(
      `INSERT INTO starter_billing_reviews(provider, environment, event_ref, order_id, reason, created)
       VALUES ('dodo', 'test', 'evt_rev_1', 'ord-in-review', 'amount_mismatch', ?)`,
    ).run(t0 + 20)

    // Subsequent return attempts for already disputed/reviewed orders are also refused.
    seedOrder(sqlite, { id: 'ord-dispute-case-only', accountId: buyer.accountId, buyerId: buyer.userId, provider: 'stripe', created: t0 })
    sqlite.prepare(
      `INSERT INTO starter_dispute_cases(
        provider, environment, payment_ref, dispute_ref, charge_id, order_id, account_id,
        status, stage, source_event_ref, upstream_at_ms, legacy, adopted, reclaim_applied
      ) VALUES ('stripe', 'test', 'pi_dc_1', 'dp_dc_1', NULL, 'ord-dispute-case-only', ?, 'open', 'formal', 'evt_dc_1', ?, 1, 0, 0)`,
    ).run(buyer.accountId, (t0 + 20) * 1000)
    assert.equal((await recordCheckoutReturn(db, env, buyer.context, { orderId: 'ord-dispute-case-only', provider: 'stripe', outcome: 'success' }, t0 + 30)).recorded, false)

    // At t0 + 700 (>10m): ONLY ord-funnel-check appears; pre-dispute, in-review, and >14d stale returns are all suppressed.
    const active = await evaluatePendingReturnReminders(db, 'test', { nowSec: t0 + 700 })
    assert.deepEqual(active.map(r => r.orderId), ['ord-funnel-check'])

    // 4. Verify EXPLAIN QUERY PLAN uses starter_orders_recent for channel orders and zero full table SCANs in return reminders.
    const q1Plan = sqlite.prepare(
      `EXPLAIN QUERY PLAN
       SELECT o.provider, COALESCE(m.merchant_ref, ''), COUNT(*), COUNT(DISTINCT o.buyer_id), MIN(o.created)
         FROM starter_orders o LEFT JOIN starter_order_merchants m ON m.order_id = o.id
        WHERE o.created >= ? AND o.created <= ? AND +o.environment = 'test'
          AND +o.provider IN ('waffo', 'dodo', 'stripe') AND o.checkout_ref IS NOT NULL
        GROUP BY o.provider, COALESCE(m.merchant_ref, '')`,
    ).all(t0 - 21600, t0 + 700) as Array<{ detail: string }>
    assert.ok(q1Plan.some(row => row.detail.includes('starter_orders_recent')), JSON.stringify(q1Plan))
    assert.equal(q1Plan.some(row => /\bSCAN\b/.test(row.detail)), false, JSON.stringify(q1Plan))

    const q4Plan = sqlite.prepare(
      `EXPLAIN QUERY PLAN
       SELECT o.id FROM starter_user_events e
       JOIN starter_orders o ON o.id = json_extract(e.detail_json, '$.orderId')
        AND o.account_id = e.account_id AND o.buyer_id = e.user_id AND o.environment = 'test'
      WHERE e.event_name = 'payment_return_observed' AND e.source = 'server'
        AND e.created_at >= ? AND e.created_at <= ?
        AND o.status = 'open' AND o.provider IN ('waffo', 'dodo', 'stripe') AND o.checkout_ref IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM starter_billing_reviews br
          LEFT JOIN starter_review_resolutions rr
            ON rr.kind = 'exception' AND rr.provider = br.provider AND rr.environment = br.environment AND rr.ref = br.event_ref
          WHERE br.provider = o.provider AND br.environment = o.environment AND br.order_id = o.id AND rr.resolved_at IS NULL
        )
        AND NOT EXISTS (SELECT 1 FROM starter_payment_disputes d WHERE d.provider = o.provider AND d.environment = o.environment AND d.order_id = o.id)
        AND NOT EXISTS (SELECT 1 FROM starter_payment_disputes d WHERE d.provider = o.provider AND d.environment = o.environment AND d.payment_ref IN (o.checkout_ref, o.id))
        AND NOT EXISTS (SELECT 1 FROM starter_dispute_cases dc WHERE dc.provider = o.provider AND dc.environment = o.environment AND dc.order_id = o.id)
        AND NOT EXISTS (SELECT 1 FROM starter_dispute_cases dc WHERE dc.provider = o.provider AND dc.environment = o.environment AND dc.payment_ref IN (o.checkout_ref, o.id))
      ORDER BY e.created_at DESC LIMIT 50`,
    ).all(t0 - MAX_RETURN_LOOKBACK_SECONDS, t0 + 100) as Array<{ detail: string }>
    assert.ok(q4Plan.some(row => row.detail.includes('idx_starter_user_events_name_time')), JSON.stringify(q4Plan))
    assert.ok(q4Plan.some(row => row.detail.includes('starter_billing_reviews_order')), JSON.stringify(q4Plan))
    assert.ok(q4Plan.some(row => row.detail.includes('starter_payment_disputes_order')), JSON.stringify(q4Plan))
    assert.ok(q4Plan.some(row => row.detail.includes('starter_dispute_cases_order')), JSON.stringify(q4Plan))
    assert.equal(q4Plan.some(row => /\bSCAN\b/.test(row.detail)), false, JSON.stringify(q4Plan))
    assert.equal(q4Plan.some(row => /TEMP B-TREE/.test(row.detail)), false, JSON.stringify(q4Plan))

    const q2LatestPlan = sqlite.prepare(
      `EXPLAIN QUERY PLAN
       SELECT received FROM starter_payment_events
        WHERE environment = 'test' AND provider = 'stripe'
        ORDER BY received DESC LIMIT 1`,
    ).all() as Array<{ detail: string }>
    assert.ok(
      q2LatestPlan.some(row => row.detail.includes('COVERING INDEX starter_payment_events_env_provider_received')),
      JSON.stringify(q2LatestPlan),
    )
    assert.equal(q2LatestPlan.some(row => /TEMP B-TREE|\bSCAN\b/.test(row.detail)), false, JSON.stringify(q2LatestPlan))

    const q2WindowPlan = sqlite.prepare(
      `EXPLAIN QUERY PLAN
       SELECT COUNT(*) FROM starter_payment_events
        WHERE environment = 'test' AND provider = 'stripe' AND received >= ? AND received <= ?`,
    ).all(t0 - 21600, t0 + 700) as Array<{ detail: string }>
    assert.ok(
      q2WindowPlan.some(row => row.detail.includes('COVERING INDEX starter_payment_events_env_provider_received')),
      JSON.stringify(q2WindowPlan),
    )
  } finally {
    sqlite.close()
  }
})

test('resolved billing reviews resurface unsettled orders, 50-item cap reports exact totalCount, and recent 7-day healthy channels never false-warn on abandoned checkouts', async () => {
  const { sqlite, db, env } = fixture()
  try {
    const u1 = await seedBuyer(sqlite, 'sgimp1')
    const u2 = await seedBuyer(sqlite, 'sgimp2')
    const t0 = 1_700_200_000

    // 1. Suggestion 3: An unsettled open order with an UNRESOLVED review is suppressed,
    //    but once the owner resolves that review in starter_review_resolutions, it reappears
    //    in reminders AND allows recording a return again if still unsettled.
    seedOrder(sqlite, { id: 'ord-rev-resurface', accountId: u1.accountId, buyerId: u1.userId, provider: 'stripe', created: t0 })
    assert.equal(
      (await recordCheckoutReturn(db, env, u1.context, { orderId: 'ord-rev-resurface', provider: 'stripe', outcome: 'success' }, t0 + 10)).recorded,
      true,
    )
    sqlite.prepare(
      `INSERT INTO starter_billing_reviews(provider, environment, event_ref, order_id, reason, created)
       VALUES ('stripe', 'test', 'evt_rev_resurface', 'ord-rev-resurface', 'amount_mismatch', ?)`,
    ).run(t0 + 20)
    assert.equal((await evaluatePendingReturnReminders(db, 'test', { nowSec: t0 + 700 })).length, 0)

    // Mark review as resolved while the order is still open with zero charges/entitlements.
    sqlite.prepare(
      `INSERT INTO starter_review_resolutions(kind, provider, environment, ref, resolved_at, resolved_by, note)
       VALUES ('exception', 'stripe', 'test', 'evt_rev_resurface', ?, 'admin:owner', 'checked')`,
    ).run(t0 + 100)
    const resurfaced = await evaluatePendingReturnReminders(db, 'test', { nowSec: t0 + 700 })
    assert.deepEqual(resurfaced.map(r => r.orderId), ['ord-rev-resurface'])

    // Also verify write side allows recording return after a review has been resolved.
    seedOrder(sqlite, { id: 'ord-rev-write-ok', accountId: u1.accountId, buyerId: u1.userId, provider: 'stripe', created: t0 })
    sqlite.prepare(
      `INSERT INTO starter_billing_reviews(provider, environment, event_ref, order_id, reason, created)
       VALUES ('stripe', 'test', 'evt_rev_w', 'ord-rev-write-ok', 'amount_mismatch', ?)`,
    ).run(t0 + 15)
    assert.equal(
      (await recordCheckoutReturn(db, env, u1.context, { orderId: 'ord-rev-write-ok', provider: 'stripe', outcome: 'success' }, t0 + 20)).recorded,
      false,
    )
    sqlite.prepare(
      `INSERT INTO starter_review_resolutions(kind, provider, environment, ref, resolved_at, resolved_by, note)
       VALUES ('exception', 'stripe', 'test', 'evt_rev_w', ?, 'admin:owner', 'resolved')`,
    ).run(t0 + 30)
    assert.equal(
      (await recordCheckoutReturn(db, env, u1.context, { orderId: 'ord-rev-write-ok', provider: 'stripe', outcome: 'success' }, t0 + 40)).recorded,
      true,
    )

    // 2. Suggestion 5: A channel that received a valid notice 8 hours ago (within 7 days) +
    //    5 unpaid checkouts from 2 buyers in the last 6 hours MUST stay healthy (no yellow warning).
    sqlite.prepare(
      "INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('dodo', 'test', 'evt_dodo_8h_ago', ?)",
    ).run(t0 - 8 * 3600)
    for (let i = 0; i < 6; i++) {
      const b = i % 2 === 0 ? u1 : u2
      seedOrder(sqlite, { id: `ord-dodo-aband-${i}`, accountId: b.accountId, buyerId: b.userId, provider: 'dodo', created: t0 - 3600 + i * 60 })
    }
    // Meanwhile Waffo has NEVER received a valid notice and has 5 unpaid checkouts across 2 buyers >=30m => check_config.
    for (let i = 0; i < 5; i++) {
      const b = i % 2 === 0 ? u1 : u2
      seedOrder(sqlite, { id: `ord-waffo-never-${i}`, accountId: b.accountId, buyerId: b.userId, provider: 'waffo', created: t0 - 3600 + i * 60 })
    }
    const report = await getPaymentRemindersReport(db, env, 'test', { nowSec: t0 + 700 })
    const dodoCh = report.channels.find(c => c.provider === 'dodo')!
    const waffoCh = report.channels.find(c => c.provider === 'waffo')!
    assert.equal(dodoCh.status, 'healthy', 'Channel with valid notice 8h ago must NOT raise check_config from abandoned checkouts')
    assert.equal(dodoCh.dedupeKey, null)
    assert.equal(dodoCh.lastValidEventAt, t0 - 8 * 3600)
    assert.equal(waffoCh.status, 'check_config', 'Channel that has never received a notice must raise check_config')
    assert.ok(waffoCh.dedupeKey)

    // 3. Suggestion 4: 55 pending return reminders (> 50 default limit) report exact totalCount = 55,
    //    shownCount = 50, limit = 50, lookbackDays = 14, hasMore = true.
    for (let i = 0; i < 53; i++) {
      const oid = `ord-bulk-${String(i).padStart(2, '0')}`
      seedOrder(sqlite, { id: oid, accountId: u2.accountId, buyerId: u2.userId, provider: 'stripe', created: t0 })
      const rec = await recordCheckoutReturn(db, env, u2.context, { orderId: oid, provider: 'stripe', outcome: 'success' }, t0 + 10 + i)
      assert.equal(rec.recorded, true)
    }
    const page = await evaluatePendingReturnRemindersPage(db, 'test', { nowSec: t0 + 900 })
    assert.equal(page.limit, DEFAULT_ORDER_REMINDER_LIMIT)
    assert.equal(page.lookbackDays, MAX_RETURN_LOOKBACK_DAYS)
    assert.equal(page.shownCount, 50)
    assert.equal(page.items.length, 50)
    assert.equal(page.totalCount, 55)
    assert.equal(page.hasMore, true)

    const fullReport = await getPaymentRemindersReport(db, env, 'test', { nowSec: t0 + 900 })
    assert.deepEqual(fullReport.orderRemindersMeta, {
      totalCount: 55,
      shownCount: 50,
      limit: 50,
      lookbackDays: 14,
      hasMore: true,
    })
  } finally {
    sqlite.close()
  }
})

test('adaptive 30d silence threshold achieves 0 false alerts over 7 days, detects real outages promptly, suppresses 400d retired channels, preserves never-received/return reminders, and stays indexed', async () => {
  // Pure threshold formula checks
  assert.equal(computeAdaptiveSilenceThreshold(900, 90), 70, '30 orders/day & 3 notices/day => 10 * 7 = 70')
  assert.equal(computeAdaptiveSilenceThreshold(60, 30), 14, '50% conversion => 2 * 7 = 14')
  assert.equal(computeAdaptiveSilenceThreshold(10, 10), 10, 'Floor stays at 10')
  assert.equal(computeAdaptiveSilenceThreshold(100, 4), 30, '< 5 valid notices in 30d => fixed 30')
  assert.equal(computeAdaptiveSilenceThreshold(0, 0), 30, '0 valid notices in 30d => fixed 30')

  const { sqlite, db, env } = fixture()
  try {
    const buyers = await Promise.all(
      Array.from({ length: 40 }, (_, idx) => seedBuyer(sqlite, `r3b${idx}`)),
    )
    const baseDay0 = 1_715_000_000

    // -------------------------------------------------------------------------
    // 1. 7-day normal traffic simulation (30 checkouts/day, 3 valid notices/day)
    //    followed by a real webhook outage: verify 0 false alerts across 7 days
    //    and measure exact detection latency (~2.5 days, around 70th-78th order).
    // -------------------------------------------------------------------------
    const insertEvent = sqlite.prepare(
      'INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES (?, ?, ?, ?)',
    )
    // Seed 23 days of steady historical baseline (30 orders/day, 3 notices/day).
    for (let day = -23; day < 0; day++) {
      const dayStart = baseDay0 + day * 86400
      for (let i = 0; i < 30; i++) {
        const b = buyers[(day * 30 + i + 1000) % buyers.length]
        const ts = dayStart + Math.floor((i * 86400) / 30)
        seedOrder(sqlite, {
          id: `ord-sim-hist-${day}-${i}`,
          accountId: b.accountId,
          buyerId: b.userId,
          provider: 'stripe',
          created: ts,
        })
        // 3 buyers pay per day (every 10th checkout, ~8h apart)
        if (i === 4 || i === 14 || i === 24) {
          insertEvent.run('stripe', 'test', `evt-sim-hist-${day}-${i}`, ts + 15)
        }
      }
    }

    // Run 7 full days of live normal traffic (checking every 2 hours = 84 checks).
    let falseAlertsIn7Days = 0
    for (let day = 0; day < 7; day++) {
      const dayStart = baseDay0 + day * 86400
      for (let hour = 0; hour < 24; hour++) {
        const hourStart = dayStart + hour * 3600
        // Distribute 30 orders across 24 hours: hours 0..5 get 2 orders, hours 6..23 get 1 order (6*2 + 18*1 = 30).
        const countThisHour = hour < 6 ? 2 : 1
        for (let k = 0; k < countThisHour; k++) {
          const orderSeq = day * 30 + hour * 2 + k
          const b = buyers[orderSeq % buyers.length]
          const ts = hourStart + k * 1500
          seedOrder(sqlite, {
            id: `ord-sim-live-${day}-${hour}-${k}`,
            accountId: b.accountId,
            buyerId: b.userId,
            provider: 'stripe',
            created: ts,
          })
          // 3 valid payments per day at hours 4, 12, 20
          if ((hour === 4 || hour === 12 || hour === 20) && k === 0) {
            insertEvent.run('stripe', 'test', `evt-sim-live-${day}-${hour}`, ts + 20)
          }
        }
        if (hour % 2 === 1) {
          const evalNow = hourStart + 3500
          const channels = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: evalNow })
          const stripe = channels.find(c => c.provider === 'stripe')!
          if (stripe.status === 'check_config') falseAlertsIn7Days++
        }
      }
    }
    assert.equal(falseAlertsIn7Days, 0, '30 checkouts/day + 3 valid notices/day must produce 0 false alerts over 7 days')

    // Now cut off Stripe webhooks completely starting at day 7 while traffic continues at 30 checkouts/day.
    const outageStart = baseDay0 + 7 * 86400
    let detectedAtSec: number | null = null
    let detectedThreshold: number | undefined
    let ordersSinceOutage = 0
    for (let day = 7; day < 11 && detectedAtSec === null; day++) {
      const dayStart = baseDay0 + day * 86400
      for (let hour = 0; hour < 24 && detectedAtSec === null; hour++) {
        const hourStart = dayStart + hour * 3600
        const countThisHour = hour < 6 ? 2 : 1
        for (let k = 0; k < countThisHour; k++) {
          const b = buyers[(ordersSinceOutage++) % buyers.length]
          seedOrder(sqlite, {
            id: `ord-sim-outage-${day}-${hour}-${k}`,
            accountId: b.accountId,
            buyerId: b.userId,
            provider: 'stripe',
            created: hourStart + k * 1500,
          })
        }
        const evalNow = hourStart + 3500
        const channels = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: evalNow })
        const stripe = channels.find(c => c.provider === 'stripe')!
        if (stripe.status === 'check_config') {
          detectedAtSec = evalNow
          detectedThreshold = stripe.adaptiveThreshold
        }
      }
    }
    assert.ok(detectedAtSec !== null, 'Real webhook outage must be detected')
    const detectionDays = (detectedAtSec - outageStart) / 86400
    console.log(
      `[R3-7day-sim] falseAlertsIn7Days=${falseAlertsIn7Days} detectionDays=${detectionDays.toFixed(2)} adaptiveThreshold=${detectedThreshold} ordersSinceOutage=${ordersSinceOutage}`,
    )
    assert.ok(
      detectionDays >= 2.0 && detectionDays <= 3.0,
      `Expected ~2.5 day outage detection for 30/day & 3-notice/day baseline; got ${detectionDays.toFixed(2)} days (threshold=${detectedThreshold}, ordersSinceOutage=${ordersSinceOutage})`,
    )

    // Arrival of a single new valid notice clears the outage immediately.
    insertEvent.run('stripe', 'test', 'evt-sim-recovered', detectedAtSec + 10)
    const recoveredChannels = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: detectedAtSec + 30 })
    assert.equal(recoveredChannels.find(c => c.provider === 'stripe')!.status, 'healthy')

    // -------------------------------------------------------------------------
    // 2. 50% conversion site (Dodo): 20 baseline orders / 10 baseline valid notices
    //    within [lastValidEventAt - 30d, lastValidEventAt] =>
    //    adaptive threshold = max(10, ceil(2 * 7)) = 14 (13 healthy within 7d, 14 alerts).
    // -------------------------------------------------------------------------
    const t50 = baseDay0 + 20 * 86400
    const dodoLastNoticeAt = t50 - 2 * 86400
    for (let i = 0; i < 20; i++) {
      const b = buyers[i % buyers.length]
      const ts = dodoLastNoticeAt - (20 - i) * 3600
      seedOrder(sqlite, { id: `ord-dodo50-ok-${i}`, accountId: b.accountId, buyerId: b.userId, provider: 'dodo', created: ts })
      if (i % 2 === 1) {
        insertEvent.run('dodo', 'test', `evt-dodo50-ok-${i}`, i === 19 ? dodoLastNoticeAt : ts + 10)
      }
    }
    for (let i = 0; i < 13; i++) {
      const b = buyers[i % 7]
      seedOrder(sqlite, { id: `ord-dodo50-post-${i}`, accountId: b.accountId, buyerId: b.userId, provider: 'dodo', created: t50 - 7200 + i * 60 })
    }
    const dodoBefore14 = (await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: t50 })).find(c => c.provider === 'dodo')!
    assert.equal(dodoBefore14.baselineOrders30d, 20)
    assert.equal(dodoBefore14.baselineValidEvents30d, 10)
    assert.equal(dodoBefore14.adaptiveThreshold, 14)
    assert.equal(dodoBefore14.status, 'healthy', '13 post-notice orders within 7d must stay healthy when adaptive threshold is 14')

    seedOrder(sqlite, { id: 'ord-dodo50-post-13', accountId: buyers[6].accountId, buyerId: buyers[6].userId, provider: 'dodo', created: t50 - 120 })
    const dodoAt14 = (await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: t50 })).find(c => c.provider === 'dodo')!
    assert.equal(dodoAt14.adaptiveThreshold, 14)
    assert.equal(dodoAt14.status, 'check_config', '14th post-notice order must trigger check_config for 50% conversion site even within 7d')

    // -------------------------------------------------------------------------
    // 3. Low-sample site (<5 valid notices in 30d => fixed threshold 30) AND
    //    400-day retired provider with 0 orders in last 30d (never alerts).
    // -------------------------------------------------------------------------
    const { sqlite: s2, db: db2, env: env2 } = fixture()
    try {
      const b2 = await Promise.all(Array.from({ length: 15 }, (_, i) => seedBuyer(s2, `r3low${i}`)))
      const tLow = 1_720_000_000

      // Waffo: retired provider — last valid notice 400 days ago, 50 old unpaid orders 100 days ago, 0 orders in last 30d.
      s2.prepare(
        "INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('waffo', 'test', 'evt_waffo_400d', ?)",
      ).run(tLow - 400 * 86400)
      for (let i = 0; i < 50; i++) {
        const b = b2[i % 15]
        seedOrder(s2, { id: `ord-waffo-old-${i}`, accountId: b.accountId, buyerId: b.userId, provider: 'waffo', created: tLow - 100 * 86400 + i * 60 })
      }

      // Stripe: low sample (only 2 valid notices in 30d => threshold = 30).
      s2.prepare(
        "INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('stripe', 'test', 'evt_low_1', ?)",
      ).run(tLow - 5 * 86400)
      s2.prepare(
        "INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('stripe', 'test', 'evt_low_2', ?)",
      ).run(tLow - 3 * 86400)
      for (let i = 0; i < 29; i++) {
        const b = b2[i % 15]
        seedOrder(s2, { id: `ord-low-${i}`, accountId: b.accountId, buyerId: b.userId, provider: 'stripe', created: tLow - 7200 + i * 60 })
      }

      // Dodo: NEVER received any valid notice + 5 orders from 2 buyers >= 30m => still uses never-received rule!
      for (let i = 0; i < 5; i++) {
        const b = b2[i % 2]
        seedOrder(s2, { id: `ord-never-${i}`, accountId: b.accountId, buyerId: b.userId, provider: 'dodo', created: tLow - 3600 + i * 60 })
      }

      // Also verify per-order 10m return reminder still fires independently on Waffo if a buyer returns!
      const chBefore30 = await evaluateChannelWebhookHealth(db2, env2, 'test', { nowSec: tLow })
      const retiredWaffo = chBefore30.find(c => c.provider === 'waffo')!
      assert.equal(retiredWaffo.status, 'insufficient_signal', '400d retired channel with 0 recent 30d orders must show neutral insufficient_signal (not green healthy and not check_config)')
      assert.equal(retiredWaffo.daysSinceLastEvent, 400)
      assert.equal(retiredWaffo.dedupeKey, null)
      assert.equal(chBefore30.find(c => c.provider === 'stripe')!.adaptiveThreshold, 30)
      assert.equal(chBefore30.find(c => c.provider === 'stripe')!.status, 'healthy', '29 orders < low-sample threshold 30 within 7d must stay healthy')
      assert.equal(chBefore30.find(c => c.provider === 'dodo')!.status, 'check_config', 'Never-received channel keeps original 5-order / 2-buyer / 30m rule')

      // 30th order on low-sample Stripe triggers check_config immediately (15th buyer reaches 2nd page => 30 capped).
      seedOrder(s2, { id: 'ord-low-29', accountId: b2[14].accountId, buyerId: b2[14].userId, provider: 'stripe', created: tLow - 120 })
      const chAt30 = await evaluateChannelWebhookHealth(db2, env2, 'test', { nowSec: tLow })
      assert.equal(chAt30.find(c => c.provider === 'stripe')!.status, 'check_config', '30th order on low-sample channel must trigger check_config')

      // Per-order 10m return reminder stays independent of channel adaptive threshold.
      seedOrder(s2, { id: 'ord-ret-indep', accountId: b2[0].accountId, buyerId: b2[0].userId, provider: 'stripe', created: tLow - 1000 })
      assert.equal(
        (await recordCheckoutReturn(db2, env2, b2[0].context, { orderId: 'ord-ret-indep', provider: 'stripe', outcome: 'success' }, tLow - 700)).recorded,
        true,
      )
      const fullRep = await getPaymentRemindersReport(db2, env2, 'test', { nowSec: tLow })
      assert.deepEqual(fullRep.orderReminders.map(r => r.orderId), ['ord-ret-indep'])

      // -----------------------------------------------------------------------
      // 4. EXPLAIN QUERY PLAN verification: zero base-table SCANs for all 30d
      //    baseline & post-notice silence queries.
      // -----------------------------------------------------------------------
      const baselineOrdersPlan = s2.prepare(
        `EXPLAIN QUERY PLAN
         SELECT o.provider, COUNT(*)
           FROM starter_orders o
          WHERE o.created >= ? AND o.created <= ?
            AND +o.environment = 'test'
            AND +o.provider IN ('waffo', 'dodo', 'stripe')
            AND o.checkout_ref IS NOT NULL
          GROUP BY o.provider`,
      ).all(tLow - ADAPTIVE_BASELINE_WINDOW_SECONDS, tLow) as Array<{ detail: string }>
      assert.ok(baselineOrdersPlan.some(r => r.detail.includes('SEARCH o USING INDEX starter_orders_recent')), JSON.stringify(baselineOrdersPlan))
      assert.equal(baselineOrdersPlan.some(r => /\bSCAN\s+starter_/.test(r.detail)), false, JSON.stringify(baselineOrdersPlan))

      const baselineEventsPlan = s2.prepare(
        `EXPLAIN QUERY PLAN
         SELECT SUM(CASE WHEN received >= ? THEN 1 ELSE 0 END),
                SUM(CASE WHEN received >= ? THEN 1 ELSE 0 END)
           FROM starter_payment_events
          WHERE environment = 'test' AND provider = 'stripe'
            AND received >= ? AND received <= ?`,
      ).all(tLow - 21600, tLow - ADAPTIVE_BASELINE_WINDOW_SECONDS, tLow - ADAPTIVE_BASELINE_WINDOW_SECONDS, tLow) as Array<{ detail: string }>
      assert.ok(
        baselineEventsPlan.some(r => r.detail.includes('COVERING INDEX starter_payment_events_env_provider_received')),
        JSON.stringify(baselineEventsPlan),
      )
      assert.equal(baselineEventsPlan.some(r => /\bSCAN\s+starter_/.test(r.detail)), false, JSON.stringify(baselineEventsPlan))

      const postNoticePlan = s2.prepare(
        `EXPLAIN QUERY PLAN
         SELECT COALESCE(SUM(MIN(buyer_cnt, 2)), 0), COUNT(*), MIN(first_created)
           FROM (
             SELECT o.buyer_id AS buyer_id, COUNT(*) AS buyer_cnt, MIN(o.created) AS first_created
               FROM starter_orders o
              WHERE o.created > ? AND o.created <= ?
                AND +o.environment = 'test' AND +o.provider = 'stripe'
                AND o.checkout_ref IS NOT NULL
              GROUP BY o.buyer_id
           )`,
      ).all(tLow - ADAPTIVE_BASELINE_WINDOW_SECONDS, tLow) as Array<{ detail: string }>
      assert.ok(postNoticePlan.some(r => r.detail.includes('SEARCH o USING INDEX starter_orders_recent')), JSON.stringify(postNoticePlan))
      assert.equal(postNoticePlan.some(r => /\bSCAN\s+starter_/.test(r.detail)), false, JSON.stringify(postNoticePlan))
    } finally {
      s2.close()
    }
  } finally {
    sqlite.close()
  }
})

test('anchored [lastValidEventAt - 30d, lastValidEventAt] baseline prevents outage pollution (4/5/6/7/8 samples), 4 conversion rates keep 0 false alerts, 3-state priority & 7d boundary & recovery work cleanly, and EXPLAIN shows zero base SCANs', async () => {
  // ---------------------------------------------------------------------------
  // 1. Revision 1: Five-sample outage pollution reproduction
  //    10 historical orders (<= lastValidEventAt) + 300 outage orders starting yesterday
  //    (zero new notices) across baseline valid event counts 4, 5, 6, 7, 8 =>
  //    ALL FIVE must trigger `check_config` with clean unpolluted thresholds.
  // ---------------------------------------------------------------------------
  const fiveSampleExpected = [
    { baselineEvents: 4, expectedThreshold: 30 },
    { baselineEvents: 5, expectedThreshold: 14 },
    { baselineEvents: 6, expectedThreshold: 12 },
    { baselineEvents: 7, expectedThreshold: 10 },
    { baselineEvents: 8, expectedThreshold: 10 },
  ]
  const sampleSummary: string[] = []
  for (const { baselineEvents, expectedThreshold } of fiveSampleExpected) {
    const { sqlite, db, env } = fixture()
    try {
      const buyers = await Promise.all(Array.from({ length: 16 }, (_, idx) => seedBuyer(sqlite, `r4s${baselineEvents}_${idx}`)))
      const tNow = 1_730_000_000
      const lastNoticeAt = tNow - 2 * 86400
      const insertEvt = sqlite.prepare(
        'INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES (?, ?, ?, ?)',
      )
      // 10 historical orders strictly <= lastNoticeAt (within [lastNoticeAt - 30d, lastNoticeAt]).
      for (let i = 0; i < 10; i++) {
        const b = buyers[i % buyers.length]
        const ts = lastNoticeAt - (10 - i) * 3600
        seedOrder(sqlite, { id: `ord-hist-${i}`, accountId: b.accountId, buyerId: b.userId, provider: 'stripe', created: ts })
      }
      // Exactly `baselineEvents` valid notices <= lastNoticeAt (last one exactly at lastNoticeAt).
      for (let e = 0; e < baselineEvents; e++) {
        const ts = e === baselineEvents - 1 ? lastNoticeAt : lastNoticeAt - (baselineEvents - e) * 3600
        insertEvt.run('stripe', 'test', `evt-base-${e}`, ts)
      }
      // 300 post-outage orders starting yesterday (> lastNoticeAt, <= tNow, zero new notices).
      const outageBegin = tNow - 86400
      for (let k = 0; k < 300; k++) {
        const b = buyers[k % buyers.length]
        seedOrder(sqlite, {
          id: `ord-outage-${k}`,
          accountId: b.accountId,
          buyerId: b.userId,
          provider: 'stripe',
          created: outageBegin + k * 240,
        })
      }
      const channels = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: tNow })
      const stripe = channels.find(c => c.provider === 'stripe')!
      assert.equal(stripe.baselineOrders30d, 10, `events=${baselineEvents}: baseline orders must exclude 300 outage orders`)
      assert.equal(stripe.baselineValidEvents30d, baselineEvents)
      assert.equal(stripe.adaptiveThreshold, expectedThreshold, `events=${baselineEvents}`)
      assert.equal(stripe.status, 'check_config', `events=${baselineEvents}: MUST trigger check_config`)
      assert.ok(stripe.dedupeKey)
      sampleSummary.push(`events=${baselineEvents}:threshold=${stripe.adaptiveThreshold}:status=${stripe.status}`)
    } finally {
      sqlite.close()
    }
  }
  console.log(`[R4-five-samples] ${sampleSummary.join(' | ')}`)

  // ---------------------------------------------------------------------------
  // 2. Revision 1: Four conversion rates (10%, 25%, 50%, 80%) running normally
  //    over 7 full days after 30d history => 0 false alerts across all 4 rates.
  // ---------------------------------------------------------------------------
  const conversionRates = [
    { label: '10%', ordersPerDay: 30, eventsPerDay: 3, expectedThreshold: 70 },
    { label: '25%', ordersPerDay: 20, eventsPerDay: 5, expectedThreshold: 28 },
    { label: '50%', ordersPerDay: 10, eventsPerDay: 5, expectedThreshold: 14 },
    { label: '80%', ordersPerDay: 10, eventsPerDay: 8, expectedThreshold: 10 },
  ]
  const rateSummary: string[] = []
  for (const rate of conversionRates) {
    const { sqlite, db, env } = fixture()
    try {
      const buyers = await Promise.all(Array.from({ length: 8 }, (_, idx) => seedBuyer(sqlite, `r4cr_${idx}`)))
      const insertEvt = sqlite.prepare(
        'INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES (?, ?, ?, ?)',
      )
      const simStart = 1_735_000_000
      // Seed 30 days of steady baseline before simStart.
      for (let day = -30; day < 0; day++) {
        const dayStart = simStart + day * 86400
        for (let i = 0; i < rate.ordersPerDay; i++) {
          const b = buyers[(day * rate.ordersPerDay + i + 10000) % buyers.length]
          const ts = dayStart + Math.floor((i * 86400) / rate.ordersPerDay)
          seedOrder(sqlite, {
            id: `ord-cr-h-${day}-${i}`,
            accountId: b.accountId,
            buyerId: b.userId,
            provider: 'dodo',
            created: ts,
          })
          // Evenly space `eventsPerDay` valid payments across the day.
          const prevBucket = Math.floor((i * rate.eventsPerDay) / rate.ordersPerDay)
          const nextBucket = Math.floor(((i + 1) * rate.eventsPerDay) / rate.ordersPerDay)
          if (nextBucket > prevBucket) {
            insertEvt.run('dodo', 'test', `evt-cr-h-${day}-${i}`, ts + 10)
          }
        }
      }
      // Run 7 live days checking 4 times per day (28 evaluations per rate).
      let falseAlerts = 0
      let observedThreshold = 0
      for (let day = 0; day < 7; day++) {
        const dayStart = simStart + day * 86400
        for (let i = 0; i < rate.ordersPerDay; i++) {
          const b = buyers[(day * rate.ordersPerDay + i) % buyers.length]
          const ts = dayStart + Math.floor((i * 86400) / rate.ordersPerDay)
          seedOrder(sqlite, {
            id: `ord-cr-l-${day}-${i}`,
            accountId: b.accountId,
            buyerId: b.userId,
            provider: 'dodo',
            created: ts,
          })
          const prevBucket = Math.floor((i * rate.eventsPerDay) / rate.ordersPerDay)
          const nextBucket = Math.floor(((i + 1) * rate.eventsPerDay) / rate.ordersPerDay)
          if (nextBucket > prevBucket) {
            insertEvt.run('dodo', 'test', `evt-cr-l-${day}-${i}`, ts + 10)
          }
          if (i % Math.max(1, Math.floor(rate.ordersPerDay / 4)) === 0) {
            const ch = (await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: ts + 120 })).find(
              c => c.provider === 'dodo',
            )!
            observedThreshold = ch.adaptiveThreshold ?? 0
            if (ch.status === 'check_config') falseAlerts++
          }
        }
      }
      assert.equal(falseAlerts, 0, `${rate.label} conversion rate must have 0 false alerts over 7 days`)
      assert.ok(
        Math.abs(observedThreshold - rate.expectedThreshold) <= 2,
        `${rate.label}: expected threshold ~${rate.expectedThreshold}, got ${observedThreshold}`,
      )
      rateSummary.push(`${rate.label}(threshold=${observedThreshold},falseAlerts=${falseAlerts})`)
    } finally {
      sqlite.close()
    }
  }
  console.log(`[R4-four-rates] ${rateSummary.join(' | ')}`)

  // ---------------------------------------------------------------------------
  // 3. Revision 2: Pure priority resolver + exact 7-day boundary + 90d low-volume
  //    site + 400d retired channel + within-7d check_config priority + immediate
  //    recovery on new valid event + never-received unknown date safety.
  // ---------------------------------------------------------------------------
  const tRef = 1_740_000_000
  const sevenDays = RECENT_HEALTHY_NOTICE_WINDOW_SECONDS
  assert.deepEqual(
    resolveChannelHealthStatus({ needsCheck: true, lastValidEventAt: tRef - 3600, nowSec: tRef, recentHealthyNoticeWindowSeconds: sevenDays }),
    { status: 'check_config', daysSinceLastEvent: 0 },
  )
  assert.deepEqual(
    resolveChannelHealthStatus({ needsCheck: false, lastValidEventAt: tRef - (sevenDays - 1), nowSec: tRef, recentHealthyNoticeWindowSeconds: sevenDays }),
    { status: 'healthy', daysSinceLastEvent: 6 },
  )
  assert.deepEqual(
    resolveChannelHealthStatus({ needsCheck: false, lastValidEventAt: tRef - sevenDays, nowSec: tRef, recentHealthyNoticeWindowSeconds: sevenDays }),
    { status: 'healthy', daysSinceLastEvent: 7 },
  )
  assert.deepEqual(
    resolveChannelHealthStatus({ needsCheck: false, lastValidEventAt: tRef - (sevenDays + 1), nowSec: tRef, recentHealthyNoticeWindowSeconds: sevenDays }),
    { status: 'insufficient_signal', daysSinceLastEvent: 7 },
  )
  assert.deepEqual(
    resolveChannelHealthStatus({ needsCheck: false, lastValidEventAt: null, nowSec: tRef, recentHealthyNoticeWindowSeconds: sevenDays }),
    { status: 'no_events_yet', daysSinceLastEvent: null },
  )

  const { sqlite, db, env } = fixture()
  try {
    const buyers = await Promise.all(Array.from({ length: 6 }, (_, idx) => seedBuyer(sqlite, `r4tri_${idx}`)))
    const insertEvt = sqlite.prepare(
      'INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES (?, ?, ?, ?)',
    )
    const lastEvt = tRef

    // Stripe: exact 7-day boundary check (`7d - 1s` => healthy, `7d + 1s` => insufficient_signal).
    insertEvt.run('stripe', 'test', 'evt-tri-stripe-0', lastEvt)
    const at7dMinus1 = (await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: lastEvt + sevenDays - 1 })).find(
      c => c.provider === 'stripe',
    )!
    assert.equal(at7dMinus1.status, 'healthy')
    assert.equal(at7dMinus1.daysSinceLastEvent, 6)
    assert.equal(at7dMinus1.lastValidEventAt, lastEvt)
    assert.equal(at7dMinus1.dedupeKey, null)

    const at7dPlus1 = (await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: lastEvt + sevenDays + 1 })).find(
      c => c.provider === 'stripe',
    )!
    assert.equal(at7dPlus1.status, 'insufficient_signal')
    assert.equal(at7dPlus1.daysSinceLastEvent, 7)
    assert.equal(at7dPlus1.lastValidEventAt, lastEvt)
    assert.equal(at7dPlus1.dedupeKey, null)

    // Dodo: 90-day low-volume shop (only 2 orders/week, never reaches threshold 30) => neutral insufficient_signal (90d), NOT green healthy!
    const t90 = lastEvt + 90 * 86400
    insertEvt.run('dodo', 'test', 'evt-tri-dodo-90d', lastEvt)
    for (let w = 0; w < 4; w++) {
      seedOrder(sqlite, {
        id: `ord-lowshop-${w}`,
        accountId: buyers[w % 2].accountId,
        buyerId: buyers[w % 2].userId,
        provider: 'dodo',
        created: t90 - (w + 1) * 7 * 86400,
      })
    }
    const rep90 = await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: t90 })
    const dodo90 = rep90.find(c => c.provider === 'dodo')!
    const waffoNever = rep90.find(c => c.provider === 'waffo')!
    assert.equal(dodo90.status, 'insufficient_signal')
    assert.equal(dodo90.daysSinceLastEvent, 90)
    assert.equal(dodo90.lastValidEventAt, lastEvt)
    assert.equal(dodo90.dedupeKey, null)
    // Waffo has never received a notice => time unknown, never fabricates a date or days count.
    assert.equal(waffoNever.status, 'no_events_yet')
    assert.equal(waffoNever.lastValidEventAt, null)
    assert.equal(waffoNever.daysSinceLastEvent, null)

    // New valid notice arriving on 90-day low-volume Dodo immediately restores green `healthy`!
    insertEvt.run('dodo', 'test', 'evt-tri-dodo-recover', t90 + 10)
    const dodoRecovered = (await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: t90 + 30 })).find(
      c => c.provider === 'dodo',
    )!
    assert.equal(dodoRecovered.status, 'healthy')
    assert.equal(dodoRecovered.daysSinceLastEvent, 0)
    assert.equal(dodoRecovered.lastValidEventAt, t90 + 10)
    assert.equal(dodoRecovered.dedupeKey, null)

    // New valid notice arriving on 7d+1s Stripe immediately restores green `healthy`!
    insertEvt.run('stripe', 'test', 'evt-tri-stripe-recover', lastEvt + sevenDays + 20)
    const stripeRecovered = (await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: lastEvt + sevenDays + 30 })).find(
      c => c.provider === 'stripe',
    )!
    assert.equal(stripeRecovered.status, 'healthy')
    assert.equal(stripeRecovered.daysSinceLastEvent, 0)

    // EXPLAIN QUERY PLAN for the new anchored [lastValidEventAt - 30d, lastValidEventAt] queries:
    // MUST hit starter_orders_recent & covering index starter_payment_events_env_provider_received with ZERO base SCANs.
    const anchoredOrdersPlan = sqlite.prepare(
      `EXPLAIN QUERY PLAN
       SELECT COUNT(*) AS cnt
         FROM starter_orders o
        WHERE o.created >= ? AND o.created <= ?
          AND +o.environment = 'test' AND +o.provider = 'stripe'
          AND o.checkout_ref IS NOT NULL`,
    ).all(lastEvt - ADAPTIVE_BASELINE_WINDOW_SECONDS, lastEvt) as Array<{ detail: string }>
    assert.ok(
      anchoredOrdersPlan.some(r => r.detail.includes('SEARCH o USING INDEX starter_orders_recent')),
      JSON.stringify(anchoredOrdersPlan),
    )
    assert.equal(
      anchoredOrdersPlan.some(r => /\bSCAN\s+starter_/.test(r.detail)),
      false,
      JSON.stringify(anchoredOrdersPlan),
    )

    const anchoredEventsPlan = sqlite.prepare(
      `EXPLAIN QUERY PLAN
       SELECT COUNT(*) AS cnt
         FROM starter_payment_events
        WHERE environment = 'test' AND provider = 'stripe'
          AND received >= ? AND received <= ?`,
    ).all(lastEvt - ADAPTIVE_BASELINE_WINDOW_SECONDS, lastEvt) as Array<{ detail: string }>
    assert.ok(
      anchoredEventsPlan.some(r => r.detail.includes('COVERING INDEX starter_payment_events_env_provider_received')),
      JSON.stringify(anchoredEventsPlan),
    )
    assert.equal(
      anchoredEventsPlan.some(r => /\bSCAN\s+starter_/.test(r.detail)),
      false,
      JSON.stringify(anchoredEventsPlan),
    )
  } finally {
    sqlite.close()
  }
})

test('post-notice outage detection caps each distinct buyer at 2 checkout pages (prevents single-buyer spam false alerts while firing at 5 buyers x 2 pages = 10)', async () => {
  const { sqlite, db, env } = fixture()
  try {
    const buyers = await Promise.all(
      Array.from({ length: 5 }, (_, idx) => seedBuyer(sqlite, `capb${idx}`)),
    )
    const tNow = 1_745_000_000
    const lastNoticeAt = tNow - 3 * 3600
    const insertEvt = sqlite.prepare(
      'INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES (?, ?, ?, ?)',
    )

    // Establish clean 100% conversion baseline (10 orders, 10 valid notices <= lastNoticeAt) => adaptiveThreshold = 10.
    for (let i = 0; i < 10; i++) {
      const b = buyers[i % 5]
      const ts = lastNoticeAt - (10 - i) * 3600
      seedOrder(sqlite, {
        id: `ord-cap-base-${i}`,
        accountId: b.accountId,
        buyerId: b.userId,
        provider: 'stripe',
        created: ts,
      })
      insertEvt.run('stripe', 'test', `evt-cap-base-${i}`, i === 9 ? lastNoticeAt : ts + 10)
    }

    // Post-notice window (> lastNoticeAt, earliest >= 1h ago):
    // Buyer 0 spams 50 checkout pages, while buyers 1..4 each open 1 checkout page.
    // Raw orders = 54 >= 10, distinct buyers = 5 >= 5, earliest = 2h >= 1h,
    // BUT capped per-buyer count = 2 + 1 + 1 + 1 + 1 = 6 < 10 => MUST NOT alert!
    for (let k = 0; k < 50; k++) {
      seedOrder(sqlite, {
        id: `ord-cap-spam-${k}`,
        accountId: buyers[0].accountId,
        buyerId: buyers[0].userId,
        provider: 'stripe',
        created: tNow - 7200 + k * 60,
      })
    }
    for (let bIdx = 1; bIdx < 5; bIdx++) {
      seedOrder(sqlite, {
        id: `ord-cap-other-${bIdx}-a`,
        accountId: buyers[bIdx].accountId,
        buyerId: buyers[bIdx].userId,
        provider: 'stripe',
        created: tNow - 5400 + bIdx * 60,
      })
    }

    const afterSpam = (await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: tNow })).find(
      c => c.provider === 'stripe',
    )!
    assert.equal(afterSpam.adaptiveThreshold, 10)
    assert.equal(
      afterSpam.status,
      'healthy',
      '1 buyer spamming 50 pages + 4 buyers x 1 page = capped 6 < 10 must stay healthy (no false alert)',
    )
    assert.equal(afterSpam.dedupeKey, null)

    // Now buyers 1..4 each open a 2nd checkout page (still 5 buyers, each >= 2 pages => capped = 5 * 2 = 10 >= 10).
    for (let bIdx = 1; bIdx < 5; bIdx++) {
      seedOrder(sqlite, {
        id: `ord-cap-other-${bIdx}-b`,
        accountId: buyers[bIdx].accountId,
        buyerId: buyers[bIdx].userId,
        provider: 'stripe',
        created: tNow - 1800 + bIdx * 60,
      })
    }

    const atCapped10 = (await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: tNow })).find(
      c => c.provider === 'stripe',
    )!
    assert.equal(atCapped10.adaptiveThreshold, 10)
    assert.equal(
      atCapped10.status,
      'check_config',
      '5 distinct buyers x 2 pages = capped 10 >= 10 must trigger check_config',
    )
    assert.ok(atCapped10.dedupeKey)
  } finally {
    sqlite.close()
  }
})

test('2-page per-buyer cap applies ONLY within 7d of last valid notice, lifts after >7d silence (small repeat-customer outage), keeps 0 false alerts across 4 spam/burst patterns, never caps historical baseline, and keeps zero base table SCANs', async () => {
  const { sqlite, db, env } = fixture()
  try {
    const sevenDays = 7 * 86_400
    const buyers = await Promise.all(Array.from({ length: 12 }, (_, idx) => seedBuyer(sqlite, `opt7d_${idx}`)))
    const insertEvt = sqlite.prepare(
      'INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES (?, ?, ?, ?)',
    )

    // 1. Exact 7d boundary + small repeat-customer site (12 loyal buyers, 50% conversion => adaptiveThreshold = 14):
    //    Historical baseline [lastNoticeAt - 30d, lastNoticeAt]: 28 orders from 12 buyers (some buyers >2 orders -> baseline NEVER capped),
    //    14 valid notices => ratio = 2.0 => adaptiveThreshold = max(10, ceil(2.0 * 7)) = 14.
    //    After webhook breaks: 5 repeat buyers each open 3 checkout pages (15 raw pages >= 14, capped = 5 * 2 = 10 < 14).
    const lastNoticeSmall = 1_746_000_000
    for (let i = 0; i < 28; i++) {
      const b = buyers[i % 12]
      const ts = lastNoticeSmall - (28 - i) * 3600
      seedOrder(sqlite, {
        id: `ord-small-base-${i}`,
        accountId: b.accountId,
        buyerId: b.userId,
        provider: 'stripe',
        created: ts,
      })
      if (i % 2 === 1) {
        insertEvt.run('stripe', 'test', `evt-small-base-${i}`, i === 27 ? lastNoticeSmall : ts + 10)
      }
    }
    for (let bIdx = 0; bIdx < 5; bIdx++) {
      for (let attempt = 0; attempt < 3; attempt++) {
        seedOrder(sqlite, {
          id: `ord-small-outage-${bIdx}-${attempt}`,
          accountId: buyers[bIdx].accountId,
          buyerId: buyers[bIdx].userId,
          provider: 'stripe',
          created: lastNoticeSmall + 86_400 + bIdx * 1800 + attempt * 600,
        })
      }
    }

    // At exactly 7d (`nowSec - lastValidEventAt === 7d`): cap=2 STILL applies -> capped 10 < 14 -> stays `healthy`.
    const atExact7d = (await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: lastNoticeSmall + sevenDays })).find(
      c => c.provider === 'stripe',
    )!
    assert.equal(atExact7d.adaptiveThreshold, 14, 'Historical baseline MUST NOT be capped (28 / 14 -> threshold 14)')
    assert.equal(atExact7d.status, 'healthy', 'At exact 7d boundary, per-buyer cap=2 still applies (10 < 14)')
    assert.equal(atExact7d.dedupeKey, null)

    // At 7d + 1s (`nowSec - lastValidEventAt > 7d`): per-buyer cap LIFTS -> raw 15 >= 14 across 5 buyers -> fires `check_config`!
    const at7dPlus1 = (
      await evaluateChannelWebhookHealth(db, env, 'test', { nowSec: lastNoticeSmall + sevenDays + 1 })
    ).find(c => c.provider === 'stripe')!
    assert.equal(at7dPlus1.adaptiveThreshold, 14)
    assert.equal(
      at7dPlus1.status,
      'check_config',
      'Once silent >7d, per-buyer cap lifts so small repeat-customer site outage (15 raw >= 14) triggers check_config immediately',
    )
    assert.ok(at7dPlus1.dedupeKey)

    // 2. Four checkout-spam / burst scenarios within 7d of a valid notice => ALL 4 MUST produce 0 false alerts:
    //    (a) Single-buyer heavy spam (1 buyer x 50 pages + 4 buyers x 1 page = 54 raw, capped 6 < 10)
    //    (b) Small-group burst (3 buyers x 10 pages = 30 raw, distinct buyers 3 < 5 & capped 6 < 10)
    //    (c) Promo burst switching tiers (25% baseline => threshold 20; 8 buyers x 4 pages = 32 raw, capped 16 < 20)
    //    (d) Overnight quiet + next-morning spam (12h after last notice, 1 buyer x 20 pages + 4 buyers x 1 page = 24 raw, capped 6 < 10)
    const runSpamScenario = async (
      name: string,
      baselineOrders: number,
      baselineEvents: number,
      postOrdersByBuyer: number[],
      gapSeconds: number,
    ) => {
      const sub = fixture()
      try {
        const subBuyers = await Promise.all(
          Array.from({ length: Math.max(10, postOrdersByBuyer.length) }, (_, idx) => seedBuyer(sub.sqlite, `${name}_${idx}`)),
        )
        const ins = sub.sqlite.prepare(
          'INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES (?, ?, ?, ?)',
        )
        const tLast = 1_747_000_000
        for (let i = 0; i < baselineOrders; i++) {
          const b = subBuyers[i % subBuyers.length]
          const ts = tLast - (baselineOrders - i) * 1800
          seedOrder(sub.sqlite, {
            id: `ord-${name}-b-${i}`,
            accountId: b.accountId,
            buyerId: b.userId,
            provider: 'dodo',
            created: ts,
          })
        }
        for (let e = 0; e < baselineEvents; e++) {
          const ts = e === baselineEvents - 1 ? tLast : tLast - (baselineEvents - e) * 3600
          ins.run('dodo', 'test', `evt-${name}-b-${e}`, ts)
        }
        const tEval = tLast + gapSeconds
        let seq = 0
        postOrdersByBuyer.forEach((count, bIdx) => {
          for (let k = 0; k < count; k++) {
            seedOrder(sub.sqlite, {
              id: `ord-${name}-p-${seq++}`,
              accountId: subBuyers[bIdx].accountId,
              buyerId: subBuyers[bIdx].userId,
              provider: 'dodo',
              created: tEval - 5400 + ((seq * 17) % 3600),
            })
          }
        })
        const ch = (await evaluateChannelWebhookHealth(sub.db, sub.env, 'test', { nowSec: tEval })).find(
          c => c.provider === 'dodo',
        )!
        assert.equal(ch.status, 'healthy', `Scenario ${name} must stay healthy (0 false alerts within 7d)`)
        assert.equal(ch.dedupeKey, null)
      } finally {
        sub.sqlite.close()
      }
    }

    await runSpamScenario('single_spam', 10, 10, [50, 1, 1, 1, 1], 4 * 3600)
    await runSpamScenario('few_buyers_burst', 10, 10, [10, 10, 10], 3 * 3600)
    await runSpamScenario('promo_switch_burst', 40, 10, [4, 4, 4, 4, 4, 4, 4, 4], 6 * 3600)
    await runSpamScenario('overnight_morning_spam', 10, 10, [20, 1, 1, 1, 1], 12 * 3600)

    // 3. EXPLAIN QUERY PLAN: verify both capped (<=7d) and uncapped (>7d) queries (single & multi-merchant)
    //    use `starter_orders_recent` index with ZERO base table SCANs.
    const planQueries = [
      `SELECT COALESCE(SUM(MIN(buyer_cnt, 2)), 0), COUNT(*), MIN(first_created)
         FROM (
           SELECT o.buyer_id AS buyer_id, COUNT(*) AS buyer_cnt, MIN(o.created) AS first_created
             FROM starter_orders o
            WHERE o.created > 1700000000 AND o.created <= 1700086400
              AND +o.environment = 'test' AND +o.provider = 'stripe' AND o.checkout_ref IS NOT NULL
            GROUP BY o.buyer_id
         )`,
      `SELECT COALESCE(SUM(buyer_cnt), 0), COUNT(*), MIN(first_created)
         FROM (
           SELECT o.buyer_id AS buyer_id, COUNT(*) AS buyer_cnt, MIN(o.created) AS first_created
             FROM starter_orders o
            WHERE o.created > 1700000000 AND o.created <= 1700700000
              AND +o.environment = 'test' AND +o.provider = 'stripe' AND o.checkout_ref IS NOT NULL
            GROUP BY o.buyer_id
         )`,
      `SELECT COALESCE(SUM(buyer_cnt), 0), COUNT(*), MIN(first_created)
         FROM (
           SELECT o.buyer_id AS buyer_id, COUNT(*) AS buyer_cnt, MIN(o.created) AS first_created
             FROM starter_orders o
             LEFT JOIN starter_order_merchants m ON m.order_id = o.id
            WHERE o.created > 1700000000 AND o.created <= 1700700000
              AND +o.environment = 'test' AND +o.provider = 'stripe' AND o.checkout_ref IS NOT NULL
              AND COALESCE(m.merchant_ref, 'default') = 'default'
            GROUP BY o.buyer_id
         )`,
    ]
    for (const q of planQueries) {
      const rows = sqlite.prepare(`EXPLAIN QUERY PLAN ${q}`).all() as Array<{ detail: string }>
      const details = rows.map(r => String(r.detail))
      assert.equal(
        details.some(d => /SEARCH o USING INDEX starter_orders_recent/.test(d)),
        true,
        `Expected starter_orders_recent index scan, got: ${details.join(' | ')}`,
      )
      assert.equal(
        details.some(d => /\bSCAN\s+(?:starter_orders|o)\b/i.test(d)),
        false,
        `Must NEVER full-scan starter_orders, got: ${details.join(' | ')}`,
      )
    }
  } finally {
    sqlite.close()
  }
})
