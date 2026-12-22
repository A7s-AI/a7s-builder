import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { planStarterUpgrade } from './upgrade.mjs'

const upstream = 'https://github.com/A7s-AI/a7s-builder.git'
const exec = childProcess.execFileSync
const git = (cwd, ...args) => exec('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()

test('a shallow plan fetches just the verified release, preserves refs and leaves custom files alone', async t => {
  const root = mkdtempSync(join(tmpdir(), 'builder-history-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const full = join(root, 'full')
  const shallow = join(root, 'shallow')
  const target = join(root, 'custom')
  mkdirSync(join(full, 'template'), { recursive: true })
  git(full, 'init', '-q')
  function revision(version) {
    writeFileSync(join(full, 'package.json'), JSON.stringify({ version }))
    writeFileSync(join(full, 'template/starter.json'), JSON.stringify({ generator: 'a7s-builder', version }))
    for (const file of ['shared.ts', 'custom.ts']) writeFileSync(join(full, 'template', file), version)
    git(full, 'add', '.')
    git(full, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', '-c', 'commit.gpgsign=false', 'commit', '-qm', version)
    return git(full, 'rev-parse', 'HEAD')
  }
  const source = revision('1.1.4')
  cpSync(join(full, 'template'), target, { recursive: true })
  const marker = join(target, 'starter.json')
  writeFileSync(marker, JSON.stringify({ generator: 'a7s-builder', version: '1.1.4', source }))
  writeFileSync(join(target, 'custom.ts'), 'preserve')
  writeFileSync(join(full, 'CHANGELOG.md'), '## v1.1.4\n')
  const head = revision('1.4.1')
  git(root, 'clone', '-q', '--depth=1', '--no-tags', pathToFileURL(full).href, shallow)
  const plan = repoRoot => planStarterUpgrade({ target, repoRoot })
  const expected = await plan(full)
  assert.deepEqual(expected.needsAgentMerge, ['custom.ts'])
  const requests = []
  let offline = false
  // Intercept only the network boundary. Use the local fixture for actual object transfer.
  t.mock.method(childProcess, 'execFileSync', (bin, args, opts) => {
    if (bin === 'git' && (args.includes('fetch') || (args.includes('ls-remote') && !args.includes('--get-url')))) {
      requests.push(args)
      if (offline || !args.includes(upstream)) throw new Error('offline')
      if (args.includes('ls-remote')) return head + '\trefs/tags/v1.1.4\n' + source + '\trefs/tags/v1.1.4^{}\n'
      return exec(bin, args.map(arg => arg === upstream ? pathToFileURL(full).href : arg), opts)
    }
    return exec(bin, args, opts)
  })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  const untrusted = await plan(shallow)
  assert.deepEqual(untrusted.needsAgentMerge, ['custom.ts', 'shared.ts'])
  assert.match(untrusted.notes[0], /v1\.1\.4.*git clone/)
  assert.equal(requests.length, 0)
  git(shallow, 'remote', 'set-url', 'origin', upstream)
  offline = true
  assert.match((await plan(shallow)).notes[0], /v1\.1\.4.*git clone/)
  assert.equal(requests.length, 1)
  offline = false
  requests.length = 0
  const refs = git(shallow, 'show-ref')
  const fetchHead = join(shallow, '.git/FETCH_HEAD')
  writeFileSync(fetchHead, 'preserve')
  const actual = await plan(shallow)
  assert.deepEqual(actual, expected)
  assert.equal(requests.length, 2)
  assert.ok(requests[0].includes('refs/tags/v1.1.4'))
  assert.deepEqual(requests[1].slice(-2), [upstream, source])
  for (const flag of ['--no-tags', '--depth=1', '--no-recurse-submodules', '--no-write-fetch-head']) {
    assert.ok(requests[1].includes(flag), flag)
  }
  assert.equal(git(shallow, 'show-ref'), refs)
  assert.equal(readFileSync(fetchHead, 'utf8'), 'preserve')
  assert.equal(readFileSync(join(target, 'custom.ts'), 'utf8'), 'preserve')
  assert.equal(readFileSync(join(target, 'shared.ts'), 'utf8'), '1.1.4')
  await plan(shallow)
  assert.equal(requests.length, 2, 'no network when the object is already local')
  writeFileSync(marker, JSON.stringify({ generator: 'a7s-builder', version: '1.1.5', source: head }))
  assert.deepEqual((await plan(shallow)).needsAgentMerge, ['custom.ts', 'shared.ts'])
  assert.equal(requests.length, 2, 'no network for an unpublished version')
})
