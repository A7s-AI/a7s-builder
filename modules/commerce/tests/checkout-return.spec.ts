import { expect, type Page } from '@playwright/test'
import { messages, statusLabel } from '../src/commerce/messages.ts'
import { settingsCopy } from '../src/commerce/settings-copy.ts'
import { test } from './fixtures'
import site from '../site.config.json' with { type: 'json' }

test.skip('officialDemo' in site && site.officialDemo === true, 'Self-hosted accounts only.')

const marker = (page: Page) => page.evaluate(() => sessionStorage.getItem('starter-checkout:return'))
const retry = (page: Page) => page.locator('.commerce-note button').filter({ hasText: settingsCopy.en.retry })
const balance = (page: Page) => page.locator('#access strong').first()
const delays = [2000, 4000, 7000, 11000, 15000]

async function checkout(page: Page, { subscription = false, paidOnReturn = false, canGoogle = false } = {}) {
  const now = Date.now()
  await page.clock.install({ time: now })
  await page.clock.pauseAt(now + 60_000)
  const space = { accountId: 'personal', kind: 'personal', role: 'owner', scopeVersion: 1, session: 'active' }
  const product = { sku: subscription ? 'pro-monthly' : 'credits-100', kind: subscription ? 'subscription' : 'pack',
    amount: 1000, currency: 'USD', units: 100, available: true }
  const state = { space, paid: paidOnReturn, activated: false, checkouts: 0, reads: 0, accessReads: 0, failAccess: false }
  await page.route('**/api/commerce/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const reply = (json: object) => route.fulfill({ json })
    const order = { ...product, id: 'purchased', provider: 'waffo', created: 1, status: state.paid ? 'paid' : 'open',
      subscriptionStatus: state.activated ? 'active' : null }
    switch (url.pathname.split('/').pop()) {
      case 'status': return reply({ status: 'ready', canGoogle })
      case 'account': {
        const settings = { profile: { name: '', lowBalance: false, revision: 0 }, method: 'email', emailVerified: true,
          sessions: [], blockingSubscriptions: state.activated ? [order] : [] }
        return reply({ ...space, accounts: [{ ...space, id: space.accountId }], settings: url.searchParams.has('settings') ? settings : undefined })
      }
      case 'checkout':
        state.checkouts++
        return reply({ order: order.id, url: url.origin + '/account?lang=en' })
      case 'billing':
        expect(request.headers()['x-account-scope']).toBe('personal:' + space.scopeVersion)
        expect(request.headers()['x-account-session']).toBe(space.session)
        if (state.checkouts) state.reads++
        return reply({ products: [product], orders: state.checkouts ? [order] : [] })
      case 'entitlements': {
        if (state.checkouts) state.accessReads++
        if (state.failAccess) return route.fulfill({ status: 503, json: { error: 'unavailable' } })
        // An unrelated active subscription and positive balance cannot confirm this order.
        const subscriptions = subscription ? ['another-order', ...(state.activated ? [order.id] : [])] : []
        const credited = subscription ? state.activated : state.paid && state.accessReads > 1
        return reply({ units: (subscription ? 25 : 0) + (credited ? 100 : 0), subscriptions, features: [] })
      }
      default: return route.abort()
    }
  })
  await page.goto('/account')
  await page.locator('#offer-' + product.sku + ' button').click()
  await expect(page.locator('#orders summary')).toContainText(statusLabel('en', paidOnReturn ? 'paid' : 'open'))
  if (!paidOnReturn) await expect(page.getByText(messages.en.pending)).toBeVisible()
  return state
}

// Advancing the whole deadline at once skips all intermediate network responses.
async function tick(page: Page, delay: number, path = 'billing') {
  const response = page.waitForResponse('**/api/commerce/' + path, { timeout: 5000 })
  await page.clock.fastForward(delay)
  await (await response).finished()
  // Let the browser consume the body and schedule its next timeout before moving the clock.
  await page.clock.runFor(0)
}

function visibility(page: Page, hidden: boolean) {
  return page.evaluate(value => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: value ? 'hidden' : 'visible' })
    Object.defineProperty(document, 'hidden', { configurable: true, value })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
}

test('a delayed Waffo payment updates in place without newer AbortSignal helpers', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', error => errors.push(error))
  await page.addInitScript(() => {
    for (const method of ['any', 'timeout']) Object.defineProperty(AbortSignal, method, { value: undefined })
  })
  const state = await checkout(page)
  await expect(balance(page)).toHaveText('0')
  state.paid = true
  await tick(page, 2000)
  await expect(page.locator('#orders summary')).toContainText(statusLabel('en', 'paid'))
  await expect(balance(page)).toHaveText('100')
  await expect(page.getByText(messages.en.pending)).toHaveCount(0)
  expect(state.checkouts).toBe(1)
  expect(await marker(page)).toBeNull()
  expect(errors).toEqual([])
})

test('five pending reads at 2, 6, 13, 24 and 39 seconds stop, but manual retry still works', async ({ page }) => {
  const state = await checkout(page)
  expect(state.reads).toBe(1)
  for (const [index, delay] of delays.entries()) {
    await tick(page, delay)
    expect(state.reads).toBe(index + 2)
  }
  await page.clock.fastForward(60_000)
  expect(state.reads).toBe(6)
  expect(await marker(page)).toBeNull()
  state.paid = true
  await retry(page).click()
  await expect(balance(page)).toHaveText('100')
  expect(state.reads).toBe(7)
  expect(state.checkouts).toBe(1)
})

test('a failed Google link leaves payment retry available after the background deadline', async ({ page }) => {
  const state = await checkout(page, { canGoogle: true })
  await page.route('**/api/commerce/auth/google/link', route => route.fulfill({
    json: { url: '/account?lang=en&returnTo=%2Faccount%23sessions&auth=failed' },
  }))
  await page.getByLabel(settingsCopy.en.linkGoogle).fill('customer@example.com')
  await page.getByRole('button', { name: settingsCopy.en.linkGoogle }).click()
  await expect(page.getByText(messages.en.invalid)).toBeVisible()
  await expect(page.getByText(messages.en.pending)).toBeVisible()
  const name = page.locator('#profile input:not([type=checkbox])')
  await name.fill('Draft')
  const reads = state.reads
  await visibility(page, true)
  await page.clock.fastForward(60_000)
  expect(await marker(page)).toBeNull()
  state.paid = true
  await visibility(page, false)
  await expect(page.locator('#orders summary')).toContainText(statusLabel('en', 'open'))
  await expect(balance(page)).toHaveText('0')
  await retry(page).click()
  await expect(page.locator('#orders summary')).toContainText(statusLabel('en', 'paid'))
  await expect(balance(page)).toHaveText('100')
  await expect(page.getByText(messages.en.pending)).toHaveCount(0)
  await expect(page.getByText(messages.en.invalid)).toBeVisible()
  await expect(name).toHaveValue('Draft')
  expect(state.reads).toBe(reads + 1)
  expect(state.checkouts).toBe(1)
})

test('subscription payment and activation arrive on separate polls', async ({ page }) => {
  const state = await checkout(page, { subscription: true })
  state.paid = true
  await tick(page, 2000, 'account?settings=1')
  await expect(page.locator('#orders summary')).toContainText(statusLabel('en', 'paid'))
  await expect(balance(page)).toHaveText('25')
  await expect(retry(page)).toBeVisible()
  state.activated = true
  await tick(page, 4000)
  await expect(page.locator('#access strong')).toHaveText(['125', '2'])
  await expect(page.locator('#delete-account article code')).toHaveText('purchase')
  await expect(retry(page)).toHaveCount(0)
  expect(await marker(page)).toBeNull()
})

test('activation refreshes the period and credits in an expanded paid order', async ({ page }) => {
  const state = await checkout(page, { subscription: true })
  state.paid = true
  await tick(page, 2000, 'account?settings=1')
  await expect(page.locator('#orders summary')).toContainText(statusLabel('en', 'paid'))
  await page.route('**/api/commerce/charges?id=purchased', route => route.fulfill({
    json: [{ amount: 1000, currency: 'USD', refunded: 0, held: 0, spent: 0,
      units: state.activated ? 100 : 0, starts: state.activated ? 1736942400 : null, expires: state.activated ? 1739620800 : null }],
  }))
  await page.locator('#orders summary').click()
  const charge = page.locator('#orders details[open] .commerce-charge')
  await expect(charge).toBeVisible()
  await expect(charge.locator('p')).toHaveCount(0)
  state.activated = true
  await tick(page, 4000)
  await expect(charge.locator('p').first()).toContainText(/2025 – .*2025/)
  await expect(charge).toContainText(settingsCopy.en.credits + ' 100')
})

test('a first paid billing response repairs an earlier stale entitlements snapshot', async ({ page }) => {
  const state = await checkout(page, { paidOnReturn: true })
  await expect(balance(page)).toHaveText('100')
  expect(state.accessReads).toBe(2)
  expect(state.reads).toBe(1)
  expect(await marker(page)).toBeNull()
})

test('a failed final entitlement read preserves the confirmed bill and manual retry', async ({ page }) => {
  const state = await checkout(page)
  for (const delay of delays.slice(0, -1)) await tick(page, delay)
  state.paid = true
  state.failAccess = true
  await tick(page, 15000, 'entitlements')
  await expect(page.locator('#orders summary')).toContainText(statusLabel('en', 'paid'))
  await expect(balance(page)).toHaveText('0')
  state.failAccess = false
  await retry(page).click()
  await expect(balance(page)).toHaveText('100')
})

test('manual retry preserves drafts and does not abort an in-flight profile save', async ({ page }) => {
  const state = await checkout(page)
  const name = page.locator('#profile input:not([type=checkbox])')
  await name.fill('Draft')
  await retry(page).click()
  await expect.poll(() => state.reads).toBe(2)
  await expect(name).toHaveValue('Draft')

  let release!: () => void
  const saving = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/commerce/profile', async route => {
    await saving
    await route.fulfill({ json: { ...route.request().postDataJSON(), revision: 1 } })
  })
  const requested = page.waitForRequest('**/api/commerce/profile')
  await page.locator('#profile button').click()
  await requested
  try {
    state.paid = true
    await retry(page).click()
    await expect(balance(page)).toHaveText('100')
    await expect(name).toBeDisabled()
  } finally {
    release()
  }
  await expect(page.locator('#profile [role=status]')).toHaveText(settingsCopy.en.saved)
  await expect(name).toHaveValue('Draft')
})

for (const changed of ['scope', 'session']) {
  test('a different ' + changed + ' cannot resume an earlier checkout', async ({ page }) => {
    const state = await checkout(page)
    if (changed === 'scope') state.space.scopeVersion++
    else state.space.session = 'another-session'
    await page.reload()
    await expect(page.locator('#orders summary')).toContainText(statusLabel('en', 'open'))
    await expect(retry(page)).toHaveCount(0)
    const reads = state.reads
    await page.clock.fastForward(60_000)
    expect(state.reads).toBe(reads)
    expect(await marker(page)).toBeNull()
  })
}

test('hiding the tab cancels an in-flight read and resumes the remaining budget', async ({ page }) => {
  const state = await checkout(page)

  const path = '**/api/commerce/billing'
  const started = page.waitForRequest(path)
  const failed = page.waitForEvent('requestfailed', { predicate: request => request.url().endsWith('/billing'), timeout: 5000 })
  await page.route(path, async route => {
    await failed
    await route.abort()
  }, { times: 1 })
  await page.clock.fastForward(2000)
  await started
  await visibility(page, true)
  await failed
  await page.clock.fastForward(5000)
  expect(state.reads).toBe(1)
  await visibility(page, false)
  for (const delay of delays.slice(1)) await tick(page, delay)
  expect(state.reads).toBe(5)
  await expect.poll(() => marker(page)).toBeNull()
})
