import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { previewPort, startPreview } from '../modules/marketing/tests/marketing/preview.mjs'

const run = promisify(execFile)
const createScript = fileURLToPath(new URL('create.mjs', import.meta.url))
const startMdPath = fileURLToPath(new URL('../START.md', import.meta.url))
const heading = '### Sell Access Inside Your Own Page'
// Optional: fix the first port (the following ones are used too) instead of taking free ones.
const fixedPort = Number(process.env.RECIPE_PORT) || 0
const pickPort = async offset => fixedPort ? fixedPort + offset : previewPort()

async function recipeSection() {
  const text = await readFile(startMdPath, 'utf8')
  const start = text.indexOf(heading)
  assert.ok(start >= 0, `START.md missing section: ${heading}`)
  const end = text.slice(start + heading.length).search(/\n(?:#{1,3} |---\n)/)
  return end < 0 ? text.slice(start) : text.slice(start, start + heading.length + end)
}

function block(section, lang, needle) {
  for (const [, code] of section.matchAll(new RegExp('^```' + lang + '\\n([\\s\\S]*?)\\n```$', 'gm'))) if (code.includes(needle)) return code
  assert.fail(`No ${lang} block containing ${needle}`)
}

function inline(section, start) {
  const found = [...section.matchAll(/`([^`\n]+)`/g)].map(match => match[1]).find(code => code.startsWith(start))
  assert.ok(found, `No inline code starting with ${start}`)
  return found
}

function replaceOnce(source, from, to) {
  assert.equal(source.split(from).length, 2, `Expected exactly one: ${from}`)
  return source.replace(from, () => to)
}

async function startDev(cwd, port, { host = '127.0.0.1', args = [], env = {}, ready = '/api/shop/state', statuses = [200] } = {}) {
  let log = ''
  const child = spawn('pnpm', ['dev', '--port', String(port), '--strictPort', ...args], {
    cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env },
  })
  child.stdout.on('data', chunk => { log += chunk })
  child.stderr.on('data', chunk => { log += chunk })
  const closed = new Promise(resolve => child.once('close', resolve))
  const signal = name => { try { process.kill(-child.pid, name) } catch { /* Already stopped. */ } }
  const close = async () => {
    signal('SIGTERM')
    const force = setTimeout(() => signal('SIGKILL'), 6000)
    await closed
    clearTimeout(force)
  }
  const url = `http://${host}:${port}`
  for (const deadline = Date.now() + 120_000; Date.now() < deadline;) {
    if (child.exitCode !== null) break
    const response = await fetch(url + ready, { signal: AbortSignal.timeout(10_000) }).catch(() => null)
    await response?.body?.cancel()
    if (response && statuses.includes(response.status)) return { url, port, close }
    await delay(250)
  }
  await close()
  assert.fail(`pnpm dev did not start:\n${log.slice(-3000)}`)
}

test('START.md copy-paste recipe: paid files, one-time unlock, and pay-per-use', { timeout: 600_000 }, async t => {
  const section = await recipeSection()
  assert.ok(section.trimEnd().split('\n').length <= 150, 'The recipe must stay within 150 lines')

  const parent = await mkdtemp(join(tmpdir(), 'a7s-recipe-paid-'))
  let server
  t.after(async () => {
    await server?.close()
    await rm(parent, { recursive: true, force: true })
  })
  const cwd = join(parent, 'site')
  await writeFile(join(parent, 'product.json'), JSON.stringify({
    name: 'Ink Lessons', tagline: 'Short handwriting lessons', audience: 'Beginners', primaryAction: 'Watch lesson one',
    examples: [1, 2, 3].map(n => ({ tag: `Step ${n}`, title: `Lesson ${n}`, prompt: `Practice stroke ${n}` })),
  }))
  await run(process.execPath, [createScript, '--target', cwd, '--modules', 'commerce', '--product-config', join(parent, 'product.json')])

  // Apply only what the section says, byte for byte.
  await writeFile(join(cwd, 'commerce-catalog.json'), block(section, 'json', '"products"') + '\n')
  await mkdir(join(cwd, 'app-migrations'), { recursive: true })
  await writeFile(join(cwd, 'app-migrations/0001_shop_runs.sql'), inline(section, 'CREATE TABLE') + '\n')
  await mkdir(join(cwd, 'src/modules/shop'), { recursive: true })
  await writeFile(join(cwd, 'src/modules/shop/module.ts'), block(section, 'ts', 'async function spendOne') + '\n')
  const paidContentCode = block(section, 'tsx', 'export function PaidContent')
  assert.match(
    paidContentCode,
    /<Button\s+className="h-auto min-h-11 whitespace-normal"[^\n]*buy\('course-full'\)/,
    'course-full purchase button must allow multi-line wrapping on narrow viewports',
  )
  assert.match(
    paidContentCode,
    /<Button\s+className="h-auto min-h-11 whitespace-normal"[^\n]*buy\('uses-10'\)/,
    'uses-10 purchase button must allow multi-line wrapping on narrow viewports',
  )
  await writeFile(join(cwd, 'src/modules/shop/PaidContent.tsx'), paidContentCode + '\n')
  const configPath = join(cwd, 'cloudflare.config.ts')
  let config = await readFile(configPath, 'utf8')
  const lastImport = config.match(/^import .*$/gm).at(-1)
  config = replaceOnce(config, lastImport, `${lastImport}\n${inline(section, 'import catalog from')}`)
  const anchor = '      SESSION_SECRET: bindings.secret(),'
  config = replaceOnce(config, anchor, `${anchor}\n${block(section, 'ts', 'PAID_FILES: bindings.r2').replace(/^/gm, '      ')}`)
  await writeFile(configPath, config)
  const homePath = join(cwd, 'src/routes/index.tsx')
  let home = await readFile(homePath, 'utf8')
  home = replaceOnce(home, "import { BuildingPlaceholder } from '../studio/BuildingPlaceholder'", inline(section, 'import { PaidContent }'))
  home = replaceOnce(home, 'component: BuildingPlaceholder', inline(section, 'component: PaidContent'))
  await writeFile(homePath, home)

  await run('pnpm', ['install', '--frozen-lockfile'], { cwd, maxBuffer: 1 << 24 })

  await t.test('typecheck, lint, first-draft:check', async () => {
    await run('pnpm', ['run', 'typecheck'], { cwd, maxBuffer: 1 << 24 }).catch(error => assert.fail(error.stdout + error.stderr))
    await run('pnpm', ['run', 'lint'], { cwd, maxBuffer: 1 << 24 }).catch(error => assert.fail(error.stdout + error.stderr))
    await run('pnpm', ['run', 'first-draft:check'], { cwd, maxBuffer: 1 << 24 }).catch(error => assert.fail(error.stdout + error.stderr))
  })

  // Upload with the documented command, once per listed file.
  const lesson = randomBytes(300_000)
  await mkdir(join(parent, 'paid-files'))
  const upload = block(section, 'sh', 'cf r2 objects put')
  assert.match(upload, /--local/)
  for (const name of ['lesson-01', 'lesson-02']) {
    await writeFile(join(parent, `paid-files/${name}.mp4`), lesson)
    await run('sh', ['-ec', upload.replaceAll('lesson-02', name)], { cwd, maxBuffer: 1 << 24 })
  }

  const port = await pickPort(0)
  server = await startDev(cwd, port, { args: ['--password'] })
  const { url } = server

  const call = (path, { cookie = '', method = 'GET', body, headers = {} } = {}) => fetch(url + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(20_000), body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(method === 'POST' ? { Origin: url, 'Content-Type': 'application/json' } : {}), ...headers },
  })
  const signIn = async (path, body) => {
    const response = await call(path, { method: 'POST', body })
    assert.ok(response.ok, `sign-in failed: ${response.status}`)
    return response.headers.get('set-cookie').split(';')[0]
  }
  const state = async cookie => (await call('/api/shop/state', { cookie })).json()
  const pay = (cookie, sku) => call('/api/shop/simulate-payment', { cookie, method: 'POST', body: { sku } })
  const use = (cookie, key, input) => call('/api/shop/use', { cookie, method: 'POST', body: { key, input } })
  const query = async statement => {
    const identity = JSON.parse(await readFile(join(cwd, `.cloudflare/commerce-preview-${port}.json`), 'utf8'))
    const { stdout } = await run('pnpm', ['exec', 'cf', 'd1', 'raw', identity.database, '--local', '--sql', statement], { cwd, maxBuffer: 1 << 24 })
    return JSON.parse(stdout.slice(stdout.search(/[[{]/)))
  }
  const rows = async statement => {
    const parsed = await query(statement)
    return (Array.isArray(parsed) ? parsed : parsed.result)[0].results.rows
  }
  const buyer = await signIn('/api/commerce/local-sign-in', {})
  const other = await signIn('/api/commerce/auth/password/register', { email: 'other@buyer-test.dev', password: 'Correct-Horse-42-battery' })

  await t.test('locked: 401 signed out, 403 without a purchase, free file open', async () => {
    assert.equal((await call('/api/shop/files/lesson-01')).status, 200)
    assert.equal((await call('/api/shop/files/lesson-02')).status, 401)
    assert.equal((await call('/api/shop/files/lesson-02', { method: 'HEAD' })).status, 401)
    assert.equal((await call('/api/shop/files/lesson-02', { cookie: buyer })).status, 403)
    assert.equal((await call('/api/shop/files/__proto__', { cookie: buyer })).status, 404)
    assert.equal((await call('/api/shop/use', { method: 'POST', body: { key: randomUUID(), input: 'a' } })).status, 401)
    assert.equal((await call('/api/shop/simulate-payment', { method: 'POST', body: { sku: 'course-full' } })).status, 401)
  })

  await t.test('other sites, other hosts', async () => {
    for (const path of ['/api/shop/use', '/api/shop/simulate-payment']) {
      for (const origin of ['https://evil.example', 'null', `http://localhost:${port}`]) {
        const response = await call(path, { cookie: buyer, method: 'POST', body: { sku: 'course-full', key: randomUUID(), input: 'a' }, headers: { Origin: origin } })
        assert.equal(response.status, 403, `${path} from ${origin}`)
      }
    }
    const viaHost = host => new Promise((resolve, reject) => {
      const sent = httpRequest({ host: '127.0.0.1', port, path: '/api/shop/simulate-payment', method: 'POST',
        headers: { Host: host, Origin: `http://${host}`, Cookie: buyer, 'Content-Type': 'application/json' } }, response => { response.resume(); resolve(response.statusCode) })
      sent.on('error', reject)
      sent.end(JSON.stringify({ sku: 'course-full' }))
    })
    assert.equal(await viaHost(`shop.localhost:${port}`), 404)
    assert.ok([403, 404].includes(await viaHost('shop.example')), 'the dev server or the module must refuse an unknown host')
    assert.deepEqual((await state(buyer)).features, [])
  })

  await t.test('one-time unlock: watch, seek, and stay private to the buyer', async () => {
    assert.equal((await pay(buyer, 'course-full')).status, 200)
    assert.equal((await pay(buyer, 'course-full')).status, 200)
    assert.equal((await pay(buyer, 'missing')).status, 400)
    assert.deepEqual((await state(buyer)).features, ['course'])
    const full = await call('/api/shop/files/lesson-02', { cookie: buyer })
    assert.equal(full.status, 200)
    assert.match(full.headers.get('cache-control'), /no-store/)
    assert.ok(Buffer.from(await full.arrayBuffer()).equals(lesson))
    for (const [range, start, end] of [['bytes=1000-1999', 1000, 1999], ['bytes=299000-', 299_000, 299_999], ['bytes=-500', 299_500, 299_999], ['bytes=0-9999999', 0, 299_999]]) {
      const part = await call('/api/shop/files/lesson-02', { cookie: buyer, headers: { Range: range } })
      assert.equal(part.status, 206, range)
      assert.equal(part.headers.get('content-range'), `bytes ${start}-${end}/300000`)
      assert.ok(Buffer.from(await part.arrayBuffer()).equals(lesson.subarray(start, end + 1)), range)
    }
    assert.equal((await call('/api/shop/files/lesson-02', { cookie: buyer, headers: { Range: 'bytes=300000-' } })).status, 416)
    assert.equal((await call('/api/shop/files/lesson-02', { cookie: other })).status, 403)
    assert.equal((await call('/api/shop/files/lesson-02', { cookie: other, headers: { Range: 'bytes=0-99' } })).status, 403)
  })

  await t.test('no direct path to the paid file', async () => {
    for (const path of ['/lesson-02.mp4', '/paid-files/lesson-02.mp4', '/%2e%2e/paid-files/lesson-02.mp4', `/@fs${join(parent, 'paid-files/lesson-02.mp4')}`, `/@fs/${join(parent, 'paid-files/lesson-02.mp4')}?raw`, '/api/shop/files/lesson-02.mp4', '/api/shop/files/..%2flesson-02']) {
      const response = await call(path)
      const body = Buffer.from(await response.arrayBuffer())
      assert.ok(!body.includes(lesson.subarray(0, 64)), `${path} leaked the file (${response.status})`)
    }
  })

  await t.test('pay-per-use: once per key, clear shortage, failures returned', async () => {
    const short = await use(buyer, randomUUID(), 'one two')
    assert.equal(short.status, 402)
    assert.equal((await short.json()).error, 'insufficient_credits')
    assert.equal((await pay(buyer, 'uses-10')).status, 200)
    assert.equal((await state(buyer)).units, 10)

    const key = randomUUID()
    const first = await use(buyer, key, 'one two three')
    assert.equal(first.status, 200)
    assert.deepEqual(await first.json(), { result: { words: 3 }, replayed: false })
    assert.deepEqual(await (await use(buyer, key, 'one two three')).json(), { result: { words: 3 }, replayed: true })
    assert.equal((await use(buyer, key, 'different')).status, 409)
    assert.equal((await state(buyer)).units, 9)

    const same = randomUUID()
    const statuses = (await Promise.all([1, 2, 3, 4].map(() => use(buyer, same, 'at once')))).map(response => response.status)
    assert.ok(statuses.includes(200) && statuses.every(status => status === 200 || status === 409), statuses.join())
    assert.equal((await state(buyer)).units, 8)

    const broken = randomUUID()
    const failed = await use(buyer, broken, '   ')
    assert.equal(failed.status, 502)
    assert.equal((await failed.json()).error, 'failed_not_charged')
    assert.equal((await state(buyer)).units, 8)
    assert.equal((await (await use(buyer, broken, '   ')).json()).error, 'use_new_key')
    assert.equal((await state(other)).units, 0)
    assert.equal((await use(other, key, 'one two three')).status, 402)
  })

  await t.test('a request that died mid-way gives its use back', async () => {
    await query(`INSERT INTO starter_tasks (id, account_id, actor, task_key, input_hash, units, created, task_kind)
      SELECT '${randomUUID()}', account_id, buyer_id, 'shop-abandoned-request', '${'a'.repeat(64)}', 1, unixepoch(), 'usage' FROM starter_orders WHERE sku = 'uses-10'`)
    assert.equal((await state(buyer)).units, 7)
    await query("UPDATE starter_tasks SET lease_token = 'dead', lease_until = unixepoch() - 1 WHERE task_key = 'shop-abandoned-request'")
    assert.equal((await use(buyer, randomUUID(), 'next')).status, 200)
    assert.equal((await state(buyer)).units, 7)
  })

  await t.test('orders and ledger are consistent', async () => {
    const account = await (await call('/api/commerce/account', { cookie: buyer })).json()
    const billing = await (await call('/api/commerce/billing', { cookie: buyer, headers: { 'X-Account-Scope': `${account.accountId}:${account.scopeVersion}` } })).json()
    const names = Object.fromEntries(billing.products.map(product => [product.sku, product.display.en.name]))
    assert.deepEqual(billing.orders.map(order => [names[order.sku], order.amount, order.currency, order.status]).sort(),
      [['10 uses', 2500, 'USD', 'paid'], ['Full course', 19900, 'USD', 'paid']])
    assert.deepEqual(await rows("SELECT DISTINCT provider, environment FROM starter_orders"), [['preview', 'test']])
    assert.deepEqual(await rows('SELECT COUNT(*) FROM starter_billing_reviews'), [[0]])
    assert.deepEqual(await rows("SELECT action, SUM(units) FROM starter_credit_ledger WHERE action IN ('grant', 'spend') GROUP BY action ORDER BY action"), [['grant', 10], ['spend', 3]])
  })

  await t.test('account page and purchase flow in a browser', async sub => {
    let browser
    try {
      const { chromium } = createRequire(join(cwd, 'package.json'))('@playwright/test')
      browser = await chromium.launch({ channel: 'chrome', headless: true })
    } catch {
      return sub.skip('Chrome is not available')
    }
    try {
      const context = await browser.newContext({ locale: 'en-US' })
      const page = await context.newPage()
      page.setDefaultTimeout(20_000)
      const email = 'third@buyer-test.dev'
      const password = 'Correct-Horse-42-battery'
      await signIn('/api/commerce/auth/password/register', { email, password })
      await page.goto(`${url}/?from=ad`)
      await page.getByRole('button', { name: 'Sign in to buy ($199)', exact: true }).click()
      await page.waitForURL(/\/sign-in/)
      await page.locator('input[type=email]').first().fill(email)
      await page.locator('input[type=password]').first().fill(password)
      await page.locator('input[type=password]').first().press('Enter')
      await page.waitForURL(address => address.pathname === '/' && address.searchParams.get('from') === 'ad')
      const courseBuyBtn = page.getByRole('button', { name: 'Simulate payment of $199 (preview, no charge)', exact: true })
      const usesBuyBtn = page.getByRole('button', { name: /^10 uses: Simulate payment/ })
      await courseBuyBtn.waitFor()
      await usesBuyBtn.waitFor()
      for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport)
        const docMetrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }))
        assert.ok(
          docMetrics.scrollWidth <= docMetrics.innerWidth,
          `page overflows horizontally at ${viewport.width}px (${docMetrics.scrollWidth} > ${docMetrics.innerWidth})`,
        )
        for (const [name, locator] of [['course-full', courseBuyBtn], ['uses-10', usesBuyBtn]]) {
          const metrics = await locator.evaluate(el => {
            const rect = el.getBoundingClientRect()
            return {
              scrollWidth: el.scrollWidth,
              clientWidth: el.clientWidth,
              right: rect.right,
              whiteSpace: getComputedStyle(el).whiteSpace,
              innerWidth: window.innerWidth,
            }
          })
          assert.equal(
            metrics.whiteSpace,
            'normal',
            `${name} button must allow wrapping at ${viewport.width}px (whiteSpace=${metrics.whiteSpace})`,
          )
          assert.ok(
            metrics.scrollWidth <= metrics.clientWidth,
            `${name} button overflows at ${viewport.width}px (${metrics.scrollWidth} > ${metrics.clientWidth})`,
          )
          assert.ok(
            metrics.right <= metrics.innerWidth + 0.5,
            `${name} button exceeds viewport right edge at ${viewport.width}px (${metrics.right} > ${metrics.innerWidth})`,
          )
        }
      }
      await page.setViewportSize({ width: 1280, height: 720 })
      await courseBuyBtn.click()
      await page.getByText('Simulated payment complete. No money moved.').waitFor()
      await page.locator('video').waitFor()
      await page.getByRole('button', { name: 'Use once (0 left)' }).click()
      await page.getByText('No uses left. Buy more to continue.').waitFor()
      await page.getByRole('button', { name: /^10 uses: Simulate payment/ }).click()
      await page.getByRole('button', { name: 'Use once (10 left)' }).click()
      await page.getByText('Done: {"words":3}').waitFor()
      await page.getByRole('button', { name: 'Use once (9 left)' }).waitFor()
      for (const path of ['/account?lang=en', '/account/billing?lang=en']) {
        await page.goto(url + path)
        await page.getByText('Full course').first().waitFor()
        const text = await page.locator('main').last().innerText()
        assert.match(text, /10 uses/, path)
        assert.match(text, /\$199\.00/, path)
        assert.match(text, /\$25\.00/, path)
        assert.match(text, /Paid/i, path)
        assert.doesNotMatch(text, /course[ -]full|uses[ -]10/, path)
      }
      await page.goto(`${url}/account/billing?lang=zh`)
      await page.getByText('完整课程').first().waitFor()
    } finally {
      await browser.close()
    }
  })

  await t.test('access survives a restart, and a refund removes it', async () => {
    await server.close()
    server = await startDev(cwd, port, { args: ['--password'] })
    assert.equal((await call('/api/shop/files/lesson-02', { cookie: buyer })).status, 200)
    assert.equal((await call('/api/shop/files/lesson-02', { cookie: other })).status, 403)
    assert.equal((await state(buyer)).units, 7)
    await server.close()
    const [[order]] = await rows("SELECT id FROM starter_orders WHERE sku = 'course-full' ORDER BY created, id LIMIT 1")
    await run(process.execPath, ['commerce/local.mjs', '--port', String(port), '--simulate-refund', order], { cwd, maxBuffer: 1 << 24 })
    server = await startDev(cwd, port, { args: ['--password'] })
    assert.equal((await call('/api/shop/files/lesson-02', { cookie: buyer })).status, 403)
    await server.close()
    server = undefined
  })

  await t.test('simulated payment is 404 in live mode, even on a loopback dev server', async () => {
    const live = await startDev(cwd, await pickPort(1), {
      host: 'localhost', ready: '/api/shop/simulate-payment', statuses: [404],
      env: {
        STARTER_DEV_RAW_CF: '1', STARTER_COMMERCE_ACTIVE: 'true', STARTER_COMMERCE_MODE: 'live', STARTER_COMMERCE_LOCAL_PREVIEW: 'true',
        STARTER_COMMERCE_DB_ID: randomUUID(), STARTER_COMMERCE_ORIGIN: 'https://shop.example',
      },
    })
    try {
      const response = await fetch(`${live.url}/api/shop/simulate-payment`, { method: 'POST', headers: { Origin: live.url, 'Content-Type': 'application/json' }, body: '{"sku":"course-full"}' })
      assert.equal(response.status, 404)
      assert.deepEqual(await response.json(), { error: 'not_found' })
      assert.equal((await fetch(`${live.url}/api/shop/files/lesson-02`)).status, 503)
    } finally {
      await live.close()
    }
  })

  await t.test('production build: no preview payment, no paid file, no catalog', async () => {
    // Loopback test mode is the most permissive origin a build could get, and it must still refuse.
    const built = await pickPort(2)
    execFileSync('pnpm', ['run', 'build'], { cwd, stdio: 'pipe', env: { ...process.env, STARTER_COMMERCE_ACTIVE: 'true', STARTER_COMMERCE_MODE: 'test',
      STARTER_COMMERCE_DB_ID: randomUUID(), STARTER_COMMERCE_ORIGIN: `http://127.0.0.1:${built}` } })
    const output = join(cwd, '.cloudflare/output')
    for (const entry of await readdir(output, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const bytes = await readFile(join(entry.parentPath, entry.name))
      assert.ok(!bytes.includes(lesson.subarray(0, 64)), `${entry.name} contains the paid file`)
      assert.ok(entry.name !== 'worker.config.json' || !bytes.includes('course-full'), 'the preview catalog must stay out of the build')
    }
    const preview = await startPreview(cwd, built)
    try {
      const response = await fetch(`${preview.url}/api/shop/simulate-payment`, { method: 'POST', headers: { Origin: preview.url, 'Content-Type': 'application/json' }, body: '{"sku":"course-full"}' })
      assert.equal(response.status, 404)
    } finally {
      await preview.close()
    }
  })
})
