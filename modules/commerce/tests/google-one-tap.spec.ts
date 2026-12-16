import { expect, type Page } from '@playwright/test'
import { messages } from '../src/commerce/messages.ts'
import { test } from './fixtures'
import site from '../site.config.json' with { type: 'json' }

test.skip('officialDemo' in site && site.officialDemo === true, 'Self-hosted accounts only.')

const gis = `
  const panel = document.createElement('div')
  const button = (target, label, action) => {
    const node = document.createElement('button')
    node.textContent = label
    node.onclick = action
    target.append(node)
  }
  const accept = () => options.callback({ credential: 'signed-credential' })
  let options
  window.google = { accounts: { id: {
    initialize(config) {
      const log = document.documentElement.dataset
      log.initializations = String(Number(log.initializations || 0) + 1)
      options = config
    },
    prompt() {
      const log = document.documentElement.dataset
      log.prompts = String(Number(log.prompts || 0) + 1)
      log.config = [options.client_id, options.nonce, !!options.auto_select].join(',')
      // Even duplicate delivery must consume a single nonce only once.
      button(panel, 'Accept One Tap', () => { accept(); accept() })
      button(panel, 'Dismiss One Tap', () => panel.remove())
      document.body.prepend(panel)
    },
    cancel() { panel.remove() },
    renderButton(node) { button(node, 'Google sign-in', accept) },
  } } }
`

async function openLogin(page: Page, mode: 'enabled' | 'disabled' | 'blocked' | 'authenticated') {
  const calls = { scripts: 0, starts: 0, credentials: [] as unknown[] }
  const googleOneTapClientId = mode === 'disabled' ? undefined : 'client.apps.googleusercontent.com'
  const space = { id: 'personal', kind: 'personal', role: 'owner' }
  let signedIn = mode === 'authenticated'
  await page.route('https://accounts.google.com/gsi/client*', route => {
    calls.scripts++
    return mode === 'blocked' ? route.abort() : route.fulfill({ contentType: 'application/javascript', body: gis })
  })
  await page.route('**/api/commerce/**', route => {
    const request = route.request()
    const reply = (json: object, status = 200) => route.fulfill({ json, status })
    switch (new URL(request.url()).pathname.slice('/api/commerce/'.length)) {
      case 'status': return reply({ status: 'ready', canEmail: true, googleOneTapClientId })
      case 'account': return signedIn
        ? reply({ ...space, accountId: space.id, scopeVersion: 1, accounts: [space] })
        : reply({ error: 'sign_in_required' }, 401)
      case 'entitlements': return reply({ units: 0, features: [], subscriptions: [] })
      case 'billing': return reply({ products: [], orders: [] })
      case 'google/one-tap/start':
        calls.starts++
        expect(request.postDataJSON()).toEqual({})
        return reply({ nonce: 'server-nonce' })
      case 'google/one-tap':
        calls.credentials.push(request.postDataJSON())
        signedIn = true
        return reply({ signedIn })
      case 'login': return reply({ accepted: true }, 202)
      default: return route.abort()
    }
  })
  await page.goto('/account?lang=en&returnTo=%2Faccount%23orders')
  return calls
}

test('One Tap prompts once and returns the signed-in user to their orders', async ({ page }) => {
  const calls = await openLogin(page, 'enabled')
  await expect(page.getByRole('button', { name: 'Google sign-in' })).toBeVisible()
  await page.getByRole('button', { name: 'Accept One Tap' }).click()
  await expect(page.getByRole('button', { name: messages.en.signOut })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Accept One Tap' })).toHaveCount(0)
  await expect(page).toHaveURL(/#orders$/)
  await expect(page.locator('html')).toHaveAttribute('data-config', 'client.apps.googleusercontent.com,server-nonce,false')
  await expect(page.locator('html')).toHaveAttribute('data-prompts', '1')
  expect(calls).toEqual({ scripts: 1, starts: 1, credentials: [{ credential: 'signed-credential', nonce: 'server-nonce' }] })
})

test('returning to a signed-out tab keeps the original button, nonce and callback', async ({ page }) => {
  const calls = await openLogin(page, 'enabled')
  await page.getByRole('button', { name: 'Dismiss One Tap' }).click()
  const check = page.waitForResponse('**/api/commerce/account*')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await check
  await page.getByRole('button', { name: 'Google sign-in' }).click()
  await expect(page.getByRole('button', { name: messages.en.signOut })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-initializations', '1')
  expect(calls.starts).toBe(1)
})

for (const mode of ['disabled', 'authenticated'] as const) {
  test('One Tap never loads when ' + mode, async ({ page }) => {
    const calls = await openLogin(page, mode)
    await expect(page.getByRole('button', { name: mode === 'disabled' ? messages.en.send : messages.en.signOut })).toBeVisible()
    expect(calls).toEqual({ scripts: 0, starts: 0, credentials: [] })
  })
}

for (const mode of ['enabled', 'blocked'] as const) {
  test('email sign-in still works when One Tap is ' + (mode === 'enabled' ? 'dismissed' : mode), async ({ page }) => {
    const calls = await openLogin(page, mode)
    if (mode === 'enabled') await page.getByRole('button', { name: 'Dismiss One Tap' }).click()
    else await expect.poll(() => calls.scripts).toBe(1)
    await page.getByLabel(messages.en.email).fill('person@example.test')
    await page.getByRole('button', { name: messages.en.send }).click()
    await expect(page.getByText(messages.en.sent)).toBeVisible()
    expect(calls.credentials).toEqual([])
  })
}
