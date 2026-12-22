import { expect, type Page } from '@playwright/test'
import { readReport } from '../src/admin/report'
import { host, registration, statsDouble } from './admin-stats'
import { switchTabs, test, withRealTabs } from './fixtures'

// Exercise the client routes with local doubles. The demo Worker denies direct admin requests.
async function visit(page: Page, path: string) {
  await page.evaluate(next => {
    history.pushState(null, '', next)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

test.beforeEach(async ({ page, baseURL }) => {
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
  await page.goto(baseURL!)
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
  await expect(table.getByRole('textbox')).toHaveValue('another')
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

const tabTest = test.extend({
  page: async ({ baseURL }, use) => withRealTabs(baseURL!, use),
})

tabTest('changing admins drops rows, typed filters and a late page response before the next session loads', async ({ page }) => {
  let actor = 'first'
  function gate() {
    let resolve!: () => void
    const promise = new Promise<void>(done => { resolve = done })
    return { resolve, promise }
  }
  const allowSession = gate()
  const allowOldPage = gate()
  const oldPage = gate()
  const newSession = gate()
  await page.route('**/api/admin/session', async route => {
    if (actor === 'second') {
      newSession.resolve()
      await allowSession.promise
    }
    await route.fulfill({ json: {
      principal: { kind: 'human_owner', actorId: actor, capabilities: ['*'], roles: [] },
      installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
    } })
  })
  await page.route('**/api/admin/orders?*', async route => {
    const params = new URL(route.request().url()).searchParams
    const sku = actor + '-private-' + params.get('page')
    if (sku === 'first-private-2') {
      oldPage.resolve()
      await allowOldPage.promise
    }
    await route.fulfill({ json: { total: 40, items: [
      { id: sku, sku, buyerId: actor, provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
    ] } })
  })
  await visit(page, '/admin/orders')
  const table = page.locator('[data-slot="data-table"]')
  await expect(table).toContainText('first-private-1')
  const query = page.waitForResponse('**/api/admin/orders?*search=secret*')
  await table.getByRole('textbox').fill('secret')
  await query
  await table.getByRole('button', { name: 'Next' }).click()
  await oldPage.promise
  actor = 'second'
  try {
    await switchTabs(page, async other => {
      await other.goto(new URL('/api/config', page.url()).href)
      await other.evaluate(() => {
        const bus = new BroadcastChannel('starter:account-changed')
        bus.postMessage(null)
        bus.close()
      })
      await expect(table).toHaveCount(0, { timeout: 1000 })
      await newSession.promise
      allowOldPage.resolve()
      await expect(page.locator('body')).not.toContainText('first-private')
    })
  } finally {
    allowOldPage.resolve()
    allowSession.resolve()
  }
  await expect(table).toContainText('second-private-1')
  await expect(table.getByRole('textbox')).toHaveValue('')
  await expect(table).not.toContainText('first-private')
})

tabTest('session revalidation respects permission loss and re-entry inside the cache lifetime', async ({ page }) => {
  let allowed = true
  await page.route('**/api/admin/session', route => allowed
    ? route.fulfill({ json: {
      principal: { kind: 'human_owner', actorId: 'writer', capabilities: ['*'], roles: [] },
      installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
    } })
    : route.fulfill({ status: 403, json: { error: 'forbidden' } }))
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { total: 1, items: [
    { id: 'restricted', sku: 'private-order', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
  ] } }))
  await visit(page, '/admin/orders')
  await expect(page.locator('body')).toContainText('private-order')
  await switchTabs(page, async () => { allowed = false })
  await expect(page.getByText('Administrator Access Required')).toBeVisible({ timeout: 2000 })
  await expect(page.locator('body')).not.toContainText('private-order')
  allowed = true
  const [other] = page.context().pages().filter(tab => tab !== page)
  await other.goto(new URL('/api/config', page.url()).href)
  await other.evaluate(() => localStorage.setItem('starter:account-changed', crypto.randomUUID()))
  await expect(page.locator('body')).toContainText('private-order')
  await visit(page, '/')
  await expect(page.locator('body')).not.toContainText('private-order')
  allowed = false
  await visit(page, '/admin/orders')
  await expect(page.getByText('Administrator Access Required')).toBeVisible({ timeout: 2000 })
  await expect(page.locator('body')).not.toContainText('private-order')
})

test.describe('real tab visibility', () => {
  async function checkRecovery(page: Page, check: () => Promise<void>, fault: 'server' | 'limit' | 'timeout' | 'offline') {
    const requests: number[] = []
    const warning = page.getByRole('status').filter({ hasText: /Connection unstable|连接不稳定/ })
    const denied = page.getByText(/Administrator Access Required|需要管理员权限/)
    const watch = await page.evaluateHandle(() => {
      const problems = new Set<string>()
      const sample = () => {
        if (document.querySelector('[data-slot=skeleton]')) problems.add('skeleton')
        if (/Administrator Access Required|需要管理员权限/.test(document.body.textContent ?? '')) problems.add('denied')
      }
      const observer = new MutationObserver(sample)
      observer.observe(document.body, { subtree: true, childList: true })
      return () => {
        observer.disconnect()
        return [...problems]
      }
    })
    await page.route('**/api/admin/session', async route => {
      requests.push(Date.now())
      if (requests.length <= 2) {
        if (fault === 'offline') return route.abort('internetdisconnected')
        if (fault === 'timeout') return route.abort('timedout')
        if (fault === 'limit') return route.fulfill({ status: 429, headers: { 'Retry-After': '2' }, json: {} })
        return route.fulfill({ status: 500, json: {} })
      }
      await route.fulfill({ json: {
        principal: { kind: 'human_owner', actorId: 'fixture', displayName: 'Reconnected', capabilities: ['*'], roles: [] },
        installedModules: ['commerce', 'media'], canPersist: true, environment: 'test', badges: {},
      } })
    })
    await switchTabs(page)
    await expect(warning).toBeVisible({ timeout: 3000 })
    await expect(warning).toHaveText(fault === 'offline' ? '连接不稳定，正在重试' : 'Connection unstable, retrying')
    const box = await warning.boundingBox()
    expect(box?.y).toBeLessThan(80)
    await expect(denied).toHaveCount(0)
    await check()
    await expect.poll(() => requests.length, { timeout: 4000 }).toBe(2)
    await expect(warning).toBeVisible()
    await check()
    await expect(page.locator('body')).toContainText('Reconnected', { timeout: 5000 })
    await expect(warning).toHaveCount(0)
    await check()
    expect(requests).toHaveLength(3)
    expect(requests[1] - requests[0]).toBeGreaterThanOrEqual(fault === 'limit' ? 1900 : 900)
    expect(requests[2] - requests[1]).toBeGreaterThanOrEqual(1900)
    expect(await watch.evaluate(stop => stop())).toEqual([])
    await watch.dispose()
  }

  async function checkReturn(page: Page, fault: 'server' | 'limit' | 'timeout', check: () => Promise<void>) {
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/admin/session', async route => {
      await pending
      await route.fulfill({ json: {
        principal: { kind: 'human_owner', actorId: 'fixture', displayName: 'Verified owner', capabilities: ['*'], roles: [] },
        installedModules: ['commerce', 'media'], canPersist: true, environment: 'test', badges: {},
      } })
    })
    await check()
    try {
      const checking = page.waitForRequest('**/api/admin/session')
      await switchTabs(page)
      await checking
      await check()
    } finally {
      release()
    }
    await expect(page.locator('body')).toContainText('Verified owner')
    await check()
    await checkRecovery(page, check, fault)
  }

  tabTest('keeps a ticket reply and its open sheet while checking the same account', async ({ page }) => {
    const ticket = {
      id: 't1', userId: null, subject: 'Account request', category: 'other', priority: 'normal',
      status: 'open', locale: 'en', hasReplyEmail: false, messageCount: 0, updatedAt: 1750000000,
    }
    await page.route('**/api/admin/tickets?*', route => route.fulfill({ json: { items: [ticket], total: 1 } }))
    await page.route('**/api/admin/tickets/t1', route => route.fulfill({ json: { ticket, messages: [] } }))
    await visit(page, '/admin/tickets')
    await page.getByText('Account request').click()
    const reply = page.locator('textarea:visible')
    await reply.fill('A private reply')
    await checkReturn(page, 'server', async () => {
      expect(await page.getByRole('dialog').isVisible()).toBe(true)
      expect(await reply.inputValue({ timeout: 1000 })).toBe('A private reply')
    })
  })

  tabTest('keeps the open post editor and its unsaved text while checking the same account', async ({ page }) => {
    await page.route('**/api/admin/blog/posts?*', route => route.fulfill({ json: { items: [], total: 0, canWrite: true } }))
    await visit(page, '/admin/posts')
    await page.getByRole('button', { name: 'New Post' }).click()
    const title = page.locator('#post-field-title')
    const body = page.locator('#post-field-body')
    await title.fill('Unpublished')
    await body.fill('My unsubmitted article')
    await checkReturn(page, 'limit', async () => {
      expect(await page.getByRole('dialog').isVisible()).toBe(true)
      expect(await title.inputValue()).toBe('Unpublished')
      expect(await body.inputValue()).toBe('My unsubmitted article')
    })
  })

  tabTest('keeps the order filter, page and scroll position while checking the same account', async ({ page }) => {
    await page.route('**/api/admin/orders?*', route => {
      const params = new URL(route.request().url()).searchParams
      const current = Number(params.get('page'))
      const items = Array.from({ length: 20 }, (_, i) => ({
        id: 'order-' + i, sku: 'batch-' + current + '-' + params.get('provider'), buyerId: 'buyer',
        provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000,
      }))
      return route.fulfill({ json: { items, total: 80, page: current, pageSize: 20 } })
    })
    await visit(page, '/admin/orders')
    const table = page.locator('[data-slot="data-table"]')
    const provider = table.getByRole('combobox', { name: 'Filter provider' })
    await provider.selectOption('stripe')
    await expect(table).toContainText('batch-1-stripe')
    await table.getByRole('button', { name: 'Next' }).click()
    await expect(table).toContainText('batch-2-stripe')
    await page.evaluate(() => window.scrollTo(0, 620))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(620)
    await checkReturn(page, 'timeout', async () => {
      expect(await page.evaluate(() => window.scrollY)).toBe(620)
      expect(await provider.inputValue()).toBe('stripe')
      expect(await table.textContent()).toContain('2 / 4')
      expect(await table.textContent()).toContain('batch-2-stripe')
    })
  })

  tabTest('keeps unsaved settings and announces retries in Chinese', async ({ page }) => {
    await page.route('**/api/admin/settings', route => route.fulfill({ json: {
      groups: [{ id: 'general', label: 'General', fields: [{ key: 'SITE_TITLE', label: 'Title', type: 'text' }] }],
      values: {}, infraStatus: {}, corruptedKeys: [], canPersist: true,
    } }))
    await visit(page, '/admin/settings?lang=zh')
    const field = page.locator('#setting-field-SITE_TITLE')
    await field.fill('未保存的站名')
    await checkRecovery(page, async () => {
      expect(await field.inputValue()).toBe('未保存的站名')
      await expect(page.getByText('项未保存更改', { exact: true })).toBeVisible()
    }, 'offline')
  })

  for (const failure of ['role loss', 'unauthorized', 'forbidden']) {
    tabTest('clears private rows on return after ' + failure, async ({ page }) => {
      let allowed = true
      await page.route('**/api/admin/session', route => {
        if (!allowed && failure !== 'role loss') return route.fulfill({ status: failure === 'forbidden' ? 403 : 401, json: {} })
        return route.fulfill({ json: {
          principal: { kind: 'human_rbac', actorId: 'member', roles: ['operator'],
            capabilities: allowed ? ['admin.access', 'admin.orders.read'] : ['admin.access'] },
          installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
        } })
      })
      await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { total: 1, items: [
        { id: 'order', sku: 'hidden-product', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
      ] } }))
      await visit(page, '/admin/orders')
      await expect(page.locator('body')).toContainText('hidden-product')
      await switchTabs(page, async () => { allowed = false })
      await expect(page.getByText('Administrator Access Required')).toBeVisible({ timeout: 3000 })
      await expect(page.locator('body')).not.toContainText('hidden-product')
    })
  }
})

test('a late session cannot restore an earlier admin after a second account switch', async ({ page }) => {
  let actor = 'initial'
  let release!: () => void
  const pending = new Promise<void>(done => { release = done })
  await page.route('**/api/admin/session', async route => {
    const current = actor
    if (current === 'slow') await pending
    await route.fulfill({ json: {
      principal: { kind: 'human_owner', actorId: current, displayName: current + '-admin', roles: [], capabilities: ['*'] },
      installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
    } })
  })
  await visit(page, '/admin/orders')
  await expect(page.locator('body')).toContainText('initial-admin')
  const switchAccount = async (name: string) => {
    actor = name
    const check = page.waitForRequest('**/api/admin/session', { timeout: 3000 })
    await page.evaluate(() => {
      const bus = new BroadcastChannel('starter:account-changed')
      bus.postMessage(null)
      bus.close()
    })
    await check
  }
  try {
    await switchAccount('slow')
    await expect(page.locator('body')).not.toContainText('initial-admin')
    await switchAccount('latest')
    await expect(page.locator('body')).toContainText('latest-admin')
  } finally {
    release()
  }
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.locator('body')).not.toContainText('slow-admin')
  await expect(page.locator('body')).toContainText('latest-admin')
})

test('orders restore their rows and scroll when revisited before and after a stale refresh', async ({ page }) => {
  test.setTimeout(65_000)
  let version = 0
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/admin/orders?*', async route => {
    const sku = 'saved-list-' + ++version
    if (version > 1) await pending
    const items = Array.from({ length: 20 }, (_, i) => ({
      id: 'order-' + i, sku, buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000,
    }))
    await route.fulfill({ json: { items, total: 80, page: 1, pageSize: 20 } })
  })
  await visit(page, '/admin/subscriptions')
  const sidebar = page.locator('[data-slot=sidebar-item]')
  await sidebar.filter({ hasText: 'Orders' }).click({ timeout: 5000 })
  const table = page.locator('[data-slot="data-table"]')
  await expect(table).toContainText('saved-list-1')
  await page.evaluate(() => window.scrollTo(0, 620))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(620)
  for (const away of [500, 31_000]) {
    await page.waitForTimeout(180)
    await sidebar.filter({ hasText: 'Subscriptions' }).click({ timeout: 3500 })
    await expect(page).toHaveURL(/admin\/subscriptions/)
    await expect(table).not.toContainText('saved-list-1')
    // Exercise the actual query freshness boundary without altering the browser clock.
    await page.waitForTimeout(away)
    await page.goBack()
    await expect(page).toHaveURL(/admin\/orders/)
    if (away > 30_000) await expect(table.getByRole('status')).toHaveText('Updating', { timeout: 5000 })
    await page.waitForTimeout(250)
    const snapshot = await table.evaluate(el => ({
      skeletons: el.querySelectorAll('tbody [data-slot="skeleton"]').length, rows: el.querySelectorAll('tbody tr').length,
      cached: el.textContent?.includes('saved-list-1'), top: window.scrollY,
    }))
    expect(version).toBe(away > 30_000 ? 2 : 1)
    expect.soft(snapshot).toEqual({ skeletons: 0, rows: 20, cached: true, top: 620 })
  }
  release()
  await expect(table).toContainText('saved-list-2')
  expect(await page.evaluate(() => window.scrollY)).toBe(620)
})

test('returning to a cached list checks access before showing rows even inside the freshness window', async ({ page }) => {
  let allowed = true
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/admin/session', async route => {
    if (!allowed) await pending
    await route.fulfill({ json: {
      principal: { kind: 'human_rbac', actorId: 'operator', roles: ['operator'],
        capabilities: allowed ? ['*'] : ['admin.access', 'admin.subscriptions.read'] },
      installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
    } })
  })
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { total: 1, items: [
    { id: 'order', sku: 'restricted-order', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
  ] } }))
  await visit(page, '/admin/orders')
  const body = page.locator('body')
  await expect(body).toContainText('restricted-order')
  await page.locator('[data-slot=sidebar-item]').filter({ hasText: 'Subscriptions' }).click()
  await expect(body).not.toContainText('restricted-order')
  allowed = false
  const leaked = await page.evaluateHandle(() => {
    let seen = false
    const observer = new MutationObserver(() => {
      if (document.body.textContent?.includes('restricted-order')) seen = true
    })
    observer.observe(document.body, { childList: true, characterData: true, subtree: true })
    return () => {
      observer.disconnect()
      return seen
    }
  })
  try {
    const check = page.waitForRequest('**/api/admin/session', { timeout: 3000 })
    await page.goBack()
    await check
    expect(await body.textContent()).not.toContain('restricted-order')
  } finally {
    release()
  }
  await expect(page.getByText('Administrator Access Required')).toBeVisible()
  expect(await leaked.evaluate(stop => stop())).toBe(false)
  await leaked.dispose()
})

for (const status of [401, 403]) {
  tabTest('an explicit admin denial clears private inputs before session revalidation ' + status, async ({ page }) => {
    let expired = false
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/admin/session', async route => {
      if (!expired) return route.fallback()
      await pending
      await route.fulfill({ status: 403, json: { error: 'forbidden', status: 'denied' } })
    })
    await page.route('**/api/admin/orders?*', route => {
      if (expired) return route.fulfill({ status, json: { error: status === 401 ? 'unauthorized' : 'forbidden', status: 'denied' } })
      return route.fulfill({ json: { total: 1, items: [
        { id: 'order', sku: 'sensitive-order', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
      ] } })
    })
    await visit(page, '/admin/orders')
    const table = page.locator('[data-slot="data-table"]')
    await expect(table).toContainText('sensitive-order')
    await page.route('**/api/admin/session', route =>
      route.fulfill({ status: 429, headers: { 'Retry-After': '30' }, json: {} }), { times: 1 })
    await switchTabs(page)
    await expect(page.getByRole('status').filter({ hasText: 'Connection unstable' })).toBeVisible({ timeout: 3000 })
    expired = true
    try {
      const check = page.waitForRequest('**/api/admin/session', { timeout: 3000 })
      await table.getByRole('textbox').fill('private search')
      await check
      await expect(table).toHaveCount(0, { timeout: 1000 })
      expect(await page.locator('input').evaluateAll(fields => fields.some(field => field instanceof HTMLInputElement && field.value === 'private search'))).toBe(false)
    } finally {
      release()
    }
    await expect(page.getByText('Administrator Access Required')).toBeVisible()
  })
}

test('an idle admin page rechecks silent permission loss within a minute', async ({ page }) => {
  test.setTimeout(75_000)
  let expired = false
  await page.route('**/api/admin/session', route => expired
    ? route.fulfill({ status: 403, json: { error: 'forbidden', status: 'denied' } })
    : route.fallback())
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { total: 1, items: [
    { id: 'idle', sku: 'private-idle', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
  ] } }))
  await visit(page, '/admin/orders')
  await expect(page.locator('body')).toContainText('private-idle')
  expired = true
  const start = Date.now()
  await page.route('**/api/admin/session', route => route.fulfill({ status: 500, json: {} }), { times: 1 })
  await page.waitForResponse('**/api/admin/session', { timeout: 59_000 })
  expect(Date.now() - start).toBeGreaterThan(50_000)
  await expect(page.getByRole('status').filter({ hasText: 'Connection unstable' })).toBeVisible({ timeout: 3000 })
  await expect(page.locator('body')).toContainText('private-idle')
  await expect(page.getByText('Administrator Access Required')).toBeVisible({ timeout: 3000 })
  expect(Date.now() - start).toBeLessThan(60_000)
  await expect(page.locator('body')).not.toContainText('private-idle')
})

for (const [locale, message, expected] of [
  ['zh', "Missing required capability 'admin.tickets.write'", '当前账号没有执行此操作的权限。'],
  ['zh', '', '当前账号没有执行此操作的权限。'],
  ['en', "Missing required capability 'admin.tickets.write'", "Missing required capability 'admin.tickets.write'"],
  ['zh', 'Provider declined this change', 'Provider declined this change'],
]) {
  test('local permission errors keep the ticket open in ' + locale + ' with ' + message, async ({ page }) => {
    const ticket = {
      id: 't1', subject: 'Priority change', category: 'other', status: 'open', priority: 'normal',
      locale: 'en', messageCount: 0, updatedAt: 1750000000,
    }
    await page.route('**/api/admin/tickets?*', route => route.fulfill({ json: { items: [ticket], total: 1 } }))
    await page.route('**/api/admin/tickets/t1', route => route.request().method() === 'PATCH'
      ? route.fulfill({ status: 403, json: { error: 'forbidden', message } })
      : route.fulfill({ json: { ticket, messages: [] } }))
    await visit(page, '/admin/tickets?lang=' + locale)
    await page.getByText('Priority change').click()
    const editor = page.locator('textarea:visible')
    await editor.fill('Unsaved reply')
    await page.getByLabel(locale === 'zh' ? '更新工单优先级' : 'Update ticket priority').selectOption('urgent')
    await expect(page.locator('[data-sonner-toast]')).toContainText(expected, { timeout: 3000 })
    await expect(editor).toHaveValue('Unsaved reply')
  })
}

test('an unavailable session without verified data offers a safe retry before and after an account change', async ({ page }) => {
  let available = false
  let actor = 'first'
  const reads: string[] = []
  await page.route('**/api/admin/session', route => available
    ? route.fulfill({ json: {
      principal: { kind: 'human_owner', actorId: actor, capabilities: ['*'], roles: [] },
      installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
    } })
    : route.fulfill({ status: 503, json: {} }))
  await page.route('**/api/admin/orders?*', route => {
    reads.push(actor)
    return route.fulfill({ json: { total: 1, items: [
      { id: actor, sku: actor + '-order', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
    ] } })
  })
  await visit(page, '/admin/orders')
  const body = page.locator('body')
  const retry = page.getByRole('button', { name: 'Retry', exact: true })
  for (const name of ['first', 'second']) {
    if (name === 'second') {
      available = false
      actor = name
      await page.evaluate(() => {
        const bus = new BroadcastChannel('starter:account-changed')
        bus.postMessage(null)
        bus.close()
      })
    }
    await expect(retry).toBeVisible({ timeout: 3000 })
    await expect(body).not.toContainText(/first-order|second-order|Administrator Access Required/)
    expect(reads).toHaveLength(name === 'first' ? 0 : 1)
    available = true
    await retry.click()
    await expect(body).toContainText(name + '-order')
  }
  expect(reads).toEqual(['first', 'second'])
  await expect(body).not.toContainText('first-order')
})

for (const change of ['account', 'environment']) {
  tabTest('a session retry isolates a different ' + change, async ({ page }) => {
    let updated = false
    await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { total: 1, items: [
      { id: 'order', sku: updated ? 'new-order' : 'previous-order', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
    ] } }))
    await visit(page, '/admin/orders')
    const body = page.locator('body')
    const search = page.locator('[data-slot="data-table"]').getByRole('textbox')
    await search.fill('previous search')
    await expect(body).toContainText('previous-order')
    await page.route('**/api/admin/session', route => {
      updated = true
      return route.fulfill({ json: {
        principal: { kind: 'human_owner', actorId: change === 'account' ? 'next' : 'fixture', roles: [], capabilities: ['*'] },
        installedModules: ['commerce', 'media'], canPersist: true, environment: change === 'environment' ? 'live' : 'test', badges: {},
      } })
    })
    await page.route('**/api/admin/session', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
    await switchTabs(page)
    await expect(page.getByRole('status').filter({ hasText: 'Connection unstable' })).toBeVisible({ timeout: 3000 })
    await expect(search).toHaveValue('previous search')
    await expect(body).toContainText('new-order', { timeout: 4000 })
    await expect(search).toHaveValue('')
    await expect(body).not.toContainText('previous-order')
  })
}

test('a failed navigation check cannot authorize another cached page', async ({ page }) => {
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { total: 1, items: [
    { id: 'order', sku: 'private-cached-order', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
  ] } }))
  await visit(page, '/admin/orders')
  const body = page.locator('body')
  await expect(body).toContainText('private-cached-order')
  await page.locator('[data-slot=sidebar-item]').filter({ hasText: 'Subscriptions' }).click()
  await expect(body).not.toContainText('private-cached-order')
  await page.route('**/api/admin/session', route => route.fulfill({ status: 503, json: {} }))
  const cached = await page.evaluateHandle(() => {
    let seen = false
    const observer = new MutationObserver(() => {
      if (document.body.textContent?.includes('private-cached-order')) seen = true
    })
    observer.observe(document.body, { childList: true, characterData: true, subtree: true })
    return () => {
      observer.disconnect()
      return seen
    }
  })
  await page.goBack()
  await expect(page.getByText('Unable to load the admin session.')).toBeVisible({ timeout: 3000 })
  await expect(body).not.toContainText(/private-cached-order|Administrator Access Required/)
  expect(await cached.evaluate(stop => stop())).toBe(false)
  await cached.dispose()
  await page.goForward()
  await expect(page).toHaveURL(/admin\/subscriptions/)
  await expect(page.getByText('Unable to load the admin session.')).toBeVisible({ timeout: 2000 })
  await page.goBack()
  await expect(page).toHaveURL(/admin\/orders/)
  await expect(page.getByText('Unable to load the admin session.')).toBeVisible({ timeout: 2000 })
  await page.unroute('**/api/admin/session')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(body).toContainText('private-cached-order')
})
