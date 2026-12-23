import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { marketingCopy } from '../../src/marketing/i18n'
import { test } from '../fixtures'

// The header also renders a closed mobile drawer. Target the exposed navigation in its current locale.
const navigation = (page: Page, locale: 'zh' | 'de') => page.getByRole('banner').getByRole('navigation', {
  name: locale === 'zh' ? '网站导航' : 'Website-Navigation', exact: true,
})

const has = (mode: string) => existsSync('src/features/installed/' + mode + '.ts')
const singleFilm = has('video') && !has('image') && !has('launch-assistant')

function hasPublishedStaticBlogPosts(): boolean {
  const dir = 'src/marketing/content/blog'
  if (!existsSync(dir)) return false
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.endsWith('.md')) continue
    const raw = readFileSync(join(dir, entry.name), 'utf8').replace(/\r\n?/g, '\n')
    const end = raw.startsWith('---\n') ? raw.indexOf('\n---\n', 4) : -1
    const header = end > 0 ? raw.slice(4, end) : ''
    const isDraft = /^(?:draft\s*:\s*(?:true|1|yes)|status\s*:\s*draft)\s*$/im.test(header)
    if (!isDraft) return true
  }
  return false
}

const publishedBlog = hasPublishedStaticBlogPosts()
const hasStudioRoute = existsSync('src/routes/studio.tsx')

async function openStage(page: Page, baseURL: string) {
  const session = await page.request.post('/api/session', {
    headers: { Origin: baseURL }, data: { code: process.env.STUDIO_TEST_CODE },
  })
  expect(session.ok()).toBe(true)
  await page.route('https://a7s.ai/js/a7s.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }))
  await Promise.all([page.waitForResponse('**/api/config'), page.goto('/landing?lang=en')])
}

test('the stage only offers installed previews and loads one protected responsive image', async ({ page, baseURL }) => {
  const launch = has('launch-assistant')
  const tabs = [has('image') || launch, has('video') || launch, launch].filter(Boolean).length
  const poster = '/sample/poster-960.webp'
  expect((await page.request.get(poster)).status()).toBe(401)
  const downloads: string[] = []
  page.on('request', req => {
    if (req.url().includes('/sample/')) downloads.push(new URL(req.url()).pathname)
  })
  await page.setViewportSize({ width: 748, height: 980 })
  await openStage(page, baseURL!)
  const stage = page.getByRole('tab')
  await expect(stage).toHaveCount(tabs > 1 ? tabs : 0)
  await expect(page.getByRole('button', { name: '15s Film', exact: true })).toHaveCount(singleFilm ? 1 : 0)
  await expect(page.locator('main video')).toHaveCount(0)
  const img = page.locator('main img[srcset]')
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  expect(downloads).toEqual([poster])
  const response = await page.request.get(poster)
  expect(response.headers()['cache-control']).toMatch(/private, no-store/)
  if (tabs > 1) {
    await stage.first().press('ArrowRight')
    await expect(stage.nth(1)).toBeFocused()
    await expect(page.locator('main video')).toHaveCount(1)
    await stage.nth(1).press('End')
    await expect(stage.last()).toHaveAttribute('aria-selected', 'true')
    await stage.last().press('Home')
    await expect(stage.first()).toBeFocused()
  }
})

if (singleFilm) {
  test.describe('single film', () => {
    test.use({ viewport: { width: 390, height: 844 } })

    test.beforeEach(async ({ page, baseURL }) => {
      await openStage(page, baseURL!)
    })

    test('the play target clears the poster and a pointer click keeps the viewport in place', async ({ page }) => {
      const poster = page.locator('main img[srcset]')
      const play = page.getByRole('button', { name: '15s Film', exact: true })
      await expect(play).toBeVisible()
      const image = await poster.boundingBox()
      const button = await play.boundingBox()
      if (!image || !button) throw new Error('Expected a visible poster and play button')
      expect(button.y).toBeGreaterThanOrEqual(image.y + image.height)
      expect(button.height).toBeGreaterThanOrEqual(44)
      expect(button.width).toBeGreaterThanOrEqual(44)
      expect(button.x).toBeGreaterThanOrEqual(0)
      expect(button.x + button.width).toBeLessThanOrEqual(390)
      await play.evaluate(el => el.scrollIntoView({ block: 'center' }))
      const scroll = await page.evaluate(() => window.scrollY)
      await play.click()
      const video = page.locator('main video')
      await expect(video).toHaveJSProperty('paused', false)
      await expect(video).not.toBeFocused()
      expect(await page.evaluate(() => window.scrollY)).toBe(scroll)
    })

    for (const key of ['Enter', 'Space']) {
      test(`${key} hands visible focus to the mounted player and Space controls playback`, async ({ page }) => {
        await page.locator('main a[href^="/pricing"]').first().press('Tab')
        await expect(page.getByRole('button', { name: '15s Film', exact: true })).toBeFocused()
        await page.keyboard.press(key)
        const video = page.locator('main video')
        await expect(video).toBeVisible()
        expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('VIDEO')
        await expect(video).toBeFocused()
        expect(await video.evaluate(el => {
          const style = getComputedStyle(el)
          return el.matches(':focus-visible') && style.outlineStyle === 'solid' &&
            parseFloat(style.outlineWidth) >= 2 && parseFloat(style.outlineOffset) <= -parseFloat(style.outlineWidth)
        })).toBe(true)
        await expect(video).toHaveJSProperty('controls', true)
        await expect.poll(() => video.evaluate(el => (el as HTMLVideoElement).currentTime)).toBeGreaterThan(0)
        await page.keyboard.press('Space')
        await expect(video).toHaveJSProperty('paused', true)
        await page.keyboard.press('Space')
        await expect(video).toHaveJSProperty('paused', false)
      })
    }
  })
}

test('marketing links keep the document, locale and navigation history while primary CTA opens a fresh page', async ({ page }) => {
  const documents: string[] = []
  page.on('request', request => {
    if (request.resourceType() === 'document') documents.push(new URL(request.url()).pathname)
  })
  await page.route('https://a7s.ai/js/a7s.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }))
  const [, response] = await Promise.all([page.waitForResponse('**/api/config'), page.goto('/landing?lang=zh')])
  const landingHtml = await response?.text()
  const nav = navigation(page, 'zh')

  if (publishedBlog) {
    expect(landingHtml).toContain('href="/blog?lang=zh"')
    await nav.locator('a[href="/blog?lang=zh"]').press('Enter')
    await expect(page).toHaveURL(/\/blog\?lang=zh$/)
    await expect(nav.locator('[aria-current="page"]')).toHaveAttribute('href', '/blog?lang=zh')

    expect(documents).toEqual(['/landing'])

    const cards = page.locator('main article')
    const articles = await cards.count()
    const links = cards.locator('h2 a[href^="/blog/"]')
    await expect(links).toHaveCount(articles)
    if (articles > 0) {
      const post = links.first()
      const href = await post.evaluate(anchor => (anchor as HTMLAnchorElement).href)
      await post.click()
      await expect(page).toHaveURL(href)
      await expect(page.locator('article h1')).toBeVisible()
      await page.locator('main a[href="/blog?lang=zh"]').first().click()
      await expect(page).toHaveURL(/\/blog\?lang=zh$/)
    }
  } else {
    // When no blog articles are published, header and footer hide the Blog entry cleanly.
    await expect(nav.locator('a[href^="/blog"]')).toHaveCount(0)
    await expect(page.locator('footer a[href^="/blog"]')).toHaveCount(0)
    await nav.locator('a[href="/changelog?lang=zh"]').press('Enter')
    await expect(page).toHaveURL(/\/changelog\?lang=zh$/)
    await expect(nav.locator('[aria-current="page"]')).toHaveAttribute('href', '/changelog?lang=zh')
    expect(documents).toEqual(['/landing'])
  }

  await page.getByRole('banner').getByRole('combobox', { name: /^(Language|语言|Sprache|Langue)$/ }).selectOption('de')
  await navigation(page, 'de').locator('a[href="/landing?lang=de"]').click()
  await page.locator('main a[href="/waitlist?source=landing&lang=de"]').click()
  await expect(page).toHaveURL(/\/waitlist\?source=landing&lang=de$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/landing\?lang=de$/)
  expect(documents).toEqual(['/landing'])

  await page.locator('footer a[href="/pricing?lang=de"]').click()
  await expect(page).toHaveURL(/\/pricing\?lang=de$/)
  await page.locator('header > div > a[href="/landing?lang=de"]').click()
  await expect(page).toHaveURL(/\/landing\?lang=de$/)
  expect(documents).toEqual(['/landing'])

  const primaryCta = page.getByRole('banner').locator('a[data-marketing-cta="primary"]').first()
  const expectedPath = hasStudioRoute ? '/studio' : '/'
  await expect(primaryCta).toHaveAttribute('href', `${expectedPath}?lang=de`)
  await primaryCta.click()
  await expect(page).toHaveURL(new RegExp(`${expectedPath === '/' ? '\\/' : expectedPath}\\?lang=de$`))
  expect(documents).toEqual(['/landing', expectedPath])
})

test('waitlist search history restores the displayed and submitted locale', async ({ page }) => {
  await page.route('https://a7s.ai/js/a7s.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }))
  await page.route('**/api/marketing/waitlist', route => route.fulfill({ json: { ok: true, status: 'already_subscribed' } }))
  const original = '/waitlist?source=landing&lang=zh'
  await Promise.all([page.waitForResponse('**/api/config'), page.goto(original)])
  const language = page.getByRole('banner').getByRole('combobox', { name: /^(Language|语言|Sprache|Langue)$/ })
  const navCheckPath = publishedBlog ? '/blog' : '/changelog'
  async function expectLocale(locale: 'zh' | 'de') {
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await expect(language).toHaveValue(locale)
    await expect(page.locator('h1')).toHaveText(marketingCopy(locale).waitlist.title)
    await expect(navigation(page, locale).locator(`a[href^="${navCheckPath}"]`)).toHaveAttribute('href', `${navCheckPath}?lang=` + locale)
  }

  await navigation(page, 'zh').locator('a[href="/waitlist?lang=zh"]').click()
  await expect(page).toHaveURL('/waitlist?lang=zh')
  await language.selectOption('de')
  await expect(page).toHaveURL('/waitlist?lang=de')
  await expectLocale('de')

  await page.goBack()
  await expect(page).toHaveURL(original)
  await expectLocale('zh')
  await page.locator('#waitlist-email').fill('history@example.test')
  const [submit] = await Promise.all([
    page.waitForRequest('**/api/marketing/waitlist'),
    page.locator('form button[type=submit]').click(),
  ])
  expect(submit.postDataJSON()).toMatchObject({ source: 'landing', locale: 'zh' })

  await page.goForward()
  await expect(page).toHaveURL('/waitlist?lang=de')
  await expectLocale('de')
})

test.describe('waitlist history with a Chinese browser', () => {
  test.use({ locale: 'zh-CN' })

  for (const scenario of ['cleared storage', 'disabled storage', 'repeated lang']) {
    test(`back to the waitlist restores the original locale after a route change with ${scenario}`, async ({ page }) => {
      await page.route('https://a7s.ai/js/a7s.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }))
      await page.route('**/api/marketing/waitlist', route => route.fulfill({ json: { ok: true, status: 'already_subscribed' } }))
      const repeated = scenario === 'repeated lang'
      if (scenario === 'disabled storage') {
        await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
          get() { throw new DOMException('Storage disabled', 'SecurityError') },
        }))
      }
      const original = '/waitlist?plan=pro-monthly' + (repeated ? '&lang=zh&lang=de' : '') + '#form'
      await Promise.all([page.waitForResponse('**/api/config'), page.goto(original)])
      const language = page.getByRole('banner').getByRole('combobox', { name: /^(Language|语言|Sprache|Langue)$/ })
      await expect(language).toHaveValue('zh')
      await navigation(page, 'zh').locator('a[href="/landing?lang=zh"]').click()
      await expect(page).toHaveURL('/landing?lang=zh')
      await expect(page.locator('main a[href="/waitlist?source=landing&lang=zh"]')).toBeVisible()
      await language.selectOption('fr')
      await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
      if (scenario === 'cleared storage') await page.evaluate(() => localStorage.clear())

      await page.goBack()
      await expect(page).toHaveURL(original)
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh')
      await expect(language).toHaveValue('zh')
      await expect(page.locator('h1')).toHaveText(marketingCopy('zh').waitlist.title)
      await page.locator('#waitlist-email').fill('history@example.test')
      const [submit] = await Promise.all([
        page.waitForRequest('**/api/marketing/waitlist'),
        page.locator('form button[type=submit]').click(),
      ])
      expect(submit.method()).toBe('POST')
      expect(submit.postDataJSON()).toMatchObject({ source: 'pro-monthly', locale: 'zh' })
    })
  }
})

test('switching locale preserves the plan and fragment and replaces the current entry', async ({ page }) => {
  await page.route('https://a7s.ai/js/a7s.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }))
  await page.addInitScript(() => localStorage.setItem('starter.language', 'fr'))
  await Promise.all([page.waitForResponse('**/api/config'), page.goto('/waitlist?plan=pro-monthly#form')])
  const language = page.getByRole('banner').getByRole('combobox', { name: /^(Language|语言|Sprache|Langue)$/ })
  await expect(language).toHaveValue('fr')
  const length = await page.evaluate(() => history.length)
  await language.selectOption('de')
  await expect(page).toHaveURL('/waitlist?plan=pro-monthly&lang=de#form')
  expect(await page.evaluate(() => history.length)).toBe(length)
})
