import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminOperationRegistry } from '../../src/admin/operations/index.ts'
import { handleAdminApiRequest } from '../../src/admin/control-plane/http-adapter.ts'
import { commerceAdminOperations } from '../../src/commerce/admin-operations.ts'
import * as accounts from '../../src/commerce/accounts.ts'
import { fixture, origin, seedIdentity } from './fixture.ts'

const registry = createAdminOperationRegistry(commerceAdminOperations)
const root = '/api/admin/reviews/disputes/legacy/'
const key = { provider: 'stripe', environment: 'test', disputeRef: 'old_case', paymentRef: 'paid' }
async function sample(enabled = true) {
  const { db, env, sqlite } = fixture()
  const owner = await seedIdentity(sqlite, 'owner')
  const user = await seedIdentity(sqlite, 'customer')
  const admin = await seedIdentity(sqlite, 'admin')
  const email = 'owner@example.test'
  Object.assign(env, { A7S_OWNER_EMAIL: email, A7S_ADMIN_AUTH: 'account', A7S_DOMAIN: new URL(origin).host,
    LEGACY_DISPUTE_CONFIRMATION: String(enabled), STRIPE_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test_fixture' })
  sqlite.prepare('UPDATE starter_users SET login_hash=? WHERE id=?').run((await accounts.emailFingerprint(env, email))!, owner.context.userId)
  sqlite.prepare("INSERT INTO starter_admin_user_roles VALUES (?, 'role_super_admin', 'fixture', unixepoch())").run(admin.context.userId)
  sqlite.exec(`INSERT INTO starter_payment_disputes (
      provider, environment, payment_ref, dispute_ref, status, dispute_amount, currency,
      upstream_at_ms, source_event_ref, created_at, updated_at
    ) VALUES ('stripe','test','paid','old_case','lost',1000,'USD',1000,'event',1,1)`)
  sqlite.prepare(`INSERT INTO starter_orders (id, account_id, buyer_id, request_key, provider, environment,
    sku, product_ref, kind, units, minor_amount, currency, status, created)
    VALUES ('order',?,?,'checkout','stripe','test','pack','price','pack',100,1000,'USD','paid',1)`).run(user.context.accountId, user.context.userId)
  sqlite.exec(`INSERT INTO starter_charges (id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
      VALUES ('charge','order','stripe','test','paid','one',1000,'USD',100);
    INSERT INTO starter_credit_batches(id,account_id,units,starts) SELECT 'charge',account_id,100,1 FROM starter_orders`)
  let csrf = ''
  const send = async (path: string, body?: object, cookie = owner.cookie) => {
    const request = new Request(origin + path, { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
      headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json', 'X-Owner-Confirm-Token': csrf } })
    const result = await handleAdminApiRequest({ request, registry, env, accounts })
    assert.match(result.headers.get('Cache-Control')!, /private, no-store/)
    return { status: result.status, data: await result.json() }
  }
  csrf = (await send('/api/admin/session')).data.confirmToken
  const preview = () => send(root + 'preview?' + new URLSearchParams(key))
  const decide = (previewToken: string, decision = 'record_only', requestId = 'request_123456') =>
    send(root + 'confirm', { ...key, previewToken, decision, requestId, confirm: true,
      reason: 'Checked original payment', evidenceRef: 'case-receipt-1' })
  return { sqlite, db, send, preview, decide, admin, user, owner }
}

test('only an authenticated site owner can preview history, and writes require explicit cutover', async () => {
  const { sqlite, send, admin, user, preview, decide } = await sample(false)
  for (const cookie of [admin.cookie, user.cookie, '']) assert.equal((await send(root + 'list', undefined, cookie)).status, 403)
  const before = sqlite.prepare('SELECT total_changes() AS n').get()?.n
  assert.equal((await send(root + 'list')).data.items.length, 1)
  const p = await preview()
  assert.equal(p.status, 200)
  assert.equal(p.data.enabled, false)
  assert.equal(sqlite.prepare('SELECT total_changes() AS n').get()?.n, before)
  assert.equal((await decide(p.data.previewToken)).status, 403)
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_dispute_decisions').get()?.n, 0)
})

test('a downgraded schema never enables historical decisions', async () => {
  const { sqlite, preview, decide } = await sample()
  const p = await preview()
  sqlite.exec(`DROP TRIGGER starter_guard_decided_dispute;
    CREATE TRIGGER starter_guard_decided_dispute BEFORE INSERT ON starter_payment_disputes
    BEGIN SELECT 'dispute_already_decided'; END;`)
  assert.equal((await decide(p.data.previewToken)).status, 503)
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_dispute_decisions').get()?.n, 0)
})

for (const decision of ['record_only', 'reclaim']) test('a case can be decided once: ' + decision, async () => {
  const { sqlite, preview, decide } = await sample()
  const p = await preview()
  assert.equal(p.status, 200)
  const result = await decide(p.data.previewToken, decision)
  assert.equal(result.status, 200, JSON.stringify(result.data))
  assert.equal((await decide(p.data.previewToken, decision)).status, 200)
  assert.equal((await decide(p.data.previewToken, decision, 'different_request')).status, 409)
  assert.equal((await decide(p.data.previewToken, decision === 'reclaim' ? 'record_only' : 'reclaim')).status, 409)
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM starter_admin_audit').get()?.n, 1)
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM starter_credit_ledger WHERE action='reclaim'").get()?.n, Number(decision === 'reclaim'))
})

for (const race of ['session', 'authority', 'other payment state', 'dispute changed']) test('revalidate before deciding: ' + race, async () => {
  const { db, sqlite, preview, decide, owner } = await sample()
  const p = await preview()
  const original = db.batch.bind(db)
  db.batch = async batch => {
    db.batch = original
    if (race === 'session') sqlite.prepare('DELETE FROM starter_sessions WHERE token_hash=?').run(owner.context.credential)
    if (race === 'authority') sqlite.prepare('UPDATE starter_users SET email_verified=0 WHERE id=?').run(owner.context.userId)
    if (race === 'other payment state') sqlite.exec("UPDATE starter_orders SET revision=revision+1 WHERE id='order'")
    if (race === 'dispute changed') sqlite.exec("UPDATE starter_dispute_cases SET status='won'")
    return original(batch)
  }
  assert.ok([403, 409].includes((await decide(p.data.previewToken, 'reclaim')).status))
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_dispute_decisions').get()?.n, 0)
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_admin_audit').get()?.n, 0)
  assert.equal(sqlite.prepare('SELECT refunded FROM starter_charges').get()?.refunded, 0)
})

for (const used of [0, 100]) test('do not count unissued credits as a loss, actual spend ' + used, async () => {
  const { sqlite, preview, decide, user } = await sample()
  if (used) {
    sqlite.prepare(`INSERT INTO starter_tasks(id,account_id,actor,task_key,input_hash,units,created)
      VALUES ('spent',?,?,'task','hash',100,unixepoch())`).run(user.context.accountId, user.context.userId)
    sqlite.exec("UPDATE starter_tasks SET state='spent',completed=unixepoch() WHERE id='spent'")
  } else {
    sqlite.exec('DELETE FROM starter_credit_ledger; DELETE FROM starter_credit_batches')
  }
  const p = await preview()
  assert.equal(p.data.credits.affected, 0)
  assert.equal((await decide(p.data.previewToken, 'reclaim')).status, 200)
  assert.equal(sqlite.prepare('SELECT shortfall_credits FROM starter_payment_disputes').get()?.shortfall_credits, used)
  assert.equal(sqlite.prepare('SELECT reclaimed_credits FROM starter_payment_disputes').get()?.reclaimed_credits, 0)
})

test('a failed audit rolls back the decision and charge so the original request can retry', async () => {
  const { sqlite, preview, decide } = await sample()
  const p = await preview()
  sqlite.exec(`CREATE TRIGGER reject_decision BEFORE INSERT ON starter_admin_audit BEGIN SELECT RAISE(ABORT,'test_abort'); END`)
  assert.equal((await decide(p.data.previewToken, 'reclaim')).status, 500)
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM starter_dispute_decisions').get()?.n, 0)
  assert.equal(sqlite.prepare('SELECT refunded FROM starter_charges').get()?.refunded, 0)
  sqlite.exec('DROP TRIGGER reject_decision')
  assert.equal((await decide(p.data.previewToken, 'reclaim')).status, 200)
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM starter_credit_ledger WHERE action='reclaim'").get()?.n, 1)
})
