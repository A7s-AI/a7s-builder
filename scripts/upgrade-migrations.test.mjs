import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { planStarterUpgrade } from './upgrade.mjs'

const settlement = 'commerce/migrations/0015_payment_settlement.sql'
const commerce = [
  'commerce/migrations/0013_read_path_indexes.sql',
  'commerce/migrations/0014_account_scoped_balance_view.sql',
  settlement,
]
const media = 'media/migrations/0002_job_indexes.sql'

for (const modules of ['', 'commerce', 'media', 'credit-packs,media']) {
  test(`upgrade plan limits database steps to installed modules (${modules || 'core'})`, async t => {
    const target = mkdtempSync(join(tmpdir(), 'upgrade-migrations-'))
    t.after(() => rmSync(target, { recursive: true, force: true }))
    execFileSync(process.execPath, ['scripts/create.mjs', '--target', target, ...(modules ? ['--modules', modules] : [])])
    const hasMedia = modules.includes('media')
    const hasCommerce = modules.includes('commerce') || modules.includes('credit-packs')
    const files = hasCommerce ? [...commerce, media] : [media]
    const home = join(target, 'src/routes/index.tsx')
    const customized = readFileSync(home, 'utf8') + '\n// Custom landing page\n'
    writeFileSync(home, customized)
    for (const file of files) rmSync(join(target, file))
    const plan = await planStarterUpgrade({ target })
    assert.deepEqual(plan.conflicts, [])
    assert.deepEqual(plan.migrationsToApply, files.filter(file => file !== media || hasMedia))
    for (const file of plan.migrationsToApply) {
      assert.ok(plan.newFiles.includes(file))
      assert.ok(plan.autoUpgrade.includes(file))
    }
    if (!hasMedia) assert.ok(!plan.notes.some(note => note.includes(media)))
    if (!hasCommerce) assert.ok(!plan.notes.some(note => note.includes('src/commerce/')))
    assert.equal(readFileSync(home, 'utf8'), customized)
    assert.ok(plan.userOwned.includes('src/routes/index.tsx'))

    // A local file at the same path must be merged by the owner, never overwritten.
    if (hasMedia) {
      writeFileSync(join(target, media), '-- Custom application index\n')
      const next = await planStarterUpgrade({ target })
      assert.ok(next.needsAgentMerge.includes(media))
      assert.ok(!next.autoUpgrade.includes(media))
      assert.ok(!next.migrationsToApply.includes(media))
      assert.equal(readFileSync(join(target, media), 'utf8'), '-- Custom application index\n')
    }
  })
}

test('an existing Commerce history through 0014 plans only settlement and never replaces same-name SQL', async t => {
  const target = mkdtempSync(join(tmpdir(), 'upgrade-settlement-'))
  t.after(() => rmSync(target, { recursive: true, force: true }))
  execFileSync(process.execPath, ['scripts/create.mjs', '--target', target, '--modules', 'commerce,media'])
  const path = join(target, settlement)
  assert.deepEqual(readFileSync(path), readFileSync(join('modules/commerce', settlement)))
  rmSync(path)
  const plan = await planStarterUpgrade({ target })
  assert.deepEqual(plan.migrationsToApply, [settlement])
  assert.deepEqual(plan.newFiles, [settlement])
  assert.ok(plan.notes.some(note => note.includes(settlement) && note.includes('d1_migrations')))
  const custom = Buffer.from('-- Existing site migration\n')
  writeFileSync(path, custom)
  const next = await planStarterUpgrade({ target })
  assert.deepEqual(next.migrationsToApply, [])
  assert.ok(next.needsAgentMerge.includes(settlement))
  assert.ok(!next.autoUpgrade.includes(settlement))
  assert.deepEqual(readFileSync(path), custom)
})
