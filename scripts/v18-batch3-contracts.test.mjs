import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function isPidAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code !== 'ESRCH'
  }
}

test('Item 14(a): template/tests/fixtures.ts verifies same browser windowId via CDP with retry and window.open fallback', async () => {
  const src = await readFile(join(root, 'template/tests/fixtures.ts'), 'utf8')
  assert.match(src, /Target\.getTargetInfo/)
  assert.match(src, /newBrowserCDPSession/)
  assert.match(src, /Browser\.getWindowForTarget/)
  assert.match(src, /window\.open\('about:blank', '_blank'\)/)
  assert.match(src, /Expected both real tabs in the same browser window, got page windowId=/)
})

test('Item 14(b): runWithProcessGroupTimeout kills both child and spawned grandchild processes on timeout', async t => {
  const { runWithProcessGroupTimeout } = await import('./release/check-generated.mjs')
  const dir = await mkdtemp(join(tmpdir(), 'a7s-pg-timeout-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const pidFile = join(dir, 'pids.json')
  const runnerScript = join(dir, 'spawn-tree.mjs')
  await writeFile(
    runnerScript,
    `
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ child: process.pid, grandchild: grandchild.pid }))
setInterval(() => {}, 1000)
`,
  )

  await assert.rejects(
    runWithProcessGroupTimeout(process.execPath, [runnerScript], {
      cwd: dir,
      timeoutMs: 500,
      graceMs: 250,
      stdio: 'ignore',
      label: 'tree-timeout-test',
    }),
    /timed out after 500ms/,
  )

  // Allow OS a brief moment to reap the terminated process group
  const pids = JSON.parse(await readFile(pidFile, 'utf8'))
  const deadline = Date.now() + 2_000
  while (Date.now() < deadline && (isPidAlive(pids.child) || isPidAlive(pids.grandchild))) {
    await new Promise(resolveDelay => setTimeout(resolveDelay, 50))
  }
  assert.equal(isPidAlive(pids.child), false, `Child PID ${pids.child} must be terminated on timeout`)
  assert.equal(isPidAlive(pids.grandchild), false, `Grandchild PID ${pids.grandchild} must be terminated on timeout`)
})

test('Item 13(a): scripts/upgrade.mjs explains unsupported < v1.1.4 projects in preview mode without suggesting --apply-safe and exits 1 in strict mode', async t => {
  const { MIN_SUPPORTED_UPGRADE_VERSION, planStarterUpgrade } = await import('./upgrade.mjs')
  assert.equal(MIN_SUPPORTED_UPGRADE_VERSION, '1.1.4')

  const dir = await mkdtemp(join(tmpdir(), 'a7s-upg-legacy110-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(
    join(dir, 'starter.json'),
    JSON.stringify({
      generator: 'a7s-builder',
      name: 'old-v110-site',
      version: '1.1.3',
      source: '0000000000000000000000000000000000000000',
    }, null, 2) + '\n',
  )

  const plan = await planStarterUpgrade({ target: dir })
  assert.equal(plan.unsupportedVersion, true)
  assert.equal(plan.minSupportedVersion, '1.1.4')
  assert.equal(plan.fromVersion, '1.1.3')
  assert.match(plan.next, /1\.1\.4/)
  assert.match(plan.next, /create:starter/)
  assert.doesNotMatch(plan.next, /--apply-safe/)
  assert.equal(plan.conflicts.length, 1)
  assert.match(plan.conflicts[0].guidance, /自动升级工具仅支持 v1\.1\.4/)

  // CLI --plan exits 1 with clear guidance and never suggests --apply-safe
  const cliPlan = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', dir, '--plan', '--json'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(cliPlan.status, 1)
  const parsed = JSON.parse(cliPlan.stdout)
  assert.equal(parsed.unsupportedVersion, true)
  assert.doesNotMatch(parsed.next, /--apply-safe/)

  // Strict --apply-safe throws same bilingual guidance with exit 1
  const cliApply = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', dir, '--apply-safe'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(cliApply.status, 1)
  assert.match(cliApply.stderr, /v1\.1\.4/)
  assert.match(cliApply.stderr, /UPGRADING\.md/)
})

test('Item 13(b): migration failures report the exact failing SQL filename in upgrade-database.mjs and resources.mjs', async () => {
  const { extractFailingSqlFilename } = await import('./upgrade-database.mjs')
  // 1) Extracted directly from cf error text
  assert.equal(
    extractFailingSqlFilename(new Error('Failed applying 0014_extra_feature.sql: syntax error'), ['0013_a.sql', '0014_extra_feature.sql'], []),
    '0014_extra_feature.sql',
  )
  // 2) Computed via diff between pending and appliedAfter when error text omits filename
  assert.equal(
    extractFailingSqlFilename(new Error('Migration interrupted'), ['0013_first.sql', '0014_second.sql'], ['0013_first.sql']),
    '0014_second.sql',
  )
  // 3) Fallback to first pending file
  assert.equal(
    extractFailingSqlFilename(new Error('boom'), ['0013_first.sql'], []),
    '0013_first.sql',
  )

  // Verify resources.mjs migrate wraps cf failures with dir/file.sql
  const resourcesSrc = await readFile(join(root, 'template/scripts/resources.mjs'), 'utf8')
  assert.match(resourcesSrc, /D1 migration failed at \$\{location\}/)
})

test('Item 13(c): dev-instance-lock detects live same-dir preview, cleans stale locks, and allows explicit different --port', async t => {
  const {
    DEV_INSTANCE_LOCK_RELATIVE_PATH,
    formatActiveInstanceMessage,
    inspectActiveDevInstance,
    readDevInstanceLock,
    releaseDevInstanceLock,
    writeDevInstanceLock,
  } = await import('../template/scripts/dev-instance-lock.mjs')
  const { runDevProcessWithPortRetry } = await import('../template/scripts/dev-impl.mjs')

  const { realpathSync } = await import('node:fs')
  const dir = realpathSync(await mkdtemp(join(tmpdir(), 'a7s-dev-lock-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, '.cloudflare'), { recursive: true })

  // Spin up a real local loopback HTTP server to simulate an active preview instance
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('ok')
  })
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
  t.after(() => new Promise(resolveClose => server.close(() => resolveClose())))
  const { port } = server.address()
  const url = `http://127.0.0.1:${port}/`

  writeDevInstanceLock({
    cwd: dir,
    pid: process.pid,
    port,
    host: '127.0.0.1',
    url,
    mode: 'commerce-local',
    state: 'listening',
  })

  // 1) Default invocation (no --port) detects live same-dir instance
  const active = await inspectActiveDevInstance({ cwd: dir })
  assert.equal(active.active, true)
  assert.equal(active.record?.url, url)
  assert.match(formatActiveInstanceMessage(active.record), /未切换数据库、未重复执行迁移/)

  // 2) Same explicit --port also reuses active instance
  const samePort = await inspectActiveDevInstance({ cwd: dir, requestedPort: port, explicitPort: true })
  assert.equal(samePort.active, true)

  // 3) Explicit DIFFERENT --port is NOT blocked (preserves dual-server E2E flows)
  const otherPort = await inspectActiveDevInstance({ cwd: dir, requestedPort: port + 1, explicitPort: true })
  assert.equal(otherPort.active, false)
  assert.equal(otherPort.otherPortInstance?.port, port)

  // 4) runDevProcessWithPortRetry reuses active instance with exit 0 and never spawns a child
  let spawned = false
  let printed = ''
  const code = await runDevProcessWithPortRetry({
    command: process.execPath,
    baseArgs: [],
    cwd: dir,
    useInstanceLock: true,
    spawnChild: () => {
      spawned = true
      throw new Error('must not spawn child when active instance is reused')
    },
    writeStdout: chunk => {
      printed += String(chunk)
    },
  })
  assert.equal(code, 0)
  assert.equal(spawned, false)
  assert.ok(printed.includes(url))

  // 5) Release lock refuses wrong PID and removes for matching PID
  assert.equal(releaseDevInstanceLock({ cwd: dir, pid: process.pid + 99999 }), false)
  assert.ok(readDevInstanceLock(dir))
  assert.equal(releaseDevInstanceLock({ cwd: dir, pid: process.pid }), true)
  assert.equal(readDevInstanceLock(dir), null)

  // 6) Stale lock (dead PID) is cleaned automatically
  await writeFile(
    join(dir, DEV_INSTANCE_LOCK_RELATIVE_PATH),
    JSON.stringify({ pid: 999999999, port, host: '127.0.0.1', url, state: 'listening', startedAt: Date.now(), cwd: dir }),
  )
  const stale = await inspectActiveDevInstance({ cwd: dir, checkAlive: () => false })
  assert.equal(stale.active, false)
  assert.equal(stale.cleanedStale, true)
  assert.equal(readDevInstanceLock(dir), null)

  // 7) Item 10/11/12: reboot stale check (startedAt < bootTimeMs), live childPid display, Ctrl+C hint, and exclusive acquire
  const { acquireDevInstanceLock } = await import('../template/scripts/dev-instance-lock.mjs')
  const nowMs = 1_800_000_000_000
  const uptimeSec = 600 // bootTimeMs = nowMs - 600_000
  await writeFile(
    join(dir, DEV_INSTANCE_LOCK_RELATIVE_PATH),
    JSON.stringify({
      pid: process.pid,
      childPid: process.pid + 1,
      port,
      host: '127.0.0.1',
      url,
      state: 'listening',
      startedAt: nowMs - 700_000, // written BEFORE current OS boot!
      cwd: dir,
    }),
  )
  const preBoot = await inspectActiveDevInstance({
    cwd: dir,
    checkAlive: () => true,
    now: () => nowMs,
    uptimeSeconds: () => uptimeSec,
  })
  assert.equal(preBoot.active, false, 'Pre-boot lock must be treated as stale even if PID is reused and port is occupied')
  assert.equal(preBoot.cleanedStale, true)
  assert.equal(readDevInstanceLock(dir), null)

  // Parent PID dead, childPid still alive -> activePid reports childPid and hint instructs Ctrl+C (no misleading --port advice)
  await writeFile(
    join(dir, DEV_INSTANCE_LOCK_RELATIVE_PATH),
    JSON.stringify({
      pid: 41111,
      childPid: 42222,
      port,
      host: '127.0.0.1',
      url,
      state: 'listening',
      startedAt: nowMs - 10_000,
      cwd: dir,
    }),
  )
  const childOnly = await inspectActiveDevInstance({
    cwd: dir,
    checkAlive: pid => pid === 42222,
    now: () => nowMs,
    uptimeSeconds: () => uptimeSec,
  })
  assert.equal(childOnly.active, true)
  assert.equal(childOnly.record?.activePid, 42222)
  const msg = formatActiveInstanceMessage(childOnly.record)
  assert.match(msg, /PID 42222/)
  assert.doesNotMatch(msg, /PID 41111/)
  assert.match(msg, /想换端口，先在原来的窗口按 Ctrl\+C/)
  assert.match(msg, /press Ctrl\+C in the original terminal first/)
  assert.doesNotMatch(msg, /请显式传入不同 --port|Pass a different --port/)

  // Exclusive acquire refuses to overwrite an active lock and returns the winner instead
  const raceLose = await acquireDevInstanceLock({
    cwd: dir,
    pid: 55555,
    port,
    host: '127.0.0.1',
    url,
    mode: 'base',
    state: 'starting',
    checkAlive: pid => pid === 42222,
    now: () => nowMs,
    uptimeSeconds: () => uptimeSec,
  })
  assert.equal(raceLose.acquired, false)
  assert.equal(raceLose.active, true)
  assert.equal(raceLose.record?.activePid, 42222)
  assert.equal(readDevInstanceLock(dir)?.pid, 41111, 'Concurrent acquire must not overwrite existing live lock')

  // 8) Race guard #1: if lock file content changes before stale unlink, cleanup must NOT delete the newer lock
  const lockPath = join(dir, DEV_INSTANCE_LOCK_RELATIVE_PATH)
  const staleRaw = JSON.stringify({
    pid: 61111,
    port,
    host: '127.0.0.1',
    url,
    state: 'listening',
    startedAt: nowMs - 10_000,
    cwd: dir,
  })
  const newerWinnerRaw = JSON.stringify({
    pid: 62222,
    port,
    host: '127.0.0.1',
    url,
    state: 'listening',
    startedAt: nowMs - 1_000,
    cwd: dir,
  })
  await writeFile(lockPath, staleRaw)
  const racedClean = await inspectActiveDevInstance({
    cwd: dir,
    now: () => nowMs,
    uptimeSeconds: () => uptimeSec,
    checkAlive: () => true,
    probePort: async () => {
      // Simulate another terminal replacing the stale lock right before our cleanup unlink
      await writeFile(lockPath, newerWinnerRaw)
      return true
    },
  })
  assert.equal(racedClean.active, false)
  assert.equal(racedClean.cleanedStale, false, 'Stale cleanup must abort when lock bytes changed concurrently')
  assert.equal(await readFile(lockPath, 'utf8'), newerWinnerRaw, 'Newer concurrent lock must remain intact')

  // 9) Race guard #2: freshly created (< 2s) empty lock file waits briefly and re-reads instead of deleting immediately
  await writeFile(lockPath, '')
  let sleepCalls = 0
  const freshEmptyRecovered = await inspectActiveDevInstance({
    cwd: dir,
    now: () => nowMs,
    uptimeSeconds: () => uptimeSec,
    checkAlive: pid => pid === 63333,
    probePort: async () => false,
    probeHttp: async () => true,
    statImpl: () => ({ mtimeMs: nowMs - 200 }),
    sleep: async () => {
      sleepCalls += 1
      if (sleepCalls === 2) {
        await writeFile(
          lockPath,
          JSON.stringify({
            pid: 63333,
            port,
            host: '127.0.0.1',
            url,
            state: 'listening',
            startedAt: nowMs - 100,
            cwd: dir,
          }),
        )
      }
    },
  })
  assert.equal(sleepCalls, 2)
  assert.equal(freshEmptyRecovered.active, true)
  assert.equal(freshEmptyRecovered.record?.pid, 63333)

  // Still-empty file within the 2s window must NOT be deleted as corrupt
  await writeFile(lockPath, '')
  let stillEmptySleeps = 0
  const freshStillEmpty = await inspectActiveDevInstance({
    cwd: dir,
    now: () => nowMs,
    uptimeSeconds: () => uptimeSec,
    statImpl: () => ({ mtimeMs: nowMs - 100 }),
    sleep: async () => {
      stillEmptySleeps += 1
    },
  })
  assert.ok(stillEmptySleeps >= 1)
  assert.equal(freshStillEmpty.active, false)
  assert.equal(freshStillEmpty.cleanedStale, false)
  assert.equal(await readFile(lockPath, 'utf8'), '', 'Fresh (< 2s) empty lock must not be deleted')

  // Old (>= 2s) empty file is genuinely corrupt/abandoned and gets cleaned
  const oldEmpty = await inspectActiveDevInstance({
    cwd: dir,
    now: () => nowMs,
    uptimeSeconds: () => uptimeSec,
    statImpl: () => ({ mtimeMs: nowMs - 5_000 }),
  })
  assert.equal(oldEmpty.active, false)
  assert.equal(oldEmpty.cleanedStale, true)
  assert.equal(readDevInstanceLock(dir), null)
})

test('Item 2 & Item 13 (R1): writeIdentityFile falls back to exclusive wx on exFAT hard-link errors, never overwrites on EEXIST, and local.mjs surfaces failing SQL filenames', async t => {
  const {
    applyLocalAppMigrations,
    formatD1MigrationError,
    writeIdentityFile,
  } = await import('../modules/commerce/commerce/local.mjs')

  const dir = await mkdtemp(join(tmpdir(), 'a7s-id-exfat-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  // 1) All 4 unsupported hard-link error codes fall back cleanly to `writeFile(..., { flag: 'wx' })`
  for (const code of ['ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'ENOSYS']) {
    const target = join(dir, `identity-${code}.json`)
    const payload = JSON.stringify({ database: `id-${code}` })
    await writeIdentityFile(target, payload, {
      create: true,
      linkImpl: async () => {
        const err = new Error(`mock ${code}`)
        err.code = code
        throw err
      },
    })
    assert.equal(await readFile(target, 'utf8'), payload, `${code} must fall back to exclusive wx write`)
  }

  // 2) EEXIST must NEVER overwrite existing identity file (both directly and when link unsupported)
  const existing = join(dir, 'existing.json')
  await writeFile(existing, '{"database":"keep-me"}', { mode: 0o600 })
  await assert.rejects(
    () =>
      writeIdentityFile(existing, '{"database":"overwrite-attempt"}', {
        create: true,
        linkImpl: async () => {
          const err = new Error('exists')
          err.code = 'EEXIST'
          throw err
        },
      }),
    err => err?.code === 'EEXIST',
  )
  await assert.rejects(
    () =>
      writeIdentityFile(existing, '{"database":"overwrite-attempt"}', {
        create: true,
        linkImpl: async () => {
          const err = new Error('exfat no link')
          err.code = 'ENOTSUP'
          throw err
        },
      }),
    err => err?.code === 'EEXIST',
  )
  assert.equal(await readFile(existing, 'utf8'), '{"database":"keep-me"}')

  // 3) local.mjs migration error formatting reports dir/file.sql both from CLI logs and from pendingFiles fallback
  const withLogName = formatD1MigrationError({
    operation: ['migrations', 'apply'],
    stderr: '✘ [ERROR] Migration 0003_bad.sql failed: SQLITE_ERROR: syntax error',
    migrationDir: 'app-migrations',
    pendingFiles: ['0002_ok.sql', '0003_bad.sql'],
  })
  assert.match(withLogName, /app-migrations\/0003_bad\.sql/)

  const fromPendingFallback = formatD1MigrationError({
    operation: ['migrations', 'apply'],
    stderr: 'SQLITE_ERROR: near "SELECTT": syntax error',
    migrationDir: 'commerce/migrations',
    pendingFiles: ['0014_account_scoped_balance_view.sql'],
  })
  assert.match(fromPendingFallback, /commerce\/migrations\/0014_account_scoped_balance_view\.sql/)
  assert.doesNotMatch(fromPendingFallback, /可能是这几个文件之一|likely one of these files/)

  // 3b) When CLI omits filename and MULTIPLE migrations were pending, never blame a single file; list up to 5 candidates
  const fromMultiPending = formatD1MigrationError({
    operation: ['migrations', 'apply'],
    stderr: 'SQLITE_ERROR: syntax error',
    migrationDir: 'app-migrations',
    pendingFiles: ['0001_a.sql', '0002_b.sql', '0003_c.sql'],
  })
  assert.match(fromMultiPending, /可能是这几个文件之一：app-migrations\/0001_a\.sql、app-migrations\/0002_b\.sql、app-migrations\/0003_c\.sql/)
  assert.match(fromMultiPending, /likely one of these files: app-migrations\/0001_a\.sql, app-migrations\/0002_b\.sql, app-migrations\/0003_c\.sql/)
  assert.doesNotMatch(fromMultiPending, /文件：app-migrations\/0001_a\.sql/)

  const fromOverFivePending = formatD1MigrationError({
    operation: ['migrations', 'apply'],
    stderr: 'SQLITE_ERROR: syntax error',
    migrationDir: 'app-migrations',
    pendingFiles: [
      '0001_a.sql',
      '0002_b.sql',
      '0003_c.sql',
      '0004_d.sql',
      '0005_e.sql',
      '0006_f.sql',
      '0007_g.sql',
    ],
  })
  // The newest files are shown: the older ones have usually been applied already.
  assert.match(fromOverFivePending, /0007_g\.sql/)
  assert.match(fromOverFivePending, /0003_c\.sql/)
  assert.doesNotMatch(fromOverFivePending, /0002_b\.sql/)
  assert.doesNotMatch(fromOverFivePending, /0001_a\.sql/)
  assert.match(fromOverFivePending, /等共 7 个文件/)
  assert.match(fromOverFivePending, /and 2 more, 7 total/)

  // 4) Replay still pending lists the exact SQL file(s)
  await mkdir(join(dir, 'app-migrations'), { recursive: true })
  await writeFile(join(dir, 'app-migrations/0001_items.sql'), 'CREATE TABLE items (id TEXT);')
  let callIndex = 0
  await assert.rejects(
    () =>
      applyLocalAppMigrations(async (_op, _args, opts) => {
        callIndex += 1
        assert.equal(opts.migrationDir, 'app-migrations')
        assert.deepEqual(opts.pendingFiles, ['0001_items.sql'])
        return callIndex === 1 ? [] : [{ name: '0001_items.sql' }]
      }, dir),
    /app-migrations\/0001_items\.sql/,
  )
})

test('Item 15(a): setupNewLocalD1 invokes cf d1 exactly twice for a fresh commerce DB and cleanly returns null on mismatch or corrupt sqlite to trigger fallback', async t => {
  const { setupNewLocalD1 } = await import('../modules/commerce/commerce/local.mjs')

  // 1) Happy path: fresh commerce-only project -> exactly 2 cf d1 calls (migrations apply + raw INSERT)
  const dir = await mkdtemp(join(tmpdir(), 'a7s-new-d1-ok-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const migrationsDir = join(dir, 'commerce/migrations')
  await cp(join(root, 'modules/commerce/commerce/migrations'), migrationsDir, { recursive: true })
  const d1Dir = join(dir, '.cloudflare/state/v3/d1/miniflare-D1DatabaseObject')
  await mkdir(d1Dir, { recursive: true })

  const origin = 'http://127.0.0.1:5173'
  const sqliteFile = join(d1Dir, 'fresh-db.sqlite')
  const calls = []
  const migrationFiles = (await import('node:fs')).readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort()

  const d1Async = async (operation, args) => {
    calls.push({ operation, args })
    if (operation.join(' ') === 'migrations apply') {
      const db = new DatabaseSync(sqliteFile)
      try {
        db.exec('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)')
        for (const file of migrationFiles) {
          const sql = await readFile(join(migrationsDir, file), 'utf8')
          db.exec(sql)
          db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(file)
        }
      } finally {
        db.close()
      }
      return []
    }
    if (operation.join(' ') === 'raw') {
      const db = new DatabaseSync(sqliteFile)
      try {
        db.prepare("INSERT OR IGNORE INTO starter_environment VALUES (1, ?, 'test')").run(origin)
      } finally {
        db.close()
      }
      return [{ success: true, results: { rows: [] } }]
    }
    throw new Error(`Unexpected cf d1 call: ${operation.join(' ')}`)
  }

  const created = await setupNewLocalD1({ d1Async, origin, root: dir })
  assert.equal(calls.length, 2, `Expected exactly 2 cf d1 calls for fresh commerce DB, got ${calls.length}`)
  assert.equal(calls[0].operation.join(' '), 'migrations apply')
  assert.equal(calls[1].operation.join(' '), 'raw')
  assert.ok(created && created.sqlitePath.endsWith('fresh-db.sqlite'))
  assert.deepEqual(created.appMigrations, [])

  // 2) Fallback path: corrupt or schema-mismatched sqlite file must return null without throwing so caller falls back
  const badDir = await mkdtemp(join(tmpdir(), 'a7s-new-d1-fallback-'))
  t.after(() => rm(badDir, { recursive: true, force: true }))
  await cp(join(root, 'modules/commerce/commerce/migrations'), join(badDir, 'commerce/migrations'), { recursive: true })
  const badD1Dir = join(badDir, '.cloudflare/state/v3/d1/miniflare-D1DatabaseObject')
  await mkdir(badD1Dir, { recursive: true })
  const badCalls = []
  const badCreated = await setupNewLocalD1({
    origin,
    root: badDir,
    d1Async: async (operation, args) => {
      badCalls.push({ operation, args })
      if (operation.join(' ') === 'migrations apply') {
        // Write an invalid/corrupt sqlite file to verify try/catch fallback returns null
        await writeFile(join(badD1Dir, 'corrupt.sqlite'), 'NOT_A_VALID_SQLITE_HEADER')
      }
      return []
    },
  })
  assert.equal(badCalls.length, 2)
  assert.equal(badCreated, null, 'Corrupt or unverifiable sqlite must return null to trigger full cf d1 fallback')
})

test('Item 15(b)(c): createFirstPageWarmer sends Purpose: prefetch once, base first-start notice works, and START.md slices stay valid', async t => {
  const { createFirstPageWarmer, isFirstLocalPreviewStart } = await import('../template/scripts/dev-impl.mjs')
  const { validateStartMdSlices } = await import('./lib/onboarding-doc-contracts.mjs')

  const requested = []
  const warmer = createFirstPageWarmer({
    request: async (url, init) => {
      requested.push({ url, headers: init?.headers })
      return { arrayBuffer: async () => new ArrayBuffer(0) }
    },
  })
  warmer('  ➜  Local:   http://127.0.0.1:5173/\n')
  warmer('  ➜  Local:   http://127.0.0.1:5173/\n')
  assert.equal(requested.length, 1, 'Warmer must trigger exactly once')
  assert.equal(requested[0].url, 'http://127.0.0.1:5173/')
  assert.deepEqual(requested[0].headers, { Accept: 'text/html', Purpose: 'prefetch' })

  const freshBaseDir = await mkdtemp(join(tmpdir(), 'a7s-first-base-'))
  t.after(() => rm(freshBaseDir, { recursive: true, force: true }))
  assert.equal(isFirstLocalPreviewStart(freshBaseDir), true)
  await mkdir(join(freshBaseDir, '.cloudflare'), { recursive: true })
  assert.equal(isFirstLocalPreviewStart(freshBaseDir), false)

  const startMd = await readFile(join(root, 'START.md'), 'utf8')
  assert.match(startMd, /Purpose: prefetch/)
  const slices = validateStartMdSlices(startMd)
  assert.equal(slices.length, 14)
})

test('Item 15(d): interrupted first-time DB recovers by rotating UUID, while completed DB NEVER rotates or deletes', async t => {
  const {
    hasCompletedLocalDbSetup,
    recoverInterruptedNewLocalDb,
  } = await import('../modules/commerce/commerce/local.mjs')

  const dir = await mkdtemp(join(tmpdir(), 'a7s-d1-recover-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  // Case 1: Interrupted during first-time creation (NO completion marker) + APIError -> rotates to fresh UUID
  const incompletePath = join(dir, 'commerce-preview-5173.json')
  const incompleteIdentity = {
    database: '11111111-1111-4111-8111-111111111111',
    auth: 'a'.repeat(64),
    demo: 'b'.repeat(64),
    session: 'c'.repeat(64),
    setupStarted: true,
  }
  await writeFile(incompletePath, JSON.stringify(incompleteIdentity), { mode: 0o600 })
  assert.equal(hasCompletedLocalDbSetup(incompleteIdentity), false)

  const recovered = await recoverInterruptedNewLocalDb({
    identityPath: incompletePath,
    identity: incompleteIdentity,
    error: new Error('migrations list failed. APIError: database is malformed'),
    sqliteOpenable: false,
    makeId: () => '22222222-2222-4222-8222-222222222222',
  })
  assert.equal(recovered.recovered, true)
  assert.equal(recovered.protectedCompletedDb, false)
  assert.equal(recovered.identity.database, '22222222-2222-4222-8222-222222222222')
  const persistedIncomplete = JSON.parse(await readFile(incompletePath, 'utf8'))
  assert.equal(persistedIncomplete.database, '22222222-2222-4222-8222-222222222222')
  assert.equal(persistedIncomplete.auth, incompleteIdentity.auth)

  // Files written by v1.1.4 to v1.6.0 have no marker at all but may hold real data -> never rotate
  const { setupStarted: _setupStarted, ...olderIdentity } = incompleteIdentity
  const olderPath = join(dir, 'commerce-preview-5175.json')
  await writeFile(olderPath, JSON.stringify(olderIdentity), { mode: 0o600 })
  const older = await recoverInterruptedNewLocalDb({
    identityPath: olderPath,
    identity: olderIdentity,
    error: new Error('migrations list failed. APIError: internal error'),
  })
  assert.equal(older.recovered, false)
  assert.equal(JSON.parse(await readFile(olderPath, 'utf8')).database, olderIdentity.database)

  // Case 2: Completed DB (has completion marker) -> NEVER rotates UUID or deletes sqlite even on error/unreadable file
  const completedPath = join(dir, 'commerce-preview-5174.json')
  const sqlitePath = join(dir, 'existing-user-data.sqlite')
  await writeFile(sqlitePath, 'EXISTING_USER_DB_BYTES')
  const completedIdentity = {
    database: '33333333-3333-4333-8333-333333333333',
    auth: 'd'.repeat(64),
    demo: 'e'.repeat(64),
    session: 'f'.repeat(64),
    sqlitePath: 'existing-user-data.sqlite',
    migrationStamp: 'sha256-stamp',
    setupCompleted: true,
  }
  const completedRawBefore = JSON.stringify(completedIdentity)
  await writeFile(completedPath, completedRawBefore, { mode: 0o600 })
  assert.equal(hasCompletedLocalDbSetup(completedIdentity), true)

  const protectedRes = await recoverInterruptedNewLocalDb({
    identityPath: completedPath,
    identity: completedIdentity,
    error: new Error('migrations list failed. APIError: unable to open database'),
    sqliteOpenable: false,
    makeId: () => '99999999-9999-4999-8999-999999999999',
  })
  assert.equal(protectedRes.recovered, false)
  assert.equal(protectedRes.protectedCompletedDb, true)
  assert.equal(protectedRes.identity.database, completedIdentity.database)
  assert.equal(await readFile(completedPath, 'utf8'), completedRawBefore, 'Completed DB identity file must stay byte-identical')
  assert.equal(await readFile(sqlitePath, 'utf8'), 'EXISTING_USER_DB_BYTES', 'Completed DB sqlite file must NEVER be deleted or modified')
})
