import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkBrowserCoverage } from './release/check-generated.mjs'

test('release:check stops on a generated project test failure and removes the temporary project', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'builder release-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const pnpm = join(dir, 'pnpm.cjs')
  // Run the real generator and inject a failing pnpm process without installing packages in the unit suite.
  await writeFile(pnpm, `
    const fs = require('node:fs')
    const path = require('node:path')
    const args = process.argv.slice(2)
    fs.appendFileSync(path.join(__dirname, 'calls'), JSON.stringify([process.cwd(), ...args]) + '\\n')
    if (!fs.existsSync('src/commerce/entry.ts') || fs.existsSync('src/features/installed/marketing.ts')) process.exit(2)
    if (args[0] === 'test') process.exit(7)
  `)
  const result = spawnSync(process.execPath, ['scripts/release/check-changesets.mjs'], {
    encoding: 'utf8',
    env: { ...process.env, npm_execpath: pnpm },
  })
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /commerce.*pnpm test.*7/i)
  assert.doesNotMatch(result.stdout, /Release check passed/)
  const calls = (await readFile(join(dir, 'calls'), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  const target = calls[0][0]
  assert.deepEqual(calls, [[target, 'install', '--frozen-lockfile'], [target, 'test']])
  await assert.rejects(readFile(join(target, 'starter.json')), { code: 'ENOENT' })
})

test('release checks require the relevant browser specs to run in the default suite', () => {
  const suite = (file, status = 'passed') => ({ file, specs: [{ tests: [{ results: [{ status }] }] }] })
  const account = suite('account-ui.spec.ts')
  const checkout = suite('checkout-return.spec.ts')
  const google = suite('google-one-tap.spec.ts')
  const navigation = suite('marketing/navigation.spec.ts')
  checkBrowserCoverage('commerce', [account, checkout, google])
  checkBrowserCoverage('marketing', [{ suites: [navigation] }])
  assert.throws(() => checkBrowserCoverage('commerce', [account, google]), /checkout-return/)
  assert.throws(() => checkBrowserCoverage('marketing', [suite(navigation.file, 'skipped')]), /navigation/)
  const retried = suite(navigation.file, 'failed')
  retried.specs[0].tests[0].results.push({ status: 'passed' })
  assert.throws(() => checkBrowserCoverage('marketing', [retried]), /navigation/)
  assert.throws(() => checkBrowserCoverage('commerce', [
    account, checkout, google, suite('e2e-commerce/specs/checkout-pack.spec.ts'),
  ]), /e2e-commerce/)
})

test('release:check propagates a first-screen failure after both generated projects pass', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'builder release-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const pnpm = join(dir, 'pnpm.cjs')
  await writeFile(pnpm, `
    const fs = require('node:fs')
    const args = process.argv.slice(2).join(' ')
    if (args === 'install --frozen-lockfile') process.exit(0)
    if (args === 'test') {
      const suites = ['account-ui.spec.ts', 'checkout-return.spec.ts', 'google-one-tap.spec.ts', 'marketing/navigation.spec.ts']
        .map(file => ({ file, specs: [{ tests: [{ results: [{ status: 'passed' }] }] }] }))
      fs.writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE, JSON.stringify({ suites }))
    } else if (args === 'run test:first-screen' && fs.existsSync('check-first-screen.mjs')) {
      console.error('Simulated homepage mismatch')
      process.exit(7)
    } else process.exit(2)
  `)
  const result = spawnSync(process.execPath, ['scripts/release/check-changesets.mjs'], {
    encoding: 'utf8', env: { ...process.env, npm_execpath: pnpm },
  })
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /Simulated homepage mismatch/)
  assert.doesNotMatch(result.stdout, /Release check passed/)
})
