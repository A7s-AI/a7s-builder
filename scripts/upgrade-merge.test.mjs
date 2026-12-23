import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compareMerge } from './upgrade-merge.mjs'

const bytes = value => Buffer.from(value)
test('three-way checks require upstream changes at the original location, including deletions', () => {
  const base = 'a\nfirst\nb\nold\nc\nd\nend\n'
  const latest = 'a\nfirst\nadded\nb\nnew\nc\nend\n'
  const check = (current, from = base, to = latest) => compareMerge(bytes(from), bytes(current), bytes(to))
  assert.ok(check(latest + 'custom\n').complete)
  assert.ok(check(('owner\n' + latest).replaceAll('\n', '\r\n')).complete)
  for (const current of [base, latest.replace('new', 'old'), latest.replace('end', 'd\nend'),
    latest.replace('added\n', '').replace('end', 'added\nend'), latest.replace('new', 'another')]) {
    const result = check(current)
    assert.equal(result.complete, false, current)
    assert.ok(result.ranges.length)
  }
  const duplicate = 'one\nx\ny\ntwo\nx\ny\n'
  assert.equal(check('one\nx\ny\ntwo\nx\nadded\ny\n', duplicate,
    'one\nx\nadded\ny\ntwo\nx\ny\n').complete, false)
  assert.equal(check('one\nx\nadded\ny\ntwo\nx\ny\ncustom\n', duplicate,
    'one\nx\nadded\ny\ntwo\nx\ny\n').complete, true)
  assert.equal(compareMerge(undefined, bytes('another'), bytes('new')).complete, false)
})

function fixture(t) {
  const home = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'review-')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const target = join(home, "owner's app")
  execFileSync(process.execPath, ['scripts/create.mjs', '--target', target, '--name', 'sample', '--modules', 'commerce'])
  const path = file => join(target, file)
  const run = (dir, ...args) => {
    const result = spawnSync(process.execPath, ['scripts/upgrade.mjs', '--target', dir, '--json', ...args],
      { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' })
    return { ...result, report: result.stdout && JSON.parse(result.stdout) }
  }
  return { home, target, path, run }
}

test('ordinary and sensitive decisions bind one preview and persist independently outside the site', t => {
  const { home, target, path, run } = fixture(t)
  const ordinary = 'src/analytics.ts'
  const sensitive = 'src/server.ts'
  const update = (file, value) => {
    const original = readFileSync(path(file), 'utf8')
    const changed = original.replace(/^import /m, '/* ' + value + ' */ import ')
    assert.notEqual(changed, original)
    writeFileSync(path(file), changed)
  }
  update(ordinary, 'site analytics')
  update(sensitive, 'site api')
  const before = readFileSync(path(sensitive))
  const preview = run(target, '--apply-safe').report
  assert.deepEqual(preview.needsAgentMerge, [ordinary, sensitive])
  const approve = ['--confirm-merge', preview.confirmation.digest]
  assert.equal(run(target, ...approve).status, 1)
  assert.equal(run(target, ...approve, '--confirm-sensitive', '*').status, 1)
  approve.push('--confirm-sensitive', sensitive)
  const second = join(home, 'copy')
  cpSync(target, second, { recursive: true })
  assert.equal(run(second, ...approve).status, 1)
  const receipt = run(target, ...approve)
  assert.equal(receipt.status, 0, receipt.stderr)
  assert.deepEqual(readFileSync(path(sensitive)), before)
  assert.ok(!existsSync(path('.cloudflare')))
  assert.deepEqual(run(target, '--plan').report.needsAgentMerge, [])
  appendFileSync(path(ordinary), '// changed after review\n')
  assert.deepEqual(run(target, '--plan').report.needsAgentMerge, [ordinary])
  assert.equal(run(target, ...approve).status, 1)
  rmSync(receipt.report.records, { recursive: true })
  assert.deepEqual(run(target, '--plan').report.needsAgentMerge, [ordinary, sensitive])
  appendFileSync(path(sensitive), '<<<<<<< mine\n=======\n>>>>>>> theirs\n')
  const invalid = run(target, '--plan').report
  assert.ok(invalid.blockedMerges.length)
  assert.equal(invalid.confirmation, undefined)
})

test('account extensions must export a usable value and are never executed by the upgrader', t => {
  if (!existsSync('template/node_modules/typescript/lib/typescript.js')) return t.skip('Requires Builder template tools')
  const { target, path, run } = fixture(t)
  const file = 'src/commerce/account-custom.tsx'
  const type = "import type { AccountCustomization } from './account-custom.types.ts'\n"
  const value = type + 'export const accountCustomization: AccountCustomization = { hideUnavailableSkuCode: true }\n'
  const valid = "throw new Error('must not execute')\n" + value
  writeFileSync(path(file), valid)
  const result = run(target, '--apply-safe')
  assert.equal(result.status, 0, result.stderr)
  assert.ok(result.report.userOwned.includes(file))
  assert.deepEqual(result.report.needsAgentMerge, [])
  assert.equal(readFileSync(path(file), 'utf8'), valid)
  for (const content of ['', 'export const other = {}', value.replace('true', '"wrong"'),
    'export const accountCustomization = { hideUnavailableSkuCode: true }', 'export const accountCustomization: any = {}']) {
    writeFileSync(path(file), content)
    const invalid = run(target, '--apply-safe')
    assert.equal(invalid.status, 1)
    assert.ok(invalid.report.blockedMerges.some(entry => entry.file === file))
    assert.equal(invalid.report.confirmation, undefined)
    assert.equal(readFileSync(path(file), 'utf8'), content)
  }
})

test('review cannot replace a missing server interface, a protected preflight, or modified historical SQL', t => {
  const { target, path, run } = fixture(t)
  for (const file of ['src/server.ts', 'commerce/preflight.mjs', 'commerce/settlement-preflight.mjs',
    'commerce/migrations/0015_payment_settlement.sql']) {
    const original = readFileSync(path(file))
    writeFileSync(path(file), file === 'src/server.ts' ? 'export const other = {}' : Buffer.concat([original, Buffer.from('\n')]))
    const result = run(target, '--plan').report
    assert.ok(result.blockedMerges.some(entry => entry.file === file), file)
    assert.equal(result.confirmation, undefined)
    assert.equal(run(target, '--confirm-merge', 'forged', '--confirm-sensitive', file).status, 1)
    writeFileSync(path(file), original)
  }
})
