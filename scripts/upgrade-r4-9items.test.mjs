import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { EXIT_NOT_CHECKED_YET } from './upgrade.mjs'
import { formatRestoreVersionGuidance, restoreFiles } from './upgrade-recovery.mjs'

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

function createSiteFixture(t, { revision, modules = '' }) {
  const realTmp = realpathSync(tmpdir())
  const base = realpathSync(mkdtempSync(join(realTmp, 'upgrade-r4-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const target = join(base, 'site')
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
    'r4-site',
    '--modules',
    modules,
  ])
  const starterJsonPath = join(target, 'starter.json')
  const meta = JSON.parse(readFileSync(starterJsonPath, 'utf8'))
  meta.source = revision
  writeFileSync(starterJsonPath, JSON.stringify(meta, null, 2) + '\n')
  writeFileSync(join(target, 'src/starter-meta.ts'), 'export const starter = ' + JSON.stringify(meta, null, 2) + '\n')
  git(target, 'init', '-q')
  commitAll(target, 'Initial site')

  const run = (args, opts = {}) =>
    spawnSync(process.execPath, ['scripts/upgrade.mjs', '--target', target, ...args], {
      encoding: 'utf8',
      env: { ...process.env, HOME: base, USERPROFILE: base, ...(opts.env ?? {}) },
      timeout: opts.timeout ?? 240_000,
    })

  return { base, target, run }
}

const REV_150_TREE = '567abdb17dd4c3cd6659d2239080db5a0779c5b1'
const REV_151_TREE = '1b4eff4b14cbb9380c9c5b0e0ea8cdc845e6cbde'
const REV_130_TREE = 'f0fee8625162c0c0ba6505da46208368fa3aef2c'

test('R4 Blocker 3 + Item 9: restoreFiles preserves post-upgrade edits on manually merged files (aborting with zero overwrite if copy fails) and cleans leftover SIGKILL .upgrade-<uuid> temps without touching user files', async t => {
  const rev150 = findReleaseCommitByTree(REV_150_TREE)
  if (!rev150) return t.skip('Release 1.5.0 tree unavailable')

  const { base, target, run } = createSiteFixture(t, { revision: rev150, modules: '' })
  const revPath = join(target, 'src/routes/admin/reviews.tsx')
  const origRev = readFileSync(revPath, 'utf8')
  const upstreamRev = readFileSync('template/src/routes/admin/reviews.tsx', 'utf8')

  // Owner customizes overlapping function in reviews.tsx, then runs upgrade & partially merges.
  const ownerCustomized = origRev.replace('function reasonLabel(', '/* owner overlap */ function reasonLabel(')
  writeFileSync(revPath, ownerCustomized)
  commitAll(target, 'Owner customizes reviews.tsx')

  assert.equal(run(['--apply-safe', '--json']).status, 1)
  // Partially merge: adopt upstream `formatReviewReason` import & main body, but deliberately leave
  // one upstream hunk differing (keep owner's custom reasonLabel body instead of calling formatReviewReason)
  // so `analyzeMergeProgress` detects real merge progress PLUS >= 1 remaining differing upstream hunk!
  const partiallyMerged = upstreamRev.replace(
    'return formatReviewReason(reason, status, zh)',
    'return reason ?? status ?? (zh ? "自定义原因" : "Custom reason") /* owner kept local wording */',
  )
  assert.notEqual(partiallyMerged, upstreamRev, 'Test must construct a genuinely partial merge')
  writeFileSync(revPath, partiallyMerged)

  // Confirm merged (R4 Item 6: partial merge discloses remaining hunks in confirm-merged and verify).
  const planJson = JSON.parse(run(['--plan', '--json']).stdout)
  const confirmText = run(['--confirm-merged', planJson.confirmation.digest])
  assert.equal(confirmText.status, 0, confirmText.stderr)
  assert.match(confirmText.stdout, /Remaining upstream changes still differing|以下新版改动行仍未合入/)

  const apply2 = run(['--apply-safe', '--json'])
  assert.equal(apply2.status, 0, apply2.stderr)
  const backupDir = JSON.parse(apply2.stdout).backup
  assert.ok(backupDir)

  // Owner adds ONE more post-upgrade edit to the manually merged file!
  const postUpgradeEdit = partiallyMerged + '\n// POST_UPGRADE_OWNER_LINE_MUST_BE_PRESERVED\n'
  writeFileSync(revPath, postUpgradeEdit)

  // Simulate an interrupted prior `--restore-files` leaving a tool UUID temp file AND an unrelated owner file.
  const leftoverToolTemp = join(target, `src/routes/admin/reviews.tsx.upgrade-${randomUUID()}`)
  const unrelatedOwnerFile = join(target, 'src/routes/admin/owner-notes.txt')
  writeFileSync(leftoverToolTemp, 'interrupted restore temp')
  writeFileSync(unrelatedOwnerFile, 'keep owner notes')

  // 1. If saving the preserved copy fails (IO error), restoreFiles MUST abort and leave original file UNTOUCHED!
  const prevHome = process.env.HOME
  process.env.HOME = base
  try {
    await assert.rejects(
      () =>
        restoreFiles(target, backupDir, {
          preserveFn: async () => {
            throw new Error('simulated ENOSPC disk full')
          },
        }),
      /Restore aborted.*could not save a preserved copy.*ENOSPC/s,
    )
    assert.equal(
      readFileSync(revPath, 'utf8'),
      postUpgradeEdit,
      'Original manually-merged file MUST remain byte-identical when saving preserved copy fails',
    )
    assert.equal(existsSync(leftoverToolTemp), true, 'Nothing should be touched on aborted copy failure')

    // 2. Normal restore succeeds: saves verified copy of post-upgrade edit, cleans UUID temp, keeps user file, reverts site!
    const restored = await restoreFiles(target, backupDir)
    assert.equal(restored.preservedCopies?.length, 1)
    assert.equal(restored.preservedCopies[0].file, 'src/routes/admin/reviews.tsx')
    const copyPath = restored.preservedCopies[0].copyPath
    assert.equal(existsSync(copyPath), true, 'Preserved copy must exist on disk')
    assert.equal(readFileSync(copyPath, 'utf8'), postUpgradeEdit, 'Preserved copy must match post-upgrade edit byte-for-byte')
    assert.equal(readFileSync(revPath, 'utf8'), ownerCustomized, 'Site file must be reverted to pre-upgrade state')
    assert.equal(existsSync(leftoverToolTemp), false, 'Item 9: leftover SIGKILL restore .upgrade-<uuid> temp MUST be cleaned')
    assert.equal(readFileSync(unrelatedOwnerFile, 'utf8'), 'keep owner notes', 'Item 9: unrelated owner file MUST NEVER be deleted')
  } finally {
    process.env.HOME = prevHome
  }
})

test('R4 Items 5, 6, 7 & 8: exit code 3 for not_checked_yet, partial merge disclosure in --verify, DB migration restore warning, named missing/invalid --confirm-sensitive errors without <path>', t => {
  // Item 5: exit code constant & doc/skill gates
  assert.equal(EXIT_NOT_CHECKED_YET, 3)
  const guide = readFileSync('UPGRADING.md', 'utf8')
  const skill = readFileSync('template/.agents/skills/upgrade-a7s/SKILL.md', 'utf8')
  assert.match(guide, /exit code `3`/i)
  assert.match(guide, /Only deploy after `--verify` reports complete/i)
  assert.match(skill, /Only deploy after `--verify` reports complete/i)

  // Item 7 + v1.3.0 boundary: DB guidance clearly separates not-yet-migrated, >= v1.3.0 files-only, and < v1.3.0 DB-restore-required
  const notMigrated = formatRestoreVersionGuidance('1.2.1', { databaseMigrated: false })
  assert.equal(notMigrated.databaseMigrated, false)
  assert.equal(notMigrated.databaseRestoreRequired, false)
  assert.doesNotMatch(notMigrated.zh, /丢掉升级后新产生的订单和积分/)
  const migratedOld = formatRestoreVersionGuidance('1.2.1', { databaseMigrated: true })
  assert.equal(migratedOld.databaseMigrated, true)
  assert.equal(migratedOld.databaseRestoreRequired, true)
  assert.match(migratedOld.zh, /恢复数据库会丢掉升级后新产生的订单和积分/)
  assert.match(migratedOld.en, /lose any new orders and credits created after the upgrade/i)
  const migrated13 = formatRestoreVersionGuidance('1.3.0', { databaseMigrated: true })
  assert.equal(migrated13.databaseMigrated, true)
  assert.equal(migrated13.databaseRestoreRequired, false)
  assert.match(migrated13.zh, /正常的付款、退款和争议没有差异/)
  const migrated15 = formatRestoreVersionGuidance('1.5.1', { databaseMigrated: true })
  assert.equal(migrated15.databaseMigrated, true)
  assert.equal(migrated15.databaseRestoreRequired, false)
  assert.match(migrated15.zh, /丢掉升级后新产生的订单和积分/)

  // Item 8: missing & invalid --confirm-sensitive paths explicitly named, zero `<path>` in CLI output
  const rev130 = findReleaseCommitByTree(REV_130_TREE)
  if (!rev130) return t.skip('Release 1.3.0 tree unavailable')
  const { target, run } = createSiteFixture(t, { revision: rev130, modules: 'commerce' })
  const stripePath = join(target, 'src/commerce/providers/stripe.ts')
  const adminRoutePath = join(target, 'src/routes/admin/route.tsx')
  writeFileSync(stripePath, '/* owner */ ' + readFileSync(stripePath, 'utf8'))
  writeFileSync(adminRoutePath, '/* owner */ ' + readFileSync(adminRoutePath, 'utf8'))
  commitAll(target, 'Edit 2 sensitive files')

  const applyOut = run(['--apply-safe'])
  assert.equal(applyOut.status, 1)
  assert.doesNotMatch(applyOut.stdout, /<path>/, 'CLI output must NEVER print shell-breaking <path>')
  assert.match(applyOut.stdout, /--confirm-sensitive FILE_PATH/)

  const planJson = JSON.parse(run(['--plan', '--json']).stdout)
  // Pass only 1 of 2 sensitive files plus 1 invalid bogus path -> error MUST name BOTH the missing file AND the invalid path!
  const badConfirm = run([
    '--confirm-merged',
    planJson.confirmation.digest,
    '--confirm-sensitive',
    'src/commerce/providers/stripe.ts',
    '--confirm-sensitive',
    'src/nonexistent/bogus.ts',
  ])
  assert.equal(badConfirm.status, 1)
  assert.match(badConfirm.stderr, /src\/routes\/admin\/route\.tsx/, 'Must explicitly name missing sensitive file')
  assert.match(badConfirm.stderr, /src\/nonexistent\/bogus\.ts/, 'Must explicitly name invalid sensitive path')
  assert.doesNotMatch(badConfirm.stderr, /<path>/)
})

test('R4 Blocker 1 & Item 6: Commerce site never loops on not_checked_yet after --verify --install (no lockfile byte-hash comparison) and --verify transparently reports owner-confirmed partial merge count', t => {
  const rev151 = findReleaseCommitByTree(REV_151_TREE)
  if (!rev151) return t.skip('Release 1.5.1 tree unavailable')

  const { target, run } = createSiteFixture(t, { revision: rev151, modules: '' })
  // Customize reviews.tsx with partial merge so we also verify Item 6 in real `--verify --install` output.
  const revPath = join(target, 'src/routes/admin/reviews.tsx')
  const origRev = readFileSync(revPath, 'utf8')
  const upstreamRev = readFileSync('template/src/routes/admin/reviews.tsx', 'utf8')
  writeFileSync(revPath, origRev.replace('function reasonLabel(', '/* owner overlap */ function reasonLabel('))
  commitAll(target, 'Owner overlap on reviews.tsx')

  assert.equal(run(['--apply-safe', '--json']).status, 1)
  const partiallyMerged2 = upstreamRev.replace(
    'return formatReviewReason(reason, status, zh)',
    'return reason ?? status ?? (zh ? "自定义原因" : "Custom reason") /* owner kept local wording */',
  )
  assert.notEqual(partiallyMerged2, upstreamRev, 'Test must construct a genuinely partial merge')
  writeFileSync(revPath, partiallyMerged2)
  const plan = JSON.parse(run(['--plan', '--json']).stdout)
  assert.equal(run(['--confirm-merged', plan.confirmation.digest]).status, 0)
  assert.equal(run(['--apply-safe', '--json']).status, 0)

  // Plain --verify exits 3 (not_checked_yet)
  const preVerify = run(['--verify', '--json'])
  assert.equal(preVerify.status, 3)
  assert.equal(JSON.parse(preVerify.stdout).status, 'not_checked_yet')

  // `--verify --install` installs deps and passes with exit 0; even if node_modules/.pnpm/lock.yaml differs
  // in YAML formatting/comments, subsequent `--verify` MUST NOT loop back to `not_checked_yet`!
  const verifyInstall = run(['--verify', '--install'])
  assert.equal(verifyInstall.status, 0, verifyInstall.stderr + verifyInstall.stdout)
  assert.match(verifyInstall.stdout, /Verified with owner-confirmed partial merge/)
  assert.match(verifyInstall.stdout, /由站长确认，仍有 \d+ 处与新版不同/)

  const installedLock = join(target, 'node_modules/.pnpm/lock.yaml')
  if (existsSync(installedLock)) {
    appendFileSync(installedLock, '\n# simulated key-order/format difference\n')
  }
  const verifyAgain = run(['--verify', '--json'])
  assert.equal(verifyAgain.status, 0, 'Blocker 1: must NEVER loop back to not_checked_yet due to lockfile byte differences')
  const vj = JSON.parse(verifyAgain.stdout)
  assert.equal(vj.verified, true)
  assert.ok((vj.totalRemainingDiffs ?? 0) >= 1)
  assert.match(vj.partialConfirmedNoticeZh, /由站长确认，仍有 \d+ 处与新版不同/)
})

test('R4 Precheck 1, 2 & 4: plain --verify keeps src/routeTree.gen.ts byte-identical (and untouched on exit 3), stale old node_modules after package.json/pnpm-lock.yaml change never false-passes even on same-second mtime or touch, and command-count copy matches', t => {
  // Precheck 4: verify accurate command-count wording in UPGRADING.md and changeset (when not yet consumed by prepare.mjs)
  const guide = readFileSync('UPGRADING.md', 'utf8')
  assert.match(guide, /3 commands.*usually within a few minutes/i)
  assert.match(guide, /about 5 commands.*usually within a few minutes/i)
  assert.match(guide, /4 commands.*usually within a few minutes/i)
  if (existsSync('.changesets/safe-starter-upgrades.md')) {
    const card = readFileSync('.changesets/safe-starter-upgrades.md', 'utf8')
    assert.match(card, /3 commands.*usually within a few minutes/i)
    assert.match(card, /about 5 commands.*usually within a few minutes/i)
    assert.match(card, /4 commands.*usually within a few minutes/i)
  }

  const sha = bytes => createHash('sha256').update(bytes).digest('hex')

  // Precheck 1 (installed deps, no dep delta): v1.5.1 site with pre-installed node_modules ->
  // `--apply-safe` regenerates src/routeTree.gen.ts once, then plain `--verify` leaves it byte-identical!
  const rev151 = findReleaseCommitByTree(REV_151_TREE)
  if (!rev151) return t.skip('Release 1.5.1 tree unavailable')
  {
    const { target, run } = createSiteFixture(t, { revision: rev151, modules: '' })
    execFileSync('pnpm', ['install', '--frozen-lockfile', '--silent'], { cwd: target })
    const applyRes = run(['--apply-safe', '--json'])
    assert.equal(applyRes.status, 0, applyRes.stderr + applyRes.stdout)
    const rtPath = join(target, 'src/routeTree.gen.ts')
    const rtBeforeVerify = sha(readFileSync(rtPath))

    const v1 = run(['--verify', '--json'])
    assert.equal(v1.status, 0, v1.stderr + v1.stdout)
    assert.equal(JSON.parse(v1.stdout).verified, true)
    assert.equal(
      sha(readFileSync(rtPath)),
      rtBeforeVerify,
      'Plain --verify MUST NOT rewrite src/routeTree.gen.ts when dependencies are already installed',
    )
  }

  // Precheck 1 + 2 (old node_modules present, upgrade updates dependencies in package.json & pnpm-lock.yaml):
  // v1.1.4 site with pre-installed old node_modules -> upgrade updates deps & lockfile -> plain --verify MUST exit 3
  // (never false-pass exit 0, even on same-second mtime or plain `touch`), and MUST NOT touch src/routeTree.gen.ts!
  const rev114 = findReleaseCommitByTree('9897d8657774cafed6d57e4b7d8f5c08f65a2b80')
  if (!rev114) return t.skip('Release 1.1.4 tree unavailable')
  {
    const { target, run } = createSiteFixture(t, { revision: rev114, modules: '' })
    execFileSync('pnpm', ['install', '--frozen-lockfile', '--silent'], { cwd: target })
    const rtPath = join(target, 'src/routeTree.gen.ts')
    const rtBeforeApply = sha(readFileSync(rtPath))

    const applyRes = run(['--apply-safe', '--json'])
    assert.equal(applyRes.status, 0, applyRes.stderr + applyRes.stdout)
    const applyJson = JSON.parse(applyRes.stdout)
    assert.ok(
      applyJson.written.includes('package.json') && applyJson.written.includes('pnpm-lock.yaml'),
      'v1.1.4 -> current must update both package.json and pnpm-lock.yaml',
    )
    // When dependencies changed, applySafe must NOT rewrite src/routeTree.gen.ts with stale old deps.
    assert.equal(sha(readFileSync(rtPath)), rtBeforeApply)

    // Extreme case A: force same-second mtime on node_modules/.modules.yaml equal to pnpm-lock.yaml
    const lockMtime = statSync(join(target, 'pnpm-lock.yaml')).mtime
    const modulesYamlPath = join(target, 'node_modules/.modules.yaml')
    utimesSync(modulesYamlPath, lockMtime, lockMtime)

    const vSameSec = run(['--verify', '--json'])
    assert.equal(vSameSec.status, 3, 'Old node_modules with same-second mtime MUST exit 3 (not_checked_yet)')
    const vSameSecJson = JSON.parse(vSameSec.stdout)
    assert.equal(vSameSecJson.status, 'not_checked_yet')
    assert.equal(vSameSecJson.dependencyState, 'stale_lockfile')
    assert.match(vSameSecJson.next, /--verify.*--install/)
    assert.equal(sha(readFileSync(rtPath)), rtBeforeApply, 'Exit 3 --verify must NEVER touch src/routeTree.gen.ts')

    // Extreme case B: plain `touch` bumping mtime +5s without actually reinstalling dependencies
    const future = new Date(Date.now() + 5000)
    utimesSync(modulesYamlPath, future, future)
    const vTouched = run(['--verify', '--json'])
    assert.equal(vTouched.status, 3, 'Plain touch on stale .modules.yaml without real pnpm install MUST still exit 3')
    assert.equal(sha(readFileSync(rtPath)), rtBeforeApply, 'Exit 3 --verify must NEVER touch src/routeTree.gen.ts')

    // Real manual `pnpm install --frozen-lockfile` AFTER lockfile update: content + mtime genuinely refresh -> plain --verify passes!
    execFileSync('pnpm', ['install', '--frozen-lockfile', '--silent'], { cwd: target })
    const vAfterManualInstall = run(['--verify', '--json'])
    assert.equal(vAfterManualInstall.status, 0, vAfterManualInstall.stderr + vAfterManualInstall.stdout)
    assert.equal(JSON.parse(vAfterManualInstall.stdout).verified, true)

    // Subsequent plain --verify after routeTree has synced MUST leave src/routeTree.gen.ts byte-identical!
    const rtAfterFirstVerify = sha(readFileSync(rtPath))
    const vRepeat = run(['--verify', '--json'])
    assert.equal(vRepeat.status, 0, vRepeat.stderr + vRepeat.stdout)
    assert.equal(sha(readFileSync(rtPath)), rtAfterFirstVerify, 'Repeat plain --verify must leave src/routeTree.gen.ts byte-identical')
  }
})
