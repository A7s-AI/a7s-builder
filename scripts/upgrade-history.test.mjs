import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { cpSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TRUSTED_RELEASE_TREES, trustedRelease } from './upgrade-files.mjs'
import { planStarterUpgrade } from './upgrade.mjs'

const upstream = 'https://github.com/A7s-AI/a7s-builder.git'
const exec = childProcess.execFileSync
const git = (cwd, ...args) => exec('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()

test('a shallow plan fetches just the verified release, preserves refs and leaves custom files alone', async t => {
  const root = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'builder-history-')))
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
  const updates = readFileSync(new URL('../template/src/admin/updates.ts', import.meta.url), 'utf8')
  const adminOrigin = updates.split('export const CROSS_PLATFORM_PLAN_COMMAND =')[1].match(/https:\/\/[\w./-]+/)[0]
  assert.equal(adminOrigin, 'https://github.com/A7s-AI/a7s-builder')
  for (const origin of [
    adminOrigin + '-fork', upstream + '/extra', adminOrigin + '?ref=main', adminOrigin + ' ',
    adminOrigin + '//', adminOrigin.replace('https:', 'http:'), adminOrigin.replace('github.com', 'github.com.example.org'),
  ]) {
    git(shallow, 'remote', 'set-url', 'origin', origin)
    assert.deepEqual(await plan(shallow), untrusted)
    assert.equal(requests.length, 0, origin)
  }
  git(shallow, 'remote', 'set-url', 'origin', 'https://example.org/fork')
  git(shallow, 'config', `url.${adminOrigin}.insteadOf`, 'https://example.org/fork')
  assert.deepEqual(await plan(shallow), untrusted)
  assert.equal(requests.length, 0, 'a rewritten fork is not an official clone')
  git(shallow, 'config', '--unset', `url.${adminOrigin}.insteadOf`)
  git(shallow, 'remote', 'set-url', 'origin', adminOrigin)
  git(shallow, 'config', 'url.https://example.org/.insteadOf', upstream)
  assert.deepEqual(await plan(shallow), untrusted)
  assert.equal(requests.length, 0, 'the fixed fetch destination must not be rewritten')
  git(shallow, 'config', '--unset', 'url.https://example.org/.insteadOf')
  for (const origin of [adminOrigin, upstream, upstream + '/', adminOrigin + '/']) {
    const variant = mkdtempSync(join(root, 'variant-'))
    cpSync(shallow, variant, { recursive: true })
    offline = true
    git(variant, 'remote', 'set-url', 'origin', origin)
    const fallback = await plan(variant)
    assert.match(fallback.notes[0], /v1\.1\.4.*git clone/)
    assert.deepEqual(fallback.needsAgentMerge, untrusted.needsAgentMerge)
    assert.equal(requests.length, 1, origin)
    assert.ok(requests.pop().includes(upstream))

    offline = false
    const refs = git(variant, 'show-ref')
    const config = readFileSync(join(variant, '.git/config'))
    const fetchHead = join(variant, '.git/FETCH_HEAD')
    writeFileSync(fetchHead, 'preserve')
    const actual = await plan(variant)
    assert.deepEqual(actual, expected)
    assert.equal(requests.length, 2)
    assert.ok(requests[0].includes('refs/tags/v1.1.4'))
    assert.deepEqual(requests[1].slice(-2), [upstream, source])
    for (const flag of ['--no-tags', '--depth=1', '--no-recurse-submodules', '--no-write-fetch-head']) {
      assert.ok(requests[1].includes(flag), flag)
    }
    assert.equal(git(variant, 'show-ref'), refs)
    assert.deepEqual(readFileSync(join(variant, '.git/config')), config)
    assert.equal(readFileSync(fetchHead, 'utf8'), 'preserve')
    assert.equal(readFileSync(join(target, 'custom.ts'), 'utf8'), 'preserve')
    assert.equal(readFileSync(join(target, 'shared.ts'), 'utf8'), '1.1.4')
    await plan(variant)
    assert.equal(requests.length, 2, 'no network when the object is already local')
    requests.length = 0
  }
  writeFileSync(marker, JSON.stringify({ generator: 'a7s-builder', version: '1.1.5', source: head }))
  assert.deepEqual((await plan(shallow)).needsAgentMerge, ['custom.ts', 'shared.ts'])
  assert.equal(requests.length, 0, 'no network for an unpublished version')
})

test('a built route tree is treated as a generated artifact and never blocks manual merges', async t => {
  const target = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'generated-tree-')))
  t.after(() => rmSync(target, { recursive: true, force: true }))
  exec(process.execPath, ['scripts/create.mjs', '--target', target, '--modules', 'image'])
  const file = 'src/routeTree.gen.ts'
  const path = join(target, file)
  const built = readFileSync(path, 'utf8') + `
import type { getRouter } from './router.tsx'
import type { createStart } from '@tanstack/react-start'
declare module '@tanstack/react-start' {
  interface Register {
    ssr: true
    router: Awaited<ReturnType<typeof getRouter>>
  }
}
`
  for (const contents of [built, built.replace('ssr: true', 'ssr: True'), built + '// keep my edit\n']) {
    writeFileSync(path, contents)
    const plan = await planStarterUpgrade({ target })
    assert.equal(readFileSync(path, 'utf8'), contents)
    assert.ok(!plan.autoUpgrade.includes(file) && !plan.newFiles.includes(file))
    assert.equal(plan.needsAgentMerge.includes(file), false, 'src/routeTree.gen.ts is generated and must never enter needsAgentMerge')
    assert.equal(plan.notes.some(note => note.includes(file) && note.includes('pnpm typecheck')), true)
  }
})

test('v1.7.0 and v1.7.1 shared release trees are verified across commit graphs without trusting mismatched versions', t => {
  const repoRoot = fileURLToPath(new URL('../', import.meta.url))
  const isShallow = git(repoRoot, 'rev-parse', '--is-shallow-repository') === 'true'
  const head = git(repoRoot, 'rev-parse', 'HEAD')
  const history = git(repoRoot, 'log', '--format=%H %T', '-n', '200').split(/\r?\n/)

  for (const [ver, expectedTree, wrongVer] of [
    ['1.7.0', '548b2a2a10b72257ab2250e7b498621b54c93986', '1.6.0'],
    ['1.7.1', 'efc91ec78bfe4b90e8fb7aa343cfa8655b52118b', '1.7.0'],
  ]) {
    assert.equal(TRUSTED_RELEASE_TREES.get(ver), expectedTree)
    const entry = history.find(line => line.endsWith(' ' + expectedTree))
    if (entry) {
      const commit = entry.split(' ')[0]
      assert.equal(git(repoRoot, 'rev-parse', `${commit}^{tree}`), expectedTree)
      assert.equal(trustedRelease(repoRoot, { version: ver, source: commit }, commit), true)
      assert.equal(trustedRelease(repoRoot, { version: ver, source: 'archive' }, commit), true)
      assert.equal(trustedRelease(repoRoot, { version: wrongVer, source: commit }, commit), false)
      if (commit !== head) {
        assert.equal(trustedRelease(repoRoot, { version: ver, source: head }, commit), false)
      }
    } else if (!isShallow) {
      assert.fail(`Expected a commit matching the v${ver} release tree in repository history`)
    }
  }

  // Verify mirror commits sharing the v1.7.1 release tree are accepted even when HEAD differs.
  const mirrorCommit = '1111111111111111111111111111111111111111'
  const otherHead = '2222222222222222222222222222222222222222'
  const v171Tree = 'efc91ec78bfe4b90e8fb7aa343cfa8655b52118b'
  t.mock.method(childProcess, 'execFileSync', (bin, args, opts) => {
    if (bin === 'git' && args.includes('rev-parse')) {
      const target = args.at(-1)
      if (target === 'HEAD') return `${otherHead}\n`
      if (target === `${mirrorCommit}^{tree}`) return `${v171Tree}\n`
    }
    return exec(bin, args, opts)
  })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })

  assert.equal(trustedRelease(repoRoot, { version: '1.7.1', source: mirrorCommit }, mirrorCommit), true)
  assert.equal(trustedRelease(repoRoot, { version: '1.7.1', source: 'archive' }, mirrorCommit), true)
  assert.equal(trustedRelease(repoRoot, { version: '1.7.0', source: mirrorCommit }, mirrorCommit), false)
})
