import assert from 'node:assert/strict'
import test from 'node:test'
import type { AdminDatabase, AdminPrincipal } from '../../src/admin/control-plane/contracts.ts'
import { adminAdjustAccountCredits } from '../../src/commerce/admin-service.ts'
import { canAccessCreditsRoute, resolveAccountBillingSurface } from '../../src/commerce/billing/surface-mode.ts'
import { createRedeemBatch, redeemCodeForAccount } from '../../src/commerce/redeem.ts'
import { reserveTask, settleTask } from '../../src/commerce/tasks.ts'
import { commerce } from '../../src/commerce/worker.ts'
import { fixture, request, seedIdentity } from './fixture.ts'

async function spendAll(
  db: ReturnType<typeof fixture>['db'],
  ctx: Awaited<ReturnType<typeof seedIdentity>>['context'],
  taskKey: string,
  units: number,
) {
  const reserved = await reserveTask(db, ctx, { taskKey, inputHash: 'a'.repeat(64), units })
  await settleTask(db, reserved.task.id)
}

const rootPrincipal: AdminPrincipal = {
  kind: 'human',
  actorId: 'owner:root',
  userId: 'root-owner',
  isRootOwner: true,
  roleCode: 'owner',
  capabilities: new Set(['*']),
}

test('hasCreditHistory EXPLAIN QUERY PLAN uses existing starter_credit_account covering index', () => {
  const { sqlite } = fixture()
  const planRows = sqlite
    .prepare('EXPLAIN QUERY PLAN SELECT EXISTS (SELECT 1 FROM starter_credit_batches WHERE account_id = ?) AS hasCreditHistory')
    .all('acc-plan-check') as { detail: string }[]
  const details = planRows.map(row => row.detail)
  assert.ok(
    details.some(detail => /USING COVERING INDEX starter_credit_account\b/i.test(detail) && /account_id=\?/i.test(detail)),
    `Expected starter_credit_account covering index in EXPLAIN QUERY PLAN, got: ${JSON.stringify(details)}`,
  )
})

test('zero-balance credit history visibility covers redeem, manual grant, delisted pack, and never-credited accounts', async () => {
  const { sqlite, db, env } = fixture()
  const adminDb = db as unknown as AdminDatabase
  const nowSec = Math.floor(Date.now() / 1000)
  // Catalog with NO credit packs (e.g. only a one-time feature, or delisted packs)
  const noCreditCatalog = JSON.stringify({
    defaultProvider: 'stripe',
    products: [
      { sku: 'watermark-removal', kind: 'feature', amount: 900, currency: 'USD', units: 0, refs: { stripe: 'price_feat' } },
    ],
  })
  const envNoCredits = { ...env, COMMERCE_CATALOG: noCreditCatalog, COMMERCE_REDEEM_ENABLED: 'true' }

  // 1) Redeem code credits spent down to 0
  const redeemUser = await seedIdentity(sqlite, 'zero-redeem')
  const createdBatch = await createRedeemBatch(adminDb, envNoCredits, 'test', rootPrincipal, {
    name: 'Promo 20',
    kind: 'credits',
    credits: 20,
    totalCodes: 1,
  })
  await redeemCodeForAccount(db, envNoCredits, redeemUser.context, createdBatch.codes[0]!)
  await spendAll(db, redeemUser.context, 'task-redeem-spend-1', 20)

  const redeemDashRes = await commerce(request('dashboard', undefined, redeemUser.cookie), envNoCredits)
  assert.equal(redeemDashRes.status, 200)
  const redeemDash = (await redeemDashRes.json()) as { units: number; hasCreditHistory: boolean; subscriptions: string[] }
  assert.equal(redeemDash.units, 0)
  assert.equal(redeemDash.hasCreditHistory, true)
  const redeemSurface = resolveAccountBillingSurface({
    products: [{ kind: 'feature', units: 0 }],
    orders: [],
    units: redeemDash.units,
    subscriptions: redeemDash.subscriptions,
    hasCreditHistory: redeemDash.hasCreditHistory,
  })
  assert.equal(redeemSurface.showCredits, true)
  assert.equal(canAccessCreditsRoute(redeemSurface), true)
  const redeemLedgerRes = await commerce(
    request('credits/ledger', undefined, redeemUser.cookie, `${redeemUser.context.accountId}:0`),
    envNoCredits,
  )
  assert.equal(redeemLedgerRes.status, 200)
  const redeemLedger = (await redeemLedgerRes.json()) as {
    summary: { available: number; totalGranted: number; totalSpent: number }
    batches: unknown[]
  }
  assert.equal(redeemLedger.summary.available, 0)
  assert.equal(redeemLedger.summary.totalGranted, 20)
  assert.equal(redeemLedger.summary.totalSpent, 20)
  assert.equal(redeemLedger.batches.length, 1)

  // 2) Owner manual gift credits spent down to 0
  const giftUser = await seedIdentity(sqlite, 'zero-gift')
  await adminAdjustAccountCredits(adminDb, 'test', rootPrincipal, {
    accountId: giftUser.context.accountId,
    delta: 15,
    reason: 'Manual customer goodwill credit',
  })
  await spendAll(db, giftUser.context, 'task-gift-spend-1', 15)

  const giftDashRes = await commerce(request('dashboard', undefined, giftUser.cookie), envNoCredits)
  assert.equal(giftDashRes.status, 200)
  const giftDash = (await giftDashRes.json()) as { units: number; hasCreditHistory: boolean; subscriptions: string[] }
  assert.equal(giftDash.units, 0)
  assert.equal(giftDash.hasCreditHistory, true)
  const giftSurface = resolveAccountBillingSurface({
    products: [],
    orders: [],
    units: giftDash.units,
    subscriptions: giftDash.subscriptions,
    hasCreditHistory: giftDash.hasCreditHistory,
  })
  assert.equal(giftSurface.showCredits, true)
  assert.equal(canAccessCreditsRoute(giftSurface), true)
  const giftLedgerRes = await commerce(
    request('credits/ledger', undefined, giftUser.cookie, `${giftUser.context.accountId}:0`),
    envNoCredits,
  )
  assert.equal(giftLedgerRes.status, 200)
  const giftLedger = (await giftLedgerRes.json()) as { summary: { totalGranted: number; totalSpent: number } }
  assert.equal(giftLedger.summary.totalGranted, 15)
  assert.equal(giftLedger.summary.totalSpent, 15)

  // 3) Purchased credit pack later delisted from catalog and spent down to 0
  const packUser = await seedIdentity(sqlite, 'zero-delisted-pack')
  sqlite
    .prepare(
      `INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku,
        product_ref, kind, units, minor_amount, currency, status, created)
       VALUES (?, ?, ?, ?, 'stripe', 'test', 'legacy-pack-50', 'price_legacy', 'pack', 50, 900, 'USD', 'paid', ?)`,
    )
    .run('ord-delisted-1', packUser.context.accountId, packUser.context.userId, 'req-delisted-1', nowSec - 120)
  sqlite
    .prepare(
      `INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
       VALUES ('chg-delisted-1', 'ord-delisted-1', 'stripe', 'test', 'pay-delisted-1', 'one', 900, 'USD', 50)`,
    )
    .run()
  sqlite
    .prepare('INSERT INTO starter_credit_batches(id, account_id, units, starts) VALUES (?, ?, ?, ?)')
    .run('chg-delisted-1', packUser.context.accountId, 50, nowSec - 120)
  await spendAll(db, packUser.context, 'task-pack-spend-1', 50)

  const packDashRes = await commerce(request('dashboard', undefined, packUser.cookie), envNoCredits)
  assert.equal(packDashRes.status, 200)
  const packDash = (await packDashRes.json()) as { units: number; hasCreditHistory: boolean; subscriptions: string[] }
  assert.equal(packDash.units, 0)
  assert.equal(packDash.hasCreditHistory, true)
  const packSurface = resolveAccountBillingSurface({
    products: [{ kind: 'feature', units: 0 }],
    orders: [{ kind: 'pack' }],
    units: packDash.units,
    subscriptions: packDash.subscriptions,
    hasCreditHistory: packDash.hasCreditHistory,
  })
  assert.equal(packSurface.showCredits, true)
  assert.equal(canAccessCreditsRoute(packSurface), true)
  const packLedgerRes = await commerce(
    request('credits/ledger', undefined, packUser.cookie, `${packUser.context.accountId}:0`),
    envNoCredits,
  )
  assert.equal(packLedgerRes.status, 200)
  const packLedger = (await packLedgerRes.json()) as {
    summary: { available: number; totalGranted: number; totalSpent: number }
  }
  assert.equal(packLedger.summary.available, 0)
  assert.equal(packLedger.summary.totalGranted, 50)
  assert.equal(packLedger.summary.totalSpent, 50)

  // 4) Never-credited account on a site with no credit products stays hidden
  const neverUser = await seedIdentity(sqlite, 'never-credited')
  const neverDashRes = await commerce(request('dashboard', undefined, neverUser.cookie), envNoCredits)
  assert.equal(neverDashRes.status, 200)
  const neverDash = (await neverDashRes.json()) as { units: number; hasCreditHistory: boolean; subscriptions: string[] }
  assert.equal(neverDash.units, 0)
  assert.equal(neverDash.hasCreditHistory, false)
  const neverSurface = resolveAccountBillingSurface({
    products: [{ kind: 'feature', units: 0 }],
    orders: [],
    units: neverDash.units,
    subscriptions: neverDash.subscriptions,
    hasCreditHistory: neverDash.hasCreditHistory,
  })
  assert.equal(neverSurface.showCredits, false)
  assert.equal(canAccessCreditsRoute(neverSurface), false)
})
