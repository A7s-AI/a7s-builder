import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkStarterUpdates } from '../template/src/admin/updates.ts'

test('the update page exposes distinct inspection and explicit application commands', async () => {
  const result = await checkStarterUpdates({ fetcher: async () => Response.json([]) })
  assert.match(result.planCommand, /--plan$/)
  assert.match(result.applyCommand, /--apply-safe$/)
  assert.match(result.applyCommand, /http.followRedirects=false/)
  assert.match(result.applyCommand, /GIT_CONFIG_NOSYSTEM/)
  assert.doesNotMatch(result.applyCommand, /shell:\s*true/)
})

function sample(t) {
  const base = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'starter site-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const target = join(base, "示例 'project' $(false)")
  execFileSync(process.execPath, ['scripts/create.mjs', '--target', target, '--name', 'sample', '--modules', 'commerce'])
  const file = join(target, 'scripts/bundle-budget.mjs')
  rmSync(file)
  const run = (...args) => spawnSync(process.execPath, ['scripts/upgrade.mjs', '--target', target, '--json', ...args], {
    encoding: 'utf8', env: { ...process.env, HOME: base, USERPROFILE: base },
  })
  return { target, base, run, file }
}

test('an external backup restores an unversioned project without removing subsequent owner edits', t => {
  const { target, run, file } = sample(t)
  const first = run('--apply-safe')
  assert.equal(first.status, 0, first.stderr)
  const { backup, restoreCommand, next } = JSON.parse(first.stdout)
  assert.ok(!backup.startsWith(target))
  assert.match(restoreCommand, /--restore-files/)
  assert.match(next, /--migrate/)
  assert.ok(readFileSync(file).length)
  const upgraded = readFileSync(file)
  appendFileSync(file, 'owner')
  const editedBytes = Buffer.concat([upgraded, Buffer.from('owner')])
  const restored = run('--restore-files', backup)
  assert.equal(restored.status, 0, restored.stderr + restored.stdout)
  const restoredJson = JSON.parse(restored.stdout)
  assert.equal(restoredJson.preservedCopies?.length, 1)
  assert.equal(restoredJson.preservedCopies[0].file, 'scripts/bundle-budget.mjs')
  assert.deepEqual(readFileSync(restoredJson.preservedCopies[0].copyPath), editedBytes)
  assert.throws(() => readFileSync(file), /ENOENT/)
  assert.equal(run('--restore-files', backup).status, 0)
})

test('dirty targets list paths, merge previews preserve originals and verification stays blocked', t => {
  const { target, run } = sample(t)
  const git = (...args) => execFileSync('git', ['-C', target, ...args])
  git('init', '-q')
  git('add', '-A')
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Fixture')
  const file = join(target, 'src/analytics.ts')
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^import /, '/* owner */ import '))
  mkdirSync(join(target, 'extra'))
  writeFileSync(join(target, 'extra/未追踪.txt'), 'keep')
  const before = readFileSync(file)
  const dirty = run('--apply-safe')
  assert.match(dirty.stderr, /src\/analytics.ts/)
  assert.match(dirty.stderr, /未追踪/)
  git('add', '-A')
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Custom')
  const report = JSON.parse(run('--apply-safe').stdout)
  assert.equal(report.merges.length, 1)
  assert.deepEqual(readFileSync(report.merges[0].result), before)
  assert.deepEqual(readFileSync(file), before)
  assert.equal(run('--verify', '--local').status, 1)
})
