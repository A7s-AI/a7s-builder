import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { assertSettlementSchema } from '../settlement-preflight.mjs'
import { commerceMigrations } from './fixture.ts'

test('settlement preflight distinguishes pending, partial, applied and inconsistent histories', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const query = (q: string, params: string[] = []) => {
    assert.match(q, /^(SELECT|WITH) /)
    assert.ok(!q.includes(';'))
    return db.prepare(q).all(...params).map(row => Object.values(row))
  }
  const file = '0015_payment_settlement.sql'
  const older = commerceMigrations.filter(n => n < '0015')
  const check = () => assertSettlementSchema(query, [...older, file], [])
  const pending = () => assertSettlementSchema(query, older, [file])
  const apply = (name: string) => db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'))
  assertSettlementSchema(query, [], [...older, file])
  assert.throws(pending)
  assert.throws(check)
  assert.throws(() => assertSettlementSchema(() => { throw Error('query failure') }, [file], []), /query failure/)
  for (const name of older) apply(name)
  pending()
  assert.throws(() => assertSettlementSchema(query, older, ['0015_custom.sql']))
  assert.throws(check)
  apply(file)
  check()
  apply(file)
  check()
  assert.throws(pending)
  assert.throws(() => assertSettlementSchema(query, [...older, file], [file]))
  for (const change of [
    'DROP TABLE starter_dispute_decisions',
    'DROP INDEX starter_refund_evidence_payment',
    'DROP TRIGGER starter_capture_dispute_history',
    'DROP TRIGGER starter_guard_decided_dispute',
    `DROP TRIGGER starter_guard_decided_dispute;
     CREATE TRIGGER starter_guard_decided_dispute BEFORE INSERT ON starter_payment_disputes BEGIN SELECT 1; END`,
    'DROP TABLE starter_payment_disputes',
    'DROP INDEX starter_dispute_decisions_evidence; CREATE INDEX starter_dispute_decisions_evidence ON starter_dispute_decisions(actor)',
    'ALTER TABLE starter_refund_evidence RENAME COLUMN amount TO wrong_amount',
  ]) {
    db.exec('SAVEPOINT altered')
    db.exec(change)
    assert.throws(check)
    db.exec('ROLLBACK TO altered; RELEASE altered')
  }
})
