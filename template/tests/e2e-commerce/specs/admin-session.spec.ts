import { expect, test } from '@playwright/test'
import { switchTabs, withRealTabs } from '../../fixtures'
import { getBaseUrl, randomKey, registerTestUser, seedHelper } from './helpers.ts'

test.use({ page: async ({}, use) => withRealTabs(getBaseUrl(), use) })

test('another tab signing out removes private ticket rows, search and the open reply before sign-in', async ({ page, browser }) => {
  const base = getBaseUrl()
  const writer = await registerTestUser(page, base, 'support')
  const separate = await browser.newPage()
  const viewer = await registerTestUser(separate, base, 'viewer')
  await separate.close()
  const ticketId = randomKey('restricted')
  await seedHelper(page, base, { op: 'create_admin_ticket', userId: writer.userId, viewerId: viewer.userId, ticketId })

  await page.goto(base + '/admin/tickets?lang=en')
  const table = page.locator('[data-slot="data-table"]')
  const row = page.locator('tr').filter({ hasText: ticketId })
  await expect(row).toBeVisible()
  const filtered = page.waitForResponse(response => response.url().includes('search=' + ticketId))
  await table.getByRole('textbox').fill(ticketId)
  await filtered
  await row.click()
  const draft = randomKey('private')
  await page.locator('textarea:visible').first().fill(draft)
  const previous = () => page.evaluate(([id, reply]) => {
    const text = document.body.textContent ?? ''
    const values = Array.from(document.querySelectorAll('input, textarea'), el => (el as HTMLInputElement).value)
    return text.includes(id) || values.includes(id) || values.includes(reply)
  }, [ticketId, draft])
  expect(await previous()).toBe(true)

  // Hold a real authenticated retry past sign-out and the next sign-in.
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  let captured = false
  await page.route('**/api/admin/session', async route => {
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    captured = true
    await pending
    await route.fulfill({ response })
  }, { times: 1 })
  await page.route('**/api/admin/session', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await switchTabs(page)
  await expect(page.getByRole('status').filter({ hasText: 'Connection unstable' })).toBeVisible({ timeout: 3000 })
  await expect.poll(() => captured, { timeout: 4000 }).toBe(true)
  await expect(page.locator('textarea:visible').first()).toHaveValue(draft)

  await switchTabs(page, async second => {
    await second.goto(base + '/account/profile?lang=en')
    expect(await previous()).toBe(true)
    const signal = page.evaluate(() => new Promise<number>(resolve => {
      const channel = new BroadcastChannel('starter:account-changed')
      channel.onmessage = () => { channel.close(); resolve(performance.now()) }
    }))
    await second.locator('button:has(svg.lucide-log-out)').first().click()
    const start = await signal
    await expect.poll(previous, { timeout: 1000 }).toBe(false)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const elapsed = await page.evaluate(t => performance.now() - t, start)
    console.log('Hidden tab cleared after sign-out (ms)', elapsed)
    expect(elapsed).toBeLessThan(1000)
    expect(await page.evaluate(() => document.visibilityState)).toBe('hidden')
    await expect(second).toHaveURL(/\/sign-in/)
    await second.locator('input[type=email]:visible').first().fill(viewer.email)
    await second.locator('input[type=password]:visible').first().fill(viewer.password)
    const session = page.waitForResponse(r => r.url().endsWith('/api/admin/session') && r.status() === 200, { timeout: 5000 })
    await second.locator('form button[type=submit]:visible').first().click()
    expect((await (await session).json()).principal.roles).toEqual(['viewer'])
    await second.waitForURL(url => url.pathname.startsWith('/account'))
    expect(await previous()).toBe(false)
    release()
  })
  await expect(page.getByText('Administrator Access Required')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(ticketId)
  expect((await page.request.get(base + '/api/admin/tickets')).status()).toBe(403)
  expect(await previous()).toBe(false)
})
