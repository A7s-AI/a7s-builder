import { expect, type Page } from '@playwright/test'
import { messages, statusLabel } from '../src/commerce/messages.ts'
import { test } from './fixtures'
import site from '../site.config.json' with { type: 'json' }

test.skip('officialDemo' in site && site.officialDemo === true, 'Self-hosted accounts only.')

async function checkout(page: Page) {
  const space = { accountId: 'personal', kind: 'personal', role: 'owner', scopeVersion: 1, session: 'active' }
  const product = { sku: 'credits-100', amount: 1000, currency: 'USD', kind: 'pack', units: 100, available: true }
  const state = { space, paid: false, checkouts: 0, reads: 0 }
  await page.route('**/api/commerce/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const reply = (json: object) => route.fulfill({ json })
    switch (url.pathname.split('/').pop()) {
      case 'status': return reply({ status: 'ready' })
      case 'account': return reply({ ...space, accounts: [{ ...space, id: space.accountId }] })
      case 'checkout':
        state.checkouts++
        return reply({ order: 'purchased', url: url.origin + '/account?lang=en' })
      case 'billing': {
        expect(request.headers()['x-account-scope']).toBe('personal:' + space.scopeVersion)
        expect(request.headers()['x-account-session']).toBe('active')
        state.reads++
        const order = { ...product, id: 'purchased', provider: 'waffo', created: 1, status: state.paid ? 'paid' : 'open' }
        return reply({ products: [product], orders: state.checkouts ? [order] : [] })
      }
      case 'entitlements': return reply({ units: state.paid ? 100 : 0, subscriptions: [], features: [] })
      default: return route.abort()
    }
  })
  await page.goto('/account')
  await page.locator('#offer-credits-100 button').click()
  await expect(page.locator('#orders summary')).toContainText(statusLabel('en', 'open'))
  await expect(page.getByText(messages.en.pending)).toBeVisible()
  return state
}

test('a delayed Waffo payment updates the order and balance without a second checkout', async ({ page }) => {
  const state = await checkout(page)
  await expect(page.locator('#access strong')).toHaveText('0')
  state.paid = true
  await expect(page.locator('#orders summary')).toContainText(statusLabel('en', 'paid'))
  await expect(page.locator('#access strong')).toHaveText('100')
  await expect(page.getByText(messages.en.pending)).toHaveCount(0)
  expect(state.checkouts).toBe(1)
  expect(await page.evaluate(() => sessionStorage.getItem('starter-checkout:return'))).toBeNull()
})

test('a pending return stops polling and still offers a manual retry', async ({ page }) => {
  await page.clock.install()
  const state = await checkout(page)
  await page.clock.fastForward(46_000)
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('starter-checkout:return'))).toBeNull()
  const reads = state.reads
  await page.clock.fastForward(60_000)
  expect(state.reads).toBe(reads)
  state.paid = true
  await page.locator('.commerce-note button').click()
  await expect(page.locator('#access strong')).toHaveText('100')
  expect(state.checkouts).toBe(1)
})

test('a new account scope does not resume an earlier checkout', async ({ page }) => {
  await page.clock.install()
  const state = await checkout(page)
  state.space.scopeVersion++
  await page.reload()
  await expect(page.locator('#orders summary')).toContainText(statusLabel('en', 'open'))
  await expect(page.getByText(messages.en.pending)).toHaveCount(0)
  const reads = state.reads
  await page.clock.fastForward(60_000)
  expect(state.reads).toBe(reads)
  expect(await page.evaluate(() => sessionStorage.getItem('starter-checkout:return'))).toBeNull()
})
