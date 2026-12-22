import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('custom home checks allow valid custom homepages and redirects while failing broken ones', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'starter-custom-home-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  execFileSync(process.execPath, ['scripts/create.mjs', '--target', cwd, '--modules', 'image,marketing'])
  execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd })
  await writeFile(join(cwd, 'public/product.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"><rect width="160" height="80"/></svg>')
  await writeFile(join(cwd, 'src/routes/welcome.tsx'), `
    import { createFileRoute } from '@tanstack/react-router'
    export const Route = createFileRoute('/welcome')({
      component: () => <main>Custom welcome route</main>,
    })
  `)
  execFileSync(process.execPath, ['scripts/generate-routes.mjs'], { cwd })

  // Exercise the real generated spec. Only the 500 case replaces the local document response.
  await appendFile(join(cwd, 'tests/handoff.spec.ts'), `
    test.beforeEach(async ({ page, baseURL }) => {
      if (process.env.TEST_HOME_STATUS === '500') {
        await page.route(baseURL + '/', route => route.fulfill({ status: 500, body: 'Unavailable' }))
      }
    })
  `)

  const cases = [
    {
      name: 'error boundary',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({ component: () => { throw new Error('Broken component') } })
      `,
      failure: /error boundary/,
    },
    {
      name: 'blank page',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({ component: () => <div /> })
      `,
      failure: /no visible content/,
    },
    {
      name: 'invisible page',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({ component: () => <div style={{ opacity: 0 }}><span>Hidden</span></div> })
      `,
      failure: /no visible content/,
    },
    {
      name: 'HTTP 500',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({ component: () => <main>OK</main> })
      `,
      status: '500',
      failure: /HTTP 500/,
    },
    {
      name: 'cross-origin redirect',
      source: `
        import { createFileRoute, redirect } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({
          beforeLoad: () => { throw redirect({ href: 'https://example.invalid/' }) },
          component: () => <main>Redirecting</main>,
        })
      `,
      failure: /could not open|redirected outside/,
    },
    {
      name: 'static content',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({ component: () => <main>My store</main> })
      `,
    },
    {
      name: 'product image',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({ component: () => <img alt="Product" src="/product.svg" /> })
      `,
    },
    {
      name: 'entry link',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({ component: () => <a href="/studio">Enter</a> })
      `,
    },
    {
      name: 'failed owner API',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        import { useEffect } from 'react'
        export const Route = createFileRoute('/')({
          component: () => {
            useEffect(() => { void fetch('/api/owner-missing').then(r => { if (!r.ok) throw new Error('Unavailable') }) }, [])
            return <main>My store</main>
          },
        })
      `,
    },
    {
      name: 'same-origin redirect to /landing',
      source: `
        import { createFileRoute, redirect } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({
          beforeLoad: () => { throw redirect({ to: '/landing' }) },
          component: () => null,
        })
      `,
    },
    {
      name: 'same-origin redirect to custom route /welcome',
      source: `
        import { createFileRoute, redirect } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({
          beforeLoad: () => { throw redirect({ to: '/welcome' }) },
          component: () => null,
        })
      `,
    },
    {
      name: 'same-origin redirect to /studio',
      source: `
        import { createFileRoute, redirect } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({
          beforeLoad: () => { throw redirect({ to: '/studio' }) },
          component: () => null,
        })
      `,
    },
    {
      name: 'delayed 7s content after loading state',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        import { useEffect, useState } from 'react'
        export const Route = createFileRoute('/')({
          component: () => {
            const [ready, setReady] = useState(false)
            useEffect(() => {
              const id = window.setTimeout(() => setReady(true), 7000)
              return () => window.clearTimeout(id)
            }, [])
            return ready ? <main>Loaded after seven seconds</main> : <div />
          },
        })
      `,
    },
    {
      name: 'single external CDN image without text',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({
          component: () => <img src="https://cdn.example.invalid/hero.jpg" alt="" />,
        })
      `,
    },
    {
      name: 'full-page CSS background image without text',
      source: `
        import { createFileRoute } from '@tanstack/react-router'
        export const Route = createFileRoute('/')({
          component: () => (
            <div
              style={{
                width: '100vw',
                height: '100vh',
                backgroundImage: 'url(https://cdn.example.invalid/bg.jpg)',
                backgroundSize: 'cover',
              }}
            />
          ),
        })
      `,
    },
  ]

  for (const item of cases) {
    await t.test(item.name, async () => {
      await writeFile(join(cwd, 'src/routes/index.tsx'), item.source)
      const result = spawnSync('pnpm', ['run', 'test:e2e', 'tests/handoff.spec.ts', '--grep', 'negotiates each home'], {
        cwd, encoding: 'utf8', env: { ...process.env, STUDIO_TEST_CHROME: 'false', TEST_HOME_STATUS: item.status ?? '' },
      })
      const output = result.stdout + result.stderr
      if (item.failure) {
        assert.equal(result.status, 1, output)
        assert.match(output, /Error: .*src\/routes\/index\.tsx/)
        assert.match(output, item.failure)
      } else {
        assert.equal(result.status, 0, output)
        assert.match(output, /1 passed/)
      }
    })
  }

  // Verify admin-dashboard session revalidation stays isolated from an external-image custom homepage.
  await t.test('admin-dashboard session revalidation passes with an external-image custom homepage', async () => {
    await writeFile(join(cwd, 'src/routes/index.tsx'), `
      import { createFileRoute } from '@tanstack/react-router'
      export const Route = createFileRoute('/')({
        component: () => (
          <main>
            <h1>Custom External Hero</h1>
            <img src="https://cdn.example.com/hero.png" alt="Hero" />
          </main>
        ),
      })
    `)
    const result = spawnSync(
      'pnpm',
      ['run', 'test:e2e', 'tests/admin-dashboard.spec.ts', '--grep', 'session revalidation respects permission loss and re-entry inside the cache lifetime'],
      { cwd, encoding: 'utf8', env: { ...process.env, STUDIO_TEST_CHROME: 'false' } },
    )
    const output = result.stdout + result.stderr
    assert.equal(result.status, 0, output)
    assert.match(output, /1 passed/)
  })

  // Also verify marketing SSR contracts accept `/` redirecting to `/landing`.
  await t.test('marketing ssr-contracts allows / redirecting to /landing', async () => {
    await writeFile(join(cwd, 'src/routes/index.tsx'), `
      import { createFileRoute, redirect } from '@tanstack/react-router'
      export const Route = createFileRoute('/')({
        beforeLoad: () => { throw redirect({ to: '/landing' }) },
        component: () => null,
      })
    `)
    const build = spawnSync('pnpm', ['run', 'build'], { cwd, encoding: 'utf8' })
    assert.equal(build.status, 0, build.stdout + build.stderr)
    const ssr = spawnSync('node', ['--test', 'tests/marketing/ssr-contracts.mjs'], {
      cwd, encoding: 'utf8', env: { ...process.env, STARTER_REQUIRE_MARKETING_SSR: 'true' },
    })
    assert.equal(ssr.status, 0, ssr.stdout + ssr.stderr)
  })
})
