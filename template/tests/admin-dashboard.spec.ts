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

for (const [path, api] of Object.entries({
  orders: 'orders', users: 'users', subscriptions: 'subscriptions', credits: 'credits/ledger',
  reviews: 'reviews/disputes', 'reviews?tab=legacy': 'reviews', 'reviews?tab=all': 'reviews',
  audit: 'audit', 'media-jobs': 'media-jobs',
})) {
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
