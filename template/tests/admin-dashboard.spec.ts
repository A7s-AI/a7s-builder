import { expect, type Page } from '@playwright/test'
import { readReport } from '../src/admin/report'
import { host, registration, statsDouble } from './admin-stats'
import { test } from './fixtures'

// Exercise the client routes with local doubles. The demo Worker denies direct admin requests.
async function visit(page: Page, path: string) {
  await page.evaluate(next => {
    history.pushState(null, '', next)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

test.beforeEach(async ({ page }) => {
  await page.route('https://a7s.ai/js/a7s.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }))
  await page.route('**/api/admin/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/admin/session') {
      return route.fulfill({ json: {
        principal: { kind: 'human_owner', actorId: 'fixture', capabilities: ['*'], roles: [] },
        installedModules: ['commerce', 'media'], canPersist: true, environment: 'test', badges: {},
      } })
    }
    return route.fulfill({ json: { items: [], total: 0, steps: [], facets: {} } })
  })
  const config = page.waitForResponse('**/api/config')
  await page.goto('/')
  await config
})

test('the three analytics badges use report totals, not the date range', async ({ page }) => {
  const report = await readReport({
    A7S_DOMAIN: host, A7S_SITE_ID: registration.id, A7S_STATS_API_KEY: crypto.randomUUID(),
  }, 7, statsDouble())
  await page.route('**/api/admin/analytics/report?*', route => route.fulfill({ json: report }))
  await visit(page, '/admin/analytics')
  await expect(page.getByText('Human Visitors', { exact: true })).toBeVisible()
  await expect(page.locator('[data-slot="card-content"] [data-slot="badge"]').filter({ hasText: /%$/ })).toHaveText(['+21%', '0%', '0%'], { timeout: 3000 })
})

const series = Array.from({ length: 7 }, (_, i) => ({
  date: `2026-01-${10 + i}`, signups: i, revenueMinor: 100 * i, paidOrders: i,
}))

test('overview renders local numbers while analytics loads and matches each point after resize', async ({ page }) => {
  const report = await readReport({
    A7S_DOMAIN: host, A7S_SITE_ID: registration.id, A7S_STATS_API_KEY: crypto.randomUUID(),
  }, 7, statsDouble())
  await page.route('**/api/admin/overview?*', route => route.fulfill({ json: {
    series, nextSteps: [], a7s: report,
    kpis: { totalUsers: 123, revenueByCurrency: [{ currency: 'USD', currentMinor: 2100, paidOrders: 21 }] },
  } }))
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/admin/analytics/report?*', async route => {
    await pending
    await route.fulfill({ json: report })
  })
  await visit(page, '/admin')
  await expect(page.getByText('$21.00', { exact: true })).toBeVisible()
  await expect(page.getByText('123', { exact: true })).toBeVisible()
  const traffic = page.locator('[data-slot="card"]').filter({ hasText: 'A7s Human / AI Traffic' })
  await expect(traffic).toHaveAttribute('aria-busy', 'true')
  await expect(traffic).not.toContainText('1,022')
  release()
  await expect(traffic).toContainText('+21%')

  const chart = page.locator('svg[role="img"]:has(circle[stroke])')
  for (const width of [390, 1440]) {
    await chart.evaluate(svg => { (svg as SVGSVGElement).style.transform = '' })
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => chart.evaluate(svg =>
      (svg as SVGSVGElement).viewBox.baseVal.width - svg.getBoundingClientRect().width,
    )).toBe(0)
    const fontSize = await chart.locator('text').first().evaluate(el =>
      Number.parseFloat(getComputedStyle(el).fontSize) * (el as SVGTextElement).getScreenCTM()!.a,
    )
    expect(fontSize).toBeGreaterThanOrEqual(10)
    // Simulate a CSS transform so pointer math also has to account for SVG scaling.
    await chart.evaluate(svg => { (svg as SVGSVGElement).style.transform = 'scale(0.8)' })
    await chart.scrollIntoViewIfNeeded()
    for (const [i, point] of series.entries()) {
      await chart.locator('circle[stroke]').nth(i).hover()
      await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', new RegExp(`^${point.date}:`), { timeout: 500 })
    }
  }
})

// A check after the response alone misses a brief replacement of the entire table.
async function observeRefresh(page: Page, from: string, to: string, change: () => Promise<unknown>) {
  const table = page.locator('[data-slot="data-table"]')
  await expect(table).toContainText(from)
  const monitor = await table.evaluateHandle((root, old) => {
    const body = root.querySelector('tbody')!
    const height = root.getBoundingClientRect().height
    const start = window.scrollY
    let updates = 0
    const problems = new Set<string>()
    function sample() {
      if (body.querySelector('[data-slot="skeleton"]')) problems.add('skeleton')
      if (root.getBoundingClientRect().height !== height) problems.add('height')
      if (window.scrollY !== start) problems.add('scroll')
      if (root.querySelector('[role="status"]')?.textContent === 'Updating') {
        updates++
        if (body.rows.length !== 20 || !body.textContent?.includes(old)) problems.add('missing previous rows')
      }
    }
    const observer = new MutationObserver(sample)
    observer.observe(root, { childList: true, subtree: true, attributes: true, characterData: true })
    let frame = requestAnimationFrame(function tick() {
      sample()
      frame = requestAnimationFrame(tick)
    })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      sample()
      return { updates, problems: [...problems] }
    }
  }, from)
  await change()
  await expect(table).toContainText(to)
  const result = await monitor.evaluate(stop => stop())
  await monitor.dispose()
  expect(result.updates).toBeGreaterThan(0)
  expect.soft(result.problems, `${from} → ${to}`).toEqual([])
  await expect(table).not.toContainText(from)
}

test('orders keeps rows and scroll during filtering, tab changes and five debounced searches', async ({ page }) => {
  const searches: string[] = []
  let version = 0
  await page.route('**/api/admin/orders?*', async route => {
    const params = new URL(route.request().url()).searchParams
    if (params.has('search')) searches.push(params.get('search')!)
    const sku = `batch-${++version}`
    const items = Array.from({ length: 20 }, (_, i) => ({
      id: `order-${i}`, sku, buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000,
    }))
    await new Promise(resolve => setTimeout(resolve, 300))
    await route.fulfill({ json: { items, total: 80, page: 1, pageSize: 20 } })
  })
  await visit(page, '/admin/orders')
  const table = page.locator('[data-slot="data-table"]')
  await expect(table).toContainText('batch-1')
  await page.evaluate(() => window.scrollTo(0, 620))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(620)
  // Dispatch the change in place so browser auto-scrolling to the control cannot mask a layout jump.
  await observeRefresh(page, 'batch-1', 'batch-2', () => table.getByRole('combobox', { name: 'Filter provider' }).evaluate(el => {
    const select = el as HTMLSelectElement
    select.value = 'stripe'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }))
  await page.evaluate(() => window.scrollTo(0, 0))
  await observeRefresh(page, 'batch-2', 'batch-3', () => page.getByRole('button', { name: 'One-time Packs' }).click())
  await table.getByRole('textbox').focus()
  for (const [index, char] of Array.from('alpha').entries()) {
    await observeRefresh(page, `batch-${index + 3}`, `batch-${index + 4}`, () => page.keyboard.type(char))
  }
  expect(searches).toEqual(['a', 'al', 'alp', 'alph', 'alpha'])
})

test('saving a post keeps the existing rows visible while the list refreshes', async ({ page }) => {
  let saved = false
  await page.route('**/api/admin/blog/posts**', async route => {
    if (route.request().method() === 'POST') {
      saved = true
      return route.fulfill({ json: { id: 'new-post' } })
    }
    const items = Array.from({ length: 20 }, (_, i) => ({
      id: String(i), source: 'dynamic', status: 'draft', locale: 'en', slug: `post-${i}`,
      title: `Revision ${saved ? 'B' : 'A'}-${i}`, updatedAt: 1750000000,
    }))
    await new Promise(resolve => setTimeout(resolve, 300))
    await route.fulfill({ json: { items, total: 80, canWrite: true } })
  })
  await visit(page, '/admin/posts')
  await page.getByRole('button', { name: 'New Post' }).click()
  await page.locator('#post-field-title').fill('New article')
  await page.locator('#post-field-slug').fill('new-article')
  await observeRefresh(page, 'Revision A-0', 'Revision B-0', () => page.getByRole('button', { name: 'Save Post' }).click())
})

async function delayedOrders(page: Page) {
  const started: number[] = []
  const completed: number[] = []
  await page.route('**/api/admin/orders?*', async route => {
    const params = new URL(route.request().url()).searchParams
    const current = Number(params.get('page'))
    const filtered = params.has('search')
    started.push(current)
    await new Promise(resolve => setTimeout(resolve, 300))
    completed.push(current)
    const order = {
      id: `order-${current}`, sku: filtered ? 'filtered-result' : `product-${current}`, buyerId: 'buyer', provider: 'stripe',
      kind: 'pack', units: 10, status: 'open', created: 1750000000,
    }
    await route.fulfill({ json: {
      page: current, pageSize: 20, total: filtered ? 1 : 80, items: filtered && current > 1 ? [] : [order],
    } })
  })
  await visit(page, '/admin/orders')
  const table = page.locator('[data-slot="data-table"]')
  const next = table.getByRole('button', { name: 'Next' })
  await expect(table).toContainText('product-1')
  await expect(table).toContainText('1 / 4')
  return { table, next, started, completed }
}

test('orders keeps Next focused for a second Enter after page two loads', async ({ page }) => {
  const { table, next, started } = await delayedOrders(page)
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(table).toContainText('product-2')
  await expect(table).toContainText('2 / 4')
  await page.keyboard.press('Enter')
  await expect(next).toBeFocused({ timeout: 500 })
  await expect(table).toContainText('product-3', { timeout: 2000 })
  await expect(table).toContainText('3 / 4')
  expect(started).toEqual([1, 2, 3])
})

for (const width of [390, 1440]) {
  test(`orders accepts three rapid pointer clicks before page two returns at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    const { table, next, started, completed } = await delayedOrders(page)
    await next.scrollIntoViewIfNeeded()
    const box = await next.boundingBox()
    if (!box) throw new Error('Missing Next button')
    // Click the same point without locator actionability waits between clicks.
    const click = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const start = performance.now()
    await click()
    for (const offset of [120, 240]) {
      await page.waitForTimeout(Math.max(0, start + offset - performance.now()))
      await click()
    }
    expect(completed).toEqual([1])
    await expect(table).toContainText('product-4', { timeout: 2000 })
    await expect(table).toContainText('4 / 4')
    await expect(table).not.toContainText(/product-[123]/)
    await expect(next).toBeDisabled()
    await click()
    expect(started).toEqual([1, 2, 3, 4])
    expect(completed).toEqual([1, 2, 3, 4])
  })
}

test('orders does not reuse rows or page counts while a new filter loads', async ({ page }) => {
  const { table, next } = await delayedOrders(page)
  await next.click()
  await expect(table).toContainText('product-2')
  const filtered = page.waitForRequest('**/api/admin/orders?*search=fresh*')
  await visit(page, '/admin/orders?search=fresh')
  await filtered
  await expect(next).toBeDisabled()
  await expect(table).toContainText('2 / —')
  expect(await table.locator('tbody').innerText()).not.toContain('product-2')
  await table.getByRole('button', { name: 'Prev' }).click()
  await expect(table).toContainText('1 / —')
  expect(await table.locator('tbody').innerText()).not.toContain('product-2')
  await expect(table).toContainText('filtered-result')
  await expect(table).toContainText('1 / 1')
  await expect(next).toBeDisabled()
})

for (const [path, api] of Object.entries({
  orders: 'orders', users: 'users', subscriptions: 'subscriptions', credits: 'credits/ledger',
  reviews: 'reviews/disputes', 'reviews?tab=legacy': 'reviews', 'reviews?tab=all': 'reviews',
  audit: 'audit', 'media-jobs': 'media-jobs',
})) {
  if (path !== 'reviews?tab=all') { // The combined view is a single, unpaginated page.
    test(`admin ${path} keeps a failed second page until retry succeeds`, async ({ page }) => {
      const requests: number[] = []
      let failing = true
      await page.route(`**/api/admin/${api}?*`, route => {
        const params = new URL(route.request().url()).searchParams
        const current = Number(params.get('page'))
        const pageSize = Number(params.get('pageSize'))
        requests.push(current)
        if (current === 2 && failing) return route.fulfill({ status: 500, json: { error: 'page_two_failure' } })
        const marker = `batch-${current}`
        const row = {
          id: marker, userId: marker, displayName: marker, action: marker, sku: marker, buyerId: marker,
          disputeRef: marker, ref: marker, provider: 'stripe', disputeAmount: null, reviewKind: 'exception',
          status: 'open', subscriptionStatus: 'active', units: 1, balance: 1, roles: [], attribution: {},
          created: 1750000000, createdAt: 1750000000,
        }
        return route.fulfill({ json: { items: [row], total: pageSize + 1, page: current, pageSize } })
      })
      await visit(page, '/admin/' + path)
      const table = page.locator('[data-slot="data-table"]')
      await expect(table).toContainText('batch-1')
      await expect(table).toContainText('1 / 2')
      await table.getByRole('button', { name: 'Next' }).click()
      // Wait through the automatic retry and the page-correction effect, including a cached page 1.
      await expect.poll(() => requests).toEqual([1, 2, 2])
      await page.waitForTimeout(1200)
      await expect(table).toContainText('Failed to load data', { timeout: 1000 })
      await expect(table).toContainText('2 / —')
      await expect(table).not.toContainText(/batch-1|of 0/)
      failing = false
      await table.getByRole('button', { name: 'Retry' }).click()
      await expect(table).toContainText('batch-2')
      await expect(table).not.toContainText('batch-1')
      await expect(table).toContainText('2 / 2')
      expect(requests).toEqual([1, 2, 2, 2])
    })
  }

  test(`admin ${path} distinguishes a failed request from an empty result`, async ({ page }) => {
    let failure = true
    await page.route(`**/api/admin/${api}?*`, route => failure
      ? route.fulfill({ status: 500, json: { error: 'fixture_error' } })
      : route.fulfill({ json: { items: [], total: 0 } }))
    await visit(page, '/admin/' + path)
    const table = page.locator('[data-slot="data-table"]')
    await expect(table).toContainText('Failed to load data', { timeout: 5000 })
    failure = false
    await table.getByRole('button', { name: 'Retry' }).click()
    await expect(table).toContainText(/No matching records|No chargeback disputes|No reviews in queue|No disputes or billing reviews/)
  })
}

test('wide permission matrices and settings groups scroll inside the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const permissions = Array.from({ length: 30 }, (_, i) => ({
    id: String(i), code: `admin.group${i}.read`, resource: 'group', title: 'Read', description: 'Read group',
  }))
  await page.route('**/api/admin/rbac/permissions', route => route.fulfill({ json: { permissions } }))
  await page.route('**/api/admin/rbac/roles', route => route.fulfill({ json: {
    roles: [{ id: 'viewer', name: 'Viewer', code: 'viewer', permissions: [] }],
  } }))
  await visit(page, '/admin/permissions')
  const matrix = page.locator('table').locator('..')
  await expect(page.getByText('Viewer', { exact: true }).first()).toBeVisible()
  expect(await matrix.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)

  const groups = ['analytics', 'auth', 'payments', 'mail', 'storage_ai', 'support_widget', 'ops_notify']
    .map(id => ({ id, label: 'Configure ' + id, fields: [] }))
  await page.route('**/api/admin/settings', route => route.fulfill({ json: {
    groups, values: {}, infraStatus: {}, corruptedKeys: [], canPersist: true,
  } }))
  await visit(page, '/admin/settings')
  const nav = page.getByRole('navigation', { name: 'Settings groups' })
  await expect(nav).toBeVisible()
  expect(await nav.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

test('older Workers can reject localOnly without breaking the dashboard', async ({ page }) => {
  await page.route('**/api/admin/overview?*', route => {
    if (new URL(route.request().url()).searchParams.has('localOnly')) {
      return route.fulfill({ status: 400, json: { error: 'unknown_field', details: { field: 'localOnly' } } })
    }
    return route.fulfill({ json: { a7s: { status: 'setup' }, series: [], nextSteps: [],
      kpis: { totalUsers: 321, revenueByCurrency: [] } } })
  })
  await visit(page, '/admin')
  await expect(page.getByText('321', { exact: true })).toBeVisible({ timeout: 5000 })
})

test('zero and invalid analytics comparisons are distinct', async ({ page }) => {
  await page.route('**/api/admin/analytics/report?*', route => route.fulfill({ json: {
    status: 'ok',
    current: { visitors: 1022, pageviews: 2000, aiVisits: 0, referred: 1 },
    previous: { from: '2026-01-01', to: '2026-01-07' },
    sections: { previous: { visitors: 0, aiVisits: 0, referred: 'invalid' } },
  } }))
  await visit(page, '/admin/analytics')
  await expect(page.getByText('Human Visitors', { exact: true })).toBeVisible()
  await expect(page.locator('[data-slot="card-content"] [data-slot="badge"]')).toHaveText(['New'], { timeout: 3000 })
  await expect(page.locator('body')).not.toContainText('NaN%')
})

test('a local failure leaves traffic visible and missing comparisons hidden', async ({ page }) => {
  await page.route('**/api/admin/analytics/report?*', route => route.fulfill({ json: {
    status: 'ok', current: { visitors: 1022, aiVisits: 1, referred: 2 }, sections: {},
  } }))
  await page.route('**/api/admin/overview?*', route => route.fulfill({ status: 500, json: { error: 'failed' } }))
  await visit(page, '/admin')
  const traffic = page.locator('[data-slot="card"]').filter({ hasText: 'A7s Human / AI Traffic' })
  await expect(traffic).toContainText('1,022')
  await expect(traffic.locator('[data-slot="badge"]')).toHaveCount(0)
  await expect(page.getByText('Failed to load dashboard data')).toBeVisible({ timeout: 5000 })
  await expect(page.getByText('$0.00')).toHaveCount(0)
})

test('an out-of-range success corrects the page but a forbidden page keeps the permission message', async ({ page }) => {
  let forbidden = false
  await page.route('**/api/admin/audit?*', route => {
    if (new URL(route.request().url()).searchParams.get('page') === '2') {
      return forbidden
        ? route.fulfill({ status: 403, json: { error: 'forbidden' } })
        : route.fulfill({ json: { items: [], total: 1 } })
    }
    return route.fulfill({ json: { items: [{ id: 'one', action: 'first-entry' }], total: 31 } })
  })
  await visit(page, '/admin/audit')
  const table = page.locator('[data-slot="data-table"]')
  const next = table.getByRole('button', { name: 'Next' })
  await expect(table).toContainText('first-entry')
  const response = page.waitForResponse('**/api/admin/audit?page=2&*')
  await next.click()
  await response
  await expect(table).toContainText('1 / 2')
  await expect(table).toContainText('first-entry')
  // Use a fresh search to avoid reusing the successful, out-of-range response.
  forbidden = true
  await table.getByRole('textbox').fill('another')
  await page.waitForResponse('**/api/admin/audit?*search=another')
  await next.click()
  await expect(table).toContainText('Permission required', { timeout: 5000 })
  await expect(table).toContainText('2 / —')
  await expect(table.getByRole('button', { name: 'Retry' })).toHaveCount(0)
  await expect(table).not.toContainText(/first-entry|of 0/)
})

const localFunnel = {
  steps: [
    { key: 'visitors', label: 'Human Visitors (A7s)', count: null },
    { key: 'signups', label: 'Registered Users', count: 17 },
    { key: 'checkouts', label: 'Checkout Initiated', count: 9 },
    { key: 'paid', label: 'First Paid Order', count: 4 },
  ],
  facets: {}, breakdown: [],
}

async function mockOverview(page: Page) {
  await page.route('**/api/admin/overview?*', route => route.fulfill({ json: {
    series, nextSteps: [], kpis: { totalUsers: 123, revenueByCurrency: [] },
  } }))
  return {
    funnel: page.locator('[data-slot="card"]').filter({ hasText: 'A7s × Commerce' }),
    traffic: page.locator('[data-slot="card"]').filter({ hasText: 'A7s Human / AI Traffic' }),
  }
}

test('the local funnel never waits for slow statistics or mistakes an outage for setup', async ({ page }) => {
  const { traffic, funnel } = await mockOverview(page)
  const report = readReport({
    A7S_DOMAIN: host, A7S_SITE_ID: registration.id, A7S_STATS_API_KEY: crypto.randomUUID(),
  }, 7, async (url, init) => {
    await new Promise(resolve => setTimeout(resolve, 6000))
    return statsDouble('503')(url, init)
  })
  const calls: string[] = []
  await page.route('**/api/admin/analytics/report?*', async route => {
    calls.push('report')
    await route.fulfill({ json: await report })
  })
  const requested = page.waitForRequest('**/api/admin/funnel?*')
  await page.route('**/api/admin/funnel?*', async route => {
    const local = new URL(route.request().url()).searchParams.get('localOnly') === 'true'
    if (!local) await report
    await route.fulfill({ json: localFunnel })
  })
  await visit(page, '/admin')
  const request = await requested
  await expect(funnel.locator('button .font-display')).toHaveText(['', '17', '9', '4'], { timeout: 500 })
  expect(new URL(request.url()).searchParams.get('localOnly')).toBe('true')
  await expect(funnel.locator('[data-slot="skeleton"]')).toBeVisible()
  await expect(funnel).not.toContainText('not connected')
  expect((await report).status).toBe('unavailable')
  await expect(traffic).toContainText('A7s Analytics is unavailable', { timeout: 500 })
  await expect(funnel).toContainText('Visitor data is temporarily unavailable', { timeout: 500 })
  await expect(funnel).not.toContainText('not connected')
  expect(calls).toEqual(['report'])
})

test('the funnel distinguishes pending, failed, empty and unconfigured reads', async ({ page }) => {
  const { funnel } = await mockOverview(page)
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  let failed = true
  await page.route('**/api/admin/analytics/report?*', route => route.fulfill({ json: { status: 'setup' } }))
  await page.route('**/api/admin/funnel?*', async route => {
    await pending
    await route.fulfill(failed ? { status: 500, json: { error: 'failed' } } : { json: localFunnel })
  })
  await visit(page, '/admin')
  await expect(funnel.locator('[data-slot="skeleton"]').first()).toBeVisible({ timeout: 3000 })
  await expect(funnel).not.toContainText('No cohort breakdown')
  release()
  await expect(funnel.getByRole('alert')).toHaveText('Failed to load funnel data', { timeout: 5000 })
  await expect(funnel).not.toContainText('No cohort breakdown')
  failed = false
  await funnel.getByRole('button', { name: 'Retry' }).click()
  await expect(funnel).toContainText('No cohort breakdown rows in this period.')
  await expect(funnel).toContainText('A7s visitor report not connected')
})

test('traffic retry keeps keyboard focus through failure and updates the funnel on success', async ({ page }) => {
  const { traffic, funnel } = await mockOverview(page)
  let reports = 0
  let funnels = 0
  let release!: () => void
  await page.route('**/api/admin/funnel?*', route => {
    funnels++
    return route.fulfill({ json: localFunnel })
  })
  await page.route('**/api/admin/analytics/report?*', async route => {
    reports++
    if (reports > 1) await new Promise<void>(resolve => { release = resolve })
    await route.fulfill({ json: reports < 3 ? { status: 'unavailable' }
      : { status: 'ok', current: { visitors: 100, aiVisits: 3, referred: 2 } } })
  })
  await visit(page, '/admin')
  const retry = traffic.getByRole('button', { name: 'Retry' })
  await retry.focus()
  const original = await retry.elementHandle()
  for (const [index, key] of ['Enter', 'Space'].entries()) {
    await page.keyboard.press(key)
    await expect.poll(() => reports).toBe(index + 2)
    await expect(traffic).toHaveAttribute('aria-busy', 'true')
    await expect(retry).toHaveAttribute('aria-disabled', 'true', { timeout: 1500 })
    await expect(traffic.getByRole('status')).toHaveText('Updating')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Space')
    await retry.evaluate(button => (button as HTMLButtonElement).click())
    expect(await original.evaluate(button => button.isConnected && button === document.activeElement)).toBe(true)
    release()
    if (index === 0) {
      await expect(traffic.getByRole('status')).toHaveText('A7s Analytics is unavailable')
      await expect(retry).toBeEnabled()
      expect(await original.evaluate(button => button === document.activeElement)).toBe(true)
    }
  }
  await expect(page.getByRole('link', { name: /A7s Human \/ AI Traffic/ })).toBeFocused()
  await expect(funnel.locator('button .font-display')).toHaveText(['100', '17', '9', '4'])
  await expect(funnel).toContainText('17% vs visitors')
  await expect(funnel).not.toContainText(/not connected|temporarily unavailable/)
  expect(reports).toBe(3)
  expect(funnels).toBe(1)
})

test('an older funnel falls back once and cannot override the report for another date or a direct filter', async ({ page }) => {
  const { traffic, funnel } = await mockOverview(page)
  const reports: number[] = []
  const requests: Array<[number, string | null, string | null]> = []
  await page.route('**/api/admin/analytics/report?*', route => {
    const days = Number(new URL(route.request().url()).searchParams.get('days'))
    reports.push(days)
    return route.fulfill({ json: { status: 'ok', current: { visitors: days === 7 ? 0 : 200, referred: 0, aiVisits: 1 } } })
  })
  await page.route('**/api/admin/funnel?*', route => {
    const params = new URL(route.request().url()).searchParams
    requests.push([Number(params.get('days')), params.get('localOnly'), params.get('utm_source')])
    if (params.has('localOnly')) {
      return route.fulfill({ status: 400, json: { error: 'unknown_field', details: { field: 'localOnly' } } })
    }
    return route.fulfill({ json: {
      ...localFunnel, facets: { utm_source: [{ value: '', count: 1 }] },
      steps: localFunnel.steps.map(step => step.key === 'visitors' ? { ...step, count: 999 } : step),
    } })
  })
  await visit(page, '/admin')
  const visitors = funnel.getByRole('button', { name: /Human Visitors/ }).locator('.font-display')
  await expect(traffic.getByText('0', { exact: true })).toBeVisible()
  await expect(visitors).toHaveText('0', { timeout: 3000 })
  await page.getByRole('button', { name: '14d' }).click()
  await expect(traffic.getByText('200', { exact: true })).toBeVisible()
  await expect(visitors).toHaveText('200')
  await expect(funnel).toContainText('8.5% vs visitors')
  await funnel.getByRole('combobox').nth(1).selectOption({ value: '' })
  await expect(funnel).toContainText('Anonymous visitors are not segmented under attribution filters')
  await expect(visitors).toHaveText('—')
  expect(reports).toEqual([7, 14])
  expect(requests).toEqual([
    [7, 'true', null], [7, null, null], [14, 'true', null], [14, null, null], [14, 'true', ''], [14, null, ''],
  ])
})

test('retry after an HTTP error does not steal focus if the operator moves away', async ({ page }) => {
  const { traffic } = await mockOverview(page)
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  let recovering = false
  await page.route('**/api/admin/analytics/report?*', async route => {
    if (!recovering) return route.fulfill({ status: 503, json: { error: 'offline' } })
    await pending
    await route.fulfill({ json: { status: 'ok', current: { visitors: 88, aiVisits: 0, referred: 0 } } })
  })
  await visit(page, '/admin')
  const retry = traffic.getByRole('button', { name: 'Retry' })
  await retry.focus()
  recovering = true
  await page.keyboard.press('Space')
  await expect(retry).toBeFocused({ timeout: 1500 })
  await expect(retry).toHaveAttribute('aria-disabled', 'true', { timeout: 1500 })
  const other = page.getByRole('button', { name: '14d' })
  await other.focus()
  release()
  await expect(traffic.getByText('88', { exact: true })).toBeVisible()
  await expect(other).toBeFocused()
})
