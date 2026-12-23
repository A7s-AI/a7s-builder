import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

const target = ['--origin', 'https://store.example', '--mode', 'test']
const id = 'f3ac97ed-bf95-4011-b944-4a04a3ec1b20'
const remote = ['--remote', id, '--profile', 'rehearsal']
const entry = 'commerce/preflight.mjs'

function fixture(t, { media = true, filename = 'existing.sqlite' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'commerce-check-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, 'project')
  execFileSync(process.execPath, ['scripts/create.mjs', '--target', cwd, '--modules', media ? 'commerce,media' : 'commerce'])
  const data = join(root, 'state')
  mkdirSync(data)
  const file = join(data, filename)
  const trace = join(root, 'cf.log')
  const db = new DatabaseSync(file)
  for (const [dir, table, count] of [['commerce', 'd1_migrations', 12], ['media', 'starter_media_migrations', 1]]) {
    if (dir === 'media' && !media) continue
    db.exec('CREATE TABLE ' + table + '(id INTEGER PRIMARY KEY, name TEXT UNIQUE)')
    const base = join(cwd, dir, 'migrations')
    for (const name of readdirSync(base).sort().slice(0, count)) {
      db.exec(readFileSync(join(base, name), 'utf8'))
      db.prepare('INSERT INTO ' + table + '(name) VALUES (?)').run(name)
    }
  }
  db.exec(`
    INSERT INTO starter_environment VALUES (1, 'https://store.example', 'test');
    INSERT INTO starter_users(id,login_hash) VALUES ('private-user-a','private-login-a'),('private-user-b','private-login-b');
    INSERT INTO starter_accounts(id,kind) VALUES ('private-account','team');
    INSERT INTO starter_members VALUES ('private-account','private-user-a','owner');
  `)
  db.close()

  const snapshot = () => readdirSync(data).sort().map(name =>
    [name, createHash('sha256').update(readFileSync(join(data, name))).digest('hex')])
  function run(args, success, message, options = {}) {
    const before = snapshot()
    const result = spawnSync(process.execPath, [entry, ...args], {
      cwd, encoding: 'utf8', env: { ...process.env, TEST_DB: file, TRACE: trace, ...options },
    })
    assert.ifError(result.error)
    assert.deepEqual(snapshot(), before)
    const text = result.stdout + result.stderr
    assert.doesNotMatch(text, /private-|secret-value|untrusted-sql/)
    assert.equal(result.status, success ? 0 : 1, text)
    assert.match(text, message)
    return text
  }
  function change(sql) {
    const db = new DatabaseSync(file)
    db.exec(sql)
    db.close()
  }
  function retry(text, expected) {
    const command = text.split('\n').find(line => line.startsWith('node commerce/preflight.mjs '))
    assert.equal(command, expected)
    const before = snapshot()
    const output = process.platform === 'win32'
      ? run([...(command.includes('--remote') ? [...remote, ...target] : ['--local', file, ...target]), '--media'], true, /starter_media_migrations/)
      : execFileSync('sh', ['-c', command], { cwd, encoding: 'utf8', env: { ...process.env, TEST_DB: file, TRACE: trace } })
    assert.deepEqual(snapshot(), before)
    assert.match(output, /starter_media_migrations.*0002_job_indexes/s)
  }
  return { cwd, file, run, change, trace, retry, local: ['--local', file, ...target] }
}

test('standalone preflight requires one explicit target and importing it performs no checks', t => {
  const { cwd, file, run, trace } = fixture(t)
  assert.equal(execFileSync(process.execPath, ['--input-type=module', '-e',
    "import {runCommerceMigrationPreflight as check} from './commerce/preflight.mjs';if(typeof check!=='function')process.exit(1)"], { cwd, encoding: 'utf8' }), '')
  for (const args of [[], remote, [...target], ['--remote', id, ...target], ['--local', file, ...remote, ...target],
    ['--local', file, '--local', file, ...target], ['--local', file, ...target, '--profile', 'default'],
    ['--local', file, ...target, '--mode', 'live'], ['--local', file, ...target, '--bad', 'secret-value'],
    ['--remote', 'bad-id', '--profile', 'a', ...target], ['--local', 'relative.sqlite', ...target]]) {
    run(args, false, /Usage:/)
  }
  run(['--local', file + '.missing', ...target], false, /existing|not found/i)
  assert.ok(!existsSync(file + '.missing') && !existsSync(trace) && !existsSync(join(cwd, '.cloudflare')))
})

test('invalid arguments identify the option without echoing its value or contacting cf', t => {
  const { file, run, trace } = fixture(t)
  const local = ['--local', file]
  for (const [args, hint] of [
    [['--local', 'relative.sqlite', ...target], /--local.*absolute/i],
    [[...local, '--origin', 'https://secret-value@store.example', '--mode', 'test'], /--origin.*https?/i],
    [[...local, ...target.slice(0, 3), 'secret-value'], /--mode.*test.*live/i],
    [[...local, '--origin'], /--origin.*value/i],
    [[...local, ...target, '--mode', 'live'], /--mode.*once/i],
    [['--remote', 'secret-value', '--profile', 'rehearsal', ...target], /--remote.*UUID/i],
    [['--remote', id, ...target], /--profile.*account/i],
  ]) {
    const firstLine = run(args, false, /Usage:/).split('\n')[0]
    assert.doesNotMatch(firstLine, /Usage:/)
    assert.match(firstLine, hint)
  }
  assert.ok(!existsSync(trace))
})

test('local file errors distinguish a missing path, wrong file type and invalid SQLite', t => {
  const { file, run } = fixture(t)
  const check = (path, hint) => run(['--local', path, ...target], false, hint)
  check(file + '.missing', /not found|does not exist/i)
  check(dirname(file), /regular file|directory/i)
  const metadata = join(dirname(file), 'metadata.sqlite')
  writeFileSync(metadata, '')
  check(metadata, /metadata\.sqlite/)
  const bad = file + '.bad'
  writeFileSync(bad, '')
  check(bad, /empty SQLite/i)
  writeFileSync(bad, 'private-not-a-database'.repeat(32))
  check(bad, /invalid SQLite|not a valid SQLite/i)
  assert.ok(!existsSync(file + '.missing'))
})

test('preflight reports only confirmed marker mismatches, including WAL changes, without tenant values', t => {
  const { file, run, local } = fixture(t)
  const db = new DatabaseSync(file)
  t.after(() => db.close())
  db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0')
  run([...local, '--media'], true, /pending/i)
  db.exec("UPDATE starter_environment SET origin='https://private-store.example'")
  assert.doesNotMatch(run(local, false, /--origin.*starter_environment/i), /--mode/)
  db.exec("UPDATE starter_environment SET mode='live'")
  assert.doesNotMatch(run(local, false, /--origin.*--mode.*starter_environment/i), /\blive\b/)
  db.exec("UPDATE starter_environment SET origin='https://store.example'")
  assert.doesNotMatch(run(local, false, /--mode.*starter_environment/i), /--origin|\blive\b/)
  db.exec('DELETE FROM starter_environment')
  run(local, false, /missing.*starter_environment|starter_environment.*missing/i)
  db.exec('DROP TABLE starter_environment')
  run(local, false, /missing.*starter_environment|starter_environment.*missing/i)
  db.exec('CREATE TABLE starter_owner_environment(slot INTEGER)')
  run(local, false, /Owner.*Commerce/i)
})

test('a real local upgrade reports separate histories and rejects wrong environments and schema drift', t => {
  const { local, run, change, file } = fixture(t)
  const text = run([...local, '--media'], true, /0013_read_path_indexes.sql.*0014_account_scoped_balance_view.sql/s)
  assert.ok(text.includes(file))
  assert.match(text, /https:\/\/store.example.*test/s)
  assert.match(text, /d1_migrations.*0012_disputes.*starter_media_migrations.*0001_media_jobs.*0002_job_indexes/s)
  run([...local.slice(0, -1), 'live'], false, /origin|environment/i)
  local.push('--media')
  change('ALTER TABLE starter_payment_events ADD COLUMN details TEXT')
  run(local, false, /starter_payment_events/)
  change("ALTER TABLE starter_payment_events DROP COLUMN details; DROP VIEW starter_batch_balance")
  run(local, false, /schema/i)
  change("UPDATE d1_migrations SET name = 'private-untrusted-sql' WHERE id = 3")
  run(local, false, /history/i)
})

test('preflight blocks data conflicts without printing owner identities or suggested mutations', t => {
  const { local, run, change } = fixture(t, { media: false })
  change("DROP INDEX starter_account_single_owner; INSERT INTO starter_members VALUES ('private-account','private-user-b','owner')")
  assert.doesNotMatch(run(local, false, /duplicate.*owner/i), /UPDATE starter_members/)
})

test('preflight reads committed WAL pages, rejects partial migrations, and checks the completed histories', t => {
  const { cwd, file, local, run } = fixture(t)
  const db = new DatabaseSync(file)
  t.after(() => db.close())
  db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE INDEX starter_orders_recent ON starter_orders(id)')
  run([...local, '--media'], false, /index ownership/)
  db.exec('DROP INDEX starter_orders_recent; ALTER TABLE starter_login_links DROP COLUMN email_canon_hash')
  run([...local, '--media'], false, /0012/)
  db.exec('ALTER TABLE starter_login_links ADD COLUMN email_canon_hash TEXT')
  for (const [dir, table, first] of [['commerce', 'd1_migrations', 12], ['media', 'starter_media_migrations', 1]]) {
    const base = join(cwd, dir, 'migrations')
    for (const name of readdirSync(base).sort().slice(first)) {
      db.exec(readFileSync(join(base, name), 'utf8'))
      db.prepare('INSERT INTO ' + table + '(name) VALUES (?)').run(name)
    }
  }
  run([...local, '--media'], true, /No pending migrations/)
  db.exec('DROP INDEX starter_media_attention')
  run([...local, '--media'], false, /index ownership/)
  db.exec('DROP VIEW starter_batch_balance; CREATE VIEW starter_batch_balance AS SELECT 1 AS available')
  run([...local, '--media'], false, /balance view/)
})

test('missing tables and triggers identify specific schema objects', t => {
  const { run, local, change } = fixture(t, { media: false })
  change('DROP TRIGGER starter_allocate_task')
  run(local, false, /missing trigger.*starter_allocate_task/i)
  change('DROP TABLE starter_payment_event_details')
  run(local, false, /missing table.*starter_payment_event_details/i)
})

test('settlement files are required before and after the database records 0015', t => {
  const { cwd, local, run, change } = fixture(t, { media: false })
  const name = '0015_payment_settlement.sql'
  const sql = join(cwd, 'commerce/migrations', name)
  const checker = join(cwd, 'commerce/settlement-preflight.mjs')
  const originals = [sql, checker].map(path => readFileSync(path))
  for (const file of ['0013_read_path_indexes.sql', '0014_account_scoped_balance_view.sql']) {
    change(readFileSync(join(cwd, 'commerce/migrations', file), 'utf8') + "\nINSERT INTO d1_migrations(name) VALUES('" + file + "');")
  }
  const incomplete = () => {
    for (const [migration, module] of [[null, null], [null, originals[1]], [originals[0], null],
      ['-- untrusted-sql', originals[1]], [originals[0], 'throw Error("secret-value")']]) {
      for (const [file, content] of [[sql, migration], [checker, module]]) {
        if (content === null) rmSync(file, { force: true })
        else writeFileSync(file, content)
      }
      run(local, false, /restore.*0015_payment_settlement\.sql.*settlement-preflight\.mjs/i)
    }
    writeFileSync(sql, originals[0])
    writeFileSync(checker, originals[1])
  }
  incomplete()
  assert.deepEqual(JSON.parse(run(local, true, /Ready to apply/)).histories[0].pending, [name])
  change(originals[0].toString() + "\nINSERT INTO d1_migrations(name) VALUES('" + name + "');")
  incomplete()
  run(local, true, /No pending migrations/)
})

test('a custom migration occupying a released number reports only the number, including on disk', t => {
  const { cwd, run, local, change } = fixture(t, { media: false })
  change("INSERT INTO d1_migrations(name) VALUES('0013_private-sensitive.sql')")
  run(local, false, /conflict.*0013.*0013_read_path_indexes.sql/i)
  change("DELETE FROM d1_migrations WHERE name='0013_private-sensitive.sql'")
  writeFileSync(join(cwd, 'commerce/migrations/0013_private-reserved.sql'), '-- private-content')
  run(local, false, /0013.*conflict|conflict.*0013/i)
  rmSync(join(cwd, 'commerce/migrations/0013_read_path_indexes.sql'))
  run(local, false, /0013.*conflict|conflict.*0013/i)
})

test('a shared Media database requires a safely quoted, executable retry even before the first job', t => {
  const { local, run, change, file, retry } = fixture(t, { filename: "owner's $preview.sqlite" })
  const expected = "node commerce/preflight.mjs --local '" + file.replaceAll("'", process.platform === 'win32' ? "''" : "'\\''") +
    "' --origin 'https://store.example' --mode 'test' --media"
  retry(run(local, false, /shared Media/i), expected)
  change("INSERT INTO starter_media_jobs(id,account_id,task_key,input_hash,status,units,details,next_at,created_at) VALUES('private-job','private-account','k','i','queued',1,'{}',0,0)")
  retry(run(local, false, /shared Media/i), expected)
  change('DROP TABLE starter_media_migrations')
  run(local, false, /shared Media/i)
  run([...local, '--media'], false, /history/i)
})

test('Commerce alone, separate Media, an empty ledger, and a broken shared history are distinct', t => {
  const { run, local, change, file } = fixture(t, { media: false })
  assert.doesNotMatch(run(local, true, /pending/i), /starter_media_migrations/)
  const separate = file + '.media'
  const db = new DatabaseSync(separate)
  db.exec('CREATE TABLE starter_media_jobs(id TEXT)')
  db.close()
  assert.doesNotMatch(run(local, true, /pending/i), /starter_media_migrations/)
  assert.doesNotMatch(run(['--local', separate, ...target], false, /starter_environment/), /--media/)
  change('CREATE TABLE starter_media_migrations(id INTEGER PRIMARY KEY,name TEXT)')
  run(local, true, /pending/i)
  change("INSERT INTO starter_media_migrations(name) VALUES('0001_media_jobs.sql')")
  run(local, false, /shared Media/i)
  run([...local, '--media'], false, /missing table.*starter_media_jobs/i)
})

test('matching a different local preview port does not disclose its marker or suggest a retry', t => {
  const { run, local, file, change } = fixture(t)
  const other = file + '.second'
  change("UPDATE starter_environment SET origin='http://127.0.0.1:49254'")
  copyFileSync(file, other)
  change("UPDATE starter_environment SET origin='http://127.0.0.1:49255'")
  const flags = ['--origin', 'http://127.0.0.1:49254', '--mode', 'test']
  assert.doesNotMatch(run([...local.slice(0,2), ...flags], false, /--origin/), /49255|--media/)
  run(['--local', other, ...flags, '--media'], true, /pending/i)
})

test('remote preflight pins the profile and UUID, reads actual SQL via a strict offline cf double and never falls back', t => {
  const { cwd, run, trace, change, local, retry } = fixture(t)
  const cf = join(cwd, 'node_modules/cf')
  mkdirSync(cf, { recursive: true })
  writeFileSync(join(cf, 'package.json'), JSON.stringify({ bin: 'mock.mjs', version: '1.0.0' }))
  writeFileSync(join(cf, 'mock.mjs'), `
    import { appendFileSync } from 'node:fs'
    import { DatabaseSync } from 'node:sqlite'
    const args = process.argv.slice(2)
    appendFileSync(process.env.TRACE, JSON.stringify(args) + '\\n')
    if (args.splice(-2).join(' ') !== '--profile rehearsal' || process.env.CLOUDFLARE_API_TOKEN) process.exit(2)
    if (process.env.DENY) { console.error('secret-value'); process.exit(3) }
    if (args.join(' ') === 'auth whoami --json') {
      console.log(JSON.stringify({authenticated:true, profile:{name:'rehearsal'}, accounts:[{id:'private-id'}]}))
    } else if (args.join(' ') === 'd1 get ${id}') {
      if (process.env.NO_DB) { console.error('secret-value'); process.exit(5) }
      console.log(JSON.stringify({uuid:process.env.WRONG ? 'other' : '${id}'}))
    } else {
      if (args.slice(0,4).join(' ') !== 'd1 raw ${id} --sql' || !/^(SELECT |PRAGMA table_info)/.test(args[4]) || args[4].includes(';')) process.exit(4)
      if (process.env.NO_READ) { console.error('secret-value'); process.exit(6) }
      const db = new DatabaseSync(process.env.TEST_DB, {readOnly:true})
      const rows = db.prepare(args[4]).all(...args.slice(5).filter((_,i)=>i%2)).map(Object.values)
      db.close()
      console.log(JSON.stringify([{success:true,results:{rows}}]))
    }
  `)
  run([...local, '--media'], true, /pending/i)
  assert.ok(!existsSync(trace))
  const args = [...remote, ...target]
  assert.doesNotMatch(run(args, false, /--profile.*account/i, { DENY: 'yes' }), /DB_ID|UUID/)
  run(args, false, /DB_ID.*read access/i, { NO_DB: 'yes' })
  run(args, false, /DB_ID.*UUID/i, { WRONG: 'yes' })
  assert.doesNotMatch(readFileSync(trace, 'utf8'), /--sql/)
  assert.doesNotMatch(run(args, false, /query failed.*read permissions/i, { NO_READ: 'yes' }), /--media/)
  const retryMessage = run(args, false, /shared Media/i, { CLOUDFLARE_API_TOKEN: 'secret-value' })
  retry(retryMessage, "node commerce/preflight.mjs --remote '" + id + "' --profile 'rehearsal' --origin 'https://store.example' --mode 'test' --media")
  const text = run([...args, '--media'], true, /0013_read_path_indexes.sql/, { CLOUDFLARE_API_TOKEN: 'secret-value' })
  assert.ok(text.includes(id) && text.includes('rehearsal'))
  change("UPDATE starter_environment SET origin='https://private-store.example'")
  assert.doesNotMatch(run(args, false, /--origin.*starter_environment/i), /--mode/)
  change("UPDATE starter_environment SET origin='https://store.example'")
  change('DROP TRIGGER starter_allocate_task')
  run(args, false, /shared Media.*\nnode commerce\/preflight\.mjs .*--media/i)
  run([...args, '--media'], false, /schema.*starter_allocate_task/i)
  const calls = readFileSync(trace, 'utf8')
  assert.match(calls, /SELECT origin, mode FROM starter_environment/)
  assert.match(calls, /SELECT name FROM d1_migrations ORDER BY id/)
  assert.match(calls, /HAVING COUNT\(\*\) > 1/)
  assert.doesNotMatch(calls, /--local|"migrations"|\b(?:CREATE|DELETE|INSERT|ALTER|UPDATE|DROP)\b/i)
})
