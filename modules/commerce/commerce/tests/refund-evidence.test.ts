import assert from 'node:assert/strict'
import test from 'node:test'
import { applyEvent } from '../../src/commerce/billing.ts'
import { fixture, seedIdentity } from './fixture.ts'
import { markRefundConflict, type RefundPaymentEvent } from '../../src/commerce/billing/refund.ts'
import { merchantRef } from '../../src/commerce/billing/settlement.ts'

for (const applied of [null, 'settled']) test('replays preserve immutable refund evidence, applied=' + applied, async () => {
  const { db, env, sqlite } = fixture()
  Object.assign(env, { WAFFO_MERCHANT_ID: 'merchant', WAFFO_STORE_ID: 'shop' })
  sqlite.prepare(`INSERT INTO starter_refund_evidence (provider, environment, refund_ref, payment_ref, amount,
    currency, source_event_ref, original_amount, merchant_ref, applied_event_ref, created_at)
    VALUES ('waffo','test','refund','payment',400,'USD','event',1000,?,?,1)`)
    .run(merchantRef(env, 'waffo'), applied)
  const base: RefundPaymentEvent = { type: 'refund', payment: 'payment', refund: 'refund', amount: 400,
    currency: 'USD', full: false, evidence: { originalAmount: 1000 } }
  const check = (patch: Partial<RefundPaymentEvent>, store = 'shop', event = 'event') =>
    markRefundConflict(db, { ...env, WAFFO_STORE_ID: store }, 'waffo', 'test', event, { ...base, ...patch })
  const changes = () => sqlite.prepare('SELECT total_changes() AS n').get()?.n
  const initial = Number(changes())
  await check({})
  await check({ payment: 'other', amount: 500 })
  await check({ amount: 500, evidence: undefined })
  await check({ amount: 500 }, 'other')
  await check({ amount: 500 }, 'shop', 'another')
  assert.equal(changes(), initial)
  await check({ amount: 500 })
  await check({ amount: 500 })
  assert.equal(changes(), initial + 1)
  assert.deepEqual({ ...sqlite.prepare('SELECT conflicted,amount,payment_ref,applied_event_ref FROM starter_refund_evidence').get() },
    { conflicted: 1, amount: 400, payment_ref: 'payment', applied_event_ref: applied })
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_credit_ledger').get()?.n, 0)
})

test('a racing duplicate preserves the first amount and bars a later apparent full refund', async () => {
  const { db, env, sqlite } = fixture()
  const { context } = await seedIdentity(sqlite, 'payer')
  env.DODO_BUSINESS_ID = 'store'
  sqlite.prepare(`INSERT INTO starter_orders (id, account_id, buyer_id, request_key, provider, environment,
    sku, product_ref, kind, units, minor_amount, currency, status, created)
    VALUES ('o', ?, ?, 'k', 'dodo', 'test', 'pack', 'product', 'pack', 100, 1000, 'USD', 'paid', 1)`)
    .run(context.accountId, context.userId)
  sqlite.prepare('INSERT INTO starter_order_merchants VALUES (?,?)').run('o', merchantRef(env, 'dodo'))
  sqlite.exec(`INSERT INTO starter_charges (id,order_id,provider,environment,payment_ref,cycle_ref,minor_amount,currency,units)
      VALUES ('c','o','dodo','test','payment','one',1000,'USD',100);
    INSERT INTO starter_credit_batches (id,account_id,units,starts) SELECT 'c',account_id,100,1 FROM starter_orders;`)
  const refund = (id: string, amount: number, full = false) => applyEvent(db, env, 'dodo', 'test', id, {
    type: 'refund', refund: id, payment: 'payment', amount, currency: 'USD', full, evidence: {},
  })
  const batch = db.batch.bind(db)
  db.batch = async statements => {
    db.batch = batch
    await refund('first', 400)
    return batch(statements)
  }
  await refund('first', 401)
  await refund('second', 600)
  assert.equal(sqlite.prepare("SELECT amount FROM starter_refund_evidence WHERE refund_ref='first'").get()?.amount, 400)
  assert.equal(sqlite.prepare("SELECT conflicted FROM starter_refund_evidence WHERE refund_ref='first'").get()?.conflicted, 1)
  assert.equal(sqlite.prepare("SELECT refunded FROM starter_charges").get()?.refunded, 0)
  await refund('second', 600, true)
  assert.equal(sqlite.prepare("SELECT conflicted FROM starter_refund_evidence WHERE refund_ref='second'").get()?.conflicted, 1)
})

test('a missing receipt after commit retries without another claim or effect', async () => {
  const { db, env, sqlite } = fixture()
  const send = () => applyEvent(db, env, 'stripe', 'test', 'notice', { type: 'refund', refund: 'r', payment: 'p',
    currency: 'USD', amount: 500, full: false, evidence: { originalAmount: 1000 } })
  const batch = db.batch.bind(db)
  db.batch = async statements => { await batch(statements); return [] }
  await assert.rejects(send(), /settlement_receipt_missing/)
  db.batch = batch
  await send()
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_payment_events').get()?.n, 1)
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_refund_evidence').get()?.n, 1)
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_credit_ledger').get()?.n, 0)
})
