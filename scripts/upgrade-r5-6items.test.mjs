import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import {
  backupFiles,
  formatRestoreBackupHint,
  formatRestoreVersionGuidance,
  inspectTargetDatabaseMigrationStatus,
  readBuilderPackageVersion,
  restoreFiles,
} from './upgrade-recovery.mjs'

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
}

function commitAll(cwd, msg = 'commit') {
  git(cwd, 'add', '-A')
  git(cwd, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', msg)
}

function findReleaseCommitByTree(treeSha) {
  try {
    const out = execFileSync('git', ['rev-list', '--all'], { encoding: 'utf8' })
    for (const sha of out.split(/\r?\n/)) {
      if (!sha) continue
      try {
        const tree = execFileSync('git', ['rev-parse', `${sha}^{tree}`], { encoding: 'utf8' }).trim()
        if (tree === treeSha) return sha
      } catch {
        // Ignore unreachable objects
      }
    }
  } catch {
    // Ignore
  }
  return null
}

function createSiteFixture(t, { revision = null, modules = '' }) {
  const realTmp = realpathSync(tmpdir())
  const base = realpathSync(mkdtempSync(join(realTmp, 'upgrade-r5-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const target = join(base, 'site')
  if (revision) {
    const relDir = join(base, 'rel')
    mkdirSync(relDir)
    const archive = join(base, 'rel.tar')
    execFileSync('git', ['archive', '-o', archive, revision, 'scripts', 'template', 'modules', 'package.json'])
    execFileSync('tar', ['-xf', archive, '-C', relDir])
    execFileSync(process.execPath, [
      join(relDir, 'scripts/create.mjs'),
      '--target',
      target,
      '--name',
      'r5-site',
      '--modules',
      modules,
    ])
    const starterJsonPath = join(target, 'starter.json')
    const meta = JSON.parse(readFileSync(starterJsonPath, 'utf8'))
    meta.source = revision
    writeFileSync(starterJsonPath, JSON.stringify(meta, null, 2) + '\n')
    writeFileSync(join(target, 'src/starter-meta.ts'), 'export const starter = ' + JSON.stringify(meta, null, 2) + '\n')
  } else {
    execFileSync(process.execPath, [
      'scripts/create.mjs',
      '--target',
      target,
      '--name',
      'r5-site',
      ...(modules ? ['--modules', modules] : []),
    ])
  }
  git(target, 'init', '-q')
  commitAll(target, 'Initial site')

  const run = (args, opts = {}) =>
    spawnSync(process.execPath, ['scripts/upgrade.mjs', '--target', opts.target ?? target, ...args], {
      encoding: 'utf8',
      env: { ...process.env, HOME: opts.home ?? base, USERPROFILE: opts.home ?? base, ...(opts.env ?? {}) },
      timeout: opts.timeout ?? 240_000,
    })

  return { base, target, run }
}

const REV_130_TREE = 'f0fee8625162c0c0ba6505da46208368fa3aef2c'
const REV_151_TREE = '1b4eff4b14cbb9380c9c5b0e0ea8cdc845e6cbde'

function seedLocalPreviewDb(target, { port = 4310, migrations = [], extraOrder = null } = {}) {
  const cfDir = join(target, '.cloudflare')
  const shardDir = join(cfDir, 'state/v3/d1/miniflare-D1DatabaseObject')
  mkdirSync(shardDir, { recursive: true })
  const dbId = randomUUID()
  writeFileSync(join(cfDir, `commerce-preview-${port}.json`), JSON.stringify({ database: dbId }) + '\n')
  const shardPath = join(shardDir, 'test-local-commerce.sqlite')
  if (existsSync(shardPath)) unlinkSync(shardPath)
  const db = new DatabaseSync(shardPath)
  try {
    db.exec(`
      CREATE TABLE starter_environment (slot INTEGER PRIMARY KEY, origin TEXT NOT NULL, mode TEXT NOT NULL);
      CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);
      CREATE TABLE starter_orders (id TEXT PRIMARY KEY, status TEXT NOT NULL);
    `)
    db.prepare('INSERT INTO starter_environment(slot, origin, mode) VALUES (1, ?, ?)').run(
      `http://127.0.0.1:${port}`,
      'test',
    )
    const insMig = db.prepare('INSERT INTO d1_migrations(name) VALUES (?)')
    for (const m of migrations) insMig.run(m)
    if (extraOrder) {
      db.prepare('INSERT INTO starter_orders(id, status) VALUES (?, ?)').run(extraOrder, 'paid')
    }
  } finally {
    db.close()
  }
  return { dbId, shardPath }
}

const V130_MIGRATIONS = [
  '0001_identity.sql',
  '0002_billing.sql',
  '0003_dodo_portal.sql',
  '0004_account_settings.sql',
  '0005_resources.sql',
  '0006_auth_and_audit.sql',
  '0007_integrity_and_verification.sql',
  '0008_consistency_and_hardening.sql',
  '0009_credit_ledger_indexes.sql',
  '0010_order_recovery.sql',
  '0011_team_seats.sql',
  '0012_auth_canonical_email.sql',
]

test('P0 read-only local D1 inspection: zero shared db-state files, accurate across migrate -> rollback + new order -> rerun, same-path fresh site, remote receipt, and missing local DB', async t => {
  // Pure guidance check for unknown status with explicit cf d1 raw read-only command + 3-state interpretation
  const sampleCmd =
    'pnpm exec cf d1 raw DB_ID --profile PROFILE_NAME --sql "SELECT name FROM d1_migrations WHERE name IN (\'0013_read_path_indexes.sql\', \'0014_account_scoped_balance_view.sql\', \'0015_payment_settlement.sql\')"'
  const unknown = formatRestoreVersionGuidance('1.3.0', {
    databaseMigrationStatus: 'unknown',
    verifyCommand: sampleCmd,
  })
  assert.equal(unknown.databaseMigrationStatus, 'unknown')
  assert.match(unknown.en, /Please verify whether database migrations were applied/i)
  assert.ok(unknown.en.includes(sampleCmd))
  assert.match(unknown.en, /no such table/i)
  assert.match(unknown.en, /0 rows/i)
  assert.match(unknown.en, /returned migration filename/i)
  assert.doesNotMatch(unknown.en, /[<>]/)
  assert.match(unknown.zh, /请先确认数据库是否迁移过/)
  assert.match(unknown.zh, /返回了迁移文件名/)
  assert.match(unknown.zh, /返回为空（0 行）/)
  assert.match(unknown.zh, /no such table/)
  assert.match(unknown.zh, /状态不确定/)
  assert.doesNotMatch(unknown.zh, /[<>]/)
  assert.doesNotMatch(unknown.zh, /尚未执行数据库迁移/)
  assert.doesNotMatch(unknown.en, /No database migration has been applied/i)
  assert.doesNotMatch(unknown.en, /wrangler/i)
  assert.match(unknown.zh, /丢掉升级后新产生的订单和积分/)

  // Pure guidance check when local DB_ID is unknown -> MUST NOT print cf d1 raw command
  const unknownLocalNoId = formatRestoreVersionGuidance('1.3.0', {
    databaseMigrationStatus: 'unknown',
    verifyCommand: null,
  })
  assert.equal(unknownLocalNoId.verifyCommand, undefined)
  assert.doesNotMatch(unknownLocalNoId.en, /cf d1 raw/)
  assert.doesNotMatch(unknownLocalNoId.zh, /cf d1 raw/)
  assert.match(unknownLocalNoId.en, /DB_ID/)
  assert.match(unknownLocalNoId.zh, /确认真实 DB_ID/)
  assert.doesNotMatch(unknownLocalNoId.en, /[<>]/)
  assert.doesNotMatch(unknownLocalNoId.zh, /[<>]/)

  const rev130 = findReleaseCommitByTree(REV_130_TREE)
  if (!rev130) return t.skip('Release 1.3.0 tree unavailable')

  // Scenario 1: v1.3.0 Commerce site with real local SQLite D1 -> upgrade & migrate -> restore first backup
  // (reports migrated!) -> restore DB backup + insert 1 new order -> rerun first command (reports NOT migrated!)
  const { base: base1, target: target1, run: run1 } = createSiteFixture(t, { revision: rev130, modules: 'commerce' })
  const { shardPath } = seedLocalPreviewDb(target1, { port: 4311, migrations: V130_MIGRATIONS })
  const dbBackupCopy = join(base1, 'db-backup-v130.sqlite')
  copyFileSync(shardPath, dbBackupCopy)

  // Step 1a: Run first command (--apply-safe) before any migration -> local D1 has only 0001..0012 => not_migrated
  const apply1 = run1(['--apply-safe', '--json'])
  assert.equal(apply1.status, 0, apply1.stderr + apply1.stdout)
  const apply1Json = JSON.parse(apply1.stdout)
  assert.equal(apply1Json.restoreGuidance.databaseMigrationStatus, 'not_migrated')

  // Verify NO shared db-state-*.json file was created anywhere under HOME/.a7s-builder/upgrades
  const upgradesDir1 = join(base1, '.a7s-builder/upgrades')
  assert.equal(
    readdirSync(upgradesDir1).some(name => name.startsWith('db-state-')),
    false,
    'Must NEVER create any shared db-state-*.json file',
  )

  // Step 1b: Simulate DB migration applying 0013..0015 (even before metadata flush), then run FIRST backup restore
  const dbMig = new DatabaseSync(shardPath)
  try {
    for (const m of ['0013_read_path_indexes.sql', '0014_account_scoped_balance_view.sql', '0015_payment_settlement.sql']) {
      dbMig.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run(m)
    }
  } finally {
    dbMig.close()
  }
  const restoreAfterMig = run1(['--restore-files', apply1Json.backup, '--json'])
  assert.equal(restoreAfterMig.status, 0, restoreAfterMig.stderr + restoreAfterMig.stdout)
  const resAfterMigJson = JSON.parse(restoreAfterMig.stdout)
  assert.equal(resAfterMigJson.databaseMigrationStatus, 'migrated')
  assert.equal(resAfterMigJson.databaseMigrated, true)
  assert.equal(resAfterMigJson.restoreGuidance.databaseRestoreRequired, false)
  assert.doesNotMatch(resAfterMigJson.restoreGuidance.zh, /尚未执行数据库迁移/)
  assert.match(resAfterMigJson.restoreGuidance.zh, /正常的付款、退款和争议没有差异/)
  assert.match(resAfterMigJson.restoreGuidance.zh, /丢掉升级后新产生的订单和积分/)

  // Step 1c: Owner restores database backup back to v1.3.0, inserts 1 new order, and reruns first command!
  copyFileSync(dbBackupCopy, shardPath)
  const dbPostRollback = new DatabaseSync(shardPath)
  try {
    dbPostRollback.prepare('INSERT INTO starter_orders(id, status) VALUES (?, ?)').run('ord-after-rollback-1', 'paid')
  } finally {
    dbPostRollback.close()
  }
  const rerun1 = run1(['--apply-safe', '--json'])
  assert.equal(rerun1.status, 0, rerun1.stderr + rerun1.stdout)
  const rerun1Json = JSON.parse(rerun1.stdout)
  assert.equal(
    rerun1Json.restoreGuidance.databaseMigrationStatus,
    'not_migrated',
    'After rolling back DB + writing a new order, rerunning first command MUST report not_migrated (never stale migrated)',
  )
  assert.match(rerun1Json.restoreGuidance.zh, /尚未执行数据库迁移/)
  // Confirm the newly inserted order is completely untouched (read-only DB check).
  const verifyDb = new DatabaseSync(shardPath, { readOnly: true })
  try {
    const orderRow = verifyDb.prepare('SELECT id, status FROM starter_orders WHERE id = ?').get('ord-after-rollback-1')
    assert.deepEqual({ ...orderRow }, { id: 'ord-after-rollback-1', status: 'paid' })
  } finally {
    verifyDb.close()
  }

  // Scenario 2: Delete the old site and place a brand-new unmigrated site at the EXACT SAME path -> zero stale state!
  rmSync(target1, { recursive: true, force: true })
  const relDir2 = join(base1, 'rel-same-path')
  mkdirSync(relDir2)
  const archive2 = join(base1, 'rel-same-path.tar')
  execFileSync('git', ['archive', '-o', archive2, rev130, 'scripts', 'template', 'modules', 'package.json'])
  execFileSync('tar', ['-xf', archive2, '-C', relDir2])
  execFileSync(process.execPath, [
    join(relDir2, 'scripts/create.mjs'),
    '--target',
    target1,
    '--name',
    'r5-site-fresh',
    '--modules',
    'commerce',
  ])
  const meta2 = JSON.parse(readFileSync(join(target1, 'starter.json'), 'utf8'))
  meta2.source = rev130
  writeFileSync(join(target1, 'starter.json'), JSON.stringify(meta2, null, 2) + '\n')
  writeFileSync(join(target1, 'src/starter-meta.ts'), 'export const starter = ' + JSON.stringify(meta2, null, 2) + '\n')
  git(target1, 'init', '-q')
  commitAll(target1, 'Brand-new site at same path')
  seedLocalPreviewDb(target1, { port: 4312, migrations: V130_MIGRATIONS })

  const freshSamePath = run1(['--apply-safe', '--json'])
  assert.equal(freshSamePath.status, 0, freshSamePath.stderr + freshSamePath.stdout)
  const freshSamePathJson = JSON.parse(freshSamePath.stdout)
  assert.equal(freshSamePathJson.restoreGuidance.databaseMigrationStatus, 'not_migrated')
  assert.equal(
    readdirSync(upgradesDir1).some(name => name.startsWith('db-state-')),
    false,
    'Zero db-state-*.json residue after same-path replacement',
  )

  // Scenario 3a: Remote deployed site (.cloudflare/starter-resources.json) -> MUST return unknown + concrete cf d1 raw command with dynamic expected.commerce IN (...) and zero angle brackets
  const { base: baseRemote, target: targetRemote, run: runRemote } = createSiteFixture(t, {
    revision: rev130,
    modules: 'commerce',
  })
  const remoteDbId = randomUUID()
  mkdirSync(join(targetRemote, '.cloudflare'), { recursive: true })
  writeFileSync(
    join(targetRemote, '.cloudflare/starter-resources.json'),
    JSON.stringify({ db: remoteDbId, identity: 'abc' }) + '\n',
  )
  const remoteApply = runRemote(['--apply-safe', '--json'])
  assert.equal(remoteApply.status, 0, remoteApply.stderr + remoteApply.stdout)
  const remoteApplyJson = JSON.parse(remoteApply.stdout)
  assert.equal(remoteApplyJson.restoreGuidance.databaseMigrationStatus, 'unknown')
  assert.match(remoteApplyJson.restoreGuidance.zh, /请先确认数据库是否迁移过/)
  assert.match(remoteApplyJson.restoreGuidance.en, /Please verify whether database migrations were applied/i)
  const expectedRemoteSql =
    "SELECT name FROM d1_migrations WHERE name IN ('0013_read_path_indexes.sql', '0014_account_scoped_balance_view.sql', '0015_payment_settlement.sql')"
  assert.equal(
    remoteApplyJson.restoreGuidance.verifyCommand,
    `pnpm exec cf d1 raw ${remoteDbId} --profile PROFILE_NAME --sql "${expectedRemoteSql}"`,
  )
  assert.doesNotMatch(remoteApplyJson.restoreGuidance.verifyCommand, /[<>]/)
  assert.doesNotMatch(remoteApplyJson.restoreGuidance.en, /[<>]/)
  assert.doesNotMatch(remoteApplyJson.restoreGuidance.zh, /[<>]/)
  assert.doesNotMatch(remoteApplyJson.restoreGuidance.en, /wrangler/i)

  const remoteRestore = runRemote(['--restore-files', remoteApplyJson.backup, '--json'])
  assert.equal(remoteRestore.status, 0, remoteRestore.stderr + remoteRestore.stdout)
  const remoteRestoreJson = JSON.parse(remoteRestore.stdout)
  assert.equal(remoteRestoreJson.databaseMigrationStatus, 'unknown')
  assert.match(remoteRestoreJson.restoreGuidance.zh, /请先确认数据库是否迁移过/)
  assert.equal(
    remoteRestoreJson.databaseVerifyCommand,
    `pnpm exec cf d1 raw ${remoteDbId} --profile PROFILE_NAME --sql "${expectedRemoteSql}"`,
  )
  assert.doesNotMatch(remoteRestoreJson.databaseVerifyCommand, /[<>]/)
  assert.doesNotMatch(remoteRestoreJson.restoreGuidance.zh, /尚未执行数据库迁移/)
  assert.doesNotMatch(remoteRestoreJson.restoreGuidance.zh, /数据库已完成迁移/)

  // Remote site with unreadable/missing db UUID in receipt -> falls back to shell-safe DB_ID & PROFILE_NAME (zero angle brackets)
  writeFileSync(join(targetRemote, '.cloudflare/starter-resources.json'), JSON.stringify({ identity: 'no-db-uuid' }) + '\n')
  const remoteUnknownId = await inspectTargetDatabaseMigrationStatus(targetRemote, { fromVersion: '1.3.0' })
  assert.equal(remoteUnknownId.status, 'unknown')
  assert.equal(
    remoteUnknownId.verifyCommand,
    `pnpm exec cf d1 raw DB_ID --profile PROFILE_NAME --sql "${expectedRemoteSql}"`,
  )
  assert.doesNotMatch(remoteUnknownId.verifyCommand, /[<>]/)

  // Scenario 3b: Commerce site with NO local preview DB on disk -> MUST return unknown + verifyCommand=null (NEVER prints placeholder local cf d1 raw command!)
  const { base: baseNoDb, target: targetNoDb } = createSiteFixture(t, { revision: rev130, modules: 'commerce' })
  const dummyPath = join(targetNoDb, 'src/analytics.ts')
  const origBytes = readFileSync(dummyPath)
  const modBytes = Buffer.concat([origBytes, Buffer.from('\n// tmp\n')])
  const prevHome = process.env.HOME
  process.env.HOME = baseNoDb
  try {
    const legacyBackup = await backupFiles(
      targetNoDb,
      [{ file: 'src/analytics.ts', before: origBytes, after: modBytes }],
      { fromVersion: '1.3.0', databaseMigrated: false },
    )
    writeFileSync(dummyPath, modBytes)
    const inspection = await inspectTargetDatabaseMigrationStatus(targetNoDb, { fromVersion: '1.3.0' })
    assert.equal(inspection.status, 'unknown')
    assert.equal(inspection.verifyCommand, null)
    const resNoDb = await restoreFiles(targetNoDb, legacyBackup)
    assert.equal(resNoDb.databaseMigrationStatus, 'unknown')
    assert.equal(resNoDb.databaseVerifyCommand, undefined)
    assert.doesNotMatch(resNoDb.restoreGuidance.en, /cf d1 raw/)
    assert.doesNotMatch(resNoDb.restoreGuidance.zh, /cf d1 raw/)
    assert.match(resNoDb.restoreGuidance.en, /DB_ID/)
    assert.match(resNoDb.restoreGuidance.zh, /确认真实 DB_ID/)
    assert.doesNotMatch(resNoDb.restoreGuidance.zh, /尚未执行数据库迁移/)
    assert.doesNotMatch(resNoDb.restoreGuidance.zh, /数据库已完成迁移/)
    assert.match(resNoDb.restoreGuidance.zh, /请先确认数据库是否迁移过/)
  } finally {
    process.env.HOME = prevHome
  }
})

test('R5 Item 3: fresh clone with zero upgrade records and missing/incomplete node_modules MUST exit 3 (not_checked_yet) and catch deliberate type errors once installed', t => {
  const { base, target, run } = createSiteFixture(t, { modules: '' })
  // Deliberately introduce a TypeScript error into the user-owned homepage and commit it.
  const indexPath = join(target, 'src/routes/index.tsx')
  const origIndex = readFileSync(indexPath, 'utf8')
  writeFileSync(indexPath, origIndex + '\nexport const deliberateTypeError: number = "not-a-number"\n')
  commitAll(target, 'Add deliberate type error')

  // Clone into a brand-new directory with a brand-new HOME (ZERO upgrade records, ZERO node_modules).
  const cloned = join(base, 'fresh-cloned-site')
  const cleanHome = join(base, 'clean-home')
  mkdirSync(cleanHome)
  execFileSync('git', ['clone', '-q', target, cloned])

  // 1. Missing node_modules -> MUST exit 3 (not_checked_yet), NEVER exit 0!
  const vMissing = run(['--verify', '--json'], { target: cloned, home: cleanHome })
  assert.equal(vMissing.status, 3, 'Fresh clone without node_modules MUST exit 3, never 0')
  const vMissingJson = JSON.parse(vMissing.stdout)
  assert.equal(vMissingJson.verified, false)
  assert.equal(vMissingJson.status, 'not_checked_yet')
  assert.equal(vMissingJson.dependencyState, 'missing_node_modules')
  assert.match(vMissingJson.next, /--verify.*--install/)

  // 2. Incomplete node_modules (directory + .modules.yaml exist, missing tsc / router-generator) -> MUST exit 3!
  mkdirSync(join(cloned, 'node_modules'), { recursive: true })
  writeFileSync(join(cloned, 'node_modules/.modules.yaml'), 'hoistedDependencies: {}\n')
  const vIncomplete = run(['--verify', '--json'], { target: cloned, home: cleanHome })
  assert.equal(vIncomplete.status, 3, 'Incomplete node_modules MUST exit 3')
  assert.equal(JSON.parse(vIncomplete.stdout).dependencyState, 'incomplete_node_modules')
  rmSync(join(cloned, 'node_modules'), { recursive: true, force: true })

  // 3. Install dependencies (`--verify --install`) -> runs native typecheck even with zero upgrade records
  //    and catches the deliberate type error with exit code 1!
  const vCatchErr = run(['--verify', '--install', '--json'], { target: cloned, home: cleanHome })
  assert.equal(vCatchErr.status, 1, 'Installed fresh clone with type error MUST fail with exit code 1')
  const vCatchJson = JSON.parse(vCatchErr.stdout)
  assert.equal(vCatchJson.status, 'typecheck_failed')
  assert.match(vCatchJson.typecheckError, /TS2322|not assignable to type 'number'/i)

  // 4. Fix type error -> plain `--verify` now succeeds with exit code 0!
  writeFileSync(indexPath.replace(target, cloned), origIndex)
  const vFixed = run(['--verify', '--json'], { target: cloned, home: cleanHome })
  assert.equal(vFixed.status, 0, vFixed.stderr + vFixed.stdout)
  assert.equal(JSON.parse(vFixed.stdout).verified, true)
})

test('R5 Items 4, 5 & 6: manual edits to src/routeTree.gen.ts are preserved before regeneration, post-upgrade edits on auto-updated files are preserved before restore (aborting on copy error), and broken node_modules suggests --verify --install first', async t => {
  const rev151 = findReleaseCommitByTree(REV_151_TREE)
  if (!rev151) return t.skip('Release 1.5.1 tree unavailable')

  const { base, target, run } = createSiteFixture(t, { revision: rev151, modules: '' })
  execFileSync('pnpm', ['install', '--frozen-lockfile', '--silent'], { cwd: target })

  // Item 4: Owner manually edits `src/routeTree.gen.ts` before upgrading.
  const rtPath = join(target, 'src/routeTree.gen.ts')
  const origRt = readFileSync(rtPath, 'utf8')
  const manualRt = origRt + '\n// OWNER_MANUAL_ROUTETREE_COMMENT_MUST_BE_PRESERVED\n'
  writeFileSync(rtPath, manualRt)
  commitAll(target, 'Owner manually edited routeTree.gen.ts')

  const applyRes = run(['--apply-safe', '--json'])
  assert.equal(applyRes.status, 0, applyRes.stderr + applyRes.stdout)
  const applyJson = JSON.parse(applyRes.stdout)
  assert.ok(applyJson.backup)
  assert.equal(applyJson.preservedCopies?.length, 1, 'Manual routeTree edit must be preserved before regeneration')
  assert.equal(applyJson.preservedCopies[0].file, 'src/routeTree.gen.ts')
  const rtCopyPath = applyJson.preservedCopies[0].copyPath
  assert.equal(readFileSync(rtCopyPath, 'utf8'), manualRt, 'Preserved routeTree copy must match manual edit byte-for-byte')
  assert.match(applyRes.stderr, /src\/routeTree\.gen\.ts/)
  assert.doesNotMatch(readFileSync(rtPath, 'utf8'), /OWNER_MANUAL_ROUTETREE_COMMENT/, 'Regenerated routeTree is clean')

  // Item 6: Tamper with `node_modules` by removing `node_modules/@tanstack/react-router` (keeping .modules.yaml & .bin/tsc)
  // so `pnpm run typecheck` fails with TS2307 missing module -> Next MUST point to `--verify --install` FIRST!
  const routerDir = join(target, 'node_modules/@tanstack/react-router')
  assert.equal(existsSync(routerDir), true, 'Expected @tanstack/react-router in node_modules before tampering')
  rmSync(routerDir, { recursive: true, force: true })
  const vBrokenDeps = run(['--verify', '--json'])
  assert.equal(vBrokenDeps.status, 1)
  const vBrokenJson = JSON.parse(vBrokenDeps.stdout)
  assert.equal(vBrokenJson.status, 'typecheck_failed')
  assert.equal(vBrokenJson.dependencyHint, 'reinstall_first')
  assert.match(vBrokenJson.next, /--verify.*--install/, 'Item 6: broken node_modules must suggest --verify --install FIRST, not restore')
  assert.doesNotMatch(vBrokenJson.next, /--restore-files/)

  // Item 5: Owner edits an AUTO-UPDATED (pre-existing) file after `--apply-safe`; restore MUST preserve a verified copy
  // before restoring (and abort with zero overwrite if saving the copy fails)!
  const autoFile = applyJson.written.find(
    f =>
      f !== 'starter.json' &&
      f !== 'src/starter-meta.ts' &&
      f.endsWith('.ts') &&
      spawnSync('git', ['-C', target, 'cat-file', '-e', `HEAD:${f}`]).status === 0,
  )
  assert.ok(autoFile, 'Expected at least one auto-updated .ts file')
  const autoPath = join(target, autoFile)
  const afterAuto = readFileSync(autoPath, 'utf8')
  const ownerLaterEdit = afterAuto + '\n// OWNER_LATER_EDIT_ON_AUTO_UPDATED_FILE\n'
  writeFileSync(autoPath, ownerLaterEdit)

  const prevHome = process.env.HOME
  process.env.HOME = base
  try {
    // Copy failure aborts without touching original file
    await assert.rejects(
      () =>
        restoreFiles(target, applyJson.backup, {
          preserveFn: async () => {
            throw new Error('simulated EACCES')
          },
        }),
      /Restore aborted.*EACCES/s,
    )
    assert.equal(readFileSync(autoPath, 'utf8'), ownerLaterEdit, 'Auto-updated file must stay untouched on copy failure')

    // Normal restore saves verified copy and reverts site cleanly (no `Preserve edits made since backup` stall)
    const restored = await restoreFiles(target, applyJson.backup)
    const copyEntry = restored.preservedCopies?.find(c => c.file === autoFile)
    assert.ok(copyEntry, 'Item 5: auto-updated file later edit must be saved in preservedCopies')
    assert.equal(readFileSync(copyEntry.copyPath, 'utf8'), ownerLaterEdit)
    assert.notEqual(readFileSync(autoPath, 'utf8'), ownerLaterEdit)
  } finally {
    process.env.HOME = prevHome
  }
})

test('Final polish items: post-upgrade manual edit on src/routeTree.gen.ts is preserved before restore, owner-deleted upgraded file is recreated from backup, and interrupted-upgrade edit prompt omits obsolete git checkout advice', async t => {
  const rev151 = findReleaseCommitByTree(REV_151_TREE)
  if (!rev151) return t.skip('Release 1.5.1 tree unavailable')

  // 1 & 2: Post-upgrade manual edit on `src/routeTree.gen.ts` + owner deletion of an auto-updated file
  const { base, target, run } = createSiteFixture(t, { revision: rev151, modules: '' })
  const applyRes = run(['--apply-safe', '--json'])
  assert.equal(applyRes.status, 0, applyRes.stderr + applyRes.stdout)
  const applyJson = JSON.parse(applyRes.stdout)
  assert.ok(applyJson.backup)

  const rtPath = join(target, 'src/routeTree.gen.ts')
  const origRtBeforeEdit = readFileSync(rtPath, 'utf8')
  const postUpgradeManualRt = origRtBeforeEdit + '\n// OWNER_POST_UPGRADE_ROUTETREE_EDIT\n'
  writeFileSync(rtPath, postUpgradeManualRt)

  const autoFile = applyJson.written.find(
    f =>
      f !== 'starter.json' &&
      f !== 'src/starter-meta.ts' &&
      f.endsWith('.ts') &&
      spawnSync('git', ['-C', target, 'cat-file', '-e', `HEAD:${f}`]).status === 0,
  )
  assert.ok(autoFile, 'Expected at least one auto-updated .ts file')
  const autoPath = join(target, autoFile)
  const expectedOriginalAuto = execFileSync('git', ['-C', target, 'show', `HEAD:${autoFile}`], { encoding: 'utf8' })
  unlinkSync(autoPath)
  assert.equal(existsSync(autoPath), false, 'Auto-updated file deleted by owner before restore')

  const prevHome = process.env.HOME
  process.env.HOME = base
  try {
    // Copy failure on `src/routeTree.gen.ts` MUST abort without modifying anything
    await assert.rejects(
      () =>
        restoreFiles(target, applyJson.backup, {
          preserveFn: async () => {
            throw new Error('simulated ENOSPC')
          },
        }),
      /Restore aborted.*src\/routeTree\.gen\.ts.*ENOSPC/s,
    )
    assert.equal(readFileSync(rtPath, 'utf8'), postUpgradeManualRt, 'routeTree must stay untouched on copy failure')
    assert.equal(existsSync(autoPath), false, 'No partial restore on copy failure')

    // Normal CLI restore: preserves manual `src/routeTree.gen.ts` edit, prints copy path, AND recreates deleted file!
    const cliRestore = run(['--restore-files', applyJson.backup])
    assert.equal(cliRestore.status, 0, cliRestore.stderr + cliRestore.stdout)
    assert.match(cliRestore.stdout, /src\/routeTree\.gen\.ts\s*->\s*\S+/)
    const match = /src\/routeTree\.gen\.ts\s*->\s*(\S+)/.exec(cliRestore.stdout)
    assert.ok(match && existsSync(match[1]), 'Preserved routeTree copy path must exist on disk')
    assert.equal(readFileSync(match[1], 'utf8'), postUpgradeManualRt)
    assert.equal(readFileSync(rtPath, 'utf8'), origRtBeforeEdit, 'routeTree restored byte-for-byte')
    assert.equal(existsSync(autoPath), true, 'Owner-deleted upgraded file must be recreated from backup')
    assert.equal(readFileSync(autoPath, 'utf8'), expectedOriginalAuto)
  } finally {
    process.env.HOME = prevHome
  }

  // 3: Interrupted upgrade + owner edits tool-written file -> rerun guidance MUST NOT suggest `git checkout`
  const { base: bInt, target: tInt, run: runInt } = createSiteFixture(t, { revision: rev151, modules: '' })
  const targetFile = 'src/analytics.ts'
  const origBytes = readFileSync(join(tInt, targetFile))
  const writtenByTool = Buffer.concat([origBytes, Buffer.from('\n// written by interrupted upgrade\n')])
  process.env.HOME = bInt
  try {
    // Create an incomplete (no completed.json) backup simulating a mid-write interruption
    await backupFiles(tInt, [{ file: targetFile, before: origBytes, after: writtenByTool }], { fromVersion: '1.5.1' })
  } finally {
    process.env.HOME = prevHome
  }
  writeFileSync(join(tInt, targetFile), Buffer.concat([writtenByTool, Buffer.from('// owner edited after crash\n')]))

  const rerunAfterEdit = runInt(['--apply-safe'])
  assert.notEqual(rerunAfterEdit.status, 0)
  const combinedOut = rerunAfterEdit.stderr + rerunAfterEdit.stdout
  assert.doesNotMatch(combinedOut, /git\s+.*checkout/i, 'Must NOT suggest obsolete git checkout discard workflow')
  assert.doesNotMatch(combinedOut, /discard your edits|先放弃上述手改/)
  assert.match(combinedOut, /--restore-files/)
  assert.match(combinedOut, /saved as a verified copy first|自动先另存你的修改副本/)
  assert.match(combinedOut, new RegExp(`git clone --depth 1 --branch v${readBuilderPackageVersion().replaceAll('.', '\\.')}`))
  assert.doesNotMatch(combinedOut, /[<>]/)
})

test('read-only cf d1 raw verification executes cleanly after restoring v1.5.1 and v1.3.0 sites and restore hints use dynamic package version without angle brackets', async t => {
  const rev151 = findReleaseCommitByTree(REV_151_TREE)
  const rev130 = findReleaseCommitByTree(REV_130_TREE)
  if (!rev151 || !rev130) return t.skip('Release 1.5.1 or 1.3.0 tree unavailable')

  const expectedVersion = readBuilderPackageVersion()
  const simulated160Hint = formatRestoreBackupHint({
    toolDir: '/tmp/a7s-tool',
    targetDir: '/tmp/my-site',
    backupDir: '/tmp/backups/files-123',
    version: '1.6.0',
  })
  assert.match(simulated160Hint.cloneCommand, /git clone --depth 1 --branch v1\.6\.0 https:\/\/github\.com\/A7s-AI\/a7s-builder a7s-restore/)
  assert.match(simulated160Hint.en, /outside your site directory/i)
  assert.match(simulated160Hint.zh, /站点目录（\/tmp\/my-site）之外/)
  assert.doesNotMatch(simulated160Hint.en + simulated160Hint.zh, /[<>]/)
  assert.doesNotMatch(simulated160Hint.en + simulated160Hint.zh, /mv\s+.*~\/\.a7s-builder|move\s+.*~\/\.a7s-builder/i)

  function parseCfRawJson(stdout) {
    const start = stdout.indexOf('[')
    assert.ok(start !== -1, `Expected JSON array in cf d1 raw output:\n${stdout}`)
    return JSON.parse(stdout.slice(start))
  }

  for (const scenario of [
    {
      label: 'v1.5.1',
      revision: rev151,
      expectedInClause: ['0015_payment_settlement.sql'],
      seedApplied: ['0015_payment_settlement.sql'],
    },
    {
      label: 'v1.3.0',
      revision: rev130,
      expectedInClause: [
        '0013_read_path_indexes.sql',
        '0014_account_scoped_balance_view.sql',
        '0015_payment_settlement.sql',
      ],
      seedApplied: ['0013_read_path_indexes.sql', '0015_payment_settlement.sql'],
    },
  ]) {
    const { target, run } = createSiteFixture(t, { revision: scenario.revision, modules: 'commerce' })
    execFileSync('pnpm', ['install', '--frozen-lockfile', '--silent'], { cwd: target })

    // Create a real local D1 via cf d1 raw with d1_migrations table (leaving starter_environment unseeded so
    // automatic local inspection safely reports `unknown` and prints the exact local `cf d1 raw` command).
    const localDbId = randomUUID()
    mkdirSync(join(target, '.cloudflare'), { recursive: true })
    writeFileSync(join(target, '.cloudflare/commerce-preview-4321.json'), JSON.stringify({ database: localDbId }) + '\n')
    execFileSync(
      'pnpm',
      [
        'exec',
        'cf',
        'd1',
        'raw',
        localDbId,
        '--local',
        '--persist-to',
        '.cloudflare/state',
        '--sql',
        'CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)',
      ],
      { cwd: target, encoding: 'utf8' },
    )

    // 1. Unmigrated state: upgrade -> verify CLI restore + redownload hint -> restore back to old version ->
    //    execute the EXACT printed `cf d1 raw` command in the restored old site!
    const applyText = run(['--apply-safe'])
    assert.equal(applyText.status, 0, applyText.stderr + applyText.stdout)
    assert.match(
      applyText.stdout,
      new RegExp(`git clone --depth 1 --branch v${expectedVersion.replaceAll('.', '\\.')} https://github\\.com/A7s-AI/a7s-builder a7s-restore`),
      `${scenario.label}: must print dynamic package.json version clone command beside restore command`,
    )
    assert.match(applyText.stdout, /outside your site directory/i)
    assert.match(applyText.stdout, /站点目录（.*）之外/)
    assert.doesNotMatch(applyText.stdout, /<[^>]+>/, `${scenario.label}: apply output must contain zero angle-bracket placeholders`)
    const restoreLines = applyText.stdout
      .split('\n')
      .filter(line => !line.startsWith('Upgrade ('))
      .join('\n')
    assert.doesNotMatch(restoreLines, /[<>]/, `${scenario.label}: restore/verify lines must contain zero angle brackets`)

    const backupMatch = /--restore-files\s+('[^']+'|\S+)/.exec(applyText.stdout)
    assert.ok(backupMatch, `${scenario.label}: expected backup path in restore command`)
    const backupDir = backupMatch[1].replace(/^'|'$/g, '')

    const restoreUnmigJsonRun = run(['--restore-files', backupDir, '--json'])
    assert.equal(restoreUnmigJsonRun.status, 0, restoreUnmigJsonRun.stderr + restoreUnmigJsonRun.stdout)
    const restoreUnmig = JSON.parse(restoreUnmigJsonRun.stdout)
    assert.equal(restoreUnmig.databaseMigrationStatus, 'unknown')
    const printedCmd = restoreUnmig.databaseVerifyCommand
    assert.ok(printedCmd, `${scenario.label}: expected printed local cf d1 raw command`)
    assert.match(printedCmd, new RegExp(`^pnpm exec cf d1 raw ${localDbId} --local --persist-to \\.cloudflare/state --sql "`))
    for (const mig of scenario.expectedInClause) {
      assert.ok(printedCmd.includes(`'${mig}'`), `${scenario.label}: IN clause must include ${mig}: ${printedCmd}`)
    }
    assert.doesNotMatch(printedCmd, /[<>]/)
    assert.match(restoreUnmig.restoreGuidance.en, /no such table/i)
    assert.match(restoreUnmig.restoreGuidance.zh, /no such table/)
    assert.match(restoreUnmig.restoreGuidance.zh, /返回了迁移文件名/)
    assert.match(restoreUnmig.restoreGuidance.zh, /返回为空（0 行）/)
    assert.doesNotMatch(restoreUnmig.restoreGuidance.en + restoreUnmig.restoreGuidance.zh, /[<>]/)

    // Execute the exact printed command inside the restored old site root (unmigrated -> 0 rows, exit 0)
    const execEmpty = spawnSync('sh', ['-c', printedCmd], { cwd: target, encoding: 'utf8' })
    assert.equal(execEmpty.status, 0, `${scenario.label} unmigrated cf d1 raw failed:\n${execEmpty.stderr}\n${execEmpty.stdout}`)
    const emptyParsed = parseCfRawJson(execEmpty.stdout)
    assert.equal(emptyParsed[0].success, true)
    assert.deepEqual(emptyParsed[0].results.rows, [], `${scenario.label}: unmigrated DB must return 0 rows`)
    assert.equal(emptyParsed[0].meta.changed_db, false)

    // 2. Migrated state: record migrations in real local D1, upgrade -> restore back to old version ->
    //    execute printed `cf d1 raw` command again and verify returned migration filenames!
    for (const mig of scenario.seedApplied) {
      execFileSync(
        'pnpm',
        [
          'exec',
          'cf',
          'd1',
          'raw',
          localDbId,
          '--local',
          '--persist-to',
          '.cloudflare/state',
          '--sql',
          `INSERT INTO d1_migrations (name) VALUES ('${mig}')`,
        ],
        { cwd: target, encoding: 'utf8' },
      )
    }

    const apply2 = run(['--apply-safe', '--json'])
    assert.equal(apply2.status, 0, apply2.stderr + apply2.stdout)
    const apply2Json = JSON.parse(apply2.stdout)
    const restoreMigRun = run(['--restore-files', apply2Json.backup, '--json'])
    assert.equal(restoreMigRun.status, 0, restoreMigRun.stderr + restoreMigRun.stdout)
    const restoreMig = JSON.parse(restoreMigRun.stdout)
    assert.equal(restoreMig.databaseMigrationStatus, 'unknown')
    const printedCmd2 = restoreMig.databaseVerifyCommand
    assert.equal(printedCmd2, printedCmd)

    const execMigrated = spawnSync('sh', ['-c', printedCmd2], { cwd: target, encoding: 'utf8' })
    assert.equal(execMigrated.status, 0, `${scenario.label} migrated cf d1 raw failed:\n${execMigrated.stderr}\n${execMigrated.stdout}`)
    const migratedParsed = parseCfRawJson(execMigrated.stdout)
    assert.equal(migratedParsed[0].success, true)
    assert.deepEqual(
      migratedParsed[0].results.rows.flat().sort(),
      [...scenario.seedApplied].sort(),
      `${scenario.label}: migrated DB must return applied migration names`,
    )
    assert.equal(migratedParsed[0].meta.changed_db, false)

    // 3. Ambiguous local previews (2 commerce-preview-*.json files) -> MUST NOT print cf d1 raw command
    writeFileSync(join(target, '.cloudflare/commerce-preview-4322.json'), JSON.stringify({ database: randomUUID() }) + '\n')
    const ambiguous = await inspectTargetDatabaseMigrationStatus(target, { fromVersion: scenario.label.slice(1) })
    assert.equal(ambiguous.status, 'unknown')
    assert.equal(ambiguous.verifyCommand, null)
  }
})
