import { expect, type Page } from '@playwright/test'
import { readReport } from '../src/admin/report'
import { host, registration, statsDouble } from './admin-stats'
import { switchTabs, test, withRealTabs } from './fixtures'
import { studioPath } from './studio-entry'

const bootstrapPath = studioPath ?? '/privacy'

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
  if (studioPath) {
    const config = page.waitForResponse('**/api/config')
    await page.goto(baseURL! + studioPath)
    await config
  } else {
    await page.goto(baseURL! + bootstrapPath)
  }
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
  tabTest.setTimeout(120_000)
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
      await expect(table).toHaveCount(0, { timeout: 15_000 })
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
  tabTest.setTimeout(120_000)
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
  await visit(page, bootstrapPath)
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

test('returning to a cached list waits for access after the session window', async ({ page }) => {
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
  await page.evaluate(() => {
    const expired = Date.now() + 55_000
    Date.now = () => expired
  })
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
      await expect(table).toHaveCount(0, { timeout: 5000 })
      expect(await page.locator('input').evaluateAll(fields => fields.some(field => field instanceof HTMLInputElement && field.value === 'private search'))).toBe(false)
    } finally {
      release()
    }
    await expect(page.getByText('Administrator Access Required')).toBeVisible()
  })
}

test('an idle admin page rechecks silent permission loss within a minute', async ({ page }) => {
  test.setTimeout(90_000)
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
  await page.waitForResponse('**/api/admin/session', { timeout: 75_000 })
  expect(Date.now() - start).toBeGreaterThan(50_000)
  await expect(page.getByRole('status').filter({ hasText: 'Connection unstable' })).toBeVisible({ timeout: 3000 })
  await expect(page.locator('body')).toContainText('private-idle')
  await expect(page.getByText('Administrator Access Required')).toBeVisible({ timeout: 3000 })
  expect(Date.now() - start).toBeLessThan(75_000)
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
    // The tab helper can return after the automatic retry. Only hold the
    // successful response, so the real focus event and retry still run.
    let release!: () => void
    const recovery = new Promise<void>(resolve => { release = resolve })
    let retries = 0
    await page.route('**/api/admin/session', async route => {
      retries++
      await recovery
      updated = true
      return route.fulfill({ json: {
        principal: { kind: 'human_owner', actorId: change === 'account' ? 'next' : 'fixture', roles: [], capabilities: ['*'] },
        installedModules: ['commerce', 'media'], canPersist: true, environment: change === 'environment' ? 'live' : 'test', badges: {},
      } })
    })
    await page.route('**/api/admin/session', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
    const warning = page.getByRole('status').filter({ hasText: 'Connection unstable' })
    try {
      await switchTabs(page)
      await expect(warning).toBeVisible({ timeout: 8000 })
      await expect(search).toHaveValue('previous search')
      const pending = await body.textContent()
      expect(pending).toContain('previous-order')
      expect(pending).not.toContain('new-order')
    } finally {
      release()
    }
    await expect(body).toContainText('new-order', { timeout: 10_000 })
    expect(retries).toBeGreaterThanOrEqual(1)
    expect(await warning.count()).toBe(0)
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
  // Start this navigation during a known failure, even with a recent success.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('status').filter({ hasText: 'Connection unstable' })).toBeVisible()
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

for (const age of [54_999, 55_000, 55_001]) {
  test('returning to a cached list rechecks access at ' + age + ' ms', async ({ page }) => {
    // Freeze only the wall clock. The 55-second periodic check must not race the navigation.
    await page.evaluate(() => { Date.now = () => 1_800_000_000_000 })
    await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { total: 1, items: [
      { id: 'order', sku: 'verified-order', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
    ] } }))
    await visit(page, '/admin/orders')
    const table = page.locator('[data-slot="data-table"]')
    await expect(table).toContainText('verified-order')
    const away = page.waitForResponse('**/api/admin/session')
    await page.locator('[data-slot=sidebar-item]').filter({ hasText: 'Subscriptions' }).click()
    await away
    await expect(table).not.toContainText('verified-order')
    await page.evaluate(ms => { Date.now = () => 1_800_000_000_000 + ms }, age)
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/admin/session', async route => {
      await pending
      await route.fulfill({ status: 403, json: {} })
    })
    try {
      const check = page.waitForRequest('**/api/admin/session', { timeout: 6000 })
      await page.goBack()
      await check
      if (age < 55_000) await expect(table).toContainText('verified-order', { timeout: 6000 })
      else {
        await page.waitForTimeout(200)
        await expect(page.locator('body')).not.toContainText('verified-order')
      }
    } finally {
      release()
    }
    await expect(page.getByText('Administrator Access Required')).toBeVisible({ timeout: 6000 })
    await expect(page.locator('body')).not.toContainText('verified-order')
  })
}

test('a cold read starts alongside verification but cannot publish another account’s response', async ({ page }) => {
  await visit(page, '/admin/subscriptions')
  const orders = page.locator('[data-slot=sidebar-item]').filter({ hasText: 'Orders' })
  await expect(orders).toBeVisible()
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/admin/session', async route => {
    await pending
    await route.fulfill({ json: {
      principal: { kind: 'human_rbac', actorId: 'next', roles: [], capabilities: ['admin.subscriptions.read'] },
      installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
    } })
  })
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { total: 1, items: [
    { id: 'order', sku: 'other-account-order', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
  ] } }))
  try {
    const read = page.waitForResponse('**/api/admin/orders?*', { timeout: 6000 })
    await orders.click()
    await read
    await page.waitForTimeout(200)
    await expect(page.locator('body')).not.toContainText('other-account-order')
  } finally {
    release()
  }
  await expect(page.getByText('Administrator Access Required')).toBeVisible({ timeout: 6000 })
  await expect(page.locator('body')).not.toContainText('other-account-order')
})

test('a slower navigation check cannot restore access after a later denial', async ({ page }) => {
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { total: 1, items: [
    { id: 'order', sku: 'prior-order', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
  ] } }))
  await visit(page, '/admin/orders')
  const body = page.locator('body')
  await expect(body).toContainText('prior-order')
  let checks = 0
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/admin/session', async route => {
    if (++checks > 1) return route.fulfill({ status: 401, json: {} })
    await pending
    await route.fallback()
  })
  try {
    await page.locator('[data-slot=sidebar-item]').filter({ hasText: 'Subscriptions' }).click()
    await expect(body).not.toContainText('prior-order', { timeout: 6000 })
    await page.goBack()
    await expect(page.getByText('Administrator Access Required')).toBeVisible({ timeout: 6000 })
    expect(checks).toBeGreaterThanOrEqual(2)
  } finally {
    release()
  }
  await page.waitForTimeout(200)
  await expect(body).not.toContainText('prior-order')
  await expect(page.getByText('Administrator Access Required')).toBeVisible()
})

async function openReply(page: Page, language = 'en') {
  const ticket = {
    id: 'queue', userId: null, subject: 'Local question', category: 'other', priority: 'normal',
    status: 'open', locale: language, hasReplyEmail: false, messageCount: 0, updatedAt: 1750000000,
  }
  await page.route('**/api/admin/tickets?*', route => route.fulfill({ json: { items: [ticket], total: 1 } }))
  await page.route('**/api/admin/tickets/queue', route => route.fulfill({ json: { ticket, messages: [] } }))
  await visit(page, '/admin/tickets?ticket=queue&lang=' + language)
  const input = page.locator('textarea:visible')
  await input.fill('Private response')
  return input
}

for (const lang of ['zh', 'en']) {
  test('an offline ticket reply waits for reconnection and sends once in ' + lang, async ({ page, context }) => {
    const bodies: string[] = []
    await page.route('**/api/admin/tickets/queue/reply', route => {
      bodies.push(route.request().postDataJSON().body)
      return route.fulfill({ json: { emailNotified: false } })
    })
    const input = await openReply(page, lang)
    const send = page.getByRole('button', { name: /Send Reply|发送回复/ })
    await context.setOffline(true)
    try {
      await page.waitForFunction(() => !navigator.onLine)
      await send.click()
      await input.press('Control+Enter')
      await expect(send).toBeDisabled()
      await expect(page.getByText(lang === 'zh' ? '已排队，联网后自动发送，请先不要关闭此页面' : 'Queued. Your reply will send automatically when you’re back online. Please keep this page open.')).toBeVisible({ timeout: 6000 })
      expect(bodies).toEqual([])
    } finally {
      await context.setOffline(false)
    }
    await expect(input).toHaveValue('', { timeout: 8000 })
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(send).toBeDisabled()
    expect(bodies).toEqual(['Private response'])
  })

  test('mobile session retry leaves the environment label visible in ' + lang, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await visit(page, '/admin/orders?lang=' + lang)
    const badge = page.getByText(lang === 'zh' ? '测试环境' : 'TEST', { exact: true })
    await expect(badge).toBeVisible()
    await page.route('**/api/admin/session', route => route.fulfill({ status: 500, json: {} }))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    const status = page.getByRole('status').filter({ hasText: /Connection unstable|连接不稳定/ })
    await expect(status).toBeVisible({ timeout: 6000 })
    const label = (await badge.boundingBox())!
    const notice = (await status.boundingBox())!
    expect(notice.y).toBeGreaterThanOrEqual(label.y + label.height)
    expect(notice.x + notice.width).toBeLessThanOrEqual(360)
  })
}

test('a failed online reply stays editable and never claims to be queued', async ({ page }) => {
  let attempts = 0
  await page.route('**/api/admin/tickets/queue/reply', route => {
    attempts++
    return route.fulfill({ status: 500, json: { message: 'Save failed' } })
  })
  const input = await openReply(page)
  await input.press('Control+Enter')
  await expect(page.locator('[data-sonner-toast]')).toContainText('Save failed')
  await expect(page.getByText(/Queued\./)).toHaveCount(0)
  await expect(input).toHaveValue('Private response')
  await expect(page.getByRole('button', { name: 'Send Reply' })).toBeEnabled()
  expect(attempts).toBe(1)
})

test('a queued reply cannot use a session check started before reconnecting', async ({ page, context }) => {
  let attempts = 0
  await page.route('**/api/admin/tickets/queue/reply', route => {
    attempts++
    return route.fulfill({ json: { emailNotified: false } })
  })
  const input = await openReply(page)
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  let checks = 0
  await page.route('**/api/admin/session', async route => {
    if (++checks === 1) {
      await pending
      return route.fallback()
    }
    return route.fulfill({ json: {
      principal: { kind: 'human_owner', actorId: 'other', displayName: 'Other operator', capabilities: ['*'], roles: [] },
      installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
    } })
  })
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect.poll(() => checks).toBe(1)
    await context.setOffline(true)
    await page.waitForFunction(() => !navigator.onLine)
    await input.press('Control+Enter')
    await expect(page.getByText(/Queued\./)).toBeVisible({ timeout: 6000 })
    await context.setOffline(false)
    await expect(page.locator('body')).toContainText('Other operator', { timeout: 8000 })
    await expect(input).toHaveValue('')
  } finally {
    release()
    await context.setOffline(false)
  }
  expect(attempts).toBe(0)
})

for (const cached of [true, false]) {
  test('a failed provisional navigation hides ' + (cached ? 'cached tickets' : 'a new account’s rows'), async ({ page }) => {
    const body = page.locator('body')
    if (cached) {
      await openReply(page)
      await expect(page.getByRole('dialog')).toBeVisible()
    }
    await visit(page, '/admin/subscriptions')
    await expect(page.getByRole('heading', { name: 'Subscriptions' })).toBeVisible()
    await expect(page.locator('[data-slot=data-table]')).toBeVisible()
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    let reads = 0
    await page.route('**/api/admin/orders?*', route => {
      reads++
      return route.fulfill({ json: { total: 1, items: [
        { id: 'order', sku: 'second-operator-row', buyerId: 'buyer', provider: 'stripe', kind: 'pack', units: 10, status: 'open', created: 1750000000 },
      ] } })
    })
    await page.route('**/api/admin/session', async route => {
      await pending
      await route.fulfill({ status: 500, json: {} })
    })
    const leaked = await page.evaluateHandle(() => {
      let seen = false
      const watch = new MutationObserver(() => {
        if (document.body.textContent?.includes('second-operator-row')) seen = true
      })
      watch.observe(document.body, { subtree: true, childList: true, characterData: true })
      return () => { watch.disconnect(); return seen }
    })
    try {
      const check = page.waitForRequest('**/api/admin/session', { timeout: 6000 })
      await visit(page, cached ? '/admin/tickets?ticket=queue' : '/admin/orders')
      await check
      if (cached) await expect(page.getByRole('dialog')).toBeVisible({ timeout: 6000 })
      else await expect.poll(() => reads, { timeout: 6000 }).toBe(1)
    } finally {
      release()
    }
    await expect(page.getByText('Unable to load the admin session.')).toBeVisible({ timeout: 6000 })
    // Let both the automatic session retry and the list retry deadline pass.
    await page.waitForTimeout(1300)
    await expect(page.locator('[data-slot=app-shell-header], [data-slot=data-table], [role=dialog], textarea')).toHaveCount(0)
    await expect(body).not.toContainText('Local question')
    expect(await leaked.evaluate(stop => stop())).toBe(false)
    expect(reads).toBe(cached ? 0 : 1)
    await page.unroute('**/api/admin/session')
    await page.route('**/api/admin/session', route => cached
      ? route.fulfill({ status: 403, json: {} })
      : route.fulfill({ json: {
        principal: { kind: 'human_owner', actorId: 'second', displayName: 'Second operator', capabilities: ['*'], roles: [] },
        installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
      } }))
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(body).toContainText(cached ? 'Administrator Access Required' : 'Second operator')
    if (!cached) await expect(body).toContainText('second-operator-row')
  })
}

for (const early of [true, false]) {
  test('navigation supersedes an ' + (early ? 'early' : 'overdue') + ' focus response', async ({ page }) => {
    await visit(page, '/admin/subscriptions')
    const orders = page.locator('[data-slot=sidebar-item]').filter({ hasText: 'Orders' })
    await expect(orders).toBeVisible()
    let checks = 0
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/admin/session', async route => {
      if (++checks === 1) {
        await pending
        return route.fallback()
      }
      return route.fulfill({ status: 403, json: {} })
    })
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect.poll(() => checks).toBe(1)
      await orders.click()
      if (early) release()
      await expect(page.getByText('Administrator Access Required')).toBeVisible({ timeout: 6000 })
      expect(checks).toBeGreaterThanOrEqual(2)
    } finally {
      release()
    }
    await page.waitForTimeout(150)
    await expect(page.locator('[data-slot=data-table]')).toHaveCount(0)
  })
}

test('a paused ticket reply survives two unavailable checks after reconnecting', async ({ page, context }) => {
  const input = await openReply(page, 'zh')
  let posts = 0
  const checks: number[] = []
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/admin/tickets/queue/reply', route => {
    posts++
    expect(route.request().postDataJSON().body).toBe('Private response')
    return route.fulfill({ json: { emailNotified: false } })
  })
  await page.route('**/api/admin/session', async route => {
    checks.push(Date.now())
    if (checks.length <= 2) return route.fulfill({ status: 500, json: {} })
    await pending
    await route.fallback()
  })
  try {
    await context.setOffline(true)
    await page.waitForFunction(() => !navigator.onLine)
    await input.press('Control+Enter')
    await expect(page.getByText(/已排队/)).toBeVisible({ timeout: 6000 })
    await context.setOffline(false)
    await expect.poll(() => checks.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(3)
    expect(checks[1] - checks[0]).toBeGreaterThanOrEqual(900)
    expect(checks[2] - checks[1]).toBeGreaterThanOrEqual(1900)
    await expect(page.getByText(/已排队/)).toBeVisible({ timeout: 5000 })
    await expect(input).toHaveValue('Private response')
    expect(posts).toBe(0)
  } finally {
    release()
    await context.setOffline(false)
  }
  await expect(input).toHaveValue('', { timeout: 8000 })
  await expect(page.getByText(/已排队/)).toHaveCount(0)
  expect(posts).toBe(1)
})

test('reconnection bypasses the offline retry deadline and never posts into another account', async ({ page, context }) => {
  const input = await openReply(page, 'zh')
  let posts = 0
  await page.route('**/api/admin/tickets/queue/reply', route => {
    posts++
    return route.fulfill({ json: { emailNotified: false } })
  })
  await page.route('**/api/admin/session', route => route.fulfill({ json: {
    principal: { kind: 'human_owner', actorId: 'changed', displayName: 'Replacement operator', capabilities: ['*'], roles: [] },
    installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
  } }))
  await page.route('**/api/admin/session', route => route.fulfill({ status: 429, headers: { 'Retry-After': '30' }, json: {} }), { times: 1 })
  try {
    await context.setOffline(true)
    await page.waitForFunction(() => !navigator.onLine)
    await input.press('Control+Enter')
    await expect(page.getByText(/已排队/)).toBeVisible({ timeout: 6000 })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByRole('status').filter({ hasText: '连接不稳定' })).toBeVisible({ timeout: 6000 })
  } finally {
    await context.setOffline(false)
  }
  await expect(page.locator('body')).toContainText('Replacement operator', { timeout: 6000 })
  await expect(page.locator('[data-sonner-toast]')).toHaveText('账号已变化，有 1 条回复没有发出')
  await expect(input).toHaveValue('')
  expect(posts).toBe(0)
})

for (const width of [360, 390]) {
  test('mobile retry leaves long titles and controls clear at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await visit(page, '/admin/reviews?lang=en')
    const title = page.locator('[data-slot=app-shell-main] h1').first()
    await expect(title).toBeVisible()
    await page.route('**/api/admin/session', route => route.fulfill({ status: 500, json: {} }))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    const notice = page.getByRole('status').filter({ hasText: 'Connection unstable' })
    await expect(notice).toBeVisible({ timeout: 6000 })
    const overlaps = await notice.evaluate(element => {
      const a = element.getBoundingClientRect()
      return Array.from(document.querySelectorAll('[data-slot=app-shell-header], h1, button')).some(control => {
        const b = control.getBoundingClientRect()
        return Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)
      })
    })
    expect(overlaps).toBe(false)
  })
}

for (const kind of ['reply', 'refund', 'credits'] as const) {
  test(`in-flight ${kind} mutation finishes cleanly without AbortError when navigating into a 500 session check`, async ({ page }) => {
    let writes = 0
    if (kind === 'reply') {
      await page.route('**/api/admin/tickets/queue/reply', async route => {
        writes++
        await new Promise(resolve => setTimeout(resolve, 2500))
        return route.fulfill({ json: { emailNotified: false } })
      })
      const input = await openReply(page, 'zh')
      const sent = page.waitForRequest('**/api/admin/tickets/queue/reply')
      await input.press('Control+Enter')
      await sent
    } else if (kind === 'refund') {
      const order = {
        id: 'ord_inflight_1', accountId: 'acc_1', buyerId: 'usr_1', buyerName: 'Buyer',
        provider: 'stripe', sku: 'pack-100', kind: 'pack', units: 100, minorAmount: 990,
        currency: 'USD', status: 'paid', created: 1750000000, refundableChargeId: 'ch_1', refundClaimStatus: null,
      }
      await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { items: [order], total: 1, page: 1, pageSize: 20 } }))
      await page.route('**/api/admin/orders/ord_inflight_1', route => route.fulfill({ json: {
        order,
        charges: [{ id: 'ch_1', paymentRef: 'pi_1', minorAmount: 990, currency: 'USD', units: 100, refunded: 0, spentUnits: 0, availableUnits: 100 }],
        refunds: [], refundClaims: [],
      } }))
      await page.route('**/api/admin/orders/ord_inflight_1/refund', async route => {
        writes++
        await new Promise(resolve => setTimeout(resolve, 2500))
        return route.fulfill({ json: { status: 'succeeded', refundRef: 're_1', reclaimedUnits: 100, partialReclaimWarning: null } })
      })
      await visit(page, '/admin/orders?lang=zh')
      await page.getByRole('button', { name: '退款', exact: true }).click()
      await expect(page.locator('#confirm-dialog-reason')).toBeVisible({ timeout: 6000 })
      await page.locator('#confirm-dialog-reason').fill('客户申请全额退款')
      await page.locator('#confirm-dialog-phrase').fill('REFUND')
      const sent = page.waitForRequest('**/api/admin/orders/ord_inflight_1/refund')
      await page.getByRole('button', { name: '确认全额退款' }).click()
      await sent
    } else {
      await page.route('**/api/admin/users/usr_1', route => route.fulfill({ json: {
        user: { userId: 'usr_1', displayName: 'Alice', emailFingerprint: 'fp', status: 'active', authKind: 'email', createdAt: 1750000000, isRootOwner: false },
        accounts: [{ accountId: 'acc_1', kind: 'personal', balance: 200, teamName: null }],
        roles: [], subscriptions: [], recentOrders: [], catalogProducts: [], ticketCount: 0,
      } }))
      await page.route('**/api/admin/users/usr_1/timeline?*', route => route.fulfill({ json: { items: [], nextCursor: null } }))
      await page.route('**/api/admin/credits/adjust', async route => {
        writes++
        await new Promise(resolve => setTimeout(resolve, 2500))
        return route.fulfill({ json: { balanceBefore: 200, balanceAfter: 300 } })
      })
      await visit(page, '/admin/users/usr_1?lang=zh')
      await page.getByRole('button', { name: /调整积分/ }).click()
      await page.locator('#credit-reason-input').fill('补偿异常扣款')
      const sent = page.waitForRequest('**/api/admin/credits/adjust')
      await page.getByRole('button', { name: '确认调整' }).click()
      await sent
    }

    await page.route('**/api/admin/session', route => route.fulfill({ status: 500, json: {} }))
    await visit(page, '/admin/subscriptions?lang=zh')
    await expect(page.getByText('无法加载管理员会话。')).toBeVisible({ timeout: 6000 })

    const expectedToast = kind === 'reply' ? /回复已保存/ : kind === 'refund' ? /全额退款成功/ : /积分已调整：200 → 300/
    await expect(page.locator('[data-sonner-toast]')).toContainText(expectedToast, { timeout: 8000 })
    const allText = await page.locator('body').innerText()
    expect(allText).not.toMatch(/signal is aborted|AbortError/i)
    expect(writes).toBe(1)
  })
}

test('failed in-flight ticket reply keeps draft intact when returning after a 500 session check', async ({ page }) => {
  let writes = 0
  await page.route('**/api/admin/tickets/queue/reply', async route => {
    writes++
    await new Promise(resolve => setTimeout(resolve, 1200))
    return route.fulfill({ status: 500, json: { message: '上游保存失败' } })
  })
  const input = await openReply(page, 'zh')
  const sent = page.waitForRequest('**/api/admin/tickets/queue/reply')
  await input.press('Control+Enter')
  await sent
  await page.route('**/api/admin/session', route => route.fulfill({ status: 500, json: {} }))
  await visit(page, '/admin/subscriptions?lang=zh')
  await expect(page.getByText('无法加载管理员会话。')).toBeVisible({ timeout: 6000 })
  await expect(page.locator('[data-sonner-toast]')).toContainText('上游保存失败', { timeout: 8000 })
  expect(await page.locator('body').innerText()).not.toMatch(/signal is aborted|AbortError/i)
  await page.unroute('**/api/admin/session')
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await visit(page, '/admin/tickets?ticket=queue&lang=zh')
  await expect(page.locator('textarea:visible')).toHaveValue('Private response', { timeout: 6000 })
  expect(writes).toBe(1)
})

test('offline queued reply blocks switching to unvisited/visited pages, back navigation, and refresh until sent online', async ({ page, context }) => {
  const bodies: string[] = []
  await page.route('**/api/admin/tickets/queue/reply', route => {
    bodies.push(route.request().postDataJSON().body)
    return route.fulfill({ json: { emailNotified: false } })
  })
  // Visit /admin/orders first so it is an already-loaded route chunk, while /admin/audit remains unvisited.
  await visit(page, '/admin/orders?lang=zh')
  await expect(page.locator('[data-slot=data-table]')).toBeVisible({ timeout: 6000 })
  await openReply(page, 'zh')
  const startOrigin = await page.evaluate(() => performance.timeOrigin)
  const blockedNotice = '现在没有联网，有回复等待发送，联网后再切换页面'

  // Control: without any queued reply, navigating while offline still works like v1.5.0.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 6000 })
  await context.setOffline(true)
  try {
    await page.waitForFunction(() => !navigator.onLine)
    await page.locator('[data-slot=sidebar-item]').filter({ hasText: '订单与退款' }).click()
    await expect(page).toHaveURL(/\/admin\/orders/, { timeout: 6000 })
    await expect(page.locator('[data-sonner-toast]').filter({ hasText: blockedNotice })).toHaveCount(0)
    expect(await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    })).toBe(false)
    await page.goBack()
    await expect(page).toHaveURL(/\/admin\/tickets/, { timeout: 6000 })

    // Open ticket drawer and queue an offline reply.
    await page.getByText('Local question').click()
    const input = page.locator('textarea:visible')
    await expect(input).toBeVisible({ timeout: 6000 })
    await input.fill('Private response')
    await input.press('Control+Enter')
    await expect(page.getByText(/已排队/)).toBeVisible({ timeout: 6000 })

    // Close the ticket drawer (same route) so the sidebar is directly clickable.
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 6000 })

    // 1. Unvisited page (audit) must be blocked before chunk load, without reload.
    const auditRequests: string[] = []
    const trackAudit = (req: { url: () => string }) => {
      if (/\/audit/i.test(req.url())) auditRequests.push(req.url())
    }
    page.on('request', trackAudit)
    try {
      await page.locator('[data-slot=sidebar-item]').filter({ hasText: '审计日志' }).click()
      await page.waitForTimeout(300)
      await expect(page).toHaveURL(/\/admin\/tickets/, { timeout: 6000 })
      await expect(page.locator('[data-sonner-toast]')).toContainText(blockedNotice, { timeout: 6000 })
      expect(auditRequests).toEqual([])
    } finally {
      page.off('request', trackAudit)
    }

    // 2. Previously visited page (orders) must also be blocked.
    await page.locator('[data-slot=sidebar-item]').filter({ hasText: '订单与退款' }).click()
    await expect(page).toHaveURL(/\/admin\/tickets/, { timeout: 6000 })
    await expect(page.locator('[data-sonner-toast]')).toContainText(blockedNotice, { timeout: 6000 })

    // 3. Browser back navigation (back to /admin/orders) must be blocked and keep the reply queued.
    await page.evaluate(() => window.history.back())
    await page.waitForTimeout(300)
    await expect(page).toHaveURL(/\/admin\/tickets/, { timeout: 6000 })

    // 4. Browser refresh/close must trigger native beforeunload protection.
    expect(await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    })).toBe(true)
    expect(bodies).toEqual([])
  } finally {
    await context.setOffline(false)
  }

  // 5. Reconnecting sends the queued reply automatically exactly once without full-page reload.
  await expect.poll(() => bodies.length, { timeout: 8000 }).toBe(1)
  expect(bodies).toEqual(['Private response'])
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(startOrigin)

  // 6. Once queue drains, navigation and beforeunload restrictions release immediately.
  await expect.poll(() => page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }), { timeout: 6000 }).toBe(false)
  await page.locator('[data-slot=sidebar-item]').filter({ hasText: '订单与退款' }).click()
  await expect(page).toHaveURL(/\/admin\/orders/, { timeout: 6000 })
})

for (const transition of ['sign-out', 'switch-admin', 'switch-no-perm', 'switch-env'] as const) {
  test(`stale in-flight refund never leaks business details after ${transition}`, async ({ page }) => {
    let writes = 0
    let releaseWrite!: () => void
    const pendingWrite = new Promise<void>(resolve => { releaseWrite = resolve })
    const order = {
      id: 'ord_iso_1', accountId: 'acc_1', buyerId: 'usr_1', buyerName: 'Buyer',
      provider: 'stripe', sku: 'pack-100', kind: 'pack', units: 100, minorAmount: 9900,
      currency: 'USD', status: 'paid', created: 1750000000, refundableChargeId: 'ch_iso_1', refundClaimStatus: null,
    }
    await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { items: [order], total: 1, page: 1, pageSize: 20 } }))
    await page.route('**/api/admin/orders/ord_iso_1', route => route.fulfill({ json: {
      order,
      charges: [{ id: 'ch_iso_1', paymentRef: 'pi_iso_1', minorAmount: 9900, currency: 'USD', units: 100, refunded: 0, spentUnits: 0, availableUnits: 100 }],
      refunds: [], refundClaims: [],
    } }))
    await page.route('**/api/admin/orders/ord_iso_1/refund', async route => {
      writes++
      await pendingWrite
      return route.fulfill({ json: { status: 'succeeded', refundRef: 're_secret_999', reclaimedUnits: 88, partialReclaimWarning: null } })
    })
    await visit(page, '/admin/orders?lang=zh')
    await page.getByRole('button', { name: '退款', exact: true }).click()
    await expect(page.locator('#confirm-dialog-reason')).toBeVisible({ timeout: 6000 })
    await page.locator('#confirm-dialog-reason').fill('跨账号隔离测试退款')
    await page.locator('#confirm-dialog-phrase').fill('REFUND')
    const sent = page.waitForRequest('**/api/admin/orders/ord_iso_1/refund')
    await page.getByRole('button', { name: '确认全额退款' }).click()
    await sent

    await page.route('**/api/admin/session', route => {
      if (transition === 'sign-out') return route.fulfill({ status: 401, json: {} })
      if (transition === 'switch-no-perm') {
        return route.fulfill({ json: {
          principal: { kind: 'human_rbac', actorId: 'viewer_only', displayName: 'Viewer Only', capabilities: ['admin.subscriptions.read'], roles: ['viewer'] },
          installedModules: ['commerce'], canPersist: true, environment: 'test', badges: {},
        } })
      }
      return route.fulfill({ json: {
        principal: {
          kind: 'human_owner',
          actorId: transition === 'switch-admin' ? 'second_admin' : 'fixture',
          displayName: transition === 'switch-admin' ? 'Second Admin' : 'Fixture Admin',
          capabilities: ['*'], roles: [],
        },
        installedModules: ['commerce', 'media'], canPersist: true,
        environment: transition === 'switch-env' ? 'live' : 'test', badges: {},
      } })
    })

    try {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      const neutral = '账号或权限已变化，有 1 项操作的结果没有显示，请到对应页面确认'
      await expect(page.locator('[data-sonner-toast]').filter({ hasText: neutral })).toHaveCount(1, { timeout: 6000 })
      if (transition === 'sign-out' || transition === 'switch-no-perm') {
        await expect(page.getByText('需要管理员权限')).toBeVisible({ timeout: 6000 })
      } else if (transition === 'switch-admin') {
        await expect(page.locator('body')).toContainText('Second Admin', { timeout: 6000 })
      } else {
        await expect(page.getByText('正式环境', { exact: true })).toBeVisible({ timeout: 6000 })
      }
    } finally {
      releaseWrite()
    }
    await page.waitForTimeout(400)
    const bodyText = await page.locator('body').innerText()
    expect(bodyText).not.toMatch(/re_secret_999|全额退款成功|已自动回收 88/)
    expect(writes).toBe(1)
  })
}

for (const scenario of ['refund-fail', 'credits', 'role', 'reply-401'] as const) {
  test(`stale in-flight ${scenario} isolates old results and 401s without wiping new admin draft`, async ({ page }) => {
    let writes = 0
    let releaseWrite!: () => void
    const pendingWrite = new Promise<void>(resolve => { releaseWrite = resolve })
    const ticket = {
      id: 'queue', userId: null, subject: 'Active ticket', category: 'other', priority: 'normal',
      status: 'open', locale: 'zh', hasReplyEmail: false, messageCount: 0, updatedAt: 1750000000,
    }
    await page.route('**/api/admin/tickets?*', route => route.fulfill({ json: { items: [ticket], total: 1 } }))
    await page.route('**/api/admin/tickets/queue', route => route.fulfill({ json: { ticket, messages: [] } }))

    if (scenario === 'refund-fail') {
      const order = {
        id: 'ord_fail_1', accountId: 'acc_1', buyerId: 'usr_1', buyerName: 'Buyer',
        provider: 'stripe', sku: 'pack-100', kind: 'pack', units: 100, minorAmount: 9900,
        currency: 'USD', status: 'paid', created: 1750000000, refundableChargeId: 'ch_f1', refundClaimStatus: null,
      }
      await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { items: [order], total: 1, page: 1, pageSize: 20 } }))
      await page.route('**/api/admin/orders/ord_fail_1', route => route.fulfill({ json: {
        order,
        charges: [{ id: 'ch_f1', paymentRef: 'pi_f1', minorAmount: 9900, currency: 'USD', units: 100, refunded: 0, spentUnits: 0, availableUnits: 100 }],
        refunds: [], refundClaims: [],
      } }))
      await page.route('**/api/admin/orders/ord_fail_1/refund', async route => {
        writes++
        await pendingWrite
        return route.fulfill({ status: 422, json: { error: 'refund_failed', message: 'Gateway rejected buyer-secret@example.com ($99.00)' } })
      })
      await visit(page, '/admin/orders?lang=zh')
      await page.getByRole('button', { name: '退款', exact: true }).click()
      await expect(page.locator('#confirm-dialog-reason')).toBeVisible({ timeout: 6000 })
      await page.locator('#confirm-dialog-reason').fill('退款失败隔离验证')
      await page.locator('#confirm-dialog-phrase').fill('REFUND')
      const sent = page.waitForRequest('**/api/admin/orders/ord_fail_1/refund')
      await page.getByRole('button', { name: '确认全额退款' }).click()
      await sent
    } else if (scenario === 'credits' || scenario === 'role') {
      await page.route('**/api/admin/users/usr_iso', route => route.fulfill({ json: {
        user: { userId: 'usr_iso', displayName: 'Alice', emailFingerprint: 'fp', status: 'active', authKind: 'email', createdAt: 1750000000, isRootOwner: false },
        accounts: [{ accountId: 'acc_iso', kind: 'personal', balance: 200, teamName: null }],
        roles: [], subscriptions: [], recentOrders: [], catalogProducts: [], ticketCount: 0,
      } }))
      await page.route('**/api/admin/users/usr_iso/timeline?*', route => route.fulfill({ json: { items: [], nextCursor: null } }))
      await page.route('**/api/admin/rbac/roles', route => route.fulfill({ json: {
        roles: [{ id: 'role_sup', code: 'support', name: 'Support Agent', status: 'active' }],
      } }))
      if (scenario === 'credits') {
        await page.route('**/api/admin/credits/adjust', async route => {
          writes++
          await pendingWrite
          return route.fulfill({ json: { balanceBefore: 200, balanceAfter: 375 } })
        })
        await visit(page, '/admin/users/usr_iso?lang=zh')
        await page.getByRole('button', { name: /调整积分/ }).click()
        await page.locator('#credit-delta-input').fill('175')
        await page.locator('#credit-reason-input').fill('跨账号积分调整隔离')
        const sent = page.waitForRequest('**/api/admin/credits/adjust')
        await page.getByRole('button', { name: '确认调整' }).click()
        await sent
      } else {
        await page.route('**/api/admin/users/usr_iso/roles', async route => {
          writes++
          await pendingWrite
          return route.fulfill({ json: { ok: true } })
        })
        await visit(page, '/admin/users/usr_iso?lang=zh')
        const roleSelect = page.locator('select').filter({ hasText: 'Support Agent' })
        await expect(roleSelect).toBeVisible({ timeout: 6000 })
        await roleSelect.selectOption('role_sup')
        const sent = page.waitForRequest('**/api/admin/users/usr_iso/roles')
        await page.getByRole('button', { name: '添加', exact: true }).click()
        await sent
      }
    } else {
      await page.route('**/api/admin/tickets/queue/reply', async route => {
        writes++
        await pendingWrite
        return route.fulfill({ status: 401, json: { error: 'unauthorized', status: 'denied', message: 'Old session expired' } })
      })
      const input = await openReply(page, 'zh')
      const sent = page.waitForRequest('**/api/admin/tickets/queue/reply')
      await input.press('Control+Enter')
      await sent
    }

    // Switch to a second admin via account-changed event while the previous write is still in flight.
    await page.route('**/api/admin/session', route => route.fulfill({ json: {
      principal: { kind: 'human_owner', actorId: 'second_operator', displayName: 'Second Operator', capabilities: ['*'], roles: [] },
      installedModules: ['commerce', 'media'], canPersist: true, environment: 'test', badges: {},
    } }))
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('starter:account-changed')))
      const neutral = '账号或权限已变化，有 1 项操作的结果没有显示，请到对应页面确认'
      await expect(page.locator('[data-sonner-toast]').filter({ hasText: neutral })).toHaveCount(1, { timeout: 6000 })
      await expect(page.locator('body')).toContainText('Second Operator', { timeout: 6000 })

      // New admin opens ticket and starts typing a fresh draft before the stale write completes.
      await visit(page, '/admin/tickets?ticket=queue&lang=zh')
      const newInput = page.locator('textarea:visible')
      await expect(newInput).toBeVisible({ timeout: 6000 })
      await newInput.fill('New operator draft')
    } finally {
      releaseWrite()
    }

    await page.waitForTimeout(400)
    const bodyText = await page.locator('body').innerText()
    expect(bodyText).not.toMatch(/buyer-secret@example\.com|\$99\.00|200 → 375|角色已授予|Old session expired|需要管理员权限/)
    await expect(page.locator('textarea:visible')).toHaveValue('New operator draft')
    expect(writes).toBe(1)
  })
}

test('consecutive account transitions clear business toasts while preserving stale-write and discarded-reply notices', async ({ page, context }) => {
  let statusCalls = 0
  let releasePendingStatus!: () => void
  const pendingStatus = new Promise<void>(resolve => { releasePendingStatus = resolve })
  const ticket = {
    id: 'queue', userId: null, subject: 'Active ticket', category: 'other', priority: 'normal',
    status: 'open', locale: 'zh', hasReplyEmail: false, messageCount: 0, updatedAt: 1750000000,
  }
  await page.route('**/api/admin/tickets?*', route => route.fulfill({ json: { items: [ticket], total: 1 } }))
  await page.route('**/api/admin/tickets/queue', async route => {
    if (route.request().method() === 'PATCH') {
      statusCalls++
      if (statusCalls === 1) {
        ticket.status = 'pending'
        return route.fulfill({ json: { ok: true } })
      }
      await pendingStatus
      return route.fulfill({ json: { ok: true } })
    }
    return route.fulfill({ json: { ticket, messages: [] } })
  })
  await page.route('**/api/admin/tickets/queue/reply', route => route.fulfill({ json: { emailNotified: false } }))

  await visit(page, '/admin/tickets?ticket=queue&lang=zh')
  const statusSelect = page.getByLabel('更新工单状态')
  await expect(statusSelect).toBeVisible({ timeout: 6000 })

  // 1. Trigger a business toast ("工单状态已更新").
  await statusSelect.selectOption('pending')
  const businessToast = page.locator('[data-sonner-toast]').filter({ hasText: '工单状态已更新' })
  await expect(businessToast).toHaveCount(1, { timeout: 6000 })

  // 2. Start a second status mutation that stays in flight across the transition.
  const pendingReq = page.waitForRequest(req => req.url().includes('/api/admin/tickets/queue') && req.method() === 'PATCH')
  await statusSelect.selectOption('resolved')
  await pendingReq

  // 3. Queue an offline reply and prepare the signed-out session mock before reconnecting.
  let currentAdmin: 'signed-out' | 'second' = 'signed-out'
  const replyInput = page.locator('textarea:visible')
  await replyInput.fill('Queued offline reply before double transition')
  const staleNotice = page.locator('[data-sonner-toast]').filter({
    hasText: '账号或权限已变化，有 1 项操作的结果没有显示，请到对应页面确认',
  })
  const discardedReplyNotice = page.locator('[data-sonner-toast]').filter({
    hasText: '账号已变化，有 1 条回复没有发出',
  })

  try {
    await context.setOffline(true)
    await page.waitForFunction(() => !navigator.onLine)
    await replyInput.press('Control+Enter')
    await expect(page.getByText(/已排队/)).toBeVisible({ timeout: 6000 })

    // 4. First account transition (e.g. another tab signs out -> 401) while still offline so the queued reply is discarded, not sent.
    await page.route('**/api/admin/session', route => {
      if (currentAdmin === 'signed-out') return route.fulfill({ status: 401, json: {} })
      return route.fulfill({ json: {
        principal: { kind: 'human_owner', actorId: 'second_admin', displayName: 'Second Admin', capabilities: ['*'], roles: [] },
        installedModules: ['commerce', 'media'], canPersist: true, environment: 'test', badges: {},
      } })
    })
    await page.evaluate(() => window.dispatchEvent(new Event('starter:account-changed')))
    await context.setOffline(false)
    await expect(businessToast).toHaveCount(0, { timeout: 6000 })
    await expect(staleNotice).toHaveCount(1, { timeout: 6000 })
    await expect(discardedReplyNotice).toHaveCount(1, { timeout: 6000 })
    await expect(page.getByText('需要管理员权限')).toBeVisible({ timeout: 6000 })

    // 5. Second consecutive transition (another tab signs in as Second Admin) must keep both system notices intact.
    currentAdmin = 'second'
    await page.evaluate(() => window.dispatchEvent(new Event('starter:account-changed')))
    await expect(page.locator('body')).toContainText('Second Admin', { timeout: 6000 })
    await expect(staleNotice).toHaveCount(1, { timeout: 6000 })
    await expect(discardedReplyNotice).toHaveCount(1, { timeout: 6000 })
    await expect(businessToast).toHaveCount(0)
  } finally {
    await context.setOffline(false)
    releasePendingStatus()
  }
})
