import assert from 'node:assert/strict'
import test from 'node:test'
import type { AdminDatabase } from '../../src/admin/control-plane/contracts.ts'
import { getAdminFunnel, listAdminOrders, listAdminUsers } from '../../src/commerce/admin-service.ts'
import { fixture } from './fixture.ts'

function tracedFixture() {
  const { sqlite, db, env } = fixture()
  const plans: string[] = []
  const admin: AdminDatabase = {
    prepare(query) {
      const rows = sqlite.prepare('EXPLAIN QUERY PLAN ' + query).all() as { detail: string }[]
      plans.push(...rows.map(row => row.detail))
      return (db as unknown as AdminDatabase).prepare(query)
    },
  }
  return { sqlite, env, admin, plans }
}

test('admin funnel, directory and deep order pages use indexed charge lookups', async t => {
  const { sqlite, admin, env, plans } = tracedFixture()
  t.after(() => sqlite.close())
  await getAdminFunnel(admin, { ...env }, 'test', { days: 30, utm_source: '' }, fetch)
  await listAdminUsers(admin, env, 'test', {})
  await listAdminOrders(admin, 'test', { page: 2000 })
  const plan = plans.join('\n')
  assert.doesNotMatch(plan, /SCAN c\b/)
  assert.match(plan, /SEARCH c USING INDEX starter_charges_order /)
  assert.match(plan, /USING INDEX starter_orders_recent\b/)
  assert.match(plan, /USING INDEX starter_orders_buyer\b/)
  assert.match(sqlite.prepare("SELECT sql FROM sqlite_schema WHERE name = 'starter_charges_active_cycle_unique'").get()!.sql as string,
    /UNIQUE[\s\S]+WHERE refunded = 0/)
})

test('funnel totals only look up orders for users in the signup window', async t => {
  const { sqlite, admin, env, plans } = tracedFixture()
  t.after(() => sqlite.close())
  await getAdminFunnel(admin, { ...env }, 'test', { days: 30 }, fetch)
  assert.doesNotMatch(plans.join('\n'), /SCAN (o|a|c)\b/)
  assert.match(plans.join('\n'), /SEARCH a USING INDEX idx_starter_user_attr_created/)
})

test('directory pages only look up matching accounts, buyers and roles after filtering', async t => {
  const { sqlite, admin, env, plans } = tracedFixture()
  t.after(() => sqlite.close())
  sqlite.exec(`
    INSERT INTO starter_users(id, login_hash, email_verified) VALUES ('a', 'a', 1), ('b', 'b', 1), ('c', 'c', 1);
    INSERT INTO starter_accounts VALUES ('personal', 'personal', 'b'), ('team', 'team', NULL);
    INSERT INTO starter_members VALUES ('personal', 'b', 'owner'), ('team', 'b', 'owner');
    INSERT INTO starter_user_attributions(user_id, created_at, utm_source)
      VALUES ('a', 10, 'other'), ('b', 8, 'source'), ('c', 8, 'source');
    INSERT INTO starter_admin_user_roles VALUES ('b', 'role_super_admin', 'seed', 1);
    INSERT INTO starter_preferences(user_id, display_name, low_balance) VALUES ('b', '100%', 0);
  `)
  for (const [id, account, mode, refunded] of [
    ['home', 'personal', 'test', 0], ['group', 'team', 'test', 0],
    ['returned', 'personal', 'test', 1], ['other', 'personal', 'live', 0],
  ] as const) {
    sqlite.prepare(`INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku,
      product_ref, kind, units, minor_amount, currency, status, created)
      VALUES (?, ?, 'b', ?, 'stripe', ?, 'credits', 'pack', 'pack', 10, 200, 'EUR', 'paid', 1)`)
      .run(id, account, id, mode)
    sqlite.prepare(`INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
      VALUES (?, ?, 'stripe', ?, ?, 'one', 200, 'EUR', 10)`).run(id, id, mode, id)
    sqlite.prepare('INSERT INTO starter_credit_batches(id, account_id, units, starts) VALUES (?, ?, 10, 1)').run(id, account)
    if (refunded) sqlite.prepare('UPDATE starter_charges SET refunded = 1 WHERE id = ?').run(id)
  }

  const page = await listAdminUsers(admin, env, 'test', { page: 2, pageSize: 1, status: 'active', utmSource: 'source' })
  assert.equal(page.total, 2)
  const [buyer] = page.items
  assert.equal(buyer.userId, 'b')
  assert.equal(buyer.balance, 10) // Personal credits only, with refunded and live batches excluded.
  assert.equal(buyer.paidOrders, 2) // Spend belongs to the buyer, even for a team purchase.
  assert.equal(buyer.paidMinor, 400)
  assert.equal(buyer.paidCurrency, 'EUR')
  assert.deepEqual(buyer.roles, ['super_admin'])
  const filtered = await listAdminUsers(admin, env, 'test', { search: '%', role: 'super_admin' })
  assert.deepEqual(filtered.items, page.items)
  const plan = plans.join('\n')
  assert.doesNotMatch(plan, /SCAN (o|c|b|ur)\b/)
  assert.match(plan, /SEARCH o USING INDEX starter_orders_buyer/)
  assert.match(plan, /SEARCH b USING INDEX starter_credit_account/)
})

test('the first directory page uses the signup index and keeps undated users in the same order', async t => {
  const { sqlite, admin, env, plans } = tracedFixture()
  t.after(() => sqlite.close())
  sqlite.exec(`
    INSERT INTO starter_users(id, login_hash, email_verified)
      VALUES ('a', 'a', 1), ('b', 'b', 1), ('c', 'c', 1), ('d', 'd', 1),
             ('e', 'e', 1), ('f', 'f', 1), ('g', 'g', 1), ('h', 'h', 1);
    INSERT INTO starter_user_attributions(user_id, created_at)
      VALUES ('a', 7), ('b', 7), ('c', 8), ('d', 0), ('f', 7), ('g', -1);
  `)
  // Ties straddle two pages. Missing dates sort with zero, ahead of negative dates.
  for (const [index, ids] of [['c', 'f', 'b'], ['a', 'h', 'e'], ['d', 'g'], []].entries()) {
    const result = await listAdminUsers(admin, env, 'test', { page: index + 1, pageSize: 3 })
    assert.equal(result.total, 8)
    assert.deepEqual(result.items.map(row => row.userId), ids)
  }
  const all = await listAdminUsers(admin, env, 'test', { status: 'all' })
  assert.deepEqual(all.items.map(row => row.createdAt), [8, 7, 7, 7, null, null, 0, -1])
  assert.match(plans.join('\n'), /SEARCH attr USING INDEX idx_starter_user_attr_created/)
  plans.length = 0
  const past = await listAdminUsers(admin, env, 'test', { page: 2000 })
  assert.deepEqual(past, { items: [], total: 8, page: 2000, pageSize: 20 })
  // A deep offset must not scan the signup index and then sort the whole directory again.
  assert.doesNotMatch(plans.join('\n'), /SEARCH attr USING INDEX idx_starter_user_attr_created/)
})
