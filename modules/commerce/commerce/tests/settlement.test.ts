import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture, seedIdentity } from './fixture.ts'
import { executeDisputeDecision, merchantRef, settleRefunds } from '../../src/commerce/billing/settlement.ts'

async function paid(issued = true) {
  const f = fixture()
  const { context } = await seedIdentity(f.sqlite, 'settlement')
  f.sqlite.prepare(`INSERT INTO starter_orders(id,account_id,buyer_id,request_key,provider,environment,
      sku,product_ref,kind,units,minor_amount,currency,status,created)
    VALUES ('o',?,?,'k','dodo','test','pack','price','pack',100,500,'USD','paid',1)`)
    .run(context.accountId, context.userId)
  f.env.DODO_BUSINESS_ID = 'shop'
  f.sqlite.prepare('INSERT INTO starter_order_merchants VALUES (?,?)').run('o', merchantRef(f.env, 'dodo'))
  f.sqlite.exec(`INSERT INTO starter_charges(id,order_id,provider,environment,payment_ref,cycle_ref,minor_amount,currency,units)
      VALUES ('c','o','dodo','test','pay','one',500,'USD',100);`)
  if (issued) f.sqlite.exec(`INSERT INTO starter_credit_batches(id,account_id,units,starts) SELECT 'c',account_id,100,1 FROM starter_orders;`)
  return f
}

test('only distinct proven refunds of this merchant and currency can cover the original amount', async t => {
  const { db, env, sqlite } = await paid()
  t.after(() => sqlite.close())
  const add = sqlite.prepare(`INSERT INTO starter_refund_evidence
    (provider,environment,refund_ref,payment_ref,amount,currency,source_event_ref,merchant_ref,created_at)
    VALUES ('dodo','test',?,'pay',250,'USD',?,?,1)`)
  sqlite.exec(`INSERT INTO starter_refunds VALUES ('dodo','test','refund1','pay',250,'USD',0,'review',1);
    INSERT INTO starter_refunds VALUES ('dodo','test','refund2','pay',250,'USD',0,'review',1)`)
  const settle = () => db.batch(settleRefunds(db, 'dodo', 'test', 'pay', 'notice'))
  const reclaimed = () => sqlite.prepare("SELECT units FROM starter_credit_ledger WHERE action='reclaim'").all()
  add.run('refund1', 'event1', merchantRef(env, 'dodo'))
  add.run('refund2', 'event2', 'another merchant')
  await settle()
  assert.equal(reclaimed().length, 0)
  sqlite.prepare('UPDATE starter_refund_evidence SET merchant_ref=? WHERE refund_ref=?').run(merchantRef(env, 'dodo'), 'refund2')
  await settle()
  await settle()
  assert.deepEqual(reclaimed().map(row => row.units), [100])
})

for (const [action, issued, spent] of [
  ['recorded', true, 60], ['executed', true, 60], ['executed', true, 100], ['executed', false, 0],
] as const) {
  test(`decision ${action}, issued=${issued}, spent=${spent}: retries retain the exact original effect`, async t => {
    const { db, sqlite } = await paid(issued)
    t.after(() => sqlite.close())
    sqlite.exec(`INSERT INTO starter_payment_disputes
      (provider,environment,payment_ref,dispute_ref,status,upstream_at_ms,source_event_ref,created_at,updated_at,dispute_amount,currency)
      VALUES ('dodo','test','pay','case','lost',1000,'notice',1,1,500,'USD')`)
    sqlite.prepare(`INSERT INTO starter_dispute_decisions(provider,environment,payment_ref,dispute_ref,
      charge_id,action,actor,request_id,request_hash,detail,created_at)
      VALUES ('dodo','test','pay','case','c',?,'owner','id','fingerprint','{}',1)`).run(action)
    if (issued) sqlite.exec(`INSERT INTO starter_tasks(id,account_id,actor,task_key,input_hash,units,created)
      SELECT 'used',account_id,buyer_id,'used','hash',${spent},unixepoch() FROM starter_orders;
      UPDATE starter_tasks SET state='spent',completed=unixepoch() WHERE id='used';`)
    if (spent === 60) sqlite.exec(`INSERT INTO starter_tasks(id,account_id,actor,task_key,input_hash,units,created)
      SELECT 'hold',account_id,buyer_id,'hold','hash',10,unixepoch() FROM starter_orders;`)
    const execute = (hash: string) => db.batch(executeDisputeDecision(db, 'owner', 'id', hash))
    await execute('other')
    assert.equal(sqlite.prepare('SELECT refunded FROM starter_charges').get()?.refunded, 0)
    await execute('fingerprint')
    await execute('fingerprint')
    assert.equal(sqlite.prepare("SELECT count(*) n FROM starter_credit_ledger WHERE action='reclaim'").get()?.n,
      action === 'executed' && issued ? 1 : 0)
    assert.deepEqual(Object.values(sqlite.prepare(
      'SELECT reclaim_applied,reclaimed_credits,shortfall_credits FROM starter_payment_disputes').get()!),
    action === 'executed' ? [1, issued ? 100 - spent : 0, spent] : [0, 0, 0])
    assert.equal(sqlite.prepare('SELECT reclaim_applied FROM starter_dispute_cases').get()?.reclaim_applied,
      action === 'executed' ? 1 : 0)
  })
}

test('an unverified full flag cannot override contradictory installment evidence', async t => {
  const { db, env, sqlite } = await paid()
  t.after(() => sqlite.close())
  sqlite.prepare(`INSERT INTO starter_refund_evidence
    (provider,environment,refund_ref,payment_ref,amount,currency,source_event_ref,merchant_ref,created_at)
    VALUES ('dodo','test','partial','pay',250,'USD','first',?,1)`).run(merchantRef(env, 'dodo'))
  sqlite.exec("INSERT INTO starter_refunds VALUES ('dodo','test','other','pay',500,'USD',1,'review',2)")
  await db.batch(settleRefunds(db, 'dodo', 'test', 'pay', 'second'))
  assert.equal(sqlite.prepare("SELECT refunded FROM starter_charges WHERE id='c'").get()?.refunded, 0)
})

for (const phase of ['charge', 'early', 'pending']) {
  test(`Dodo ${phase} settlement requires the complete set of consistent refund records`, async () => {
    const cases: Array<[string, [number, number][], boolean]> = [
      ['equal but partial', [[1000, 0]], false],
      ['underpaid full', [[300, 1]], false],
      ['full plus partial', [[300, 1], [700, 0]], false],
      ['two partial', [[300, 0], [700, 0]], true],
      ['single full', [[1000, 1]], true],
      ['equal installments', [[500, 0], [500, 0]], true],
      ['full then partial', [[1000, 1], [300, 0]], true],
      ['partial then full', [[300, 0], [1000, 1]], true],
      ['excess installments', [[600, 0], [500, 0]], false],
    ]
    for (const [label, parts, covered] of cases) {
      const { db, env, sqlite } = await paid(false)
      try {
        const charge = () => sqlite.exec(`INSERT INTO starter_charges
          (id,order_id,provider,environment,payment_ref,cycle_ref,minor_amount,currency,units)
          VALUES ('renew','o','dodo','test','renewal','cycle',1000,'USD',100)`)
        const settle = () => db.batch(settleRefunds(db, 'dodo', 'test', 'renewal', 'settle'))
        if (phase === 'charge') charge()
        for (const [i, [amount, full]] of parts.entries()) {
          const ref = 'part' + i
          sqlite.prepare(`INSERT INTO starter_refunds VALUES ('dodo','test',?,'renewal',?,'USD',?,'review',1)`)
            .run(ref, amount, full)
          sqlite.prepare(`INSERT INTO starter_refund_evidence
            (provider,environment,refund_ref,payment_ref,amount,currency,source_event_ref,merchant_ref,created_at)
            VALUES ('dodo','test',?,'renewal',?,'USD',?,?,1)`).run(ref, amount, ref, merchantRef(env, 'dodo'))
        }
        if (phase !== 'charge') await settle()
        if (phase === 'early') charge()
        if (phase === 'pending') {
          sqlite.exec(`UPDATE starter_orders SET kind='subscription',subscription_status='ended' WHERE id='o';
            INSERT INTO starter_payment_events VALUES ('dodo','test','pay-event',1);
            INSERT INTO starter_pending_renewals(id,order_id,provider,environment,payment_ref,event_ref,cycle_ref,
                amount_minor,currency,credits,payload_json,created_at)
              VALUES ('pending','o','dodo','test','renewal','pay-event','cycle',1000,'USD',100,'{}',1)`)
        }
        await settle()
        await settle()
        const sql = phase === 'pending'
          ? "SELECT status='resolved' AS covered FROM starter_pending_renewals WHERE id='pending'"
          : "SELECT refunded AS covered FROM starter_charges WHERE id='renew'"
        assert.equal(sqlite.prepare(sql).get()?.covered, Number(covered), label)
      } finally { sqlite.close() }
    }
  })
}

test('Stripe can confirm the original charge on a smaller final installment only with matching evidence', async t => {
  const { db, sqlite } = await paid()
  t.after(() => sqlite.close())
  sqlite.exec(`UPDATE starter_orders SET provider='stripe';
    UPDATE starter_charges SET provider='stripe';
    DELETE FROM starter_order_merchants;
    INSERT INTO starter_refunds VALUES ('stripe','test','last','pay',200,'USD',1,'review',1);
    INSERT INTO starter_refund_evidence
      (provider,environment,refund_ref,payment_ref,amount,currency,source_event_ref,original_amount,created_at)
      VALUES ('stripe','test','last','pay',200,'USD','event',499,1)`)
  const settle = () => db.batch(settleRefunds(db, 'stripe', 'test', 'pay', 'event'))
  const state = () => sqlite.prepare('SELECT refunded FROM starter_charges').get()?.refunded
  await settle()
  assert.equal(state(), 0)
  sqlite.exec('UPDATE starter_refund_evidence SET original_amount=500, conflicted=1')
  await settle()
  assert.equal(state(), 0)
  sqlite.exec('UPDATE starter_refund_evidence SET conflicted=0')
  await settle()
  assert.equal(state(), 1)
  assert.equal(sqlite.prepare('SELECT amount FROM starter_refunds').get()?.amount, 200)
})

for (const provider of ['stripe', 'dodo', 'waffo']) {
  test(`${provider}: a verified full refund prevails without counting the previous installment twice`, async () => {
    for (const firstFull of [false, true]) {
      const { db, env, sqlite } = await paid()
      try {
        env.WAFFO_MERCHANT_ID = 'merchant'
        env.WAFFO_STORE_ID = 'store'
        sqlite.prepare('UPDATE starter_orders SET provider=?, minor_amount=1000').run(provider)
        sqlite.prepare('UPDATE starter_charges SET provider=?, minor_amount=1000').run(provider)
        sqlite.exec('DELETE FROM starter_order_merchants')
        const merchant = merchantRef(env, provider)
        if (merchant) sqlite.prepare("INSERT INTO starter_order_merchants VALUES ('o',?)").run(merchant)
        for (const full of [firstFull, !firstFull]) {
          const ref = full ? 'confirmed' : 'partial'
          const amount = full ? 1000 : 300
          sqlite.prepare(`INSERT INTO starter_refunds VALUES (?,'test',?,'pay',?,'USD',?,'review',1)`)
            .run(provider, ref, amount, Number(full))
          sqlite.prepare(`INSERT INTO starter_refund_evidence
            (provider,environment,refund_ref,payment_ref,amount,currency,source_event_ref,merchant_ref,original_amount,created_at)
            VALUES (?,'test',?,'pay',?,'USD',?,?,?,1)`)
            .run(provider, ref, amount, ref, merchant, provider === 'dodo' ? null : 1000)
          for (let i = 0; i < 2; i++) await db.batch(settleRefunds(db, provider, 'test', 'pay', ref))
        }
        assert.deepEqual(sqlite.prepare('SELECT amount,status FROM starter_refunds ORDER BY amount').all()
          .map(row => [row.amount, row.status]), [[300,'review'],[1000,'applied']])
        assert.deepEqual(sqlite.prepare('SELECT applied_event_ref FROM starter_refund_evidence ORDER BY amount').all()
          .map(row => row.applied_event_ref), [null, 'confirmed'])
        assert.deepEqual(sqlite.prepare("SELECT units FROM starter_credit_ledger WHERE action='reclaim'").all()
          .map(row => row.units), [100])
        assert.equal(sqlite.prepare('SELECT refunded FROM starter_charges').get()?.refunded, 1)
      } finally { sqlite.close() }
    }
  })
}
