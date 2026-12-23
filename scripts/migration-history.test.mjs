import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import {
  assertCompatiblePaymentEventsSchema,
  assertNoDuplicateAccountOwners,
  assertNoOverlappingActiveCharges,
  assertRequiredSchemaContract,
  databaseStatus,
  histories,
  migrate,
} from '../template/scripts/resources.mjs'

const readPathIndexes = '0013_read_path_indexes.sql'
const accountBalanceView = '0014_account_scoped_balance_view.sql'
const settlement = '0015_payment_settlement.sql'
const commerce = ['0001_identity.sql', '0002_billing.sql', '0003_dodo_portal.sql',
  '0004_account_settings.sql', '0005_resources.sql', '0006_auth_and_audit.sql',
  '0007_integrity_and_verification.sql', '0008_consistency_and_hardening.sql',
  '0009_admin_platform.sql', '0010_admin_agent_control_plane.sql',
  '0011_redeem_and_invoices.sql', '0012_disputes_signup_bonus_and_view_as.sql',
  readPathIndexes, accountBalanceView, settlement]
const owner = ['0001_owner_media.sql']
const media = ['0001_media_jobs.sql', '0002_job_indexes.sql']

test('setup and upgrade guides identify both migration histories and the current balance view', () => {
  for (const path of ['START.md', 'UPGRADING.md']) {
    const guide = readFileSync(path, 'utf8')
    for (const file of [readPathIndexes, accountBalanceView, media.at(-1)]) assert.ok(guide.includes(file), path + ' ' + file)
    for (const table of ['d1_migrations', 'starter_media_migrations']) assert.ok(guide.includes(table), path + ' ' + table)
  }
  assert.ok(readFileSync('modules/commerce/commerce/setup.md', 'utf8').includes(accountBalanceView))
})

test('published migration bytes stay immutable across upgrades', () => {
  const hashes = {
    'modules/commerce/commerce/migrations/0001_identity.sql': '2178955bbc3049345d6424ba1b7db170caedbdcc79844017453660c1ab9fc33d',
    'modules/commerce/commerce/migrations/0002_billing.sql': '96e54a9abd38ef2538b42252da7408e202e8a23552afc7621c41c905cc353100',
    'modules/commerce/commerce/migrations/0003_dodo_portal.sql': '8f630c43eba8c23421d9e2f7dadfef4ebec72d39d6f70a7c7b8a6a9f2e3c138c',
    'modules/commerce/commerce/migrations/0004_account_settings.sql': '588ca3936a8187bebbf45dd60afaeecc5fcc37f9cd904755381cb62b87817bee',
    'modules/commerce/commerce/migrations/0005_resources.sql': '6f2ac54159f0066bfb386386322cf157f3da9d953366e7ff06ecc35e2afbf107',
    'modules/commerce/commerce/migrations/0006_auth_and_audit.sql': '5fe37fc03bd520cab841137a4950eebae6e3800a1f79dd55c2b043ede7ce196c',
    'modules/commerce/commerce/migrations/0007_integrity_and_verification.sql': '9e578b07d4072b31772ace181ba9259e10f541a9d51e1ca82f178a7f1e502e61',
    'modules/commerce/commerce/migrations/0008_consistency_and_hardening.sql': 'bf8753f44d188daa1aeb4af6184ea933f2203ff67b45ac9fb04e30c1cc742c31',
    'modules/commerce/commerce/migrations/0009_admin_platform.sql': '529f95b9c3d81361d5418f4c583c3c3f26a0ec36796948dc223912c709e8069c',
    'modules/commerce/commerce/migrations/0010_admin_agent_control_plane.sql': '6b6ceb888b14a6f8d6e9ab76609349ac16e12dd24970d5a49a3e31e8d3bf5e34',
    'modules/commerce/commerce/migrations/0011_redeem_and_invoices.sql': '43153c39b250cdd5aa14277f82fdb159e5b58f23bde1fec24d18803bddf377b0',
    'modules/commerce/commerce/migrations/0012_disputes_signup_bonus_and_view_as.sql': '1708062d2f6228cb03502dbcdc520df9d5d1ddb2516c99d4a69867f5e142e09d',
    'modules/commerce/commerce/migrations/0013_read_path_indexes.sql': 'dee7f7eedaebb219d3f4763ab7365490ca3bdf86d020a92feb37d4f21c3abe81',
    'modules/commerce/commerce/migrations/0014_account_scoped_balance_view.sql': 'd9192e31f4485cf238ab85e139465665ffd45bd410db4839efa8f1b2b71761c8',
    'modules/commerce/commerce/migrations/0015_payment_settlement.sql': 'b4f825a210f787093e1802d534785982972acefd1bfbf33fee2ef2b8219fd36a',
    'template/media/migrations/0001_media_jobs.sql': '24e99959ae7e267873053f78849ae80c076eda41d0d8275764c5bbceb421815d',
    'template/media/migrations/0002_job_indexes.sql': '118cae9266dec05a3d20468f9898a2cda0ec3c1bb34189341fd4d63cb21bf605',
  }
  const settlementPath = 'modules/commerce/commerce/migrations/' + settlement
  assert.equal(createHash('sha256').update(readFileSync(settlementPath)).digest('hex'), hashes[settlementPath])
  for (const [path, expected] of Object.entries(hashes)) {
    assert.equal(createHash('sha256').update(readFileSync(path, 'utf8').replaceAll('\r\n', '\n')).digest('hex'), expected, path)
  }
})

test('deployment reads existing Commerce and owner migration ledgers separately, including a resource-first upgrade', async t => {
  const root = process.cwd()
  const dir = mkdtempSync(join(tmpdir(), 'starter-migrations-'))
  t.after(() => { process.chdir(root); rmSync(dir, { recursive: true, force: true }) })
  for (const path of ['commerce/migrations', 'media/owner-migrations', 'media/migrations']) {
    const base = path.startsWith('commerce') ? 'modules/commerce' : 'template'
    cpSync(join(root, base, path), join(dir, path), { recursive: true })
  }
  process.chdir(dir)
  const account = { db: crypto.randomUUID(), origin: 'https://local.example.test', mode: 'test', resource: 'media' }
  const independent = { ...account, db: crypto.randomUUID(), mode: 'owner', owner: true }
  const groups = await histories(account)
  const standalone = await histories(independent)
  assert.deepEqual(groups.map(g => g.files), [commerce, media])
  assert.deepEqual(standalone.map(g => g.files), [owner, media])
  assert.deepEqual((await histories({ ...account, resource: undefined })).map(g => g.files), [commerce])
  const databases = new Map()
  for (const plan of [account, independent]) {
    const db = new DatabaseSync(':memory:')
    databases.set(plan.db, db)
    t.after(() => db.close())
    for (const group of plan.owner ? standalone : groups) {
      db.exec('CREATE TABLE ' + group.table + ' (id INTEGER PRIMARY KEY, name TEXT)')
      const files = group.table === 'd1_migrations' ? [...commerce.slice(0, 3), commerce[4]] : group.files
      for (const name of files) {
        db.exec(readFileSync(join(group.dir, name), 'utf8'))
        db.prepare('INSERT INTO ' + group.table + '(name) VALUES (?)').run(name)
      }
    }
    const marker = plan.owner ? 'starter_owner_environment' : 'starter_environment'
    if (plan.owner) db.exec('CREATE TABLE starter_owner_environment (slot INTEGER, origin TEXT, mode TEXT)')
    db.prepare('INSERT INTO ' + marker + ' VALUES (1, ?, ?)').run(plan.origin, plan.mode)
  }
  const status = plan => databaseStatus(args => {
    assert.deepEqual(args.slice(0, 5), ['d1', 'raw', plan.db, '--local', '--sql'])
    assert.match(args[5], /^SELECT /)
    const rows = databases.get(args[2]).prepare(args[5]).all().map(row => Object.values(row))
    return [{ success: true, results: { rows } }]
  }, plan, { local: true })
  assert.deepEqual((await status(independent)).pending, [])
  assert.deepEqual((await status(account)).pending.map(g => g.table), ['d1_migrations'])
  const db = databases.get(account.db)
  for (const name of [commerce[3], ...commerce.slice(5)]) {
    db.exec(readFileSync(join(groups[0].dir, name), 'utf8'))
    db.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run(name)
  }
  assert.deepEqual((await status(account)).pending, [])
  assert.deepEqual(db.prepare('SELECT name FROM d1_migrations ORDER BY id').all().map(row => row.name),
    [...commerce.slice(0, 3), commerce[4], commerce[3], ...commerce.slice(5)])
  await assert.rejects(status({ ...account, db: independent.db }), /separate databases/)
  await assert.rejects(status({ ...independent, db: account.db }), /separate databases/)
  for (const file of ['0099_unrecognized.sql', commerce[3], commerce[4]]) {
    db.prepare('UPDATE d1_migrations SET name = ? WHERE id = 2').run(file)
    await assert.rejects(status(account), /Unexpected D1 history/)
  }
  db.prepare('UPDATE d1_migrations SET name = ? WHERE id = 2').run(commerce[1])
  db.exec('DROP TABLE starter_key_history')
  await assert.rejects(status(account), /incomplete/)

  // Duplicate owner preflight check must surface exact account_id, owners, and manual SQL without silent demotion.
  const legacyDb = new DatabaseSync(':memory:')
  t.after(() => legacyDb.close())
  legacyDb.exec(readFileSync(join(groups[0].dir, '0001_identity.sql'), 'utf8'))
  legacyDb.exec(`
    INSERT INTO starter_users(id, login_hash) VALUES ('u-a', 'h-a'), ('u-b', 'h-b');
    INSERT INTO starter_accounts(id, kind) VALUES ('team-dup', 'team');
    INSERT INTO starter_members(account_id, user_id, role) VALUES ('team-dup', 'u-a', 'owner'), ('team-dup', 'u-b', 'owner');
  `)
  const runCf = args => {
    const sqlIndex = args.indexOf('--sql')
    const query = args[sqlIndex + 1]
    const params = []
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--params') params.push(args[i + 1])
    }
    const rows = legacyDb.prepare(query).all(...params).map(row => Object.values(row))
    return [{ success: true, results: { rows } }]
  }
  assert.throws(
    () => assertNoDuplicateAccountOwners(runCf, account, { local: true }),
    /Duplicate account owners detected[\s\S]*team-dup[\s\S]*u-a[\s\S]*u-b[\s\S]*UPDATE starter_members SET role = 'member'/,
  )
  // Both owners must still be untouched (never silently demoted).
  assert.equal(legacyDb.prepare("SELECT COUNT(*) AS n FROM starter_members WHERE account_id = 'team-dup' AND role = 'owner'").get().n, 2)

  // Overlapping unrefunded subscription charges preflight must block migrating a 6-migration DB to 0008 and keep history at 6.
  const overlapDb = new DatabaseSync(':memory:')
  t.after(() => overlapDb.close())
  overlapDb.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)')
  for (const name of commerce.slice(0, 6)) {
    overlapDb.exec(readFileSync(join(groups[0].dir, name), 'utf8'))
    overlapDb.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run(name)
  }
  overlapDb.prepare('INSERT INTO starter_environment VALUES (1, ?, ?)').run(account.origin, account.mode)
  const nowSec = Math.floor(Date.now() / 1000)
  overlapDb.exec(`
    INSERT INTO starter_users(id, login_hash) VALUES ('u-ov', 'h-ov');
    INSERT INTO starter_accounts(id, kind, personal_user) VALUES ('acc-ov', 'personal', 'u-ov');
    INSERT INTO starter_members(account_id, user_id, role) VALUES ('acc-ov', 'u-ov', 'owner');
    INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku, product_ref, kind, units, feature, minor_amount, currency, status, created, subscription_ref, subscription_status)
      VALUES ('ord-ov', 'acc-ov', 'u-ov', 'rk-ov', 'stripe', 'test', 'pro-monthly', 'price_pro', 'subscription', 100, 'pro', 1000, 'USD', 'paid', ${nowSec - 100}, 'sub-ov', 'active');
    INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, period_start, period_end, feature, units, subscription_ref, refunded)
      VALUES
        ('chg-ov-1', 'ord-ov', 'stripe', 'test', 'pay-ov-1', 'cyc-1', 1000, 'USD', ${nowSec}, ${nowSec + 86400}, 'pro', 100, 'sub-ov', 0),
        ('chg-ov-2', 'ord-ov', 'stripe', 'test', 'pay-ov-2', 'cyc-2', 1000, 'USD', ${nowSec + 3}, ${nowSec + 86400}, 'pro', 100, 'sub-ov', 0);
  `)
  const runOverlapCf = args => {
    if (args[1] === 'migrations') throw new Error('migrations apply must not run when overlap preflight fails')
    const sqlIndex = args.indexOf('--sql')
    const query = args[sqlIndex + 1]
    const params = []
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--params') params.push(args[i + 1])
    }
    const rows = overlapDb.prepare(query).all(...params).map(row => Object.values(row))
    return [{ success: true, results: { rows } }]
  }
  const accountNoMedia = { db: account.db, origin: account.origin, mode: account.mode }
  assert.throws(
    () => assertNoOverlappingActiveCharges(runOverlapCf, accountNoMedia, { local: true }),
    /Overlapping unrefunded subscription charges detected[\s\S]*ord-ov[\s\S]*pay-ov-1[\s\S]*pay-ov-2/,
  )
  await assert.rejects(
    migrate(runOverlapCf, accountNoMedia, { local: true, apply: true }),
    /Overlapping unrefunded subscription charges detected[\s\S]*ord-ov[\s\S]*pay-ov-1[\s\S]*pay-ov-2/,
  )
  assert.equal(overlapDb.prepare('SELECT COUNT(*) AS n FROM d1_migrations').get().n, 6)

  // R5-6 defense-in-depth: even if someone bypasses preflight scripts and executes raw 0007+0008 SQL directly
  // on a DB with overlapping unrefunded charges, 0008's active-window overlap trigger (installed BEFORE backfill)
  // atomically aborts with overlapping_service_period instead of creating 2 active overlapping windows!
  overlapDb.exec(readFileSync(join(groups[0].dir, '0007_integrity_and_verification.sql'), 'utf8'))
  assert.throws(
    () => overlapDb.exec(readFileSync(join(groups[0].dir, '0008_consistency_and_hardening.sql'), 'utf8')),
    /overlapping_service_period/,
  )

  // Intermediate 5-column starter_payment_events(details) schema must be rejected explicitly before 0008.
  const fiveColDb = new DatabaseSync(':memory:')
  t.after(() => fiveColDb.close())
  fiveColDb.exec(`
    CREATE TABLE starter_payment_events (
      provider TEXT NOT NULL,
      environment TEXT NOT NULL,
      event_ref TEXT NOT NULL,
      received INTEGER NOT NULL,
      details TEXT,
      PRIMARY KEY (provider, environment, event_ref)
    );
  `)
  const runFiveColCf = args => {
    const sqlIndex = args.indexOf('--sql')
    const query = args[sqlIndex + 1]
    const rows = fiveColDb.prepare(query).all().map(row => Object.values(row))
    return [{ success: true, results: { rows } }]
  }
  assert.throws(
    () => assertCompatiblePaymentEventsSchema(runFiveColCf, accountNoMedia, { local: true }),
    /Unsupported intermediate 5-column starter_payment_events schema detected[\s\S]*starter_payment_event_details/,
  )

  // R6-4: A stale/incomplete same-named 0008 database (missing revision, subscription_checked_event_ref,
  // claimed_event_ref, and CAS/ended-order triggers) must NEVER pass silently:
  // databaseStatus reports schemaCompatible=false with exact missing items, and migrate()/assertRequiredSchemaContract() abort!
  const stale0008Db = new DatabaseSync(':memory:')
  t.after(() => stale0008Db.close())
  stale0008Db.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)')
  for (const name of commerce) {
    stale0008Db.exec(readFileSync(join(groups[0].dir, name), 'utf8'))
    stale0008Db.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run(name)
  }
  stale0008Db.prepare('INSERT INTO starter_environment VALUES (1, ?, ?)').run(account.origin, account.mode)
  // Simulate pre-release 4c3f313 / stale 0008 snapshot by removing the newly added columns and triggers.
  stale0008Db.exec(`
    DROP TRIGGER starter_guard_order_cas;
    DROP TRIGGER starter_guard_charge_on_ended_order;
    ALTER TABLE starter_orders DROP COLUMN revision;
    ALTER TABLE starter_orders DROP COLUMN subscription_checked_event_ref;
    ALTER TABLE starter_pending_renewals DROP COLUMN claimed_event_ref;
    ALTER TABLE starter_subscription_periods DROP COLUMN observed_at;
  `)
  const runStale0008Cf = args => {
    if (args[1] === 'migrations') throw new Error('migrations apply must not run on stale 0008')
    const sqlIndex = args.indexOf('--sql')
    const query = args[sqlIndex + 1]
    assert.match(query, /^SELECT /, 'databaseStatus schema verification must remain strictly read-only SELECT')
    const params = []
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--params') params.push(args[i + 1])
    }
    const rows = stale0008Db.prepare(query).all(...params).map(row => Object.values(row))
    return [{ success: true, results: { rows } }]
  }
  const staleStatus = await databaseStatus(runStale0008Cf, accountNoMedia, { local: true })
  assert.deepEqual(staleStatus.pending, [])
  assert.equal(staleStatus.schemaCompatible, false)
  assert.ok(staleStatus.missingColumns.includes('starter_orders.revision'))
  assert.ok(staleStatus.missingColumns.includes('starter_orders.subscription_checked_event_ref'))
  assert.ok(staleStatus.missingColumns.includes('starter_pending_renewals.claimed_event_ref'))
  assert.ok(staleStatus.missingColumns.includes('starter_subscription_periods.observed_at'))
  assert.ok(staleStatus.missingTriggers.includes('starter_guard_order_cas'))
  assert.ok(staleStatus.missingTriggers.includes('starter_guard_charge_on_ended_order'))
  assert.throws(
    () => assertRequiredSchemaContract(runStale0008Cf, accountNoMedia, { local: true }),
    /starter_orders\.revision[\s\S]*starter_orders\.subscription_checked_event_ref[\s\S]*starter_pending_renewals\.claimed_event_ref[\s\S]*starter_subscription_periods\.observed_at[\s\S]*starter_guard_order_cas[\s\S]*starter_guard_charge_on_ended_order/,
  )
  await assert.rejects(
    migrate(runStale0008Cf, accountNoMedia, { local: true, apply: true }),
    /Incompatible or incomplete 0008_consistency_and_hardening\.sql[\s\S]*starter_orders\.revision[\s\S]*starter_subscription_periods\.observed_at[\s\S]*starter_guard_order_cas/,
  )

  // R7-5: Dropping any individual core ledger trigger (starter_reclaim_batch, starter_allocate_task,
  // starter_finish_task, starter_grant_batch) or dependent view (starter_batch_balance) MUST fail
  // databaseStatus(), assertRequiredSchemaContract(), and migrate() with exact missing object names!
  for (const [kind, name] of [
    ['trigger', 'starter_reclaim_batch'],
    ['trigger', 'starter_allocate_task'],
    ['trigger', 'starter_finish_task'],
    ['trigger', 'starter_grant_batch'],
    ['view', 'starter_batch_balance'],
  ]) {
    const partialDb = new DatabaseSync(':memory:')
    t.after(() => partialDb.close())
    partialDb.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)')
    for (const file of commerce) {
      partialDb.exec(readFileSync(join(groups[0].dir, file), 'utf8'))
      partialDb.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run(file)
    }
    partialDb.prepare('INSERT INTO starter_environment VALUES (1, ?, ?)').run(account.origin, account.mode)
    partialDb.exec(`DROP ${kind.toUpperCase()} ${name}`)

    const runPartialCf = args => {
      if (args[1] === 'migrations') throw new Error(`migrations apply must not run when ${name} is missing`)
      const sqlIndex = args.indexOf('--sql')
      const query = args[sqlIndex + 1]
      assert.match(query, /^SELECT /)
      const params = []
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--params') params.push(args[i + 1])
      }
      const rows = partialDb.prepare(query).all(...params).map(row => Object.values(row))
      return [{ success: true, results: { rows } }]
    }

    const partialStatus = await databaseStatus(runPartialCf, accountNoMedia, { local: true })
    assert.deepEqual(partialStatus.pending, [])
    assert.equal(partialStatus.schemaCompatible, false, `${name}: schemaCompatible must be false`)
    assert.ok(partialStatus.missingSchema.includes(name), `${name}: missingSchema must include ${name}`)
    if (kind === 'trigger') {
      assert.ok(partialStatus.missingTriggers.includes(name), `${name}: missingTriggers must include ${name}`)
    } else {
      assert.ok(partialStatus.missingViews.includes(name), `${name}: missingViews must include ${name}`)
    }
    assert.throws(
      () => assertRequiredSchemaContract(runPartialCf, accountNoMedia, { local: true }),
      new RegExp(name),
    )
    const source = kind === 'view' ? '0014_account_scoped_balance_view' : '0008_consistency_and_hardening'
    await assert.rejects(
      migrate(runPartialCf, accountNoMedia, { local: true, apply: true }),
      new RegExp(`Incompatible or incomplete[\\s\\S]*commerce/migrations/${source}\\.sql: ${name}`),
    )
    if (kind === 'view') {
      partialDb.prepare('DELETE FROM d1_migrations WHERE name = ?').run('0014_account_scoped_balance_view.sql')
      assert.throws(
        () => assertRequiredSchemaContract(runPartialCf, accountNoMedia, { local: true }),
        /commerce\/migrations\/0008_consistency_and_hardening\.sql: starter_batch_balance/,
      )
    }
  }

  // R8-5: Remediation guidance must map each missing object to its exact authoritative last-defining
  // migration file (0001 / 0004 / 0005 / 0008) without mispointing non-0008 triggers to 0008!
  for (const [triggerName, expectedMigration] of [
    ['starter_member_removed', '0001_identity.sql'],
    ['starter_session_created', '0004_account_settings.sql'],
    ['starter_key_created', '0005_resources.sql'],
    ['starter_key_revoked', '0005_resources.sql'],
    ['starter_reclaim_batch', '0008_consistency_and_hardening.sql'],
  ]) {
    const singleDropDb = new DatabaseSync(':memory:')
    t.after(() => singleDropDb.close())
    singleDropDb.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)')
    for (const file of commerce) {
      singleDropDb.exec(readFileSync(join(groups[0].dir, file), 'utf8'))
      singleDropDb.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run(file)
    }
    singleDropDb.prepare('INSERT INTO starter_environment VALUES (1, ?, ?)').run(account.origin, account.mode)
    singleDropDb.exec(`DROP TRIGGER ${triggerName}`)

    const runSingleDropCf = args => {
      if (args[1] === 'migrations') throw new Error(`migrations apply must not run when ${triggerName} is missing`)
      const sqlIndex = args.indexOf('--sql')
      const query = args[sqlIndex + 1]
      assert.match(query, /^SELECT /)
      const params = []
      for (let i = 0; i < args.length; i++) {
        if (args[i] === '--params') params.push(args[i + 1])
      }
      const rows = singleDropDb.prepare(query).all(...params).map(row => Object.values(row))
      return [{ success: true, results: { rows } }]
    }

    let captured = ''
    assert.throws(
      () => assertRequiredSchemaContract(runSingleDropCf, accountNoMedia, { local: true }),
      err => {
        captured = String(err.message)
        return true
      },
    )
    assert.ok(
      captured.includes(`commerce/migrations/${expectedMigration}: ${triggerName}`),
      `${triggerName}: expected exact mapping to ${expectedMigration}, got:\n${captured}`,
    )
    assert.match(captured, /never re-run an entire historical migration/i, `${triggerName}: must warn against re-running non-idempotent migrations`)
    if (expectedMigration !== '0008_consistency_and_hardening.sql') {
      assert.equal(
        captured.includes('0008_consistency_and_hardening.sql'),
        false,
        `${triggerName}: must NOT mispoint to 0008_consistency_and_hardening.sql, got:\n${captured}`,
      )
    }
  }

  // R9-2 / R10-1 / R10-2 / R11-3 preflight: Stale same-named 0008 DB missing individual new 0008 columns or triggers
  // must fail loudly and point strictly to commerce/migrations/0008_consistency_and_hardening.sql!
  const dropConflictRefSql = `
    DROP VIEW starter_batch_balance;
    DROP TRIGGER starter_allocate_task;
    CREATE VIEW starter_batch_balance AS
      SELECT b.*,
        CASE
          WHEN EXISTS (SELECT 1 FROM starter_active_service_windows w WHERE w.charge_id = b.id AND w.status = 'disputed') THEN 0
          ELSE b.units - COALESCE(SUM(CASE WHEN t.state IN ('spent', 'held') THEN h.units ELSE 0 END), 0)
        END AS available,
        COALESCE(SUM(CASE WHEN t.state = 'spent' THEN h.units ELSE 0 END), 0) AS spent,
        COALESCE(SUM(CASE WHEN t.state = 'held' THEN h.units ELSE 0 END), 0) AS held
      FROM starter_credit_batches b
      LEFT JOIN starter_holds h ON h.batch_id = b.id
      LEFT JOIN starter_tasks t ON t.id = h.task_id
      GROUP BY b.id;
    CREATE TRIGGER starter_allocate_task
    AFTER INSERT ON starter_tasks WHEN NEW.units > 0
    BEGIN
      INSERT INTO starter_holds(task_id, batch_id, units)
      SELECT NEW.id, id, MIN(available, NEW.units - prior) FROM (
        SELECT id, available, COALESCE(SUM(available) OVER (
          ORDER BY expires IS NULL, expires, starts, id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ), 0) AS prior
        FROM starter_batch_balance
        WHERE account_id = NEW.account_id AND revoked = 0 AND starts <= NEW.created
          AND (expires IS NULL OR expires > NEW.created) AND available > 0
      ) WHERE prior < NEW.units;
    END;
    ALTER TABLE starter_subscription_periods DROP COLUMN conflict_event_ref;
  `
  for (const [kind, objectName, dropSql] of [
    ['column', 'starter_subscription_periods.observed_at', 'ALTER TABLE starter_subscription_periods DROP COLUMN observed_at'],
    ['column', 'starter_subscription_periods.source_event_ref', 'ALTER TABLE starter_subscription_periods DROP COLUMN source_event_ref'],
    ['column', 'starter_subscription_periods.conflict_event_ref', dropConflictRefSql],
    ['column', 'starter_subscription_periods.conflict_details', 'ALTER TABLE starter_subscription_periods DROP COLUMN conflict_details'],
    ['trigger', 'starter_guard_batch_revise_in_use', 'DROP TRIGGER starter_guard_batch_revise_in_use'],
  ]) {
    const missingObjDb = new DatabaseSync(':memory:')
    t.after(() => missingObjDb.close())
    missingObjDb.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)')
    for (const file of commerce) {
      missingObjDb.exec(readFileSync(join(groups[0].dir, file), 'utf8'))
      missingObjDb.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run(file)
    }
    missingObjDb.prepare('INSERT INTO starter_environment VALUES (1, ?, ?)').run(account.origin, account.mode)
    missingObjDb.exec(dropSql)
    const runMissingObjCf = args => {
      if (args[1] === 'migrations') throw new Error(`migrations apply must not run when ${objectName} is missing`)
      const sqlIndex = args.indexOf('--sql')
      const query = args[sqlIndex + 1]
      assert.match(query, /^SELECT /)
      const rows = missingObjDb.prepare(query).all().map(row => Object.values(row))
      return [{ success: true, results: { rows } }]
    }
    const objStatus = await databaseStatus(runMissingObjCf, accountNoMedia, { local: true })
    assert.equal(objStatus.schemaCompatible, false, objectName)
    if (kind === 'column') {
      assert.deepEqual(objStatus.missingColumns, [objectName], objectName)
    } else {
      assert.deepEqual(objStatus.missingTriggers, [objectName], objectName)
    }
    const escaped = objectName.replaceAll('.', '\\.')
    assert.throws(
      () => assertRequiredSchemaContract(runMissingObjCf, accountNoMedia, { local: true }),
      new RegExp(`commerce/migrations/0008_consistency_and_hardening\\.sql: ${escaped}`),
    )
  }
})
