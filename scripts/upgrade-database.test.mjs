import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

const id = 'f3ac97ed-bf95-4011-b944-4a04a3ec1b20'
const origin = 'http://127.0.0.1:52871'
const local = { 'local-port': '52871' }
const remote = { remote: id, profile: 'example', origin, mode: 'test' }
const extra = existsSync('modules/commerce/commerce/migrations/0015_payment_settlement.sql') ? ['0015'] : []
const shard = 'v3/d1/miniflare-D1DatabaseObject'
const ledger = 'd1_migrations'
const media = 'starter_media_migrations'

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'upgrade-db-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const target = join(root, 'project')
  const dir = join(target, '.cloudflare/state', shard)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'selected.sqlite')
  writeFileSync(join(target, '.cloudflare/commerce-preview-52871.json'), JSON.stringify({ database: id, auth: 'secret' }))
  const db = new DatabaseSync(file)
  for (const [src, table, count] of [['modules/commerce/commerce', ledger, 12], ['template/media', media, 1]]) {
    const path = join(src, 'migrations')
    db.exec('CREATE TABLE ' + table + '(id INTEGER PRIMARY KEY, name TEXT UNIQUE)')
    for (const name of readdirSync(path).sort().slice(0, count)) {
      db.exec(readFileSync(join(path, name), 'utf8'))
      db.prepare('INSERT INTO ' + table + '(name) VALUES (?)').run(name)
    }
  }
  db.prepare('INSERT INTO starter_environment VALUES (1, ?, ?)').run(origin, 'test')
  db.close()
  const calls = []
  const writes = []
  let fail = ''
  const cf = args => {
    calls.push(args)
    if (args[0] === 'auth') return { authenticated: true, profile: { name: remote.profile }, accounts: [{ id: 'example-account' }] }
    if (args[0] === 'workers') return [{ versions: [{ version_id: id, percentage: 100 }] }]
    assert.equal(args[0], 'd1')
    if (args[1] === 'get') return { uuid: id, version: 'production' }
    if (args[1] === 'time-travel') {
      copyFileSync(file, join(root, 'bookmark.sqlite'))
      if (fail === 'drift') {
        const other = new DatabaseSync(file)
        other.exec("UPDATE d1_migrations SET name='0012_conflict.sql' WHERE id=12")
        other.close()
      }
      return fail === 'bookmark' ? {} : { bookmark: 'private-bookmark' }
    }
    const arg = name => args[args.indexOf(name) + 1]
    if (args[1] === 'raw' && args.includes('--local')) {
      assert.equal(arg('--sql'), 'SELECT 1')
      const probe = join(arg('--persist-to'), shard)
      mkdirSync(probe, { recursive: true })
      writeFileSync(join(probe, fail === 'id' ? 'wrong.sqlite' : 'selected.sqlite'), '')
      return [{ success: true, results: { rows: [[1]] } }]
    }
    const connection = new DatabaseSync(file)
    try {
      if (args[1] === 'raw') {
        const sql = arg('--sql')
        assert.match(sql, /^(SELECT|PRAGMA|WITH)/i)
        const params = args.slice(args.indexOf('--sql') + 2).filter((_, i) => i % 2)
        const rows = connection.prepare(sql).all(...params).map(Object.values)
        return [{ success: true, results: { rows } }]
      }
      assert.deepEqual(args.slice(1, 4), ['migrations', 'apply', id])
      const table = arg('--table')
      assert.ok([ledger, media].includes(table))
      const path = arg('--dir')
      for (const name of readdirSync(path).sort()) {
        if (connection.prepare('SELECT 1 FROM ' + table + ' WHERE name=?').get(name)) continue
        connection.exec(readFileSync(join(path, name), 'utf8'))
        connection.prepare('INSERT INTO ' + table + '(name) VALUES (?)').run(name)
        writes.push(name)
        if (fail === 'interrupt') throw new Error('interrupted')
      }
      return []
    } finally { connection.close() }
  }
  const backupRoot = join(root, 'backups')
  const run = async (options, apply = true, yes = true) => {
    const { upgradeDatabase } = await import('./upgrade-database.mjs')
    return upgradeDatabase({ target, options: { ...options, yes }, apply, media: true, worker: 'fixture', cf, backupRoot })
  }
  return { run, calls, writes, dir, file, backupRoot, root, target, fail: value => { fail = value } }
}

test('migration and verification refuse missing or mixed authorization before contacting a database', () => {
  for (const args of [
    ['--yes'], ['--verify', '--yes'], ['--plan', '--yes'], ['--apply-safe', '--migrate'],
    ['--migrate', '--local-port', '52871', '--remote', id], ['--verify', '--profile', 'example'],
  ]) {
    const result = spawnSync(process.execPath, ['scripts/upgrade.mjs', ...args], { encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.doesNotMatch(result.stderr, /Unknown option/)
  }
})

test('local selection uses committed WAL, skips metadata, rejects ambiguous origins and never changes the source during verification', async t => {
  const { run, file, dir, writes, backupRoot } = fixture(t)
  const other = join(dir, 'other.sqlite')
  copyFileSync(file, other)
  writeFileSync(join(dir, 'metadata.sqlite'), 'metadata')
  await assert.rejects(run(local), /unique/i)
  const writer = new DatabaseSync(other)
  writer.exec("PRAGMA journal_mode=WAL;UPDATE starter_environment SET origin='http://127.0.0.1:52872'")
  try {
    const snapshot = () => readdirSync(dir).map(name => [name, readFileSync(join(dir, name))])
    const before = snapshot()
    await assert.rejects(run(local, false), /pending/i)
    assert.deepEqual(snapshot(), before)
    assert.equal(existsSync(backupRoot), false)
    assert.deepEqual(writes, [])
  } finally { writer.close() }
})

test('a verified local backup precedes writes, partial interruption resumes from the actual histories, then replay is empty', async t => {
  const { run, file, fail, backupRoot, writes, calls } = fixture(t)
  fail('id')
  await assert.rejects(run(local), /identity|shard/i)
  assert.deepEqual(writes, [])
  fail('interrupt')
  await assert.rejects(run(local), /interrupt|history/i)
  assert.equal(writes.length, 1)
  const backup = join(backupRoot, readdirSync(backupRoot)[0], 'database.sqlite')
  const saved = new DatabaseSync(backup, { readOnly: true })
  assert.equal(saved.prepare('SELECT count(*) AS n FROM d1_migrations').get().n, 12)
  saved.close()
  fail('')
  await run(local)
  const before = readFileSync(file)
  await run(local)
  await run(local, false)
  assert.deepEqual(readFileSync(file), before)
  assert.deepEqual(writes.map(name => name.slice(0, 4)), ['0013', '0014', ...extra, '0002'])
  assert.ok(calls.every(args => args.includes('--local') && args.includes('--persist-to')))
})

test('an unavailable backup, changed history or wrong mode blocks all writes', async t => {
  const { run, writes, backupRoot, file } = fixture(t)
  writeFileSync(backupRoot, 'occupied')
  await assert.rejects(run(local))
  rmSync(backupRoot)
  await assert.rejects(run({ ...remote, mode: 'live' }))
  const db = new DatabaseSync(file)
  db.exec("UPDATE d1_migrations SET name='0012_other.sql' WHERE id=12")
  db.close()
  await assert.rejects(run(local), /conflict|history/i)
  assert.deepEqual(writes, [])
})

test('offline D1 requires a usable recovery point and never prints the bookmark or runs migrations in verify', async t => {
  const { run, fail, writes, calls } = fixture(t)
  fail('bookmark')
  await assert.rejects(run(remote), /bookmark|recovery/i)
  assert.deepEqual(writes, [])
  fail('')
  const result = await run(remote)
  assert.doesNotMatch(JSON.stringify(result), /private-bookmark/)
  assert.equal(writes.length, 3 + extra.length)
  calls.length = 0
  await run(remote, false)
  assert.ok(calls.every(args => !args.includes('migrations') && !args.includes('time-travel') && !args.includes('--local')))
})

test('a ledger change after the recovery point stops before invoking migrations', async t => {
  const { run, fail, writes, calls } = fixture(t)
  fail('drift')
  await assert.rejects(run(remote), /history|conflict/i)
  assert.deepEqual(writes, [])
  assert.ok(!calls.some(args => args.includes('migrations')))
})

test('mixed Owner state and an unrecorded schema both require reconciliation', async t => {
  const { run, file, writes } = fixture(t)
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE starter_owner_migrations(id INTEGER PRIMARY KEY, name TEXT)')
  db.close()
  await assert.rejects(run(local), /Owner/)
  const next = new DatabaseSync(file)
  next.exec('DROP TABLE starter_owner_migrations;DELETE FROM d1_migrations WHERE id=12')
  next.close()
  await assert.rejects(run(local), /history|schema/i)
  assert.deepEqual(writes, [])
})

test('one local preview is discovered without a port and no confirmation never creates a backup', async t => {
  const { run, dir, writes, backupRoot } = fixture(t)
  const report = await run({ local: true }, true, false)
  assert.equal(report.confirmed, false)
  assert.deepEqual(report.selector, ['--local-port', '52871'])
  assert.ok(!existsSync(backupRoot))
  assert.deepEqual(writes, [])
  copyFileSync(join(dir, 'selected.sqlite'), join(dir, 'other.sqlite'))
  const other = new DatabaseSync(join(dir, 'other.sqlite'))
  other.exec("UPDATE starter_environment SET origin='http://127.0.0.1:52872'")
  other.close()
  writeFileSync(join(dir, '../../../../commerce-preview-52872.json'), JSON.stringify({ database: id }))
  await assert.rejects(run({ local: true }), /52871.*52872/)
  assert.deepEqual(writes, [])
})

test('remote configuration is bound to the deployed account and the saved bookmark restores the prior ledger', async t => {
  const { run, target, root, file, writes } = fixture(t)
  const env = {
    CF_PROFILE: remote.profile, STARTER_COMMERCE_DB_ID: id,
    STARTER_COMMERCE_ORIGIN: origin, STARTER_COMMERCE_MODE: 'test',
  }
  for (const [key, value] of Object.entries(env)) {
    const prior = process.env[key]
    process.env[key] = value
    t.after(() => { if (prior === undefined) delete process.env[key]; else process.env[key] = prior })
  }
  const configured = { 'remote-config': true }
  const path = join(target, '.cloudflare/starter-resources.json')
  const identity = createHash('sha256').update(JSON.stringify(['example-account', 'fixture', origin, 'test'])).digest('hex')
  writeFileSync(path, JSON.stringify({ identity: 'mismatch', db: id }))
  await assert.rejects(run(configured), /receipt/)
  writeFileSync(path, JSON.stringify({ identity, db: id }))
  assert.equal((await run(configured, true, false)).confirmed, false)
  assert.deepEqual(writes, [])
  const before = readFileSync(file)
  const result = await run(configured)
  const saved = JSON.parse(readFileSync(join(result.recovery, 'recovery.json')))
  assert.equal(saved.bookmark, 'private-bookmark')
  assert.equal(saved.remote, id)
  assert.equal(saved.account, 'example-account')
  assert.equal(saved.deployment, id)
  const restored = join(root, 'restored.sqlite')
  copyFileSync(join(root, 'bookmark.sqlite'), restored)
  assert.deepEqual(readFileSync(restored), before)
  assert.notDeepEqual(readFileSync(file), before)
})
