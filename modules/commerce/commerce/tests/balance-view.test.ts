import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { commerceMigrations, fixture } from './fixture.ts'

test('one account only reads its own batches and holds', t => {
  const { sqlite } = fixture()
  t.after(() => sqlite.close())
  const plan = sqlite.prepare(`EXPLAIN QUERY PLAN
    SELECT SUM(available), SUM(spent), SUM(held) FROM starter_batch_balance WHERE account_id = ?`)
    .all('personal').map(row => row.detail).join('\n')
  assert.match(plan, /SEARCH b USING INDEX starter_credit_account \(account_id=\?/)
  assert.match(plan, /SEARCH h USING INDEX starter_holds_batch/)
  assert.doesNotMatch(plan, /SCAN (b|h|t)\b/)
})

test('personal and team balances and ledger rows match the previous view after each transition', t => {
  const before = new DatabaseSync(':memory:')
  const { sqlite: after } = fixture()
  t.after(() => { before.close(); after.close() })
  before.exec('PRAGMA foreign_keys = ON')
  for (const file of commerceMigrations.filter(file => file < '0014')) {
    before.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'))
  }
  for (const db of [before, after]) {
    db.function('unixepoch', () => 1_700_000_000)
    db.exec(`
      INSERT INTO starter_users(id, login_hash, email_verified) VALUES ('buyer', 'hash', 1);
      INSERT INTO starter_accounts VALUES ('home', 'personal', 'buyer'), ('team', 'team', NULL);
      INSERT INTO starter_members VALUES ('home', 'buyer', 'owner'), ('team', 'buyer', 'owner');
    `)
  }
  const compare = (label: string, statement: string) => {
    for (const db of [before, after]) db.exec(statement)
    for (const query of [
      'PRAGMA table_info(starter_batch_balance)',
      'SELECT * FROM starter_batch_balance ORDER BY id',
      'SELECT * FROM starter_credit_ledger ORDER BY batch_id, task_id, action',
      'SELECT * FROM starter_holds ORDER BY task_id, batch_id',
      'SELECT * FROM starter_tasks ORDER BY id',
    ]) assert.deepEqual(after.prepare(query).all(), before.prepare(query).all(), label + ' ' + query)
    assert.deepEqual(after.prepare('PRAGMA foreign_key_check').all(), [])
  }
  const balance = (id: string) => {
    const row = after.prepare('SELECT available, spent, held, revoked FROM starter_batch_balance WHERE id = ?').get(id)
    return Object.values(row!)
  }
  const hold = (id: string, account: string, units: number) => `
    INSERT INTO starter_tasks(id, account_id, actor, task_key, input_hash, units, created)
      VALUES ('${id}', '${account}', 'buyer', '${id}', 'input', ${units}, 100)`
  for (const [id, account] of [['a', 'home'], ['b', 'home'], ['c', 'team']]) {
    compare('grant ' + id, `
      INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku,
        product_ref, kind, units, minor_amount, currency, status, created)
      VALUES ('${id}', '${account}', 'buyer', '${id}', 'stripe', 'test', 'credits', 'pack', 'pack', 10, 500, 'USD', 'paid', 1);
      INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
      VALUES ('${id}', '${id}', 'stripe', 'test', '${id}', 'one', 500, 'USD', 10);
      INSERT INTO starter_credit_batches(id, account_id, units, starts) VALUES ('${id}', '${account}', 10, 1);
    `)
    assert.deepEqual(balance(id), [10, 0, 0, 0])
  }
  compare('reserve across batches', hold('job', 'home', 15))
  assert.deepEqual(balance('a'), [0, 0, 10, 0])
  assert.deepEqual(balance('b'), [5, 0, 5, 0])
  for (const db of [before, after]) {
    assert.throws(() => db.exec(hold('extra', 'home', 6)), /starter_insufficient_credits/)
  }
  compare('settle', "UPDATE starter_tasks SET state = 'spent', completed = 101 WHERE id = 'job'")
  assert.deepEqual(balance('b'), [5, 5, 0, 0])
  compare('reserve team', hold('team-job', 'team', 4))
  compare('reserve personal', hold('cancel', 'home', 5))
  compare('release', "UPDATE starter_tasks SET state = 'released', completed = 102 WHERE id = 'cancel'")
  compare('refund with an outstanding hold', hold('refund', 'home', 2))
  compare('reclaim', "UPDATE starter_charges SET refunded = 1 WHERE id = 'b'")
  assert.deepEqual(balance('b'), [5, 5, 0, 1])
  assert.deepEqual(balance('c'), [6, 0, 4, 0])
  assert.equal(after.prepare("SELECT units FROM starter_credit_ledger WHERE action = 'reclaim'").get()?.units, 5)
  compare('dispute', "INSERT INTO starter_active_service_windows VALUES ('window', 'c', 'c', 'one', 1, 1000, 'disputed', 1)")
  assert.deepEqual(balance('c'), [0, 0, 4, 0])
  for (const db of [before, after]) {
    assert.throws(() => db.exec(hold('frozen', 'team', 1)), /starter_insufficient_credits/)
    assert.throws(() => db.exec(hold('revoked', 'home', 1)), /starter_insufficient_credits/)
  }
  compare('resolve', "UPDATE starter_active_service_windows SET status = 'active' WHERE charge_id = 'c'")
  assert.deepEqual(balance('c'), [6, 0, 4, 0])
  compare('period conflict', `
    UPDATE starter_charges SET subscription_ref = 'sub' WHERE id = 'c';
    INSERT INTO starter_subscription_periods(order_id, subscription_ref, cycle_ref, starts, expires, conflict_event_ref)
    VALUES ('c', 'sub', 'one', 1, 1000, 'conflict');
  `)
  assert.deepEqual(balance('c'), [0, 0, 4, 0])
})
