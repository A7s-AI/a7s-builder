import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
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
  checkLockfileAutoRefreshBlockers,
  compareMerge,
  isSensitiveFile,
  lockfileCoversManifest,
  tryAutoRefreshLockfile,
  tryCleanAutoMerge,
} from './upgrade-merge.mjs'
import { appendBackupJournal, backupFiles } from './upgrade-recovery.mjs'

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()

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

function createSiteFixture(t, { revision, modules = 'commerce', initGit = true } = {}) {
  const realTmp = realpathSync(tmpdir())
  const base = mkdtempSync(join(realTmp, 'upgrade-r2-'))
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
  execFileSync(process.execPath, [join(builder, 'scripts/create.mjs'), '--target', target, '--name', 'r2-site', ...modArgs])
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

const REV_150_TREE = '567abdb17dd4c3cd6659d2239080db5a0779c5b1'
const REV_114_TREE = '9897d8657774cafed6d57e4b7d8f5c08f65a2b80'

test('R2 Item 1: baseline memory eliminates post-upgrade --verify loop, --confirm-merged passes cleanly with owner notice, and package.json version stays owner-owned', t => {
  const rev150 = findReleaseCommitByTree(REV_150_TREE)
  if (!rev150) return t.skip('Release 1.5.0 tree unavailable')

  // Scenario 1A & 1C: v1.5.0 site edits src/routes/admin/reviews.tsx in TWO places
  // (one overlapping upstream reasonLabel change + one unrelated font-size tweak)
  // AND customizes package.json `version`.
  const { target, run } = createSiteFixture(t, { revision: rev150, modules: '' })
  const pkgPath = join(target, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  pkg.version = '9.4.2-my-brand'
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')

  const reviewsPath = join(target, 'src/routes/admin/reviews.tsx')
  const v150Reviews = readFileSync(reviewsPath, 'utf8')
  assert.ok(v150Reviews.includes('function reasonLabel('), 'Expected v1.5.0 reasonLabel helper')
  // Edit 1 (overlapping): customize reasonLabel implementation.
  // Edit 2 (unrelated): add owner font-size comment/tweak far from upstream change.
  const ownerReviews = v150Reviews
    .replace('function reasonLabel(', '/* owner overlap */ function reasonLabel(')
    .replace("export const Route = createFileRoute('/admin/reviews')({", "// owner-font-size: text-base\nexport const Route = createFileRoute('/admin/reviews')({")
  writeFileSync(reviewsPath, ownerReviews)
  commitAll(target, 'Owner edits reviews.tsx and package.json version')

  // Step 1: --apply-safe auto-merges package.json keeping owner's custom version, and flags reviews.tsx for manual merge.
  const firstApply = run(['--apply-safe', '--json'])
  assert.equal(firstApply.status, 1)
  const firstJson = JSON.parse(firstApply.stdout)
  assert.ok(firstJson.needsAgentMerge.includes('src/routes/admin/reviews.tsx'))
  assert.ok(!firstJson.needsAgentMerge.includes('package.json'), 'Custom package.json version must never block merge')
  assert.equal(JSON.parse(readFileSync(pkgPath, 'utf8')).version, '9.4.2-my-brand', 'Owner package.json version must be preserved')
  assert.ok(firstJson.confirmCommand && firstJson.confirmMergedCommand, 'Must provide both skip and confirm-merged commands')

  // Step 2: Owner first skips reviews.tsx via --confirm-merge, finishes metadata write, and checks --verify => PARTIAL.
  const skipped = run(['--confirm-merge', firstJson.confirmation.digest, '--json'])
  assert.equal(skipped.status, 0, skipped.stderr)
  const finishMeta = run(['--apply-safe', '--json'])
  assert.equal(finishMeta.status, 0, finishMeta.stderr)
  const partialVerify = run(['--verify', '--json'])
  assert.equal(partialVerify.status, 1)
  const partialJson = JSON.parse(partialVerify.stdout)
  assert.equal(partialJson.verified, false)
  assert.equal(partialJson.status, 'partial_missing_changes')
  assert.deepEqual(partialJson.missingReleaseChanges, ['src/routes/admin/reviews.tsx'])

  // Step 3 (Scenario 1A): Owner comes back AFTER starter.json is already upgraded, applies upstream change
  // at the overlap while KEEPING their unrelated font-size edit => --verify MUST pass without looping!
  const v160Reviews = readFileSync('template/src/routes/admin/reviews.tsx', 'utf8')
  const mergedKeepingUnrelated = v160Reviews.replace(
    "export const Route = createFileRoute('/admin/reviews')({",
    "// owner-font-size: text-base\nexport const Route = createFileRoute('/admin/reviews')({",
  )
  writeFileSync(reviewsPath, mergedKeepingUnrelated)

  const cleanVerifyPre = run(['--verify', '--json'])
  assert.equal(cleanVerifyPre.status, 3, cleanVerifyPre.stderr + cleanVerifyPre.stdout)
  const cleanPreJson = JSON.parse(cleanVerifyPre.stdout)
  assert.equal(cleanPreJson.status, 'not_checked_yet')
  assert.deepEqual(cleanPreJson.missingReleaseChanges, [])

  const cleanVerify = run(['--verify', '--install', '--json'])
  assert.equal(cleanVerify.status, 0, cleanVerify.stderr + cleanVerify.stdout)
  const cleanJson = JSON.parse(cleanVerify.stdout)
  assert.equal(cleanJson.verified, true)
  assert.equal(cleanJson.status, 'complete')
  assert.deepEqual(cleanJson.missingReleaseChanges, [])
  assert.ok(readFileSync(reviewsPath, 'utf8').includes('// owner-font-size: text-base'))
  assert.equal(JSON.parse(readFileSync(pkgPath, 'utf8')).version, '9.4.2-my-brand')

  // Scenario 1B: Owner merges upstream changes into reviews.tsx while intentionally keeping their own copy
  // at the overlapping `reasonLabel` lines, then uses `--confirm-merged` and installs deps for read-only tsc.
  const { target: t2, run: run2 } = createSiteFixture(t, { revision: rev150, modules: '' })
  const revPath2 = join(t2, 'src/routes/admin/reviews.tsx')
  writeFileSync(revPath2, ownerReviews)
  commitAll(t2, 'Owner overlap kept')
  const apply2 = run2(['--apply-safe', '--json'])
  assert.equal(apply2.status, 1)
  const apply2Json = JSON.parse(apply2.stdout)
  // Blocker 1: Zero-merge `--confirm-merged` MUST be rejected before the owner merges any upstream changes.
  const rejectedZeroMerge = run2(['--confirm-merged', apply2Json.confirmation.digest, '--json'])
  assert.equal(rejectedZeroMerge.status, 1, 'Zero-merge --confirm-merged must be hard-rejected')
  assert.match(rejectedZeroMerge.stderr, /Refusing --confirm-merged|拒绝确认/)

  // Now owner actually merges upstream v1.6.0 changes (keeping their custom overlap comment at reasonLabel).
  const partiallyMergedKeepingOverlap = v160Reviews.replace(
    'function reasonLabel(reason: string | null, status: string, zh: boolean): string {',
    '/* owner overlap */ function reasonLabel(reason: string | null, status: string, zh: boolean): string {\n  if (reason === "custom_local") return "Custom Local"',
  )
  writeFileSync(revPath2, partiallyMergedKeepingOverlap)
  const planAfterMerge2 = run2(['--plan', '--json'])
  assert.equal(planAfterMerge2.status, 0, planAfterMerge2.stderr)
  const planAfterMerge2Json = JSON.parse(planAfterMerge2.stdout)
  assert.equal(planAfterMerge2Json.confirmation.canConfirmMerged, true)
  const confirmMerged = run2(['--confirm-merged', planAfterMerge2Json.confirmation.digest, '--json'])
  assert.equal(confirmMerged.status, 0, confirmMerged.stderr)
  const confirmMergedJson = JSON.parse(confirmMerged.stdout)
  assert.equal(confirmMergedJson.resolution, 'merged')
  assert.deepEqual(confirmMergedJson.ownerConfirmedMerged, ['src/routes/admin/reviews.tsx'])

  const applyMeta2 = run2(['--apply-safe', '--json'])
  assert.equal(applyMeta2.status, 0, applyMeta2.stderr)
  // Without node_modules installed, --verify reports `not_checked_yet` with exit code 3 and points to `--verify --install`.
  const verifyNotChecked = run2(['--verify', '--json'])
  assert.equal(verifyNotChecked.status, 3, verifyNotChecked.stderr)
  assert.equal(JSON.parse(verifyNotChecked.stdout).status, 'not_checked_yet')
  // With `--verify --install`, locked deps are installed and native `pnpm run typecheck` passes!
  const verify2Text = run2(['--verify', '--install'])
  assert.equal(verify2Text.status, 0, verify2Text.stderr + verify2Text.stdout)
  assert.match(verify2Text.stdout, /Verified(?: with owner-confirmed partial merge|: complete)/)
  assert.match(verify2Text.stdout, /以下文件由站长确认已合并（保留本地写法）：src\/routes\/admin\/reviews\.tsx/)
  const verify2Json = JSON.parse(run2(['--verify', '--json']).stdout)
  assert.equal(verify2Json.verified, true)
  assert.equal(verify2Json.status, 'complete')
  assert.deepEqual(verify2Json.ownerConfirmedMerged, ['src/routes/admin/reviews.tsx'])
  assert.ok(readFileSync(revPath2, 'utf8').includes('/* owner overlap */'))

  // Direct unit check on package.json version ownership in compareMerge + tryCleanAutoMerge.
  const basePkg = JSON.stringify({ name: 'app', version: '1.5.0', scripts: { dev: 'vite' }, dependencies: { react: '^19.0.0' } }, null, 2) + '\n'
  const ownerPkg = JSON.stringify({ name: 'app', version: '3.0.0-custom', scripts: { dev: 'vite', own: 'echo 1' }, dependencies: { react: '^19.0.0' } }, null, 2) + '\n'
  const nextPkg = JSON.stringify({ name: 'app', version: '1.6.0', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '^19.0.0' } }, null, 2) + '\n'
  const merged = tryCleanAutoMerge(Buffer.from(basePkg), Buffer.from(ownerPkg), Buffer.from(nextPkg), 'package.json', new Map(), false)
  assert.ok(merged)
  assert.equal(JSON.parse(merged.merged.toString('utf8')).version, '3.0.0-custom')
  assert.equal(compareMerge(Buffer.from(basePkg), merged.merged, Buffer.from(nextPkg), 'package.json', false).complete, true)
})

test('R2 Items 2, 8 & 9: double consecutive SIGKILL resumes cleanly, ONE --restore-files reverts BOTH halves byte-for-byte, metadata crash cleans temps, and post-crash edit prints runnable git commit command', async t => {
  const rev114 = findReleaseCommitByTree(REV_114_TREE)
  if (!rev114) return t.skip('Release 1.1.4 tree unavailable')

  const { base, target, run } = createSiteFixture(t, { revision: rev114, modules: '' })
  // Snapshot every initial tracked file for exact byte-for-byte restore verification.
  const initialTree = git(target, 'rev-parse', 'HEAD^{tree}')

  // Interrupt #1: SIGKILL on 4th rename (first half written).
  const killAt = (name, limit) => {
    const p = join(base, name)
    writeFileSync(
      p,
      `import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
const rename = fs.rename
let n = 0
fs.rename = async (...args) => {
  if (++n === ${limit}) process.kill(process.pid, 'SIGKILL')
  return rename(...args)
}
syncBuiltinESMExports()
`,
    )
    return p
  }

  const crash1 = run(['--apply-safe', '--json'], { extraArgs: ['--import', killAt('kill1.mjs', 4)] })
  assert.equal(crash1.signal, 'SIGKILL')

  // Item 8: If owner manually edits an already-written manifest file after crash, tool gives clear bilingual
  // guidance with a directly runnable `git ... add -- ... && git ... commit` command (not a dead-end restore).
  const statusAfter1 = git(target, 'status', '--porcelain', '--untracked-files=all')
  const firstModifiedLine = statusAfter1.split('\n').find(l => l.startsWith(' M ') && !l.includes('.upgrade-'))
  assert.ok(firstModifiedLine, 'Expected at least one modified manifest file after first SIGKILL')
  const editedRel = firstModifiedLine.slice(3).trim()
  const editedFull = join(target, editedRel)
  const savedAfter1 = readFileSync(editedFull)
  writeFileSync(editedFull, Buffer.concat([savedAfter1, Buffer.from('\n// owner edit after crash\n')]))
  const blockedEdit = run(['--apply-safe'])
  assert.equal(blockedEdit.status, 1)
  assert.match(blockedEdit.stderr, /检测到上次升级意外中断/)
  assert.match(blockedEdit.stderr, /git -C .* add -- .* && git -C .* commit -m/)
  // Restore our temporary manual edit so we can continue testing consecutive double-interruption resume.
  writeFileSync(editedFull, savedAfter1)

  // Interrupt #2 (Item 9.1): SIGKILL again on the 4th rename of the RESUME run!
  const crash2 = run(['--apply-safe', '--json'], { extraArgs: ['--import', killAt('kill2.mjs', 4)] })
  assert.equal(crash2.signal, 'SIGKILL')

  // Run #3: resumes across BOTH incomplete backups and completes the whole upgrade cleanly.
  const resumed = run(['--apply-safe', '--json'])
  assert.equal(resumed.status, 0, resumed.stderr + resumed.stdout)
  const resumedJson = JSON.parse(resumed.stdout)
  assert.ok(resumedJson.resumedFrom)
  assert.ok(resumedJson.backup && resumedJson.restoreCommand)
  assert.doesNotMatch(git(target, 'status', '--porcelain', '--untracked-files=all'), /\.upgrade-/)

  // Item 2: Running the SINGLE final `--restore-files <backup>` command reverts EVERY upgraded file
  // (first half + second half + metadata) back to the exact original tree!
  const restored = run(['--restore-files', resumedJson.backup, '--json'])
  assert.equal(restored.status, 0, restored.stderr + restored.stdout)
  assert.equal(git(target, 'status', '--porcelain', '--untracked-files=all'), '', 'Single --restore-files must revert BOTH halves + metadata cleanly')
  assert.equal(git(target, 'rev-parse', 'HEAD^{tree}'), initialTree)

  // Item 2 (second half): All files written before interruption (just before writing metadata/completed.json),
  // resume finishes metadata, and the SINGLE printed `--restore-files` reverts everything back to original tree.
  const { base: bAll, target: tAll, run: runAll } = createSiteFixture(t, { revision: rev114, modules: '' })
  const allInitialTree = git(tAll, 'rev-parse', 'HEAD^{tree}')
  const killBeforeMeta = join(bAll, 'kill-before-meta.mjs')
  writeFileSync(
    killBeforeMeta,
    `import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
const rename = fs.rename
fs.rename = async (src, dst, ...rest) => {
  if (String(dst).endsWith('/starter.json')) process.kill(process.pid, 'SIGKILL')
  return rename(src, dst, ...rest)
}
syncBuiltinESMExports()
`,
  )
  const crashBeforeMeta = runAll(['--apply-safe', '--json'], { extraArgs: ['--import', killBeforeMeta] })
  assert.equal(crashBeforeMeta.signal, 'SIGKILL')
  const resumeAll = runAll(['--apply-safe', '--json'])
  assert.equal(resumeAll.status, 0, resumeAll.stderr + resumeAll.stdout)
  const resumeAllJson = JSON.parse(resumeAll.stdout)
  assert.ok(resumeAllJson.backup && resumeAllJson.restoreCommand)
  const revertAll = runAll(['--restore-files', resumeAllJson.backup, '--json'])
  assert.equal(revertAll.status, 0, revertAll.stderr + revertAll.stdout)
  assert.equal(git(tAll, 'status', '--porcelain', '--untracked-files=all'), '')
  assert.equal(git(tAll, 'rev-parse', 'HEAD^{tree}'), allInitialTree)

  // Item 9.2: Crash while writing starter.json metadata leaves listed temp file; next --verify cleans ONLY that temp.
  const { base: bMeta, target: tMeta, run: runMeta } = createSiteFixture(t, { modules: '' })
  const starterBytes = readFileSync(join(tMeta, 'starter.json'))
  const prevHome = process.env.HOME
  process.env.HOME = bMeta
  try {
    const metaBackup = await backupFiles(tMeta, [{ file: 'starter.json', before: starterBytes, after: Buffer.concat([starterBytes, Buffer.from(' ')]) }])
    const tempRel = 'starter.json.upgrade-00000000-0000-4000-8000-000000000092'
    await appendBackupJournal(metaBackup, { type: 'temp', file: 'starter.json', tempRel })
    writeFileSync(join(tMeta, tempRel), starterBytes)
    assert.ok(existsSync(join(tMeta, tempRel)))
  } finally {
    process.env.HOME = prevHome
  }
  const verifyAfterMetaCrash = runMeta(['--verify', '--json'])
  assert.equal(verifyAfterMetaCrash.status, 3, verifyAfterMetaCrash.stderr)
  assert.equal(JSON.parse(verifyAfterMetaCrash.stdout).status, 'not_checked_yet')
  assert.doesNotMatch(git(tMeta, 'status', '--porcelain', '--untracked-files=all'), /starter\.json\.upgrade-/)
  const verifyInstallAfterMetaCrash = runMeta(['--verify', '--install', '--json'])
  assert.equal(verifyInstallAfterMetaCrash.status, 0, verifyInstallAfterMetaCrash.stderr + verifyInstallAfterMetaCrash.stdout)
  assert.equal(JSON.parse(verifyInstallAfterMetaCrash.stdout).verified, true)
})

test('R2 Item 4: isolated pnpm-lock.yaml auto-refresh works and safely falls back on all 5 guard conditions', t => {
  const realTmp = realpathSync(tmpdir())
  const dir = mkdtempSync(join(realTmp, 'lock-guards-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const basePkg = Buffer.from(JSON.stringify({ name: 'x', dependencies: { nanoid: '^5.1.0' } }, null, 2) + '\n')

  // Guard 1: .pnpmfile.cjs
  const d1 = join(dir, 'g1')
  mkdirSync(d1)
  writeFileSync(join(d1, '.pnpmfile.cjs'), 'module.exports = {}\n')
  assert.equal(checkLockfileAutoRefreshBlockers(d1, basePkg)?.blocker, 'pnpmfile')

  // Guard 2: pnpm.patchedDependencies
  const d2 = join(dir, 'g2')
  mkdirSync(d2)
  const patchedPkg = Buffer.from(JSON.stringify({ name: 'x', pnpm: { patchedDependencies: { foo: 'patches/foo.patch' } } }))
  assert.equal(checkLockfileAutoRefreshBlockers(d2, patchedPkg)?.blocker, 'patchedDependencies')

  // Guard 3: pnpm-workspace.yaml
  const d3 = join(dir, 'g3')
  mkdirSync(d3)
  writeFileSync(join(d3, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n')
  assert.equal(checkLockfileAutoRefreshBlockers(d3, basePkg)?.blocker, 'workspace')

  // Guard 4: private / authenticated .npmrc
  const d4 = join(dir, 'g4')
  mkdirSync(d4)
  writeFileSync(join(d4, '.npmrc'), 'registry=https://npm.internal.example/\n//npm.internal.example/:_authToken=secret\n')
  assert.equal(checkLockfileAutoRefreshBlockers(d4, basePkg)?.blocker, 'private_npmrc')

  // Guard 5: offline / failed execution
  const d5 = join(dir, 'g5')
  mkdirSync(d5)
  const offlineRes = tryAutoRefreshLockfile(d5, basePkg, Buffer.from("lockfileVersion: '9.0'\n"), basePkg, { offline: true })
  assert.equal(offlineRes.ok, false)
  assert.equal(offlineRes.blocker, 'offline')

  // Real isolated refresh on a tiny package (nanoid) verifies pnpm --lockfile-only works when online.
  const cleanDir = join(dir, 'online')
  mkdirSync(cleanDir)
  assert.equal(checkLockfileAutoRefreshBlockers(cleanDir, basePkg), null)
  const onlineRes = tryAutoRefreshLockfile(cleanDir, basePkg, null, basePkg)
  if (onlineRes.ok) {
    assert.equal(lockfileCoversManifest(onlineRes.lockBytes.toString('utf8'), basePkg), true)
  } else {
    // Allow graceful fallback only if the test host itself has no network access.
    assert.equal(onlineRes.blocker, 'command_failed')
  }
})

test('R2 Items 5, 6, 7, 10 & 11: refined sensitive list, src/server.ts auto-merge with standalone notice, post-auto-merge --verify typecheck catching duplicate functions, per-file commands, and bilingual summary', t => {
  const rev114 = findReleaseCommitByTree(REV_114_TREE)
  if (!rev114) return t.skip('Release 1.1.4 tree unavailable')

  // Item 5: verify sensitive vs non-sensitive boundaries explicitly.
  for (const mustBeSensitive of [
    'src/routes/admin/route.tsx',
    'src/admin/ui/api.ts',
    'src/admin/ui/context.tsx',
    'src/admin/ui/dirty-guard.tsx',
    'src/starter-combined.ts',
    'src/marketing/waitlist-api.ts',
    'src/marketing/waitlist-store.ts',
    'nested/waitlist-store.ts',
  ]) {
    assert.equal(isSensitiveFile(mustBeSensitive), true, `Must stay sensitive: ${mustBeSensitive}`)
  }
  for (const mustBeNonSensitive of [
    'src/routes/admin/orders.tsx',
    'src/routes/admin/reviews.tsx',
    'src/admin/ui/PaymentRemindersPanel.tsx',
    'src/routes/sign-in.tsx',
    'src/routes/account.billing.tsx',
    'src/media/MediaStudio.tsx',
    'src/styles/app.css',
    'docs/guide.md',
  ]) {
    assert.equal(isSensitiveFile(mustBeNonSensitive), false, `Must be non-sensitive: ${mustBeNonSensitive}`)
  }

  // Item 6 + Item 10 + Item 11:
  // On a v1.1.4 site, cleanly edit src/server.ts (non-conflicting header comment) AND edit src/admin/auth.ts (sensitive manual merge).
  const { target, run } = createSiteFixture(t, { revision: rev114, modules: '' })
  const serverPath = join(target, 'src/server.ts')
  writeFileSync(serverPath, '// owner custom server header\n' + readFileSync(serverPath, 'utf8'))
  appendFileSync(join(target, 'src/admin/auth.ts'), '\n// owner auth note\n')
  commitAll(target, 'Owner edits server.ts and auth.ts')

  const applySummary = run(['--apply-safe'])
  assert.equal(applySummary.status, 1)
  // Item 6: src/server.ts cleanly auto-merged AND highlighted with standalone bilingual review notice.
  assert.match(applySummary.stdout, /Auto-merged \(non-sensitive\):.*src\/server\.ts/)
  assert.match(applySummary.stdout, /\[Review Notice \/ 请单独检查\].*src\/server\.ts/)
  assert.ok(readFileSync(serverPath, 'utf8').includes('// owner custom server header'))
  // Item 10: per-file diff & apply-proposed commands printed for manual merge file.
  assert.match(applySummary.stdout, /看差异 \/ View diff: cat /)
  assert.match(applySummary.stdout, /采用建议结果 \/ Apply proposed: cp /)
  // Item 11: bilingual summary lines.
  assert.match(applySummary.stdout, /需手动合并/)
  assert.match(applySummary.stdout, /下一步：/)

  // Item 7: Two sides each introduce the SAME symbol (`PaymentRemindersPanel`) in distant lines of a
  // non-sensitive UI file (`src/routes/admin/orders.tsx`) => text three-way merge succeeds cleanly
  // without conflicts, and `--verify` MUST catch the duplicate/conflicting declaration, return
  // verified: false + status: 'typecheck_failed', and list autoMergedFiles + restoreCommand!
  const rev150 = findReleaseCommitByTree(REV_150_TREE)
  assert.ok(rev150, 'Release 1.5.0 tree required for Item 7 duplicate-symbol test')
  const { target: tDup, run: runDup } = createSiteFixture(t, { revision: rev150, modules: '' })
  appendFileSync(
    join(tDup, 'src/routes/admin/orders.tsx'),
    '\nfunction PaymentRemindersPanel() {\n  return null\n}\n',
  )
  commitAll(tDup, 'Owner adds same-named helper PaymentRemindersPanel in src/routes/admin/orders.tsx')

  const dupApply = runDup(['--apply-safe', '--json'])
  assert.equal(dupApply.status, 0, dupApply.stderr + dupApply.stdout)
  const dupApplyJson = JSON.parse(dupApply.stdout)
  assert.ok(dupApplyJson.autoMerged.includes('src/routes/admin/orders.tsx'), 'Clean non-conflicting text merge should auto-merge src/routes/admin/orders.tsx')

  const dupVerify = runDup(['--verify', '--json'])
  assert.equal(dupVerify.status, 1, 'Item 7: --verify MUST fail when auto-merged file has duplicate/conflicting declaration')
  const dupVerifyJson = JSON.parse(dupVerify.stdout)
  assert.equal(dupVerifyJson.verified, false)
  assert.equal(dupVerifyJson.status, 'typecheck_failed')
  assert.ok(dupVerifyJson.autoMergedFiles.includes('src/routes/admin/orders.tsx'))
  assert.ok(dupVerifyJson.restoreCommand && dupVerifyJson.restoreCommand.includes('--restore-files'))
  assert.match(dupVerifyJson.typecheckError, /PaymentRemindersPanel/)

  const dupVerifyText = runDup(['--verify'])
  assert.equal(dupVerifyText.status, 1)
  assert.match(dupVerifyText.stdout, /验证失败：合并后类型检查未通过/)
  assert.match(dupVerifyText.stdout, /--restore-files/)

  // Also verify the REAL `node_modules/.bin/tsc` (`pnpm run typecheck`) path catches the duplicate symbol!
  execFileSync('pnpm', ['install', '--frozen-lockfile', '--silent'], { cwd: tDup, stdio: 'ignore' })
  const dupVerifyTsc = runDup(['--verify', '--json'])
  assert.equal(dupVerifyTsc.status, 1, 'Item 7: real tsc --noEmit path MUST fail when auto-merged file breaks typecheck')
  const dupVerifyTscJson = JSON.parse(dupVerifyTsc.stdout)
  assert.equal(dupVerifyTscJson.verified, false)
  assert.equal(dupVerifyTscJson.status, 'typecheck_failed')
  assert.match(dupVerifyTscJson.typecheckError, /PaymentRemindersPanel|TS2440|TS2393/)

  // Item 9.3: Subdirectory error includes bilingual Chinese + English guidance and `cd <root>`.
  const sub = run(['--plan'], { extraArgs: [] })
  assert.ok(sub)
  const subRun = spawnSync(process.execPath, ['scripts/upgrade.mjs', '--target', join(target, 'src'), '--plan'], {
    encoding: 'utf8',
  })
  assert.equal(subRun.status, 1)
  assert.match(subRun.stderr, /当前目录缺少 starter\.json/)
  assert.match(subRun.stderr, /cd /)
})
