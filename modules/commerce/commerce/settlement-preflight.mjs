import { readFileSync } from 'node:fs'

const migration = '0015_payment_settlement.sql'
const required = [
  ['0001', 'starter_accounts', 'id'],
  ['0002', 'starter_orders', 'id account_id provider environment'],
  ['0002', 'starter_charges', 'id order_id provider environment payment_ref refunded minor_amount currency'],
  ['0002', 'starter_refunds', 'provider environment refund_ref payment_ref amount currency full_confirmed'],
  ['0008', 'starter_pending_renewals', 'provider environment payment_ref order_id amount_minor currency'],
  ['0012', 'starter_payment_disputes', 'provider environment payment_ref dispute_ref order_id charge_id status stage dispute_amount currency source_event_ref upstream_at_ms reclaim_applied'],
  ['0012', 'starter_dispute_freezes', 'charge_id dispute_provider dispute_environment dispute_payment_ref'],
]
const invalid = () => { throw new Error('Incompatible payment settlement schema or migration history (0015)') }

// sqlite_schema omits IF NOT EXISTS and the terminating semicolon. Keep the actual
// constraints, trigger body, index predicates and key ordering in the comparison.
const canonical = sql => String(sql).replace(/\bIF NOT EXISTS\s+/gi, '').replace(/\s+/g, ' ').trim().replace(/;$/, '')
function expectedObjects() {
  const text = readFileSync(new URL('./migrations/' + migration, import.meta.url), 'utf8')
  const definitions = text.matchAll(/^CREATE (?:UNIQUE )?(TABLE|INDEX|TRIGGER) IF NOT EXISTS (starter_\w+)[\s\S]*?(?:;\s*$)/gm)
  const expected = new Map()
  for (const [ddl, type, name] of definitions) {
    const full = type === 'TRIGGER' ? text.slice(text.indexOf(ddl)).match(/^[\s\S]*?\nEND;/m)?.[0] : ddl
    if (!full || expected.has(name)) invalid()
    expected.set(name, [type.toLowerCase(), canonical(full)])
  }
  if (expected.size !== 15) invalid()
  return expected
}

export function assertSettlementSchema(queryRows, applied, pending) {
  const versions = [...applied, ...pending].filter(name => name.startsWith('0015_'))
  if (versions.length !== 1 || versions[0] !== migration) invalid()
  const expected = expectedObjects()
  const names = [...expected.keys()]
  const rows = queryRows(`SELECT type, name, sql FROM sqlite_schema WHERE name COLLATE NOCASE IN (${names.map(() => '?').join(',')})`, names)
  const installed = applied.includes(migration)
  if (rows.length !== (installed ? names.length : 0)) invalid()
  for (const [type, name, sql] of rows) {
    const match = expected.get(name)
    if (!match || match[0] !== type || match[1] !== canonical(sql)) invalid()
    expected.delete(name)
  }
  for (const [version, table, fields] of required) {
    if (!installed && pending.some(name => name.startsWith(version + '_'))) continue
    const cols = new Set(queryRows('SELECT name FROM pragma_table_info(?)', [table]).map(row => row[0]))
    if (fields.split(' ').some(name => !cols.has(name))) invalid()
  }
}
