import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { now } from '../../src/commerce/db.ts'
import { commerce } from '../../src/commerce/worker.ts'
import { fixture, origin } from './fixture.ts'

const signingKey = 'whsec_synthetic_fixture'

test('direct Stripe notifications reject other account contexts before any transport or event claim', async t => {
  const { env, sqlite } = fixture()
  Object.assign(env, { STRIPE_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: signingKey })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw new Error('unexpected request') })
  for (const type of ['checkout.session.completed', 'invoice.paid', 'refund.updated', 'charge.dispute.created']) {
    for (const extra of [{ account: 'acct_elsewhere' }, { context: 'acct_other' }]) {
      const raw = JSON.stringify({ type, id: crypto.randomUUID(), ...extra, livemode: false, data: { object: { id: 'obj', charge: 'ch' } } })
      const time = now()
      const signature = createHmac('sha256', signingKey).update(time + '.' + raw).digest('hex')
      const result = await commerce(new Request(origin + '/api/commerce/webhooks/stripe', {
        method: 'POST', body: raw, headers: { 'Stripe-Signature': 't=' + time + ',v1=' + signature },
      }), env)
      assert.equal(result.status, 401)
    }
  }
  assert.equal(calls, 0)
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_payment_events').get()?.n, 0)
})

test('direct Stripe delivery accepts absent and empty optional scope fields', async () => {
  const { env, sqlite } = fixture()
  Object.assign(env, { STRIPE_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: signingKey })
  for (const extra of [{}, { account: null, context: null }, { account: '', context: '' }]) {
    const raw = JSON.stringify({ id: crypto.randomUUID(), type: 'charge.dispute.created', livemode: false, ...extra,
      data: { object: { id: crypto.randomUUID(), payment_intent: crypto.randomUUID(), status: 'needs_response', currency: 'usd', amount: 500 } } })
    const time = now()
    const signature = createHmac('sha256', signingKey).update(time + '.' + raw).digest('hex')
    const result = await commerce(new Request(origin + '/api/commerce/webhooks/stripe', {
      method: 'POST', body: raw, headers: { 'Stripe-Signature': 't=' + time + ',v1=' + signature },
    }), env)
    assert.equal(result.status, 200)
  }
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_payment_events').get()?.n, 3)
})
