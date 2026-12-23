import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { localPreview } from '../modules/commerce/commerce/preflight.mjs'
import { CROSS_PLATFORM_APPLY_COMMAND } from '../template/src/admin/updates.ts'
import { checkReleaseState } from './release/check-changesets.mjs'
import { upgradeDatabase } from './upgrade-database.mjs'
import { isSensitiveFile, lockfileCoversManifest, tryCleanAutoMerge } from './upgrade-merge.mjs'
import { appendBackupJournal, backupFiles } from './upgrade-recovery.mjs'

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()

function commitAll(dir, msg = 'Snapshot') {
  git(dir, 'add', '-A')
  git(dir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', '-c', 'commit.gpgsign=false', 'commit', '-qm', msg)
}

function createReleaseFixture(t, { revision, modules = 'commerce,media,marketing', initGit = true } = {}) {
  const realTmp = realpathSync(tmpdir())
  const base = mkdtempSync(join(realTmp, 'upgrade-on10-'))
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
  execFileSync(process.execPath, [join(builder, 'scripts/create.mjs'), '--target', target, '--name', 'on10-site', ...modArgs])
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
  const run = (args, { home = base, extraArgs = [] } = {}) =>
    spawnSync(process.execPath, [...extraArgs, 'scripts/upgrade.mjs', '--target', target, ...args], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home },
    })
  return { base, target, run }
}

function findReleaseCommitByTree(treeSha) {
  return git('.', 'log', '--format=%H %T')
    .split('\n')
    .find(line => line.endsWith(' ' + treeSha))
    ?.split(' ')[0]
}

test('Blocker 3 & Suggestion 6: clean non-sensitive auto-merge preserves nanoid while blocking sensitive server files and keeping changes.diff upstream-only', () => {
  const basePkg = JSON.stringify(
    { name: 'my-app', version: '1.5.0', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '^19.0.0' }, devDependencies: { typescript: '^5.7.0' } },
    null,
    2,
  ) + '\n'
  const ownerPkg = JSON.stringify(
    { name: 'my-app', version: '1.5.0', scripts: { dev: 'vite', build: 'vite build', custom: 'echo hi' }, dependencies: { react: '^19.0.0', nanoid: '^5.1.0' }, devDependencies: { typescript: '^5.7.0' } },
    null,
    2,
  ) + '\n'
  const upstreamPkg = JSON.stringify(
    { name: 'my-app', version: '1.6.0', scripts: { dev: 'vite', build: 'vite build', 'deploy:check': 'node check.mjs' }, dependencies: { react: '^19.1.0' }, devDependencies: { typescript: '^5.7.0' } },
    null,
    2,
  ) + '\n'

  const mergedPkg = tryCleanAutoMerge(
    Buffer.from(basePkg),
    Buffer.from(ownerPkg),
    Buffer.from(upstreamPkg),
    'package.json',
    new Map(),
    false,
  )
  assert.ok(mergedPkg, 'package.json with owner nanoid + upstream version/script bump must auto-merge cleanly')
  const parsed = JSON.parse(mergedPkg.merged.toString('utf8'))
  assert.equal(parsed.version, '1.6.0')
  assert.equal(parsed.dependencies.nanoid, '^5.1.0')
  assert.equal(parsed.dependencies.react, '^19.1.0')
  assert.equal(parsed.scripts.custom, 'echo hi')
  assert.equal(parsed.scripts['deploy:check'], 'node check.mjs')

  // Conflict on same dependency version MUST abort auto-merge.
  const conflictingOwnerPkg = JSON.stringify(
    { name: 'my-app', version: '1.5.0', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '^18.3.0', nanoid: '^5.1.0' }, devDependencies: { typescript: '^5.7.0' } },
    null,
    2,
  ) + '\n'
  assert.equal(
    tryCleanAutoMerge(Buffer.from(basePkg), Buffer.from(conflictingOwnerPkg), Buffer.from(upstreamPkg), 'package.json', new Map(), false),
    null,
  )

  // Sensitive server/billing/auth/permission files MUST NEVER auto-merge even when text merge is conflict-free.
  // (src/server.ts is an explicit exception under R2 Item 6 that auto-merges with a standalone review notice.)
  const baseTs = 'export const a = 1\nexport const b = 2\n'
  const ownerTs = 'export const a = 1\nexport const b = 2\nexport const ownerHook = true\n'
  const upstreamTs = 'export const a = 10\nexport const b = 2\n'
  for (const sensitive of [
    'src/commerce/billing.ts',
    'src/admin/auth.ts',
    'src/routes/admin/route.tsx',
    'src/admin/ui/api.ts',
    'src/admin/ui/context.tsx',
    'src/admin/ui/dirty-guard.tsx',
    'src/starter-combined.ts',
    'src/marketing/waitlist-api.ts',
    'src/marketing/waitlist-store.ts',
    'cloudflare.config.ts',
    'src/turnstile.ts',
    'src/rate-limit.ts',
    'src/request.ts',
    'src/mcp.ts',
    'src/sandbox/executors.ts',
    'src/media/entry.ts',
    'src/media/http.ts',
    'scripts/asset-headers.ts',
    'scripts/bundle-budget.mjs',
    'scripts/deploy.mjs',
    'scripts/db-pull/redactor.mjs',
    '.agents/skills/security-scan/scripts/scan.mjs',
    '.github/workflows/ci.yml',
  ]) {
    assert.equal(isSensitiveFile(sensitive), true, sensitive)
    assert.equal(
      tryCleanAutoMerge(Buffer.from(baseTs), Buffer.from(ownerTs), Buffer.from(upstreamTs), sensitive, new Map(), false),
      null,
      `Sensitive file ${sensitive} must never auto-merge`,
    )
  }

  // R2 Item 5: pure UI pages, copy dictionaries, styles, and docs are non-sensitive and auto-merge cleanly.
  for (const nonSensitive of [
    'src/routes/admin/orders.tsx',
    'src/routes/admin/reviews.tsx',
    'src/admin/ui/PaymentRemindersPanel.tsx',
    'src/admin/ui/payment-reminders-copy.ts',
    'src/admin/ui/review-reasons.ts',
    'src/routes/sign-in.tsx',
    'src/routes/sign-up.tsx',
    'src/routes/account.billing.tsx',
    'src/routes/account.apikeys.tsx',
    'src/media/MediaStudio.tsx',
    'src/styles/app.css',
    'docs/notes.md',
  ]) {
    assert.equal(isSensitiveFile(nonSensitive), false, nonSensitive)
  }

  // R2 Item 6: src/server.ts auto-merges cleanly with an explicit reviewNotice flag.
  const mergedServer = tryCleanAutoMerge(Buffer.from(baseTs), Buffer.from(ownerTs), Buffer.from(upstreamTs), 'src/server.ts', new Map(), false)
  assert.ok(mergedServer && mergedServer.reviewNotice === true, 'src/server.ts must cleanly auto-merge with reviewNotice')

  // pnpm-lock.yaml must never be text auto-merged, and lockfileCoversManifest accurately checks root importer specifiers.
  assert.equal(
    tryCleanAutoMerge(Buffer.from('lockfileVersion: 9.0\n'), Buffer.from('lockfileVersion: 9.0\n# owner\n'), Buffer.from('lockfileVersion: 9.0\n# upstream\n'), 'pnpm-lock.yaml', new Map(), false),
    null,
  )
  const sampleLock = `lockfileVersion: '9.0'\n\nimporters:\n  .:\n    dependencies:\n      react:\n        specifier: ^19.1.0\n        version: 19.1.0\n      nanoid:\n        specifier: ^5.1.0\n        version: 5.1.0\n    devDependencies:\n      typescript:\n        specifier: ^5.7.0\n        version: 5.7.0\n`
  assert.equal(lockfileCoversManifest(sampleLock, Buffer.from(upstreamPkg)), true)
  const outdatedLock = sampleLock.replace('specifier: ^19.1.0', 'specifier: ^19.0.0')
  assert.equal(lockfileCoversManifest(outdatedLock, Buffer.from(upstreamPkg)), false)
})

test('Blocker 1 + Blocker 3 + Suggestion 4 + Suggestion 6: customized nanoid site auto-merges package.json, manual merge + --plan leads directly to --migrate without git commit, concise output + --json + honest --verify', t => {
  const rev114 = findReleaseCommitByTree('9897d8657774cafed6d57e4b7d8f5c08f65a2b80')
  if (!rev114) return t.skip('Release 1.1.4 tree unavailable')

  // Scenario A: nanoid customized package.json + clean non-sensitive site => auto-merges package.json and points directly to --migrate.
  const { target, run } = createReleaseFixture(t, { revision: rev114, modules: 'commerce' })
  const pkgPath = join(target, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  pkg.dependencies = { ...pkg.dependencies, nanoid: '^5.1.0' }
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')
  commitAll(target, 'Add nanoid')

  // Default CLI output (no --json) must be concise human-readable text, NOT a 200-line JSON dump, and must point to full reportFile.
  const conciseApply = run(['--apply-safe'])
  assert.equal(conciseApply.status, 0, conciseApply.stderr + conciseApply.stdout)
  assert.doesNotMatch(conciseApply.stdout.trimStart(), /^\{/, 'Default stdout must be concise text summary, not JSON')
  assert.ok(conciseApply.stdout.split('\n').length < 30, 'Default stdout must stay concise')
  assert.match(conciseApply.stdout, /Auto-merged \(non-sensitive\):.*package\.json/)
  assert.match(conciseApply.stdout, /Full JSON report:/)
  assert.match(conciseApply.stdout, /Next: .*--migrate/)
  const reportMatch = conciseApply.stdout.match(/Full JSON report:\s*([^\s(]+)/)
  assert.ok(reportMatch && existsSync(reportMatch[1].trim()), 'External JSON report file must exist')
  const savedReport = JSON.parse(readFileSync(reportMatch[1].trim(), 'utf8'))
  assert.ok(savedReport.autoMerged.includes('package.json'))

  // Verify nanoid survived auto-merge AND upstream scripts/fields were applied.
  const mergedPkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  assert.equal(mergedPkg.dependencies.nanoid, '^5.1.0')
  assert.ok(mergedPkg.scripts['test:commerce'])

  // Without running git commit, running --plan must advance directly to --migrate (NOT download command / --apply-safe).
  const planAfter = run(['--plan', '--json'])
  assert.equal(planAfter.status, 0, planAfter.stderr)
  const planJson = JSON.parse(planAfter.stdout)
  assert.match(planJson.next, /--migrate/, 'Blocker 1: --plan with no pending writes/merges must output --migrate directly')
  assert.doesNotMatch(planJson.next, /a7s-upg-|git.*clone|--apply-safe/)

  // Scenario B: Conflicting package.json + sensitive edit => changes.diff shows base->upstream (no "- nanoid"),
  // default Next tells owner to merge first, confirmCommand carries explicit consequence warning,
  // and skipping merge causes --verify to report verified: false with missingReleaseChanges!
  const { target: t2, run: run2 } = createReleaseFixture(t, { revision: rev114, modules: '' })
  const pkgPath2 = join(t2, 'package.json')
  const pkg2 = JSON.parse(readFileSync(pkgPath2, 'utf8'))
  pkg2.dependencies = { ...pkg2.dependencies, nanoid: '^5.1.0' }
  pkg2.scripts = { ...pkg2.scripts, build: 'custom-conflict-build' }
  writeFileSync(pkgPath2, JSON.stringify(pkg2, null, 2) + '\n')
  const authPath = join(t2, 'src/admin/auth.ts')
  writeFileSync(authPath, readFileSync(authPath, 'utf8') + '\n// owner auth edit\n')
  commitAll(t2, 'Custom conflicting edits')

  const apply2 = run2(['--apply-safe', '--json'])
  assert.equal(apply2.status, 1)
  const rep2 = JSON.parse(apply2.stdout)
  assert.ok(rep2.needsAgentMerge.includes('src/admin/auth.ts'), 'Sensitive auth file must remain manual')
  assert.ok(rep2.needsAgentMerge.includes('package.json'), 'Conflicting package.json must remain manual')
  assert.match(rep2.next, /Merge these files.*then rerun:.*--plan/)

  // Check Suggestion 6: changes.diff must NOT show deleting owner's nanoid dependency.
  const pkgMerge = rep2.merges.find(m => m.file === 'package.json')
  assert.ok(pkgMerge, 'Conflicting package.json must produce a merge preview')
  const diffText = readFileSync(join(pkgMerge.folder, 'changes.diff'), 'utf8')
  assert.doesNotMatch(diffText, /^-\s*"nanoid"/m, 'changes.diff must compare base->upstream and not show removing owner nanoid')

  // Test honest --verify when owner skips a merge via --confirm-merge (no commerce DB needed).
  const { target: t3, run: run3 } = createReleaseFixture(t, { modules: '' })
  const analyticsPath = join(t3, 'src/analytics.ts')
  const originalAnalytics = readFileSync(analyticsPath, 'utf8')
  writeFileSync(analyticsPath, originalAnalytics.replace(/^import /, '/* owner */ import '))
  commitAll(t3, 'Custom analytics')

  const preview3 = JSON.parse(run3(['--apply-safe', '--json']).stdout)
  assert.deepEqual(preview3.needsAgentMerge, ['src/analytics.ts'])
  assert.match(preview3.next, /Merge these files/)
  assert.ok(preview3.confirmCommand && preview3.confirmation?.warning)
  assert.match(preview3.confirmation.warning, /miss new release changes/)

  const confirmed3 = run3(['--confirm-merge', preview3.confirmation.digest, '--json'])
  assert.equal(confirmed3.status, 0, confirmed3.stderr)
  // After confirming skip, apply metadata then verify: --verify MUST NOT report verified: true!
  const applyMeta3 = run3(['--apply-safe', '--json'])
  assert.equal(applyMeta3.status, 0, applyMeta3.stderr)

  const verifyPartial = run3(['--verify', '--json'])
  assert.equal(verifyPartial.status, 1, 'verify with skipped release changes must exit non-zero')
  const verifyPartialJson = JSON.parse(verifyPartial.stdout)
  assert.equal(verifyPartialJson.verified, false)
  assert.equal(verifyPartialJson.status, 'partial_missing_changes')
  assert.deepEqual(verifyPartialJson.missingReleaseChanges, ['src/analytics.ts'])
  assert.match(verifyPartialJson.messageZh, /数据库和版本已更新，但以下文件缺少新版改动.*src\/analytics\.ts/)

  // Default concise output for partial verify also clearly lists missing files.
  const verifyPartialText = run3(['--verify'])
  assert.equal(verifyPartialText.status, 1)
  assert.match(verifyPartialText.stdout, /PARTIAL/)
  assert.match(verifyPartialText.stdout, /src\/analytics\.ts/)

  // Once owner merges the actual release file back, plain --verify without node_modules exits 3
  // (never skips typecheck to report exit 0), and --verify --install reports complete!
  writeFileSync(analyticsPath, originalAnalytics)
  const verifyPending = run3(['--verify', '--json'])
  assert.equal(verifyPending.status, 3, verifyPending.stderr)
  const verifyPendingJson = JSON.parse(verifyPending.stdout)
  assert.equal(verifyPendingJson.status, 'not_checked_yet')
  assert.deepEqual(verifyPendingJson.missingReleaseChanges, [])

  const verifyClean = run3(['--verify', '--install', '--json'])
  assert.equal(verifyClean.status, 0, verifyClean.stderr + verifyClean.stdout)
  const verifyCleanJson = JSON.parse(verifyClean.stdout)
  assert.equal(verifyCleanJson.verified, true)
  assert.equal(verifyCleanJson.status, 'complete')
  assert.deepEqual(verifyCleanJson.missingReleaseChanges, [])
})

test('Blocker 2: interrupted upgrades before, during, and after file writes resume cleanly and remove ONLY manifest-listed .upgrade-* temps', async t => {
  const rev114 = findReleaseCommitByTree('9897d8657774cafed6d57e4b7d8f5c08f65a2b80')
  if (!rev114) return t.skip('Release 1.1.4 tree unavailable')

  // 1. Mid-write SIGKILL-equivalent interruption leaving BOTH written files and a listed .upgrade-* temp file.
  const { base, target, run } = createReleaseFixture(t, { revision: rev114, modules: 'commerce' })
  // Create a committed non-manifest user file that mimics the suffix to prove we never delete unlisted files.
  writeFileSync(join(target, 'owner-keep.upgrade-manual'), 'must keep\n')
  commitAll(target, 'Add user file')

  const killMid = join(base, 'kill-mid.mjs')
  writeFileSync(
    killMid,
    `import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
const rename = fs.rename
let n = 0
fs.rename = async (...args) => {
  if (++n === 3) process.kill(process.pid, 'SIGKILL')
  return rename(...args)
}
syncBuiltinESMExports()
`,
  )
  const crashed = run(['--apply-safe', '--json'], { extraArgs: ['--import', killMid] })
  assert.equal(crashed.signal, 'SIGKILL')
  const dirtyAfterCrash = git(target, 'status', '--porcelain', '--untracked-files=all')
  assert.match(dirtyAfterCrash, /\.upgrade-/, 'SIGKILL mid-write must leave a real .upgrade-* temp file')

  // Unrelated dirty file blocks resume and prints exact --restore-files recovery command.
  writeFileSync(join(target, 'extra-edit.txt'), 'unsaved\n')
  const blocked = run(['--apply-safe'])
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /interrupted upgrade/i)
  assert.match(blocked.stderr, /--restore-files/)
  rmSync(join(target, 'extra-edit.txt'))

  // Editing an already-written manifest file after crash (neither before nor after hash) MUST still block
  // `--apply-safe` resume, while `--restore-files` preserves a verified copy of the owner's post-crash edit
  // before restoring (R5 Item 5: never silently lose edits and never get stuck on `Preserve edits made since backup`).
  const writtenLine = dirtyAfterCrash
    .split('\n')
    .find(line => !line.includes('.upgrade-') && (line.startsWith(' M ') || line.startsWith('?? ')))
  assert.ok(writtenLine, 'Expected at least one written manifest file after mid-write SIGKILL')
  const editedRel = writtenLine.slice(3).trim()
  const editedFull = join(target, editedRel)
  const writtenSnapshot = readFileSync(editedFull)
  const ownerPostCrashEdit = Buffer.concat([writtenSnapshot, Buffer.from('\n// owner post-crash edit\n')])
  writeFileSync(editedFull, ownerPostCrashEdit)
  const blockedByManifestEdit = run(['--apply-safe'])
  assert.equal(blockedByManifestEdit.status, 1)
  assert.match(blockedByManifestEdit.stderr, /interrupted upgrade/i)
  const restoreMatch = blockedByManifestEdit.stderr.match(/--restore-files\s+([^\s]+)/)
  assert.ok(restoreMatch, 'Must print exact --restore-files directory')
  // Restore succeeds cleanly AND saves a verified byte-for-byte copy of the owner's post-crash edit first!
  const restorePreserved = run(['--restore-files', restoreMatch[1].replace(/^'|'$/g, ''), '--json'])
  assert.equal(restorePreserved.status, 0, restorePreserved.stderr + restorePreserved.stdout)
  const restorePreservedJson = JSON.parse(restorePreserved.stdout)
  assert.equal(restorePreservedJson.preservedCopies?.length, 1)
  assert.equal(restorePreservedJson.preservedCopies[0].file, editedRel)
  assert.deepEqual(readFileSync(restorePreservedJson.preservedCopies[0].copyPath), ownerPostCrashEdit)
  // Now re-trigger mid-write crash to verify clean resume path as well.
  const crashed2 = run(['--apply-safe', '--json'], { extraArgs: ['--import', killMid] })
  assert.equal(crashed2.signal, 'SIGKILL')

  // Rerunning the exact same command safely cleans ONLY listed temps and finishes the upgrade.
  const resumed = run(['--apply-safe', '--json'])
  assert.equal(resumed.status, 0, resumed.stderr)
  const resumedJson = JSON.parse(resumed.stdout)
  assert.ok(resumedJson.resumedFrom)
  assert.ok(resumedJson.cleanedTemps.length >= 1)
  assert.equal(readFileSync(join(target, 'owner-keep.upgrade-manual'), 'utf8'), 'must keep\n')
  assert.doesNotMatch(git(target, 'status', '--porcelain', '--untracked-files=all'), /\.upgrade-[0-9a-f-]{36}/)

  // 2. Pre-write interruption (SIGKILL right after creating first temp file, 0 files replaced yet).
  const { base: bPre, target: tPre, run: runPre } = createReleaseFixture(t, { revision: rev114, modules: '' })
  const killPre = join(bPre, 'kill-pre.mjs')
  writeFileSync(
    killPre,
    `import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
const rename = fs.rename
fs.rename = async () => { process.kill(process.pid, 'SIGKILL') }
syncBuiltinESMExports()
`,
  )
  const preCrash = runPre(['--apply-safe', '--json'], { extraArgs: ['--import', killPre] })
  assert.equal(preCrash.signal, 'SIGKILL')
  const preResumed = runPre(['--apply-safe', '--json'])
  assert.equal(preResumed.status, 0, preResumed.stderr)
  assert.doesNotMatch(git(tPre, 'status', '--porcelain', '--untracked-files=all'), /\.upgrade-/)

  // 3. Post-write interruption (all target files already written, completed.json missing, 1 listed temp left behind).
  const { target: tPost, run: runPost, base: bPost } = createReleaseFixture(t, { modules: '' })
  const budgetFile = 'scripts/bundle-budget.mjs'
  const origBudget = readFileSync(join(tPost, budgetFile))
  rmSync(join(tPost, budgetFile))
  commitAll(tPost, 'Remove budget script')

  const fakeHome = bPost
  const prevHome = process.env.HOME
  process.env.HOME = fakeHome
  try {
    const bDir = await backupFiles(tPost, [{ file: budgetFile, before: null, after: origBudget }])
    const tempRel = budgetFile + '.upgrade-00000000-0000-4000-8000-000000000001'
    await appendBackupJournal(bDir, { type: 'temp', file: budgetFile, tempRel })
    writeFileSync(join(tPost, budgetFile), origBudget)
    writeFileSync(join(tPost, tempRel), origBudget)
  } finally {
    process.env.HOME = prevHome
  }

  const postResumed = runPost(['--apply-safe', '--json'])
  assert.equal(postResumed.status, 0, postResumed.stderr)
  const postJson = JSON.parse(postResumed.stdout)
  assert.equal(postJson.cleanedTemps.length, 1)
  assert.doesNotMatch(git(tPost, 'status', '--porcelain', '--untracked-files=all'), /\.upgrade-/)
})

test('Suggestions 5, 7, 8, 9: subdirectory hint, origin mismatch message, symlinked HOME recovery & DB backup restore steps, release notes command, and 75s dashboard timeout', async t => {
  const realTmp = realpathSync(tmpdir())
  const sandbox = mkdtempSync(join(realTmp, 'upgrade-sug-'))
  t.after(() => rmSync(sandbox, { recursive: true, force: true }))

  // Create symlinked HOME -> realHome to verify no false "Choose private backup storage." error.
  const realHome = join(sandbox, 'real-home')
  const symHome = join(sandbox, 'sym-home')
  mkdirSync(realHome)
  symlinkSync(realHome, symHome)

  const target = join(realHome, 'site')
  execFileSync(process.execPath, ['scripts/create.mjs', '--target', target, '--name', 'sym-site', '--modules', 'commerce'])

  // 7.1 Running from a project subdirectory gives an explicit message naming the root containing starter.json.
  const subDir = join(target, 'src')
  const subRun = spawnSync(process.execPath, ['scripts/upgrade.mjs', '--target', subDir, '--plan'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: symHome, USERPROFILE: symHome },
  })
  assert.equal(subRun.status, 1)
  assert.match(subRun.stderr, /starter\.json/)
  assert.ok(subRun.stderr.includes(target), 'Subdirectory error must point to the ancestor project root')

  // 7.2 Local preview origin mismatch must report origin/mode mismatch rather than "No matching preview".
  const cfDir = join(target, '.cloudflare')
  const d1Dir = join(cfDir, 'state/v3/d1/miniflare-D1DatabaseObject')
  mkdirSync(d1Dir, { recursive: true })
  const dbId = 'f3ac97ed-bf95-4011-b944-4a04a3ec1b20'
  writeFileSync(join(cfDir, 'commerce-preview-52871.json'), JSON.stringify({ database: dbId }))
  const dbFile = join(d1Dir, 'shard.sqlite')
  const db = new DatabaseSync(dbFile)
  db.exec('CREATE TABLE starter_environment(slot INTEGER PRIMARY KEY, origin TEXT, mode TEXT)')
  db.prepare("INSERT INTO starter_environment VALUES (1, 'http://127.0.0.1:59999', 'test')").run()
  db.close()
  const scratch = mkdtempSync(join(realTmp, 'preview-err-'))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  await assert.rejects(
    () => localPreview(target, undefined, scratch),
    /origin or mode does not match/i,
  )

  // 7.3 Symlinked HOME: --apply-safe + --restore-files + upgradeDatabase backup (Suggestion 5) all succeed!
  const removed = join(target, 'scripts/bundle-budget.mjs')
  rmSync(removed)
  const symApply = spawnSync(process.execPath, ['scripts/upgrade.mjs', '--target', target, '--apply-safe', '--json'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: symHome, USERPROFILE: symHome },
  })
  assert.equal(symApply.status, 0, symApply.stderr)
  const symApplyJson = JSON.parse(symApply.stdout)
  assert.ok(symApplyJson.backup)
  const symRestore = spawnSync(process.execPath, ['scripts/upgrade.mjs', '--target', target, '--restore-files', symApplyJson.backup, '--json'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: symHome, USERPROFILE: symHome },
  })
  assert.equal(symRestore.status, 0, symRestore.stderr)

  // Prepare real commerce 0001..0014 DB and run upgradeDatabase with symlinked backupRoot under symHome.
  const db2 = new DatabaseSync(dbFile)
  db2.exec('DROP TABLE starter_environment; CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT UNIQUE)')
  const migDir = join('modules/commerce/commerce/migrations')
  for (const name of readdirSync(migDir).filter(f => f.endsWith('.sql')).sort().slice(0, 14)) {
    db2.exec(readFileSync(join(migDir, name), 'utf8'))
    db2.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run(name)
  }
  db2.prepare("INSERT INTO starter_environment VALUES (1, 'http://127.0.0.1:52871', 'test')").run()
  db2.close()

  const cfStub = args => {
    const arg = name => args[args.indexOf(name) + 1]
    if (args[1] === 'raw' && args.includes('--local')) {
      const probe = join(arg('--persist-to'), 'v3/d1/miniflare-D1DatabaseObject')
      mkdirSync(probe, { recursive: true })
      writeFileSync(join(probe, 'shard.sqlite'), '')
      return [{ success: true, results: { rows: [[1]] } }]
    }
    const conn = new DatabaseSync(dbFile)
    try {
      const path = arg('--dir')
      for (const name of readdirSync(path).sort()) {
        if (conn.prepare('SELECT 1 FROM d1_migrations WHERE name=?').get(name)) continue
        conn.exec(readFileSync(join(path, name), 'utf8'))
        conn.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run(name)
      }
      return []
    } finally {
      conn.close()
    }
  }
  const symBackupRoot = join(symHome, '.a7s-builder', 'upgrade-backups')
  const dbRes = await upgradeDatabase({
    target,
    options: { 'local-port': '52871', yes: true },
    apply: true,
    media: false,
    worker: 'sym-site',
    cf: cfStub,
    backupRoot: symBackupRoot,
  })
  assert.ok(dbRes.recovery && existsSync(dbRes.databaseRecovery.databaseFile))
  assert.ok(dbRes.databaseRecovery.restoreSteps.length >= 2)
  assert.match(dbRes.databaseRecovery.restoreSteps.join('\n'), /database\.sqlite/)

  // 8. Release notes / changeset includes the exact first upgrade command (works both pre-release when
  //    `.changesets/safe-starter-upgrades.md` exists AND post-release after `pnpm release:prepare` moves
  //    the card into `CHANGELOG.md`).
  const rel = await checkReleaseState(process.cwd())
  assert.ok(rel.notesLength > 0)
  const assertUpgradeCommandInReleaseNotes = (changesetPath, changelogPath) => {
    if (existsSync(changesetPath)) {
      const card = readFileSync(changesetPath, 'utf8')
      assert.ok(card.includes(CROSS_PLATFORM_APPLY_COMMAND), 'Changeset must include exact CROSS_PLATFORM_APPLY_COMMAND')
      return 'changeset'
    }
    const changelog = readFileSync(changelogPath, 'utf8')
    assert.ok(changelog.includes(CROSS_PLATFORM_APPLY_COMMAND), 'CHANGELOG.md must include exact CROSS_PLATFORM_APPLY_COMMAND after changeset is consumed')
    return 'changelog'
  }
  assert.equal(
    assertUpgradeCommandInReleaseNotes('.changesets/safe-starter-upgrades.md', 'CHANGELOG.md'),
    existsSync('.changesets/safe-starter-upgrades.md') ? 'changeset' : 'changelog',
  )
  // Explicitly test both pre-release and post-release (consumed changeset -> CHANGELOG.md) shapes.
  const simRelDir = mkdtempSync(join(realTmp, 'rel-notes-sim-'))
  t.after(() => rmSync(simRelDir, { recursive: true, force: true }))
  const simCard = join(simRelDir, 'safe-starter-upgrades.md')
  const simLog = join(simRelDir, 'CHANGELOG.md')
  writeFileSync(simCard, `---\ntype: feat\nbump: minor\n---\n\nSafe upgrades.\n\n\`\`\`sh\n${CROSS_PLATFORM_APPLY_COMMAND}\n\`\`\`\n`)
  writeFileSync(simLog, '# Changelog\n')
  assert.equal(assertUpgradeCommandInReleaseNotes(simCard, simLog), 'changeset')
  rmSync(simCard)
  writeFileSync(simLog, `# Changelog\n\n## v1.6.0\n\n\`\`\`sh\n${CROSS_PLATFORM_APPLY_COMMAND}\n\`\`\`\n`)
  assert.equal(assertUpgradeCommandInReleaseNotes(simCard, simLog), 'changelog')

  // 9. Admin dashboard idle permission recheck timeout relaxed to 75s without changing core assertions.
  const spec = readFileSync('template/tests/admin-dashboard.spec.ts', 'utf8')
  const idx = spec.indexOf("test('an idle admin page rechecks silent permission loss within a minute'")
  assert.ok(idx !== -1)
  const block = spec.slice(idx, idx + 1500)
  assert.match(block, /test\.setTimeout\(90_000\)/)
  assert.match(block, /timeout:\s*75_000/)
  assert.match(block, /toBeLessThan\(75_000\)/)
  assert.match(block, /toBeGreaterThan\(50_000\)/)
  assert.match(block, /Administrator Access Required/)
})
