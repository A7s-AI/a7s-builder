import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  analyzeMergeProgress,
  isSensitiveFile,
  LOCKFILE_REFRESH_TIMEOUT_MS,
  tryAutoRefreshLockfile,
} from './upgrade-merge.mjs'
import { formatRestoreVersionGuidance } from './upgrade-recovery.mjs'

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

function commitAll(dir, msg = 'Snapshot') {
  git(dir, 'add', '-A')
  git(dir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', '-c', 'commit.gpgsign=false', 'commit', '-qm', msg)
}

function findReleaseCommitByTree(treeSha) {
  return git('.', 'log', '--format=%H %T')
    .split('\n')
    .find(line => line.endsWith(' ' + treeSha))
    ?.split(' ')[0]
}

function createSiteFixture(t, { revision, modules = 'commerce,media', initGit = true } = {}) {
  const realTmp = realpathSync(tmpdir())
  const base = mkdtempSync(join(realTmp, 'upgrade-r3-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const target = join(base, 'site')
  let builder = '.'
  if (revision) {
    builder = join(base, 'release')
    mkdirSync(builder)
    const archive = join(base, 'release.tar')
    git('.', 'archive', '-o', archive, revision, 'scripts', 'template', 'modules', 'package.json')
    execFileSync('tar', ['-xf', archive, '-C', builder])
  }
  const modArgs = modules ? ['--modules', modules] : []
  execFileSync(process.execPath, [join(builder, 'scripts/create.mjs'), '--target', target, '--name', 'r3-site', ...modArgs])
  if (revision) {
    const markerPath = join(target, 'starter.json')
    const json = JSON.parse(readFileSync(markerPath, 'utf8'))
    json.source = revision
    const text = JSON.stringify(json, null, 2) + '\n'
    writeFileSync(markerPath, text)
    writeFileSync(join(target, 'src/starter-meta.ts'), 'export const starter = ' + text)
  }
  if (initGit) {
    git(target, 'init', '-q')
    commitAll(target, 'Initial')
  }
  const run = (args, { home = base, extraArgs = [], env = {} } = {}) =>
    spawnSync(process.execPath, [...extraArgs, 'scripts/upgrade.mjs', '--target', target, ...args], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home, ...env },
    })
  return { base, target, run }
}

const REV_130_TREE = 'f0fee8625162c0c0ba6505da46208368fa3aef2c'
const REV_150_TREE = '567abdb17dd4c3cd6659d2239080db5a0779c5b1'
const REV_114_TREE = '9897d8657774cafed6d57e4b7d8f5c08f65a2b80'

test('R3 Blocker 1: v1.3.0 6-file zero-merge --confirm-merged is hard-rejected, sensitive files use isSensitiveFile without pre-filling paths, merge guidance precedes confirmation, and --verify typechecks owner-merged files', t => {
  const rev130 = findReleaseCommitByTree(REV_130_TREE)
  if (!rev130) return t.skip('Release 1.3.0 tree unavailable')

  const { target, run } = createSiteFixture(t, { revision: rev130, modules: 'commerce,media' })
  const sixFiles = [
    'src/commerce/providers/stripe.ts',
    'src/media/commerce.ts',
    'src/media/http.ts',
    'src/media/service.ts',
    'src/media/store.ts',
    'src/routes/admin/route.tsx',
  ]
  for (const rel of sixFiles) {
    assert.equal(isSensitiveFile(rel), true, `${rel} must be sensitive`)
    // Edit lines that overlap upstream v1.3.0 -> HEAD changes so all 6 enter `review`
    // (reproducing the exact scenario where confirmation is offered without auto-merge).
    const full = join(target, rel)
    const lines = readFileSync(full, 'utf8').split('\n')
    const upstreamPath = rel.startsWith('src/commerce/')
      ? join('modules/commerce', rel)
      : rel.startsWith('src/media/')
        ? join('template', rel)
        : join('template', rel)
    const upstreamLines = readFileSync(upstreamPath, 'utf8').split('\n')
    let idx = lines.findIndex((line, i) => line.trim() && line !== upstreamLines[i])
    if (idx === -1) idx = 0
    lines[idx] = `/* owner-overlap */ ${lines[idx]}`
    writeFileSync(full, lines.join('\n'))
  }
  commitAll(target, 'Owner edits overlapping lines in 6 sensitive files on v1.3.0')

  // 1. Apply safe files -> all 6 sensitive files remain manual.
  const applyText = run(['--apply-safe'])
  assert.equal(applyText.status, 1)
  // Blocker 1 Item 5: merge previews & diff guidance MUST appear BEFORE confirmation options.
  const idxMerge = applyText.stdout.indexOf('Merge previews:')
  const idxConfirm = applyText.stdout.indexOf('After merging, confirm only when ready')
  assert.ok(idxMerge !== -1 && idxConfirm !== -1 && idxMerge < idxConfirm, 'Merge guidance must precede confirmation commands')
  // Blocker 1 Item 2 + R4 Item 8: sensitive paths must NEVER be pre-filled and placeholder must be shell-safe `FILE_PATH` (no `<path>`).
  const mergedCmdLine = applyText.stdout.split('\n').find(l => l.includes('--confirm-merged'))
  assert.ok(mergedCmdLine, 'Expected --confirm-merged template line')
  assert.match(mergedCmdLine, /--confirm-sensitive FILE_PATH/)
  assert.doesNotMatch(mergedCmdLine, /<path>/)
  for (const rel of sixFiles) {
    assert.ok(!mergedCmdLine.includes(rel), `Sensitive file ${rel} must NOT be pre-filled into --confirm-merged command`)
  }

  // 2. Inspect JSON confirmation: `confirmation.sensitive` MUST contain ALL 6 sensitive files (via isSensitiveFile).
  const planJson = JSON.parse(run(['--plan', '--json']).stdout)
  assert.ok(planJson.confirmation, 'Expected confirmation block')
  for (const rel of sixFiles) {
    assert.ok(planJson.confirmation.sensitive.includes(rel), `confirmation.sensitive must include ${rel}`)
  }
  assert.equal(planJson.confirmation.canConfirmMerged, false)

  // 3. Even if the owner manually supplies all 6 --confirm-sensitive paths WITHOUT merging anything,
  //    `--confirm-merged` MUST hard-reject!
  const forcedZeroMerge = run([
    '--confirm-merged',
    planJson.confirmation.digest,
    ...planJson.confirmation.sensitive.flatMap(f => ['--confirm-sensitive', f]),
  ])
  assert.equal(forcedZeroMerge.status, 1, 'Zero-merge --confirm-merged MUST fail')
  assert.match(forcedZeroMerge.stderr, /Refusing --confirm-merged/)
  assert.match(forcedZeroMerge.stderr, /拒绝确认「已合并」/)

  // Even appending a bogus space to bypass byte-identity without merging any upstream hunks MUST still be rejected!
  appendFileSync(join(target, sixFiles[0]), ' ')
  const planAfterSpace = JSON.parse(run(['--plan', '--json']).stdout)
  const bogusConfirm = run([
    '--confirm-merged',
    planAfterSpace.confirmation.digest,
    ...planAfterSpace.confirmation.sensitive.flatMap(f => ['--confirm-sensitive', f]),
  ])
  assert.equal(bogusConfirm.status, 1, 'File with 0 merged upstream hunks MUST still be rejected')
  assert.match(bogusConfirm.stderr, /Refusing --confirm-merged/)

  // Pure unit verification of analyzeMergeProgress.
  const prog = analyzeMergeProgress(
    Buffer.from('const a = 1\nconst b = 2\n'),
    Buffer.from('const a = 1\nconst b = 2\n// unrelated\n'),
    Buffer.from('const a = 10\nconst b = 2\nexport const added = true\n'),
    'src/sample.ts',
    null,
  )
  assert.equal(prog.hasUpstreamProgress, false)
  assert.ok(prog.missingHunks.length >= 1)
})

test('R3 Blocker 1 + Same-batch Items 4 & 6: owner-merged file advances Next directly to --confirm-merged, --verify typechecks owner-merged files, and ONE --restore-files reverts files + version + clears all confirmations', t => {
  const rev150 = findReleaseCommitByTree(REV_150_TREE)
  if (!rev150) return t.skip('Release 1.5.0 tree unavailable')

  const { target, run } = createSiteFixture(t, { revision: rev150, modules: '' })
  const revPath = join(target, 'src/routes/admin/reviews.tsx')
  const v150Rev = readFileSync(revPath, 'utf8')
  const v160Rev = readFileSync('template/src/routes/admin/reviews.tsx', 'utf8')

  // Owner customizes reviews.tsx at overlapping reasonLabel line.
  writeFileSync(revPath, v150Rev.replace('function reasonLabel(', '/* owner overlap */ function reasonLabel('))
  commitAll(target, 'Owner customizes reviews.tsx')
  const initialTree = git(target, 'rev-parse', 'HEAD^{tree}')

  const apply1 = run(['--apply-safe', '--json'])
  assert.equal(apply1.status, 1)
  const apply1Json = JSON.parse(apply1.stdout)
  assert.ok(apply1Json.needsAgentMerge.includes('src/routes/admin/reviews.tsx'))

  // Owner merges upstream v1.6.0 changes, keeps local code at overlap, AND accidentally introduces a real TS type error!
  const mergedWithTypeErr = v160Rev.replace(
    'function reasonLabel(reason: string | null, status: string, zh: boolean): string {',
    '/* owner overlap */ function reasonLabel(reason: string | null, status: string, zh: boolean): string {\n  const brokenTypeCheck: number = "not-a-number"\n  void brokenTypeCheck',
  )
  writeFileSync(revPath, mergedWithTypeErr)

  // Same-batch Item 4: Rerunning `--plan` detects merge progress and Next points directly to `--confirm-merged` (NO loop to `--plan`!).
  const planMerged = run(['--plan', '--json'])
  assert.equal(planMerged.status, 0, planMerged.stderr)
  const planMergedJson = JSON.parse(planMerged.stdout)
  assert.equal(planMergedJson.confirmation.canConfirmMerged, true)
  assert.match(planMergedJson.next, /--confirm-merged/, 'Item 4: Next must point directly to --confirm-merged once owner merged')
  assert.doesNotMatch(planMergedJson.next, /--plan/, 'Item 4: Next must not loop back to --plan')

  // Confirm merged + finish metadata write.
  const confirmed = run(['--confirm-merged', planMergedJson.confirmation.digest, '--json'])
  assert.equal(confirmed.status, 0, confirmed.stderr)
  const apply2 = run(['--apply-safe', '--json'])
  assert.equal(apply2.status, 0, apply2.stderr)
  const apply2Json = JSON.parse(apply2.stdout)
  assert.ok(apply2Json.backup && apply2Json.restoreCommand)
  // Blocker 2 Item 4: v1.5.0 -> v1.6.0 restore guidance states files-only restore is sufficient!
  assert.equal(apply2Json.restoreGuidance?.databaseRestoreRequired, false)

  // Blocker 1 Item 3: `--verify --install` MUST typecheck owner-merged files (not just auto-merged!) and catch the TS error!
  const verifyFail = run(['--verify', '--install', '--json'])
  assert.equal(verifyFail.status, 1, 'Owner-merged file with TS error must fail --verify')
  const verifyFailJson = JSON.parse(verifyFail.stdout)
  assert.equal(verifyFailJson.verified, false)
  assert.equal(verifyFailJson.status, 'typecheck_failed')
  assert.ok(verifyFailJson.ownerConfirmedMerged.includes('src/routes/admin/reviews.tsx'))
  assert.match(verifyFailJson.typecheckError, /brokenTypeCheck|TS2322/)

  // Same-batch Item 6 + Blocker 1 Item 4: ONE single `--restore-files` reverts safe files + manual merged file
  // + starter.json + src/starter-meta.ts AND clears ALL saved confirmations!
  // Remove node_modules created by --install first only for git cleanliness check (node_modules is gitignored anyway).
  const restored = run(['--restore-files', apply2Json.backup, '--json'])
  assert.equal(restored.status, 0, restored.stderr + restored.stdout)
  const restoredJson = JSON.parse(restored.stdout)
  assert.ok(restoredJson.clearedReviewScopes >= 1, 'Restore must clear saved review confirmation scopes')
  assert.equal(restoredJson.restoreGuidance?.databaseRestoreRequired, false)
  assert.equal(git(target, 'status', '--porcelain', '--untracked-files=all'), '', 'Item 6: ONE --restore-files must leave git worktree 100% clean including manual file & version metadata')
  assert.equal(git(target, 'rev-parse', 'HEAD^{tree}'), initialTree)

  // After restore, rerunning `--plan` MUST re-ask from scratch (no stale confirmation reused!).
  const planAfterRestore = JSON.parse(run(['--plan', '--json']).stdout)
  assert.deepEqual(planAfterRestore.ownerConfirmedMerged ?? [], [])
  assert.ok(planAfterRestore.needsAgentMerge.includes('src/routes/admin/reviews.tsx'))
})

test('R3 Blocker 2 + R4 Items 1, 2, 5, 7: clean clone --verify exits 3 (not_checked_yet, zero import.meta error), --verify --install runs native pnpm run typecheck (updating routeTree cleanly without clean-git blocks), version restore guidance distinguishes migrated vs non-migrated DB, and lockfile timeout is 20s with announcement', t => {
  const rev114 = findReleaseCommitByTree(REV_114_TREE)
  if (!rev114) return t.skip('Release 1.1.4 tree unavailable')

  // R4 Item 7 + v1.3.0 boundary: >= v1.3.0 files-only restore is sufficient; < v1.3.0 (v1.1.4 / untested v1.2.x) requires DB restore
  const gNoDb = formatRestoreVersionGuidance('1.3.0', { databaseMigrated: false })
  assert.equal(gNoDb?.databaseRestoreRequired, false)
  assert.match(gNoDb?.zh ?? '', /尚未执行数据库迁移.*只需恢复文件/)
  const g15 = formatRestoreVersionGuidance('1.5.1', { databaseMigrated: true })
  assert.equal(g15?.databaseRestoreRequired, false)
  assert.match(g15?.zh ?? '', /只需恢复文件/)
  assert.match(g15?.zh ?? '', /正常的付款、退款和争议没有差异/)
  assert.match(g15?.zh ?? '', /丢掉升级后新产生的订单和积分/)
  const g13 = formatRestoreVersionGuidance('1.3.0', { databaseMigrated: true })
  assert.equal(g13?.databaseRestoreRequired, false)
  assert.match(g13?.zh ?? '', /只需恢复文件/)
  assert.match(g13?.zh ?? '', /正常的付款、退款和争议没有差异/)
  const g12 = formatRestoreVersionGuidance('1.2.1', { databaseMigrated: true })
  assert.equal(g12?.databaseRestoreRequired, true)
  assert.match(g12?.zh ?? '', /数据库也需要一并恢复/)
  assert.match(g12?.zh ?? '', /丢掉升级后新产生的订单和积分/)
  const g114 = formatRestoreVersionGuidance('1.1.4', { databaseMigrated: true })
  assert.equal(g114?.databaseRestoreRequired, true)
  assert.match(g114?.zh ?? '', /数据库也需要一并恢复/)

  // Same-batch Item 7: 20s timeout constant + timeout fallback + stderr announcement
  assert.equal(LOCKFILE_REFRESH_TIMEOUT_MS, 20_000)
  const realTmp = realpathSync(tmpdir())
  const tDir = mkdtempSync(join(realTmp, 'lock-timeout-'))
  t.after(() => rmSync(tDir, { recursive: true, force: true }))
  const pkgBytes = Buffer.from(JSON.stringify({ name: 'x', dependencies: { nanoid: '^5.1.0' } }, null, 2) + '\n')
  const timedOut = tryAutoRefreshLockfile(tDir, pkgBytes, null, pkgBytes, {
    spawn: (_cwd, _args, ms) => {
      assert.equal(ms, 20_000)
      return { status: null, signal: 'SIGTERM', error: { code: 'ETIMEDOUT' }, stdout: '', stderr: '' }
    },
  })
  assert.equal(timedOut.ok, false)
  assert.equal(timedOut.blocker, 'timeout')
  assert.match(timedOut.reason, /20s/)

  // Clean clone v1.1.4 site with NO node_modules + owner edit using `import.meta.url` in src/server.ts!
  const { target, run } = createSiteFixture(t, { revision: rev114, modules: '' })
  const serverPath = join(target, 'src/server.ts')
  writeFileSync(serverPath, 'export const ownerMetaUrl = import.meta.url\n' + readFileSync(serverPath, 'utf8'))
  commitAll(target, 'Owner uses import.meta.url in src/server.ts without node_modules')

  const apply = run(['--apply-safe', '--json'])
  assert.equal(apply.status, 0, apply.stderr + apply.stdout)
  const applyJson = JSON.parse(apply.stdout)
  assert.ok(applyJson.autoMerged.includes('src/server.ts'))
  // Before any DB migration has run, restore guidance tells the owner files-only restore is sufficient.
  assert.equal(applyJson.restoreGuidance?.databaseRestoreRequired, false)

  // R4 Item 5: plain `--verify` on clean clone (NO node_modules):
  // - exits with code 3 (`not_checked_yet` / 还没检查), NOT 0 and NOT 1!
  // - NEVER errors with `Cannot use 'import.meta' outside a module`
  // - prints `--verify --install` as Next
  const verifyUninstalled = run(['--verify', '--json'])
  assert.equal(verifyUninstalled.status, 3, verifyUninstalled.stderr + verifyUninstalled.stdout)
  const vuJson = JSON.parse(verifyUninstalled.stdout)
  assert.equal(vuJson.verified, false)
  assert.equal(vuJson.status, 'not_checked_yet')
  assert.equal(vuJson.exitCode, 3)
  assert.equal(vuJson.typecheck, 'not_checked_yet')
  assert.equal(vuJson.dependencyState, 'missing_node_modules')
  assert.match(vuJson.next, /--verify.*--install/)
  assert.doesNotMatch(JSON.stringify(vuJson), /import\.meta/i)

  const verifyUninstalledText = run(['--verify'])
  assert.equal(verifyUninstalledText.status, 3)
  assert.match(verifyUninstalledText.stdout, /NOT CHECKED YET|还没检查/)
  assert.doesNotMatch(verifyUninstalledText.stdout, /FAILED/)

  // Now run `--verify --install`: installs locked dependencies and runs native `pnpm run typecheck`
  // (automatically regenerating `src/routeTree.gen.ts` for newly added routes like `/admin/users/$id`)!
  const verifyInstall = run(['--verify', '--install', '--json'])
  assert.equal(verifyInstall.status, 0, verifyInstall.stderr + verifyInstall.stdout)
  const viJson = JSON.parse(verifyInstall.stdout)
  assert.equal(viJson.verified, true)
  assert.equal(viJson.status, 'complete')
  assert.equal(viJson.typecheck, 'typecheck:passed')

  // Even after `src/routeTree.gen.ts` was updated by native `pnpm run typecheck`, rerunning `--plan`
  // or `--verify` MUST pass cleanly without clean-Git-root blocking or looping back to `not_checked_yet`!
  const reVerify = run(['--verify', '--json'])
  assert.equal(reVerify.status, 0, reVerify.stderr + reVerify.stdout)
  assert.equal(JSON.parse(reVerify.stdout).verified, true)
  const rePlan = run(['--plan', '--json'])
  assert.equal(rePlan.status, 0, rePlan.stderr)
  assert.deepEqual(JSON.parse(rePlan.stdout).needsAgentMerge, [])

  // Verify offline lockfile refresh prints upfront announcement on stderr (Item 7).
  const { target: tOff, run: runOff } = createSiteFixture(t, { revision: rev114, modules: '' })
  const pkgPathOff = join(tOff, 'package.json')
  const pkgOff = JSON.parse(readFileSync(pkgPathOff, 'utf8'))
  pkgOff.dependencies = { ...pkgOff.dependencies, nanoid: '^5.1.0' }
  writeFileSync(pkgPathOff, JSON.stringify(pkgOff, null, 2) + '\n')
  writeFileSync(join(tOff, 'pnpm-lock.yaml'), readFileSync(join(tOff, 'pnpm-lock.yaml'), 'utf8') + '\n# custom lock\n')
  commitAll(tOff, 'Add nanoid with modified lockfile')
  const offRun = runOff(['--apply-safe', '--json'], { env: { A7S_UPGRADE_LOCKFILE_OFFLINE: '1' } })
  assert.match(offRun.stderr, /Updating pnpm-lock\.yaml.*20s/)
  assert.match(offRun.stderr, /正在隔离目录更新 pnpm-lock\.yaml（超时 20 秒）/)
})

test('R3 Honest release-note wording: no overpromising 3 commands for overlapping custom sites (pre- and post-prepareRelease)', () => {
  const cardPath = '.changesets/safe-starter-upgrades.md'
  const notesSource = existsSync(cardPath)
    ? readFileSync(cardPath, 'utf8')
    : readFileSync('CHANGELOG.md', 'utf8')
  const guide = readFileSync('UPGRADING.md', 'utf8')
  assert.match(notesSource, /3 commands.*usually within a few minutes/i)
  assert.match(notesSource, /about 5 commands.*usually within a few minutes/i)
  assert.match(notesSource, /4 commands.*usually within a few minutes/i)
  assert.match(notesSource, /Only deploy after `--verify` reports complete \(exit code `0`\)/i)
  assert.match(guide, /3 commands.*usually within a few minutes/i)
  assert.match(guide, /about 5 commands.*usually within a few minutes/i)
  assert.match(guide, /4 commands.*usually within a few minutes/i)
  assert.match(guide, /exit code `0`|退出码为 0/)
})

test('R3 UPGRADING.md v1.5.1 entry is recognized by scripts/upgrade.mjs --plan', t => {
  const rev150 = findReleaseCommitByTree(REV_150_TREE)
  if (!rev150) return t.skip('Release 1.5.0 tree unavailable')

  const expectedBuilderVersion = JSON.parse(readFileSync('package.json', 'utf8')).version
  const { run } = createSiteFixture(t, { revision: rev150, modules: '' })
  const plan = run(['--plan', '--json'])
  assert.equal(plan.status, 0, plan.stderr)
  const report = JSON.parse(plan.stdout)
  assert.equal(report.fromVersion, '1.5.0')
  assert.equal(report.toVersion, expectedBuilderVersion)
  const v151 = report.upgradingEntries?.find(entry => entry.version === '1.5.1')
  assert.ok(v151, 'upgrade --plan must recognize the v1.5.1 entry in UPGRADING.md')
  assert.equal(v151.heading, 'v1.5.1')
  assert.match(v151.summary, /No database steps are required when upgrading from v1\.5\.0\./)
})
