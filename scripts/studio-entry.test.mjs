import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { hasExampleStudio, studioPath, usesStudioApp } from '../template/tests/studio-entry.ts'

test('usesStudioApp distinguishes real StudioApp mounts from plain text and comments', () => {
  assert.equal(usesStudioApp(`import { StudioApp } from '../studio/StudioApp'\nexport const Route = createFileRoute('/')({ component: StudioApp })`), true)
  assert.equal(usesStudioApp(`import { StudioApp } from '../studio/StudioApp'\nexport const Route = createFileRoute('/')({ component: () => <StudioApp /> })`), true)
  assert.equal(usesStudioApp(`export const Home = () => <main>StudioApp</main>\n`), false)
  assert.equal(usesStudioApp(`// import { StudioApp } from '../studio/StudioApp'\n// component: StudioApp\nexport const Home = () => <main>Custom</main>`), false)
})

test('Studio tests detect replacement or removal of / and /studio cleanly alongside retained fixtures', async t => {
  assert.equal(studioPath, '/')
  assert.equal(hasExampleStudio, true)
  const cwd = await mkdtemp(join(tmpdir(), 'studio-entry-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const create = (...args) => execFileSync(process.execPath, ['scripts/create.mjs', '--target', cwd, ...args])
  create('--modules', 'image')
  const home = join(cwd, 'src/routes/index.tsx')
  const studioRoute = join(cwd, 'src/routes/studio.tsx')
  const helper = join(cwd, 'tests/studio-entry.ts')
  const load = async key => import(pathToFileURL(helper).href + '?' + key)
  const stock = await readFile(home, 'utf8')
  await writeFile(home, stock.replace(/\r?\n/g, '\r\n'))
  assert.equal((await load('windows')).studioPath, '/')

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

  // Custom home + stock /studio -> StudioApp still available at /studio
  const customHomeState = await load('custom-home')
  assert.equal(customHomeState.studioPath, '/studio')
  assert.equal(customHomeState.hasExampleStudio, true)
  assert.equal(customHomeState.hasCustomStudioRoute, false)

  // Custom home + custom /studio -> example studio removed, custom studio route flagged for health checks
  await writeFile(studioRoute, "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/studio')({ component: () => <main>Custom tool</main> })\n")
  const bothCustomState = await load('both-custom')
  assert.equal(bothCustomState.studioPath, null)
  assert.equal(bothCustomState.hasExampleStudio, false)
  assert.equal(bothCustomState.hasStudioRouteFile, true)
  assert.equal(bothCustomState.hasCustomStudioRoute, true)

  // Custom home + deleted /studio -> example studio removed cleanly
  await rm(studioRoute)
  const removedState = await load('no-studio')
  assert.equal(removedState.studioPath, null)
  assert.equal(removedState.hasExampleStudio, false)
  assert.equal(removedState.hasStudioRouteFile, false)
  assert.equal(removedState.hasCustomStudioRoute, false)
})
