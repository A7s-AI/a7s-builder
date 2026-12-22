import { expect, type Page } from '@playwright/test'
import { getAuthCopy } from '../src/commerce/auth/auth-copy.ts'
import { authErrorDictionary } from '../src/commerce/auth/auth-errors.ts'
import { locales, messages } from '../src/commerce/messages.ts'
import { test } from './fixtures'
import site from '../site.config.json' with { type: 'json' }

test.skip('officialDemo' in site && site.officialDemo === true, 'Self-hosted accounts only.')

const address = 'login@example.test'
const returnTo = '/account/billing'
const threeMinutes = {
  en: 'Resend in about 3 minutes',
  zh: '约 3 分钟后可重发',
  ja: '約3分後に再送可能',
  ko: '약 3분 후 재전송 가능',
  de: 'In ca. 3 Min. erneut senden',
  fr: 'Renvoyer dans environ 3 min',
  es: 'Reenviar en unos 3 minutos',
  pt: 'Reenviar em cerca de 3 minutos',
}

const input = (page: Page) => page.locator('main input[type=email]:visible')
const submit = (page: Page) => page.locator('main form button[type=submit]:visible')

async function setup(page: Page, options: object = {}) {
  const now = Date.now()
  await page.clock.install({ time: now })
  await page.clock.pauseAt(now + 60_000)
  await page.route('**/api/commerce/status*', route => route.fulfill({
    json: { status: 'ready', signedIn: false, canEmail: true, ...options },
  }))
}

test('localized SSR contains no timer and login messages follow the selected language', async ({ page }) => {
  await setup(page)
  let attempts = 0
  await page.route('**/api/commerce/login', route => {
    switch (++attempts) {
      case 1: return route.fulfill({ status: 503, json: { error: 'mail_unavailable' } })
      case 3: return route.fulfill({ status: 429, json: { error: 'rate_limited', retryAfter: 137 } })
      default: return route.fulfill({ status: 202, json: { accepted: true } })
    }
  })
  for (const lang of locales) {
    attempts = 0
    const copy = messages[lang]
    const ui = getAuthCopy(lang)
    const countdown = (seconds: number) => ui.verifyResendIn.replace('{seconds}', String(seconds))
    const response = await page.goto('/sign-in?lang=' + lang)
    const html = await response!.text()
    expect(html).toContain(ui.signInTitle)
    expect(html).not.toContain('role="timer"')
    expect(html).not.toContain(address)
    await input(page).fill(address)
    await submit(page).click()
    await expect(page.getByRole('alert')).toHaveText(authErrorDictionary[lang].mail_unavailable)
    await expect(page.getByText(copy.sent)).toHaveCount(0)
    await expect(input(page)).toHaveValue(address)
    await submit(page).click()
    await expect(page.getByRole('status')).toHaveText(copy.sent)
    await expect(page.getByRole('button', { name: countdown(60) })).toBeDisabled()
    await page.clock.fastForward(59_000)
    await expect(page.getByRole('timer')).toHaveText(countdown(1))
    await page.clock.fastForward(1000)
    await page.getByRole('button', { name: copy.resend, exact: true }).click()
    await expect(page.getByText(copy.sent)).toHaveCount(0)
    await expect(submit(page)).toBeDisabled()
    await expect(page.getByRole('timer')).toHaveText(threeMinutes[lang])
    await expect(submit(page)).toHaveAccessibleName(threeMinutes[lang])
    await expect(page.getByRole('alert')).toHaveText(ui.loginRateLimited)
    await page.clock.fastForward(47_000)
    await expect(page.getByRole('alert')).toHaveText(authErrorDictionary[lang].rate_limited)
    await expect(submit(page)).toHaveAccessibleName(countdown(90))
    await page.clock.fastForward(89_000)
    await expect(submit(page)).toHaveAccessibleName(countdown(1))
    await page.clock.fastForward(1000)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(submit(page)).toBeEnabled()
    await submit(page).click()
    await expect(page.getByRole('status')).toHaveText(copy.sent)
    expect(attempts).toBe(4)
  }
})

test('long login waits round up until 90 seconds without changing the retry deadline', async ({ page }) => {
  await setup(page)
  let attempts = 0
  await page.route('**/api/commerce/login', route => {
    const retryAfter = [793, 120][attempts++]
    return retryAfter
      ? route.fulfill({ status: 429, headers: { 'Retry-After': String(retryAfter) }, json: { error: 'rate_limited', retryAfter } })
      : route.fulfill({ status: 202, json: { accepted: true } })
  })
  const send = submit(page)
  const alert = page.getByRole('alert')
  const timer = page.getByRole('timer')
  async function expectWait(label: string) {
    await expect(timer).toHaveText(label)
    await expect(send).toHaveAccessibleName(label)
    await expect(send).toBeDisabled()
    await expect(alert).toBeVisible()
    await expect(page.getByText(messages.en.sent)).toHaveCount(0)
  }
  const submitTwice = () => input(page).evaluate(field => {
    const form = field.closest('form')!
    form.requestSubmit()
    form.requestSubmit()
  })

  await page.goto('/sign-in?lang=en')
  await input(page).fill(address)
  await submitTwice()
  await expectWait('Resend in about 14 minutes')
  await expect(alert).toHaveText('Too many attempts.')
  await submitTwice()
  await page.locator('header select').selectOption('zh')
  await expectWait('约 14 分钟后可重发')
  await expect(alert).toHaveText('操作过于频繁。')
  await page.locator('header select').selectOption('en')
  await page.clock.fastForward(12_000)
  await expectWait('Resend in about 14 minutes')
  await page.clock.fastForward(1000)
  await expectWait('Resend in about 13 minutes')
  await page.clock.fastForward(659_000)
  await expectWait('Resend in about 3 minutes')
  await page.clock.fastForward(1000)
  await expectWait('Resend in about 2 minutes')
  expect(attempts).toBe(1)

  // The page keeps no recipient or deadline across reloads. The server supplies the next wait.
  await page.reload()
  await expect(timer).toHaveCount(0)
  await expect(send).toBeEnabled()
  expect(attempts).toBe(1)
  await input(page).fill(address)
  await send.click()
  await expectWait('Resend in about 2 minutes')
  await page.clock.fastForward(29_000)
  await expectWait('Resend in about 2 minutes')
  await page.clock.fastForward(1000)
  await expectWait('Resend in 90s')
  await page.clock.fastForward(30_000)
  await expectWait('Resend in 60s')
  await page.clock.fastForward(59_000)
  await expectWait('Resend in 1s')
  await submitTwice()
  await page.clock.fastForward(1000)
  await expect(timer).toHaveCount(0)
  await expect(alert).toHaveCount(0)
  await expect(send).toHaveAccessibleName(messages.en.send)
  await expect(send).toBeEnabled()
  expect(attempts).toBe(2)
  await submitTwice()
  await expect(page.getByRole('status')).toHaveText(messages.en.sent)
  await expect(timer).toHaveText('Resend in 60s')
  expect(attempts).toBe(3)
})

test('editing or switching tabs preserves the address cooldown and repeated submissions send once', async ({ page }) => {
  await setup(page, { canPassword: true })
  const calls: object[] = []
  await page.route('**/api/commerce/login', route => {
    calls.push(route.request().postDataJSON())
    return route.fulfill({ status: 202, json: { accepted: true } })
  })
  await page.goto('/sign-in?lang=en&returnTo=' + encodeURIComponent(returnTo))
  const tab = (name: string) => page.getByRole('tab', { name })
  const ui = getAuthCopy('en')
  const magic = page.getByRole('tabpanel', { name: ui.tabMagicLink })
  const field = magic.locator('input')
  const send = magic.locator('button[type=submit]')
  await tab(ui.tabMagicLink).click()
  await field.fill(address)
  const doubleSubmit = () => field.evaluate(element => {
    const form = element.closest('form')!
    form.requestSubmit()
    form.requestSubmit()
  })
  await doubleSubmit()
  await expect(page.getByRole('status')).toHaveText(messages.en.sent)
  await page.getByRole('button', { name: messages.en.editEmail }).click()
  await expect(send).toBeDisabled()
  await doubleSubmit()
  await tab(ui.tabPassword).click()
  await expect(page.getByRole('tabpanel', { name: ui.tabPassword }).locator('button[type=submit]')).toBeEnabled()
  await tab(ui.tabMagicLink).click()
  await field.fill('other@example.test')
  await expect(send).toBeEnabled()
  await field.fill(address)
  await expect(send).toBeDisabled()
  await page.clock.fastForward(60_000)
  await expect(send).toBeEnabled()
  expect(calls).toEqual([{ email: address, language: 'en', returnTo }])
})

test('resending uses a fresh challenge and preserves the destination', async ({ page }) => {
  await page.addInitScript(() => {
    let id = 0
    window.turnstile = {
      render(_el, options) {
        const token = options.action + '-' + ++id
        document.documentElement.dataset.challenge = token
        queueMicrotask(() => options.callback(token))
        return token
      },
      reset() {},
      remove() {},
    }
  })
  await setup(page, { turnstileSiteKey: 'test' })
  const calls: object[] = []
  await page.route('**/api/commerce/login', route => {
    calls.push(route.request().postDataJSON())
    return route.fulfill({ status: 202, json: { accepted: true } })
  })
  await page.goto('/sign-in?lang=en&returnTo=' + encodeURIComponent(returnTo))
  const currentToken = () => page.locator('html').getAttribute('data-challenge')
  await input(page).fill(address)
  await expect(submit(page)).toBeEnabled()
  const first = await currentToken()
  await submit(page).click()
  await expect(page.getByRole('status')).toHaveText(messages.en.sent)
  await expect(page.locator('.cf-turnstile')).toHaveCount(0)
  await page.clock.fastForward(60_000)
  const resend = page.getByRole('button', { name: messages.en.resend, exact: true })
  await expect(resend).toBeEnabled()
  const next = await currentToken()
  expect(first).toMatch(/^login-\d+$/)
  expect(next).toMatch(/^login-\d+$/)
  expect(next).not.toBe(first)
  await resend.click()
  await expect(page.getByRole('timer')).toBeVisible()
  expect(calls).toEqual([first, next].map(turnstileToken => ({
    email: address, turnstileToken, language: 'en', returnTo,
  })))
})
