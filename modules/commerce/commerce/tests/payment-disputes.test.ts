import assert from 'node:assert/strict'
import test from 'node:test'
import { applyEvent, checkout, entitlements, paymentProof, type Order, type PaymentEvent, type Adapter } from '../../src/commerce/billing.ts'
import { getAccountDisputeSummary } from '../../src/commerce/billing/dispute.ts'
import { reserveTask, settleTask } from '../../src/commerce/tasks.ts'
import { fixture, seedIdentity, setting } from './fixture.ts'

const double: Adapter = {
  async create() { return { id: 'session', url: 'https://payments.example.test/' } },
  async portal() { throw Error('unexpected portal') },
  async read() { throw Error('unexpected network') },
}

async function purchase() {
  const { db, env, sqlite } = fixture()
  const { context } = await seedIdentity(sqlite, 'dispute')
  env.COMMERCE_CATALOG = JSON.stringify({ defaultProvider: 'stripe', products: [setting()] })
  const result = await checkout(db, env, { stripe: double }, context, 'pack', 'purchase-request-0001', 'en')
  const order = sqlite.prepare('SELECT * FROM starter_orders WHERE id=?').get(result.order) as unknown as Order
  const payment: PaymentEvent = { type: 'payment', order: { id: order.id, proof: await paymentProof(env, order) },
    payment: 'pi', cycle: 'one', customer: 'buyer', product: order.product_ref, amount: 1000, list: 1000, due: 1000, currency: 'USD' }
  const send = (id: string, event: PaymentEvent) => applyEvent(db, env, 'stripe', 'test', id, event)
  let seq = 0
  const dispute = (status: 'open' | 'won' | 'lost', amount = 1000, ref = 'case1', currency = 'USD') => {
    ++seq
    return send('notice' + seq, { type: 'dispute', dispute: ref, payment: 'pi', amount, status, currency, at: 1800000000000 + seq })
  }
  const units = async () => (await entitlements(db, context)).units
  const frozen = async () => (await getAccountDisputeSummary(db, context.accountId, 'test')).frozenDisputeCredits
  const count = (table: string) => sqlite.prepare('SELECT COUNT(*) n FROM starter_' + table).get()?.n
  const use = (key: string, n: number) => reserveTask(db, context, { taskKey: key.padEnd(20, 'x'), units: n, inputHash: 'a'.repeat(64) })
  return { db, sqlite, payment, dispute, units, frozen, count, use, send, pay: () => send('pay', payment) }
}

test('an open dispute before payment blocks allocation without minting a batch until a valid win', async t => {
  const p = await purchase()
  t.after(() => p.sqlite.close())
  await p.dispute('open')
  await p.pay()
  assert.equal(p.count('credit_batches'), 0)
  assert.equal(await p.units(), 0)
  assert.equal(await p.frozen(), 100)
  await assert.rejects(p.use('blocked', 30), /insufficient_credits/)
  await p.dispute('won')
  await p.dispute('won')
  assert.equal(await p.units(), 100)
  assert.equal(p.count('credit_ledger'), 1)
  const hold = await p.use('consume', 30)
  await settleTask(p.db, hold.task.id)
  assert.equal(await p.units(), 70)
})

test('a pre-payment loss has no issued credits, no reclaim and no shortfall', async t => {
  const p = await purchase()
  t.after(() => p.sqlite.close())
  await p.dispute('lost')
  await p.pay()
  await p.dispute('won')
  await p.send('pay-again', p.payment)
  assert.equal(p.count('credit_batches'), 0)
  assert.equal(p.count('credit_ledger'), 0)
  assert.equal(await p.units(), 0)
  assert.deepEqual(Object.values(p.sqlite.prepare('SELECT reclaim_applied, reclaimed_credits, shortfall_credits FROM starter_payment_disputes').get()!), [1, 0, 0])
})

test('the last independent case must be released before a charge becomes usable', async t => {
  const p = await purchase()
  t.after(() => p.sqlite.close())
  await p.pay()
  await p.dispute('open')
  await p.dispute('open', 300, 'case2')
  assert.equal(await p.frozen(), 100)
  await p.dispute('won')
  assert.equal(await p.units(), 0)
  await p.dispute('lost', 300, 'case2')
  await assert.rejects(p.use('blocked', 30), /insufficient_credits/)
  await p.dispute('won', 300, 'case2')
  assert.equal(await p.units(), 100)
  assert.equal(p.count('credit_ledger'), 1)
})

test('only a matching full loss can revoke issued credits', async t => {
  const p = await purchase()
  t.after(() => p.sqlite.close())
  await p.pay()
  await p.dispute('lost', 1000, 'case1', 'EUR')
  await p.dispute('lost', 1200)
  assert.equal(await p.units(), 100)
  await p.dispute('lost')
  assert.equal(await p.units(), 0)
  assert.equal(p.count('credit_ledger'), 2)
})

for (const source of [{ disputeRef: 'case2' }, { disputeRef: 'case1' }, {}]) {
  test(`legacy dispute source ${JSON.stringify(source)} is checked before adoption`, async t => {
    const p = await purchase()
    t.after(() => p.sqlite.close())
    await p.pay()
    p.sqlite.exec(`INSERT INTO starter_payment_events VALUES ('stripe','test','history',1);
      INSERT INTO starter_payment_disputes
        (provider,environment,payment_ref,dispute_ref,status,stage,dispute_amount,currency,
         source_event_ref,upstream_at_ms,created_at,updated_at)
        VALUES ('stripe','test','pi','case1','open','formal',1000,'USD','history',1000000,1,1);`)
    p.sqlite.prepare("INSERT INTO starter_payment_event_details VALUES ('stripe','test','history',?,'old')")
      .run(JSON.stringify(source))
    await p.dispute('lost')
    const conflict = source.disputeRef === 'case2'
    const row = p.sqlite.prepare('SELECT source_event_ref, legacy, adopted FROM starter_dispute_cases').get()!
    assert.deepEqual(Object.values(row), [conflict ? 'history' : 'notice1', 1, conflict ? 0 : 1])
    assert.equal(await p.units(), conflict ? 100 : 0)
    assert.equal(p.sqlite.prepare("SELECT COUNT(*) n FROM starter_billing_reviews WHERE reason = 'dispute_case_mismatch'").get()?.n,
      Number(conflict))
  })
}

test('same-second dispute resolution lets terminal won/lost supersede open without unfreezing on out-of-order open', async t => {
  const sameTs = 1800000100000

  await t.test('open then won in the same second restores frozen credits', async st => {
    const p = await purchase()
    st.after(() => p.sqlite.close())
    await p.pay()
    await p.send('evt-open-1', { type: 'dispute', dispute: 'case-same-won', payment: 'pi', amount: 1000, status: 'open', currency: 'USD', at: sameTs })
    assert.equal(await p.units(), 0)
    assert.equal(await p.frozen(), 100)

    await p.send('evt-won-1', { type: 'dispute', dispute: 'case-same-won', payment: 'pi', amount: 1000, status: 'won', currency: 'USD', at: sameTs })
    assert.equal(await p.units(), 100)
    assert.equal(await p.frozen(), 0)
    assert.equal(p.sqlite.prepare('SELECT status FROM starter_dispute_cases WHERE dispute_ref = ?').get('case-same-won')?.status, 'won')
    assert.equal(p.sqlite.prepare('SELECT status FROM starter_payment_disputes WHERE dispute_ref = ?').get('case-same-won')?.status, 'won')
  })

  await t.test('open then lost in the same second reclaims credits exactly once', async st => {
    const p = await purchase()
    st.after(() => p.sqlite.close())
    await p.pay()
    await p.send('evt-open-2', { type: 'dispute', dispute: 'case-same-lost', payment: 'pi', amount: 1000, status: 'open', currency: 'USD', at: sameTs })
    assert.equal(await p.frozen(), 100)

    await p.send('evt-lost-2', { type: 'dispute', dispute: 'case-same-lost', payment: 'pi', amount: 1000, status: 'lost', currency: 'USD', at: sameTs })
    assert.equal(await p.units(), 0)
    assert.equal(await p.frozen(), 0)
    assert.equal(p.count('credit_ledger'), 2)
    assert.equal(p.sqlite.prepare('SELECT status, reclaim_applied FROM starter_dispute_cases WHERE dispute_ref = ?').get('case-same-lost')?.status, 'lost')
    assert.equal(p.sqlite.prepare('SELECT reclaim_applied FROM starter_dispute_cases WHERE dispute_ref = ?').get('case-same-lost')?.reclaim_applied, 1)
  })

  await t.test('same-second out-of-order open after won or lost is ignored and preserves terminal state', async st => {
    const pWon = await purchase()
    st.after(() => pWon.sqlite.close())
    await pWon.pay()
    await pWon.send('evt-won-first', { type: 'dispute', dispute: 'case-rev-won', payment: 'pi', amount: 1000, status: 'won', currency: 'USD', at: sameTs })
    await pWon.send('evt-open-late', { type: 'dispute', dispute: 'case-rev-won', payment: 'pi', amount: 1000, status: 'open', currency: 'USD', at: sameTs })
    assert.equal(await pWon.units(), 100)
    assert.equal(await pWon.frozen(), 0)
    assert.equal(pWon.sqlite.prepare('SELECT status FROM starter_dispute_cases WHERE dispute_ref = ?').get('case-rev-won')?.status, 'won')

    const pLost = await purchase()
    st.after(() => pLost.sqlite.close())
    await pLost.pay()
    await pLost.send('evt-lost-first', { type: 'dispute', dispute: 'case-rev-lost', payment: 'pi', amount: 1000, status: 'lost', currency: 'USD', at: sameTs })
    await pLost.send('evt-open-after-lost', { type: 'dispute', dispute: 'case-rev-lost', payment: 'pi', amount: 1000, status: 'open', currency: 'USD', at: sameTs })
    await pLost.send('evt-won-after-lost', { type: 'dispute', dispute: 'case-rev-lost', payment: 'pi', amount: 1000, status: 'won', currency: 'USD', at: sameTs })
    assert.equal(await pLost.units(), 0)
    assert.equal(pLost.count('credit_ledger'), 2)
    assert.equal(pLost.sqlite.prepare('SELECT status FROM starter_dispute_cases WHERE dispute_ref = ?').get('case-rev-lost')?.status, 'lost')
    assert.equal(
      pLost.sqlite.prepare("SELECT COUNT(*) n FROM starter_billing_reviews WHERE reason = 'dispute_same_second_conflict'").get()?.n,
      1,
    )
  })

  await t.test('same-second won then lost keeps first terminal disposition without double ledger mutation and routes conflict to review', async st => {
    const p = await purchase()
    st.after(() => p.sqlite.close())
    await p.pay()
    await p.send('evt-won-conflict', { type: 'dispute', dispute: 'case-same-wl', payment: 'pi', amount: 1000, status: 'won', currency: 'USD', at: sameTs })
    await p.send('evt-lost-conflict', { type: 'dispute', dispute: 'case-same-wl', payment: 'pi', amount: 1000, status: 'lost', currency: 'USD', at: sameTs })
    assert.equal(await p.units(), 100)
    assert.equal(p.count('credit_ledger'), 1)
    assert.equal(p.sqlite.prepare('SELECT status FROM starter_dispute_cases WHERE dispute_ref = ?').get('case-same-wl')?.status, 'won')
    assert.equal(
      p.sqlite.prepare("SELECT COUNT(*) n FROM starter_billing_reviews WHERE reason = 'dispute_same_second_conflict'").get()?.n,
      1,
    )
  })
})
