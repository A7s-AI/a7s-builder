import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('the fixture discovers new routes and HMR ignores only the generated tree', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'starter-route-watch-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  execFileSync(process.execPath, ['scripts/create.mjs', '--target', cwd, '--modules', 'image'])
  execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd })
  const tree = join(cwd, 'src/routeTree.gen.ts')
  assert.doesNotMatch(await readFile(tree, 'utf8'), /route-probe/)
  await writeFile(join(cwd, 'src/routes/route-probe.tsx'), `
    import { createFileRoute } from '@tanstack/react-router'
    export const Route = createFileRoute('/route-probe')({
      component: () => <main>New route</main>,
    })
  `)
  // Trigger the same nine-line change after Vite has loaded the tree. A CSS
  // update acts as a positive control for the watcher without using a sleep.
  await writeFile(join(cwd, 'tests/watch.spec.ts'), `
    import { execFileSync } from 'node:child_process'
    import { appendFileSync } from 'node:fs'
    import { expect } from '@playwright/test'
    import { test } from './fixtures'
    test('new route without typecheck', async ({ page }) => {
      await page.goto('/route-probe')
      await expect(page.getByRole('main')).toHaveText('New route')
      const start = await page.evaluate(() => performance.timeOrigin)
      execFileSync(process.execPath, ['scripts/generate-routes.mjs'])
      appendFileSync('src/style.css', '\\nmain { --a7s-route-watch: updated; }\\n')
      await expect(page.getByRole('main')).toHaveCSS('--a7s-route-watch', 'updated')
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(start)
    })
  `)
  const result = spawnSync('pnpm', ['run', 'test:e2e', 'tests/watch.spec.ts'], {
    cwd, encoding: 'utf8', env: { ...process.env, STUDIO_TEST_CHROME: 'false', DEBUG: 'vite:hmr' },
  })
  const output = result.stdout + result.stderr
  assert.doesNotMatch(output, /page reload src[/\\]routeTree\.gen\.ts/)
  assert.equal(result.status, 0, output)
  assert.match(output, /1 passed/)
  assert.match(await readFile(tree, 'utf8'), /route-probe/)
})
