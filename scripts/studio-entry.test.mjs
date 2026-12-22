import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { studioPath } from '../template/tests/studio-entry.ts'

test('Studio tests keep the shipped homepage and support a replacement alongside retained fixtures', async t => {
  assert.equal(studioPath, '/')
  const cwd = await mkdtemp(join(tmpdir(), 'studio-entry-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const create = (...args) => execFileSync(process.execPath, ['scripts/create.mjs', '--target', cwd, ...args])
  create('--modules', 'image')
  const home = join(cwd, 'src/routes/index.tsx')
  const helper = join(cwd, 'tests/studio-entry.ts')
  const path = async key => (await import(pathToFileURL(helper).href + '?' + key)).studioPath
  const stock = await readFile(home, 'utf8')
  await writeFile(home, stock.replace(/\r?\n/g, '\r\n'))
  assert.equal(await path('windows'), '/')

  // Simulate an older project missing the new helper and spec. An add-on
  // preserves both the site-owned route and the old fixture exports.
  const custom = 'export const Home = () => <main>StudioApp</main>\n'
  await writeFile(home, custom)
  const old = join(cwd, 'tests/fixture-ready.ts')
  const fixture = 'export function fixtureOrigin() { return "http://127.0.0.1" }\n'
  await writeFile(old, fixture)
  await rm(helper)
  const spec = join(cwd, 'tests/media-owner-ui.spec.ts')
  await rm(spec)
  create('--add', 'media')
  assert.equal(await readFile(home, 'utf8'), custom)
  assert.equal(await readFile(old, 'utf8'), fixture)
  assert.match(await readFile(spec, 'utf8'), /from '\.\/studio-entry'/)
  assert.equal(await path('custom'), '/studio')
  await rm(join(cwd, 'src/routes/studio.tsx'))
  assert.equal(await path('no-studio'), '/')
})
