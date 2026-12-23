import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { commerceMigrations } from './fixture.ts'

test('settlement migration preserves existing balances and captures orphan notices from older writers', () => {
  const db = new DatabaseSync(':memory:')
  const run = (name: string) => db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'))
  try {
    db.exec('PRAGMA foreign_keys = ON')
    for (const name of commerceMigrations.filter(x => x < '0015')) run(name)
    const orphan = (id: string) => db.prepare(`INSERT INTO starter_payment_disputes
      (provider, environment, payment_ref, dispute_ref, status, upstream_at_ms, source_event_ref, created_at, updated_at)
      VALUES ('stripe','test',?,?,'lost',1000,?,1,1)`).run('p' + id, 'd' + id, 'e' + id)
    orphan('1')
    const snapshot = () => db.prepare('SELECT * FROM starter_payment_disputes').all()
    const before = snapshot()
    const migration = '0015_payment_settlement.sql'
    assert.ok(commerceMigrations.includes(migration))
    run(migration)
    assert.deepEqual(snapshot(), before)
    orphan('2')
    run(migration)
    assert.deepEqual(db.prepare('SELECT legacy FROM starter_dispute_cases ORDER BY dispute_ref').all().map(x => x.legacy), [1, 1])
    assert.deepEqual(db.prepare('SELECT adopted, source_event_ref FROM starter_dispute_cases ORDER BY dispute_ref')
      .all().map(row => [row.adopted, row.source_event_ref]), [[0, 'e1'], [0, 'e2']])
    assert.equal(db.prepare('SELECT COUNT(*) n FROM starter_credit_ledger').get()?.n, 0)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
    const insert = db.prepare(`INSERT INTO starter_refund_evidence
      (provider,environment,refund_ref,payment_ref,amount,currency,source_event_ref,created_at)
      VALUES ('stripe','test','refund',?,200,'USD','evt',1)`)
    insert.run('p1')
    assert.throws(() => insert.run('p2'), /UNIQUE/)
    db.exec(`
      INSERT INTO starter_users(id, login_hash, email_verified) VALUES ('buyer', 'hash', 1);
      INSERT INTO starter_accounts VALUES ('personal', 'personal', 'buyer');
      INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment,
        sku, product_ref, kind, units, minor_amount, currency, status, created)
        VALUES ('o','personal','buyer','k','stripe','test','pack','price','pack',100,500,'USD','paid',1);
      INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
        VALUES ('c','o','stripe','test','p1','one',500,'USD',100);
      INSERT INTO starter_dispute_decisions(provider, environment, payment_ref, dispute_ref,
        charge_id, action, actor, request_id, request_hash, detail, created_at)
        VALUES ('stripe','test','p1','d1','c','recorded','owner','request','hash','{}',1);
    `)
    assert.throws(() => db.exec(`
      BEGIN;
      INSERT INTO starter_payment_events VALUES ('stripe','test','new',2);
      INSERT INTO starter_payment_disputes
        (provider,environment,payment_ref,dispute_ref,status,upstream_at_ms,source_event_ref,created_at,updated_at)
        VALUES ('stripe','test','p1','d1','lost',2000,'new',2,2)
        ON CONFLICT(provider,environment,payment_ref) DO UPDATE SET source_event_ref = excluded.source_event_ref;
      UPDATE starter_charges SET refunded = 1 WHERE id = 'c';
      COMMIT;
    `), /dispute_already_decided/)
    db.exec('ROLLBACK')
    assert.equal(db.prepare('SELECT COUNT(*) n FROM starter_payment_events').get()?.n, 0)
    assert.equal(db.prepare('SELECT refunded FROM starter_charges').get()?.refunded, 0)
    orphan('3')
  } finally { db.close() }
})
