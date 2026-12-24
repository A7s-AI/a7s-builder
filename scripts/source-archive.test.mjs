import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { downloadLargeSamples, missingLargeSamples, sourceRevision } from './lib/release-source.mjs'
import { buildSourceArchive, LARGE_SAMPLES } from './release/source-archive.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 })

function unpack(t) {
  const dir = mkdtempSync(join(tmpdir(), 'a7s-archive-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const built = buildSourceArchive({ root })
  writeFileSync(join(dir, 'a.tgz'), built.archive)
  execFileSync('tar', ['-xzf', 'a.tgz'], { cwd: dir })
  return { ...built, dir, source: join(dir, 'a7s-builder') }
}

test('the source archive is small, repeatable and equal to the commit', t => {
  const { archive, commit, dir, source } = unpack(t)
  assert.ok(buildSourceArchive({ root }).archive.equals(archive))
  assert.ok(archive.length < 4_500_000, `the archive grew to ${archive.length} bytes`)
  assert.equal(commit, git('rev-parse', 'HEAD').trim())
  const files = execFileSync('tar', ['-tzf', 'a.tgz'], { cwd: dir, encoding: 'utf8' }).trim().split(/\r?\n/).map(path => path.replace('a7s-builder/', ''))
  assert.ok(!files.some(path => /^(?:website|docs)\/|\.mp4$|\.zip$/.test(path)))
  const packed = files.filter(path => path !== 'a7s-release.json')
  // Git recomputes every blob id from the unpacked bytes.
  const ids = execFileSync('git', ['hash-object', '--no-filters', '--stdin-paths'], { cwd: source, input: packed.join('\n') + '\n', encoding: 'utf8' }).trim().split('\n')
  const tree = new Map(git('ls-tree', '-r', 'HEAD').trim().split('\n').map(line => [line.split('\t')[1], line.split(/\s/)[2]]))
  packed.forEach((path, index) => assert.equal(ids[index], tree.get(path), path))
  for (const needed of ['START.md', 'scripts/create.mjs', 'scripts/upgrade.mjs', 'template/pnpm-lock.yaml', 'modules/commerce/src/commerce/entry.ts', 'template/public/sample/poster.jpg']) assert.ok(packed.includes(needed), needed)
})

test('the archive records its commit without Git, even inside another repository', t => {
  const { commit, dir, source } = unpack(t)
  assert.equal(sourceRevision(source), commit)
  execFileSync('git', ['init', '-q'], { cwd: dir })
  assert.equal(sourceRevision(source), commit)
  const run = (from, ...args) => spawnSync(process.execPath, [join(from, 'scripts/create.mjs'), '--target', join(dir, 'app'), '--name', 'app', ...args], { encoding: 'utf8' })
  // The unpacked commit and the working tree may differ while you develop, so compare the plan, not the files.
  const plan = JSON.parse(run(source, '--preset', 'launch-assistant', '--plan').stdout)
  assert.equal(plan.source, commit)
  assert.ok(plan.wouldWrite > 300)
  assert.ok(!existsSync(join(source, 'template/public/sample/launch-kit.zip')), 'a plan must not download samples')
  assert.equal(run(source, '--modules', 'marketing').status, 0)
  assert.equal(JSON.parse(readFileSync(join(dir, 'app/starter.json'), 'utf8')).source, commit)
})

test('a download unpacked over an older folder is refused instead of mixing two versions', t => {
  const { dir, source } = unpack(t)
  const plan = () => spawnSync(process.execPath, [join(source, 'scripts/create.mjs'), '--target', join(dir, 'app'), '--plan'], { encoding: 'utf8' })
  const unpackAgain = () => execFileSync('tar', ['-xzf', 'a.tgz'], { cwd: dir })
  unpackAgain()
  assert.equal(plan().status, 0, 'the same version twice is harmless')
  mkdirSync(join(source, 'template/node_modules/x'), { recursive: true })
  writeFileSync(join(source, 'template/node_modules/x/index.js'), '')
  assert.equal(plan().status, 0, 'installed tools are not source files')

  // Left behind by an older archive.
  const stale = join(source, 'template/src/removed-in-this-version.ts')
  writeFileSync(stale, 'export {}\n')
  unpackAgain()
  const mixed = plan()
  assert.equal(mixed.status, 1)
  assert.match(mixed.stderr, /改名/)
  assert.match(mixed.stderr, /a7s-builder-old/)
  assert.ok(existsSync(stale), 'nothing is deleted')
  rmSync(stale)
  assert.equal(plan().status, 0)

  // Over an older Git clone, whose commit no longer describes the files.
  execFileSync('git', ['init', '-q'], { cwd: source })
  assert.equal(plan().status, 1)
  assert.match(plan().stderr, /two versions/)
})

test('large samples are downloaded on demand and checked', t => {
  const { source, samples } = unpack(t)
  assert.deepEqual(missingLargeSamples(source, ['poster.jpg', ...LARGE_SAMPLES]), LARGE_SAMPLES)
  assert.deepEqual(missingLargeSamples(root, LARGE_SAMPLES), [])
  const [film] = samples
  const file = join(source, 'template/public/sample', film.name)
  assert.throws(() => downloadLargeSamples(source, [film.name], { fetchFile: (_, path) => writeFileSync(path, 'broken') }), /checksum mismatch/)
  assert.ok(!existsSync(file) && !existsSync(file + '.download'))
  downloadLargeSamples(source, [film.name], { fetchFile: (url, path) => {
    assert.equal(url, `https://builder.a7s.ai/download/samples/${createHash('sha256').update(film.bytes).digest('hex').slice(0, 16)}/${film.name}`)
    writeFileSync(path, film.bytes)
  } })
  assert.ok(readFileSync(file).equals(film.bytes))
})
