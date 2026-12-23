import { readFileSync, readdirSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { homePath, locales, repo, startDocUrl } from '../locales.mjs'

const langs = Object.keys(locales)
const licenseLabels = {
  en: 'Free and open source',
  zh: '免费开源',
  ja: '無料・オープンソース',
  ko: '무료 오픈소스',
  de: 'Kostenlos und quelloffen',
  es: 'Gratis y de código abierto',
  fr: 'Gratuit et open source',
  pt: 'Gratuito e de código aberto',
}
const widths = [320, 390, 768, 1024, 1440]
const failures = new WeakMap()

test.beforeEach(async ({ page, baseURL }) => {
  const errors = []
  failures.set(page, errors)
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.url()} ${response.status()}`)
  })
  await page.route('**/*', (route) => {
    const target = new URL(route.request().url())
    if (target.pathname.startsWith('/api/') || target.pathname === '/mcp' || target.pathname === '/_a7s/e') {
      errors.push('Unexpected API request ' + target.pathname)
      return route.abort()
    }
    if (target.origin === baseURL) return route.continue()
    errors.push('Unexpected external request ' + target.origin)
    return route.abort()
  })
})

test.afterEach(async ({ page }) => {
  expect(failures.get(page)).toEqual([])
})

async function assertNoOverflow(page) {
  await page.waitForLoadState('load')
  const report = await page.evaluate(async () => {
    await document.fonts.ready
    const overflow = document.documentElement.scrollWidth - window.innerWidth
    const clipped = [
      ...document.querySelectorAll(
        'h1, h2, h3, main p, header a, footer a, summary, button, .slip, .technical, .data, .line, .settings, .a7s-output, .a7s-boundary > div, .a7s-sp-item, .a7s-sp-tag',
      ),
    ]
      .filter((el) => {
        if (el.clientWidth <= 0) return false
        if (el.closest('#a7s-grid')) return false
        return el.getBoundingClientRect().right > window.innerWidth + 1.5
      })
      .map((el) => [
        el.tagName,
        el.textContent.trim().slice(0, 60),
        Math.round(el.getBoundingClientRect().right),
        window.innerWidth,
      ])
    return { overflow, clipped }
  })
  expect(report, page.url()).toEqual({ overflow: 0, clipped: [] })
}

test('GET /start.md returns 200 text/markdown without Accept-Language redirect and /START.md redirects 308', async ({
  request,
}) => {
  const res = await request.get('/start.md', {
    maxRedirects: 0,
    headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' },
  })
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toContain('text/markdown')
  expect(await res.text()).toContain('# A7s Builder')

  const upper = await request.get('/START.md', {
    maxRedirects: 0,
    headers: { 'Accept-Language': 'zh-CN' },
  })
  expect(upper.status()).toBe(308)
  expect(upper.headers()['location']).toBe('/start.md')

  const llms = await request.get('/llms.txt', {
    maxRedirects: 0,
    headers: { 'Accept-Language': 'zh-CN,zh;q=0.9', Cookie: 'a7s_builder_lang=zh' },
  })
  expect(llms.status()).toBe(200)
  expect(llms.headers()['content-type']).toMatch(/^text\/plain\s*;\s*charset=utf-8$/i)
  expect(llms.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin')
  const llmsText = await llms.text()
  expect(llmsText).toContain('https://builder.a7s.ai/start.md')
  expect(llmsText).toContain('https://a7s.ai/llms.txt')
  expect(llmsText).toContain('https://a7s.ai/agent.md')
  expect(llmsText).toContain('https://a7s.ai/mcp')
  expect(llmsText).not.toMatch(/utm_/i)
})

const buttons = (page, key) => page.locator(`[data-opt="${key}"] button`)

test('the preview worker revalidates the English homepage without changing its cache policy', async ({ request }) => {
  const url = '/?lang=en&utm_source=demo'
  const headers = { 'Accept-Language': 'zh-CN' }
  const home = await request.get(url, { headers, maxRedirects: 0 })
  expect(home.status()).toBe(200)
  const etag = home.headers().etag
  expect(etag).toBeTruthy()
  expect(home.headers()['cache-control']).toBe('private, no-cache')
  expect(home.headers().vary).toBe('Accept-Language, Cookie')
  const refreshed = await request.get(url, { headers: { ...headers, 'If-None-Match': etag }, maxRedirects: 0 })
  expect(refreshed.status()).toBe(304)
  expect((await refreshed.body()).length).toBe(0)
  for (const key of ['etag', 'content-language', 'cache-control', 'vary']) {
    expect(refreshed.headers()[key], key).toBe(home.headers()[key])
  }
})

test('language selection, regional codes, legacy /en/ and /guide redirects, and unsupported language fallback', async ({
  request,
}) => {
  const rootEn = await request.get('/', { headers: { 'Accept-Language': 'nl' }, maxRedirects: 0 })
  expect(rootEn.status()).toBe(200)
  expect(rootEn.headers()['content-language']).toBe('en')
  expect(rootEn.headers()['vary']).toBe('Accept-Language, Cookie')
  expect(rootEn.headers()['cache-control']).toBe('private, no-cache')

  for (const [url, accept, status, path] of [
    ['/', 'nl,fr;q=0.6,de;q=0.9', 302, '/de/'],
    ['/?lang=ja', 'ko', 302, '/ja/'],
    ['/en', 'zh-CN', 308, '/'],
    ['/en/', 'zh-CN', 308, '/'],
    ['/zh-Hans/', 'en', 308, '/zh/'],
    ['/guide', 'en', 302, '/#start'],
    ['/guide/', 'zh-CN,zh;q=0.9', 302, '/zh/#start'],
    ['/guide?lang=en&utm_source=x', 'zh-CN,zh;q=0.9', 302, '/?lang=en&utm_source=x#start'],
    ['/guide/?lang=en&utm_source=x', 'zh-CN,zh;q=0.9', 302, '/?lang=en&utm_source=x#start'],
    ['/en/guide', 'zh-CN', 308, '/#start'],
    ['/en/guide/', 'zh-CN', 308, '/#start'],
    ['/zh/guide', 'en', 308, '/zh/#start'],
    ['/zh/guide/', 'en', 308, '/zh/#start'],
    ['/pt-BR/guide', 'fr', 308, '/pt/#start'],
  ]) {
    const response = await request.get(url, { headers: { 'Accept-Language': accept }, maxRedirects: 0 })
    expect(response.status()).toBe(status)
    expect(response.headers().location).toBe(path)
  }

  // Full redirect-chain verification for explicit ?lang=en on / and /guide (zh-CN without cookie & with zh cookie)
  for (const headers of [
    { 'Accept-Language': 'zh-CN,zh;q=0.9' },
    { 'Accept-Language': 'zh-CN,zh;q=0.9', Cookie: 'a7s_builder_lang=zh' },
  ]) {
    for (const method of ['get', 'head']) {
      const rootDirect = await request[method]('/?lang=en&utm_source=x', { headers, maxRedirects: 0 })
      expect(rootDirect.status()).toBe(200)
      expect(rootDirect.headers()['content-language']).toBe('en')
      expect(rootDirect.headers()['vary']).toBe('Accept-Language, Cookie')
      expect(rootDirect.headers()['cache-control']).toBe('private, no-cache')
      if (method === 'get') {
        const html = await rootDirect.text()
        expect(html).toContain('<html lang="en">')
        expect(html).toContain('<link rel="canonical" href="https://builder.a7s.ai/">')
      }

      for (const guideUrl of ['/guide?lang=en&utm_source=x', '/guide/?lang=en&utm_source=x']) {
        const firstHop = await request[method](guideUrl, { headers, maxRedirects: 0 })
        expect(firstHop.status()).toBe(302)
        expect(firstHop.headers().location).toBe('/?lang=en&utm_source=x#start')
        expect(firstHop.headers()['vary']).toBe('Accept-Language, Cookie')
        expect(firstHop.headers()['cache-control']).toBe('private, no-store')

        const finalRes = await request[method](guideUrl, { headers })
        expect(finalRes.status()).toBe(200)
        expect(finalRes.headers()['content-language']).toBe('en')
        expect(finalRes.headers()['vary']).toBe('Accept-Language, Cookie')
        expect(finalRes.headers()['cache-control']).toBe('private, no-cache')
        const finalParsed = new URL(finalRes.url())
        expect(finalParsed.pathname).toBe('/')
        expect(finalParsed.searchParams.get('lang')).toBe('en')
        expect(finalParsed.searchParams.get('utm_source')).toBe('x')
        if (method === 'get') {
          const html = await finalRes.text()
          expect(html).toContain('<html lang="en">')
          expect(html).toContain('<link rel="canonical" href="https://builder.a7s.ai/">')
        }
      }
    }
  }
})

test('explicit ?lang=en on / and /guide lands on English in browser for zh-CN visitor with or without zh cookie', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    locale: 'zh-CN',
    extraHTTPHeaders: { 'Accept-Language': 'zh-CN,zh;q=0.9' },
  })
  const page = await context.newPage()
  try {
    // 1. zh-CN without cookie
    const rootRes = await page.goto('/?lang=en&utm_source=x')
    expect(rootRes?.status()).toBe(200)
    await expect(page).toHaveURL('/?lang=en&utm_source=x')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://builder.a7s.ai/')

    const guideRes = await page.goto('/guide?lang=en&utm_source=x')
    expect(guideRes?.status()).toBe(200)
    await expect(page).toHaveURL('/?lang=en&utm_source=x#start')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://builder.a7s.ai/')

    // 2. zh-CN with explicit non-English preference cookie (a7s_builder_lang=zh)
    await context.addCookies([{ name: 'a7s_builder_lang', value: 'zh', url: baseURL }])

    const rootWithZhCookie = await page.goto('/?lang=en&utm_source=x')
    expect(rootWithZhCookie?.status()).toBe(200)
    await expect(page).toHaveURL('/?lang=en&utm_source=x')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')

    const guideWithZhCookie = await page.goto('/guide/?lang=en&utm_source=x')
    expect(guideWithZhCookie?.status()).toBe(200)
    await expect(page).toHaveURL('/?lang=en&utm_source=x#start')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  } finally {
    await context.close()
  }
})

test('zh-CN visitor auto-redirects at / and can switch back to English at / without redirect loop', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ baseURL, locale: 'zh-CN', extraHTTPHeaders: { 'Accept-Language': 'zh-CN,zh;q=0.9' } })
  const page = await context.newPage()
  try {
    await page.goto('/')
    await expect(page).toHaveURL('/zh/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')

    await page.locator('#languages summary').click()
    await page.locator('#languages a[data-lang="en"]').click()
    await expect(page).toHaveURL('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')

    // Reloading / must stay on English 200 rather than looping back to /zh/
    const reloadResponse = await page.reload()
    expect(reloadResponse?.status()).toBe(200)
    await expect(page).toHaveURL('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')

    // Explicit /zh/ still loads Chinese even with a7s_builder_lang=en cookie
    const zhResponse = await page.goto('/zh/')
    expect(zhResponse?.status()).toBe(200)
    await expect(page).toHaveURL('/zh/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  } finally {
    await context.close()
  }
})

for (const [number, lang] of langs.entries()) {
  const { default: t } = await import(`../content/${lang}.mjs`)
  const next = langs[(number + 1) % langs.length]
  const langBase = homePath(lang)
  const nextBase = homePath(next)

  test(`${lang} · layout, anchor and language switching, keyboard and both themes`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' })
    await page.goto(`${langBase}#insights`)
    const summary = page.locator('#languages summary')
    for (const width of widths) {
      await page.setViewportSize({ width, height: 860 })
      await assertNoOverflow(page)
      await expect(summary).toBeVisible()
      await summary.press('Enter')
      const links = page.locator('#languages a')
      await expect(links).toHaveCount(8)
      await expect(links.last()).toBeInViewport()
      await summary.press('ArrowDown')
      await expect(links.first()).toBeFocused()
      await page.keyboard.press('End')
      await expect(links.last()).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(summary).toBeFocused()
      await expect(links.first()).toBeHidden()
      const theme = page.locator('#themeBtn')
      await theme.press('Space')
      await expect(page.locator('body')).toHaveAttribute('data-theme', 'dark')
      await assertNoOverflow(page)
      await theme.click()
      await expect(page.locator('body')).toHaveAttribute('data-theme', 'light')
      await page.goto(langBase)
      await expect(summary).toBeInViewport({ ratio: 1 })
      const license = page.locator('.a7s-hero-over .a7s-license-link')
      await expect(license).toHaveText(licenseLabels[lang])
      await expect(license).toBeInViewport({ ratio: 1 })
      await expect(page.locator('[data-copy="heroPrompt"]')).toBeInViewport({ ratio: 1 })
      await expect(page.locator('.a7s-hero-hints')).toContainText('Codex　Orca　Claude Code　Antigravity')
      if ([320, 390, 1440].includes(width)) {
        await expect(page.locator('#sample')).toBeVisible()
        await expect(page.locator('#a7s-theater')).toBeVisible()
        const sponsorCards = page.locator('#sponsors .a7s-sp-item')
        await expect(sponsorCards).toHaveCount(4)
        for (const card of await sponsorCards.all()) {
          const box = await card.boundingBox()
          expect(box && box.height >= 44 && box.width >= 44).toBe(true)
          await expect(card).toHaveAttribute('rel', 'noopener noreferrer sponsored')
        }
      }
      const note = page.locator('#raphael')
      await note.scrollIntoViewIfNeeded()
      await expect(note).toBeInViewport({ ratio: 0.99 })
      await expect(note.locator('p')).toHaveText([
        t.raphael.monthly.replace('{users}', t.raphael.users),
        t.raphael.architecture,
      ])
      await expect(note.locator('img')).toHaveAttribute('loading', 'lazy')
      await note.scrollIntoViewIfNeeded()
      await expect.poll(() => note.locator('img').evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true)
      for (const phrase of await note.locator('span, a').all()) {
        expect(await phrase.evaluate((el) => el.getClientRects().length)).toBe(1)
      }
      await license.click()
      await expect(page.locator('#license p')).toBeVisible()
      if (width >= 768) {
        const headerGithub = page.locator('header .start-link')
        await expect(headerGithub).toHaveAttribute('href', repo)
        await expect(headerGithub).toContainText('GitHub')
      }
      const footerLinks = page.locator('footer .footer-links a, footer .a7s-family a')
      await expect(footerLinks).toHaveCount(4)
      await page.goto(`${langBase}#insights`)
      if ([320, 390, 1440].includes(width)) {
        await summary.click()
        await page.locator(`#languages a[hreflang="${locales[next][1]}"]`).click()
        await expect(page).toHaveURL(`${nextBase}#insights`)
        await expect(page.locator('html')).toHaveAttribute('lang', locales[next][1])
        if (lang === 'en') {
          await summary.click()
          await page.locator('#languages a[data-lang="en"]').click()
          await expect(page).toHaveURL(`${langBase}#insights`)
          await expect(page.locator('html')).toHaveAttribute('lang', locales[lang][1])
        } else {
          await page.goBack()
          await expect(page).toHaveURL(`${langBase}#insights`)
        }
        await page.context().clearCookies()
        if (await page.locator('#languages[open]').count()) await summary.click()
      }
    }
  })

  for (const width of [320, 390, 1440]) {
    test(`${lang} · three cases, on-demand video, and clipboard at ${width}px`, async ({ page, context, baseURL }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL })
      await page.setViewportSize({ width, height: 850 })
      const mp4Requests = []
      page.on('request', (req) => {
        if (req.url().endsWith('.mp4')) mp4Requests.push(req.url())
      })
      await page.goto(langBase)
      await page.waitForLoadState('networkidle')
      // Strict mobile & first-paint performance rule: zero MP4 preloading on landing
      expect(mp4Requests).toEqual([])

      // Case 1: Animated MV — ratio switch without preloading, then on-demand storyboard jump & mute
      await page.locator('[data-ratio="tall"]').click()
      await expect(page.locator('#a7s-theater')).toHaveClass(/a7s-vertical/)
      await expect(page.locator('#a7s-save-movie')).toHaveAttribute('download', 'next-stop-vertical.mp4')
      expect(mp4Requests).toEqual([])
      await assertNoOverflow(page)

      await page.locator('[data-ratio="wide"]').click()
      await expect(page.locator('#a7s-theater')).not.toHaveClass(/a7s-vertical/)
      await expect(page.locator('#a7s-save-movie')).toHaveAttribute('download', 'next-stop.mp4')
      await page.locator('.a7s-frames button').nth(2).click()
      await expect(page.locator('.a7s-frames button').nth(2)).toHaveAttribute('aria-current', 'true')
      await expect.poll(() => mp4Requests.length).toBeGreaterThan(0)
      await page.locator('#a7s-sound').click()
      expect(await page.locator('#a7s-movie').evaluate((v) => v.muted)).toBe(true)

      // Case 2: Creator Quote — 8 combinations, presets, reply copy, brand preview modal & Esc close
      await page.locator('#t-offer').click()
      await expect(page.locator('#panel-offer')).toBeVisible()
      expect(await page.locator('#a7s-movie').evaluate((v) => v.paused)).toBe(true)
      await expect(page.locator('#a7s-amount')).toHaveText('$3,200')
      await page.locator('#a7s-limited').click()
      await expect(page.locator('#a7s-amount')).toHaveText('$1,800')
      await page.locator('#a7s-rights input[type="checkbox"]').nth(1).check()
      await expect(page.locator('#a7s-amount')).toHaveText('$2,300')
      await page.locator('#a7s-all').click()
      await expect(page.locator('#a7s-amount')).toHaveText('$3,200')

      await page.locator('[data-case-copy="a7s-draft"]').click()
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        await page.locator('#a7s-draft').textContent(),
      )
      await page.locator('#a7s-preview').click()
      await expect(page.locator('#a7s-offer-preview')).toBeVisible()
      await expect(page.locator('#a7s-pv-total')).toHaveText('$3,200')
      await page.locator('#a7s-preview-body input[type="checkbox"]').last().uncheck()
      await expect(page.locator('#a7s-pv-total')).toHaveText('$2,300')
      await page.keyboard.press('Escape')
      await expect(page.locator('#a7s-offer-preview')).toBeHidden()
      await assertNoOverflow(page)

      if (width === 1440 && lang === 'zh') {
        const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#a7s-export-offer').click()])
        expect(dl.suggestedFilename()).toBe('xiaoman-quote.html')
      }

      // Case 3: Reconciliation — 6 sheets, 3 filters, order trace & downloadable xlsx
      await page.locator('#t-books').click()
      await expect(page.locator('#panel-books')).toBeVisible()
      await expect(page.locator('.a7s-metrics b')).toHaveText(['48,640', '40,000', '8,640'])
      for (let s = 0; s < 6; s++) {
        await page.locator(`#a7s-pages [data-page="${s}"]`).click()
        await expect(page.locator('#a7s-grid table')).toBeVisible()
      }
      await page.locator('#a7s-filters [data-filter="3"]').click()
      await expect(page.locator('#a7s-proof')).toContainText('O-012')
      await assertNoOverflow(page)
      if (width === 1440 && lang === 'en') {
        const xlsxHref = await page.locator('#a7s-save-books').getAttribute('href')
        const res = await page.request.get(xlsxHref)
        expect(res.status()).toBe(200)
        const buf = await res.body()
        expect(buf[0]).toBe(0x50)
        expect(buf[1]).toBe(0x4b)
      }

      // Credit ledger receipts & A7s Analytics funnel numbers
      for (const [i, total] of [10, 9, 9, 0].entries()) {
        await buttons(page, 'case').nth(i).click()
        const slip = page.locator('.receipt:visible')
        await expect(slip.locator('.total strong')).toHaveText(String(total))
        await expect(slip.locator('.stamp')).toHaveText(t.ledger.cases[i].stamp)
        await expect(slip.locator('p')).toHaveText(t.ledger.cases[i].detail)
        await expect(slip.locator('.line:not(.total) strong')).toHaveText([
          '+10',
          i === 3 ? '−3' : '−1',
          ['+1', '0', '0', '−7'][i],
        ])
        await assertNoOverflow(page)
      }
      await buttons(page, 'unit').last().click()
      await expect(page.locator('#numbers tbody td')).toHaveText(['100%', '100%', '40%', '60%', '4%', '30%', '1%', '9%'])
      await buttons(page, 'unit').first().click()
      await expect(page.locator('#numbers tbody td')).toHaveText(['800', '200', '320', '120', '32', '60', '8', '18'])
      await page.locator('#testBtn').press('Enter')
      await expect(page.locator('#experiment')).toBeFocused()
      await expect(page.locator('#experiment')).toBeInViewport()
      await page.locator('#experiment a').click()
      await expect(buttons(page, 'prompt').last()).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('#start')).toBeInViewport()
      await page.locator('#testBtn').click()
      await expect(page.locator('#experiment')).toBeHidden()

      for (const [i, count] of [5, 9, 11, 16].entries()) {
        await buttons(page, 'filter').nth(i).click()
        await expect(page.locator('.index details:visible')).toHaveCount(count)
        await expect(page.locator('#plan')).toHaveText(t.menu.plans[i])
      }
      for (const selector of ['.index', '#faq']) {
        const summaries = page.locator(selector + ' summary')
        await expect(summaries).toHaveCount(selector === '.index' ? 16 : 10)
        for (const el of await summaries.all()) await el.click()
      }
      await expect(page.locator('#stack dt:visible')).toHaveCount(0)
      await page.locator('#stack summary').click()
      await expect(page.locator('#stack dt:visible')).toHaveCount(6)
      await page.locator('#stack summary').click()
      await expect(page.locator('#stack dt:visible')).toHaveCount(0)
      await assertNoOverflow(page)

      for (const [i, after] of t.start.after.entries()) {
        await buttons(page, 'prompt').nth(i).click()
        const text = t.start.before + startDocUrl + after
        for (const id of ['command', 'heroPrompt']) {
          await expect(page.locator('#' + id + ' a')).toHaveAttribute('href', startDocUrl)
          expect(await page.locator('#' + id).textContent()).toBe(text)
          const copy = page.locator(`[data-copy="${id}"]`)
          await copy.click()
          await expect(copy).toHaveText(t.guide.copiedBtn)
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text)
        }
      }
    })
  }

  test(`${lang} · manual copy selects the whole command`, async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
      document.execCommand = () => false
    })
    await page.goto(langBase)
    await page.setViewportSize({ width: 320, height: 800 })
    await buttons(page, 'prompt').last().click()
    for (const copy of await page.locator('[data-copy]').all()) {
      await copy.click()
      await expect(copy).toHaveText(t.controls.manual)
      expect(await page.evaluate(() => window.getSelection().toString())).toBe(
        t.start.before + startDocUrl + t.start.after[3],
      )
    }
  })
}

test('MP4 assets serve RFC 9110 single byte ranges (206/416/GET/HEAD) on live preview worker', async ({ request }) => {
  const assets = readdirSync(new URL('../public/assets/', import.meta.url))
  const wideFile = assets.find((f) => /^next-stop\.[a-f0-9]{16}\.mp4$/.test(f))
  const tallFile = assets.find((f) => /^next-stop-vertical\.[a-f0-9]{16}\.mp4$/.test(f))
  const wideSmall = assets.find((f) => /^next-stop-720p\.[a-f0-9]{16}\.mp4$/.test(f))
  const tallSmall = assets.find((f) => /^next-stop-vertical-720p\.[a-f0-9]{16}\.mp4$/.test(f))
  expect(wideFile && tallFile && wideSmall && tallSmall).toBeTruthy()

  for (const [hashed, src] of [
    [wideFile, 'next-stop.mp4'],
    [tallFile, 'next-stop-vertical.mp4'],
    [wideSmall, 'next-stop-720p.mp4'],
    [tallSmall, 'next-stop-vertical-720p.mp4'],
  ]) {
    const source = readFileSync(new URL('../assets/' + src, import.meta.url))
    const total = source.byteLength
    const url = '/assets/' + hashed

    const headRes = await request.head(url)
    expect(headRes.status()).toBe(200)
    expect(headRes.headers()['accept-ranges']).toBe('bytes')
    expect(headRes.headers()['content-length']).toBe(String(total))
    expect((await headRes.body()).byteLength).toBe(0)

    const fullRes = await request.get(url)
    expect(fullRes.status()).toBe(200)
    expect(fullRes.headers()['accept-ranges']).toBe('bytes')
    expect((await fullRes.body()).byteLength).toBe(total)

    const r1 = await request.get(url, { headers: { Range: 'bytes=0-1' } })
    expect(r1.status()).toBe(206)
    expect(r1.headers()['content-range']).toBe(`bytes 0-1/${total}`)
    expect(r1.headers()['content-length']).toBe('2')
    expect(r1.headers()['accept-ranges']).toBe('bytes')
    expect(Buffer.from(await r1.body()).equals(source.subarray(0, 2))).toBe(true)

    const r2 = await request.get(url, { headers: { Range: 'bytes=2-13' } })
    expect(r2.status()).toBe(206)
    expect(r2.headers()['content-range']).toBe(`bytes 2-13/${total}`)
    expect(r2.headers()['content-length']).toBe('12')
    expect(Buffer.from(await r2.body()).equals(source.subarray(2, 14))).toBe(true)

    const r416 = await request.get(url, { headers: { Range: 'bytes=99999999-100000000' } })
    expect(r416.status()).toBe(416)
    expect(r416.headers()['content-range']).toBe(`bytes */${total}`)
    expect((await r416.body()).byteLength).toBe(0)
  }
})

test('all 6 A7s conversion events emit exact payloads when window.a7s is mocked and remain error-free when undefined', async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    window.__a7sEvents = []
    window.a7s = (name, props) => {
      window.__a7sEvents.push([name, props])
    }
  })

  await page.goto('/')
  // Strictly zero events during page initialization / automatic rendering
  expect(await page.evaluate(() => window.__a7sEvents)).toEqual([])

  // Prevent external/new-tab navigations from leaving the test harness while letting bubble click handlers run
  await page.evaluate(() => {
    document.addEventListener('click', (e) => {
      const a = e.target?.closest?.('a[href]')
      if (!a) return
      const href = a.getAttribute('href') || ''
      if (href.startsWith('https://') || href === '/start.md' || a.hasAttribute('data-lang')) {
        e.preventDefault()
      }
    })
  })

  // 1. copy_start_prompt: hero + all 4 closing scenes (emitted only when copy succeeds)
  await page.locator('[data-copy="heroPrompt"]').click()
  await page.locator('[data-copy="command"]').click()
  await buttons(page, 'prompt').nth(1).click()
  await page.locator('[data-copy="command"]').click()
  await buttons(page, 'prompt').nth(2).click()
  await page.locator('[data-copy="command"]').click()
  await buttons(page, 'prompt').nth(3).click()
  await page.locator('[data-copy="command"]').click()

  // 2. click_github_repo: header + footer
  await page.locator('header .start-link').click()
  await page.locator(`footer .footer-links a[href="${repo}"]`).click()

  // 3. open_start_md: hero + closing + footer
  await page.locator('#heroPrompt a.doc-url').click()
  await page.locator('#command a.doc-url').click()
  await page.locator('footer .footer-links a[href="/start.md"]').click()

  // 4. demo_interact: mv (ratio + keyboard seek + Escape simulated fullscreen), quote (tab + preset + preview + checkbox + button/Esc close), reconcile (tab + drill + order + trace + filter + reset)
  await page.locator('[data-ratio="tall"]').click()
  await page.locator('#a7s-play').focus()
  await page.keyboard.press('ArrowRight')
  // Non-fullscreen Escape emits 0 events; simulated fullscreen (.a7s-max) Escape emits exactly 1 exit_fullscreen
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const theater = document.getElementById('a7s-theater')
    Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true })
    if (theater) theater.requestFullscreen = undefined
  })
  await page.locator('#a7s-expand').click()
  await expect(page.locator('#a7s-theater')).toHaveClass(/a7s-max/)
  await page.keyboard.press('Escape')
  await expect(page.locator('#a7s-theater')).not.toHaveClass(/a7s-max/)

  await page.locator('#t-offer').click()
  await page.locator('#a7s-limited').click()
  await page.locator('#a7s-preview').click()
  await page.locator('#a7s-preview-body input[type="checkbox"]').last().check()
  await page.locator('#a7s-preview-close').click()
  await page.locator('#a7s-preview').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('#a7s-offer-preview')).toBeHidden()
  await page.locator('#t-books').click()
  await page.locator('#a7s-grid [data-drill="1"]').click()
  await page.locator('#a7s-grid [data-id]').first().click()
  await page.locator('#a7s-proof [data-trace]').first().click()
  await page.locator('#a7s-filters [data-filter="3"]').click()
  await page.locator('#a7s-reset-filter').click()

  // 5. click_a7s_analytics: hero + footer (and verify rel="noopener" without noreferrer + UTM)
  const heroA7s = page.locator('.a7s-hero a.a7s-inline-brand')
  const footerA7s = page.locator('footer .a7s-family a[href^="https://a7s.ai/"]')
  await expect(heroA7s).toHaveAttribute('rel', 'noopener')
  await expect(heroA7s).toHaveAttribute(
    'href',
    'https://a7s.ai/?utm_source=builder&utm_medium=referral&utm_campaign=hero_a7s&utm_content=en',
  )
  await expect(footerA7s).toHaveAttribute('rel', 'noopener')
  await expect(footerA7s).toHaveAttribute(
    'href',
    'https://a7s.ai/?utm_source=builder&utm_medium=referral&utm_campaign=footer_a7s&utm_content=en',
  )
  await heroA7s.click()
  await footerA7s.click()

  // 6. switch_locale
  await page.locator('#languages summary').click()
  await page.locator('#languages a[data-lang="zh"]').click()

  const events = await page.evaluate(() => window.__a7sEvents)
  expect(events).toEqual([
    ['copy_start_prompt', { scene: 'hero' }],
    ['copy_start_prompt', { scene: 'custom' }],
    ['copy_start_prompt', { scene: 'mv' }],
    ['copy_start_prompt', { scene: 'quote' }],
    ['copy_start_prompt', { scene: 'existing' }],
    ['click_github_repo', { placement: 'header' }],
    ['click_github_repo', { placement: 'footer' }],
    ['open_start_md', { placement: 'hero' }],
    ['open_start_md', { placement: 'closing' }],
    ['open_start_md', { placement: 'footer' }],
    ['demo_interact', { case: 'mv', demo: 'mv', action: 'switch_ratio' }],
    ['demo_interact', { case: 'mv', demo: 'mv', action: 'seek_key' }],
    ['demo_interact', { case: 'mv', demo: 'mv', action: 'toggle_fullscreen' }],
    ['demo_interact', { case: 'mv', demo: 'mv', action: 'exit_fullscreen' }],
    ['demo_interact', { case: 'quote', demo: 'quote', action: 'switch_tab' }],
    ['demo_interact', { case: 'quote', demo: 'quote', action: 'preset_limited' }],
    ['demo_interact', { case: 'quote', demo: 'quote', action: 'open_preview' }],
    ['demo_interact', { case: 'quote', demo: 'quote', action: 'toggle_preview_right' }],
    ['demo_interact', { case: 'quote', demo: 'quote', action: 'close_preview' }],
    ['demo_interact', { case: 'quote', demo: 'quote', action: 'open_preview' }],
    ['demo_interact', { case: 'quote', demo: 'quote', action: 'close_preview' }],
    ['demo_interact', { case: 'reconcile', demo: 'reconcile', action: 'switch_tab' }],
    ['demo_interact', { case: 'reconcile', demo: 'reconcile', action: 'drill_category' }],
    ['demo_interact', { case: 'reconcile', demo: 'reconcile', action: 'select_order' }],
    ['demo_interact', { case: 'reconcile', demo: 'reconcile', action: 'trace_sheet' }],
    ['demo_interact', { case: 'reconcile', demo: 'reconcile', action: 'filter_category' }],
    ['demo_interact', { case: 'reconcile', demo: 'reconcile', action: 'reset_filter' }],
    ['click_a7s_analytics', { placement: 'hero' }],
    ['click_a7s_analytics', { placement: 'footer' }],
    ['switch_locale', { locale: 'zh' }],
  ])

  // Verify delayed clipboard.writeText still emits copy_start_prompt with original scene when user switches scene before resolution, without clobbering new scene UI
  await context.clearCookies()
  const delayedCopyPage = await context.newPage()
  try {
    await delayedCopyPage.addInitScript(() => {
      window.__a7sEvents = []
      window.__copiedTexts = []
      window.a7s = (name, props) => window.__a7sEvents.push([name, props])
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText(text) {
            window.__copiedTexts.push(text)
            return new Promise((resolve) => {
              window.__resolveCopy = resolve
            })
          },
        },
      })
    })
    await delayedCopyPage.setViewportSize({ width: 1440, height: 900 })
    await delayedCopyPage.goto('/')
    await delayedCopyPage.locator('[data-copy="command"]').click()
    expect(await delayedCopyPage.evaluate(() => window.__a7sEvents)).toEqual([])
    await buttons(delayedCopyPage, 'prompt').nth(1).click()
    await delayedCopyPage.evaluate(() => window.__resolveCopy?.())
    await expect.poll(() => delayedCopyPage.evaluate(() => window.__a7sEvents)).toEqual([
      ['copy_start_prompt', { scene: 'custom' }],
    ])
    await expect(delayedCopyPage.locator('[data-copy="command"]')).toHaveText('Copy prompt')
    await expect(delayedCopyPage.locator('[data-copy="command"]')).not.toHaveClass(/\bcopied\b/)
    expect(await delayedCopyPage.evaluate(() => window.__copiedTexts.length)).toBe(1)
  } finally {
    await delayedCopyPage.close()
  }

  // Verify copy_start_prompt emits ZERO events when both Clipboard API and execCommand('copy') fail
  const failCopyPage = await context.newPage()
  try {
    await failCopyPage.addInitScript(() => {
      window.__a7sEvents = []
      window.a7s = (name, props) => window.__a7sEvents.push([name, props])
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
      document.execCommand = () => false
    })
    await failCopyPage.setViewportSize({ width: 1440, height: 900 })
    await failCopyPage.goto('/')
    await failCopyPage.locator('[data-copy="heroPrompt"]').click()
    await failCopyPage.locator('[data-copy="command"]').click()
    expect(await failCopyPage.evaluate(() => window.__a7sEvents)).toEqual([])
  } finally {
    await failCopyPage.close()
  }

  // Verify zero errors when window.a7s is completely undefined
  const cleanPage = await context.newPage()
  const cleanErrors = []
  cleanPage.on('console', (msg) => {
    if (msg.type() === 'error') cleanErrors.push(msg.text())
  })
  cleanPage.on('pageerror', (err) => cleanErrors.push(err.message))
  try {
    await cleanPage.setViewportSize({ width: 1440, height: 900 })
    await cleanPage.goto('/zh/')
    expect(await cleanPage.evaluate(() => typeof window.a7s)).toBe('undefined')
    await cleanPage.locator('[data-copy="heroPrompt"]').click()
    await cleanPage.locator('#t-offer').click()
    await cleanPage.locator('#a7s-limited').click()
    await cleanPage.locator('#t-books').click()
    expect(cleanErrors).toEqual([])
  } finally {
    await cleanPage.close()
  }
})

test.describe('Architecture on a 375px touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
  for (const lang of langs) {
    test(lang + ' shows copyable endpoint examples without making them interactive', async ({ page, context, baseURL }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL })
      await page.goto(homePath(lang))
      await page.locator('#architecture-details > summary').tap()
      await page.getByRole('radio', { name: 'MakerKit' }).tap()
      await expect(page.locator('#comparison a')).toHaveCount(0)
      await expect(page.locator('#comparison td:visible').filter({ hasText: '/api/mcp' })).toContainText('Void')
      for (const [selector, path] of [['#architecture code', '/api/v1/media/*'], ['#comparison code', '/api/mcp']]) {
        const code = page.locator(selector)
        await expect(code).toBeVisible()
        await expect(code).toHaveText(path)
        expect(await code.evaluate(el => el.closest('a,button,form,[role="link"],[onclick]') === null)).toBe(true)
        await code.evaluate(el => window.getSelection().selectAllChildren(el))
        await page.keyboard.press('ControlOrMeta+C')
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(path)
      }
      expect(await page.locator('[href],[src],[action],[formaction],[data-api]').evaluateAll(nodes =>
        nodes.some(el => ['href', 'src', 'action', 'formaction', 'data-api'].some(name => el.getAttribute(name)?.includes('/api/'))),
      )).toBe(false)
    })

    test(lang + ' keeps section numbers, focus and the last comparison column visible', async ({ page }) => {
      await page.goto(homePath(lang))
      await page.locator('#t-books').tap()
      await expect(page.locator('#a7s-case-num')).toHaveText('01')
      const anchor = page.locator('.a7s-nav-links a[href="#architecture"]')
      await anchor.focus()
      await anchor.press('Enter')
      await expect(page.locator('#architecture')).toBeFocused()
      await expect(anchor).toHaveAttribute('aria-current', 'location')
      await expect(page.locator('#scroll-help')).toHaveCount(0)
      const options = page.getByRole('radio')
      await expect(options).toHaveCount(5)
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme })
        for (const option of await options.all()) {
          await option.tap()
          await expect(option).toBeChecked()
          expect(await option.evaluate(el => [el, el.parentElement].every(node =>
            getComputedStyle(node).webkitTapHighlightColor === 'rgba(0, 0, 0, 0)',
          ))).toBe(true)
          const name = await option.getAttribute('value')
          const headers = page.locator('#starters thead th:visible')
          await expect(headers).toHaveCount(2)
          await expect(headers.first()).toContainText('A7s Builder')
          await expect(headers.last()).toHaveText(name)
          await expect(page.locator('#starters td:visible')).toHaveCount(14)
        }
        const last = page.locator('#starters tbody tr:last-child td:last-child')
        await last.scrollIntoViewIfNeeded()
        await expect(last).toBeInViewport({ ratio: 0.99 })
        await assertNoOverflow(page)
      }
    })
  }
})

const gateCommands = ['lint', 'typecheck', 'test:commerce', 'deploy:check', 'deploy']
  .map(command => 'pnpm run ' + command).join('\n')

for (const lang of langs) {
  test(lang + ' copies only the five release commands and offers the identical text on failure', async ({ page, context, baseURL }) => {
    const { default: t } = await import('../content/' + lang + '.mjs')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL })
    await page.setViewportSize({ width: 320, height: 780 })
    await page.goto(homePath(lang) + '#source')
    const panel = page.locator('.a7s-checks')
    const copy = panel.getByRole('button')
    await expect(copy).toHaveText(t.engineering.copyAll)
    await expect(panel.locator('code')).toHaveText(gateCommands.split('\n'))
    await expect(panel.locator('.a7s-warning')).toHaveText(t.engineering.warning)
    await copy.click()
    await expect(panel.getByRole('status')).toHaveText(t.guide.copiedBtn)
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(gateCommands)
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw Error('denied') } } })
      document.execCommand = () => false
    })
    await copy.click()
    await expect(panel.getByRole('status')).toHaveText(t.controls.manual)
    await expect(panel.locator('pre')).toBeFocused()
    expect(await page.evaluate(() => window.getSelection().toString())).toBe(gateCommands)
    await assertNoOverflow(page)
  })

  test(lang + ' fits the comparison, metrics and index across the breakpoint in both themes', async ({ page }) => {
    await page.goto(homePath(lang) + '#source')
    await page.evaluate(() => document.fonts.ready)
    for (const width of [320, 375, 390, 768, 1023, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme })
        await expect(page.locator('body')).toHaveAttribute('data-theme', colorScheme)
        const result = await page.evaluate(() => {
          const table = document.querySelector('#starters')
          const metrics = [...document.querySelectorAll('#source .a7s-metrics dt')]
          const rows = [...table.rows].map(row => [...row.cells].filter(cell => cell.clientWidth))
          const header = rows[0][innerWidth < 1024 ? 0 : 1]
          const style = getComputedStyle(header)
          const body = getComputedStyle(document.body)
          const box = el => el.getBoundingClientRect()
          const items = [...document.querySelectorAll('.index summary')]
          const visible = el => box(el).left >= 0 && box(el).right <= innerWidth + 0.5 && el.scrollWidth <= el.clientWidth + 1
          return {
            width: document.documentElement.scrollWidth,
            cells: rows.map(row => row.length),
            fits: rows.flat().every(visible),
            sticky: getComputedStyle(document.querySelector('.a7s-masthead')).position,
            equal: new Set(metrics.map(el => el.parentNode.clientHeight)).size === 1,
            readable: metrics.every(el => el.clientHeight <= 2 * parseFloat(getComputedStyle(el).lineHeight) + 1),
            accent: style.borderTopWidth === '2px' && style.borderTopStyle === 'solid' &&
              style.color === body.color && style.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
              rows.slice(1).every(row => getComputedStyle(row[1]).backgroundColor === style.backgroundColor),
            grid: innerWidth < 1024 || (items.length === 16 && new Set(items.map(el => box(el).top)).size === 4),
            github: innerWidth >= 700 || box(document.querySelector('.start-link')).width >= 44,
          }
        })
        expect(result, lang + '/' + width + '/' + colorScheme).toEqual({
          width, cells: width < 1024 ? [2, 3, 3, 3, 3, 3, 3, 3] : Array(8).fill(7), fits: true,
          sticky: 'sticky', equal: true, readable: true, accent: true, grid: true, github: true,
        })
      }
    }
  })
}

test.describe('Static comparison', () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 800 } })
  for (const lang of langs) {
    test(lang + ' still compares every starter by keyboard without JavaScript', async ({ page }) => {
      await page.goto(homePath(lang) + '#comparison')
      const radios = page.getByRole('radio')
      await expect(radios).toHaveCount(5)
      await radios.first().focus()
      for (const [index, name] of ['Supastarter', 'MakerKit', 'TurboStarter', 'ShipAny', 'ShipFast'].entries()) {
        if (index) await page.keyboard.press('ArrowRight')
        await expect(radios.nth(index)).toBeChecked()
        await expect(page.locator('.a7s-picker :checked + span')).toHaveCSS('outline-style', 'solid')
        await expect(page.locator('#starters thead th:visible').last()).toHaveText(name)
        await expect(page.getByRole('rowheader').and(page.locator('#starters th'))).toHaveCount(7)
        await expect(page.locator('#starters').getByRole('columnheader')).toHaveCount(2)
        expect(await page.locator('#starters td:visible').evaluateAll(cells => cells.every(cell => {
          const [row, column] = cell.headers.split(' ').map(id => document.getElementById(id))
          return row === cell.parentElement.cells[0] && column.cellIndex === cell.cellIndex && column.clientWidth > 0
        }))).toBe(true)
        await expect(page.locator('#starters td:visible')).toHaveCount(14)
      }
      await expect(page.locator('#source-details')).not.toHaveAttribute('open', '')
      await page.locator('#source-details > summary').click()
      await expect(page.locator('#source-details')).toHaveAttribute('open', '')
      await expect(page.locator('.a7s-checks button')).toBeHidden()
      await expect(page.locator('.a7s-checks code:visible')).toHaveCount(5)
      await page.setViewportSize({ width: 1024, height: 800 })
      await expect(radios).toHaveCount(0)
      await expect(page.locator('#starters td:visible')).toHaveCount(42)
    })
  }
})

for (const width of [320, 1024, 1440]) {
  test('Fragment focus and scroll tracking at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.goto('/zh/#comparison')
    const header = page.locator('.a7s-masthead')
    const current = page.locator('.a7s-nav-links [aria-current="location"]')
    await expect(header).toHaveCSS('backdrop-filter', 'blur(12px)')
    await expect(page.locator('#comparison')).toBeFocused()
    await expect(page.locator('#comparison')).toHaveCSS('outline-style', 'none')
    await expect(page.locator('#comparison .kicker i')).toHaveCSS('text-decoration-line', 'underline')
    for (const id of ['comparison', 'source', 'architecture', 'sample', 'ledger', 'numbers', 'menu', 'faq']) {
      const section = page.locator('#' + id)
      await section.evaluate(el => el.scrollIntoView())
      await expect(current).toHaveAttribute('href', '#' + id)
      await expect(current).toBeVisible()
      const bottom = await header.evaluate(el => el.getBoundingClientRect().bottom)
      const top = await section.evaluate(el => el.getBoundingClientRect().top)
      expect(top).toBeGreaterThanOrEqual(bottom)
      expect(top).toBeLessThan(bottom + 24)
    }
    await expect(header).toHaveClass(/scrolled/)
    await page.locator('.a7s-brand').click()
    await expect(header).not.toHaveClass(/scrolled/)
    await expect(current).toHaveCount(0)
    await page.locator('.a7s-nav-links a[href="#architecture"]').press('Enter')
    await expect(current).toHaveAttribute('href', '#architecture')
    await expect(page.locator('#architecture-details')).toHaveAttribute('open', '')
    await page.keyboard.press('Tab')
    await expect(page.locator('#architecture-details > summary')).toBeFocused()
    await page.keyboard.press('Tab')
    const source = page.locator('.a7s-references a').first()
    await expect(source).toBeFocused()
    await expect(source).toHaveCSS('outline-style', 'solid')
    expect((await source.boundingBox()).y).toBeGreaterThanOrEqual((await header.boundingBox()).height)
  })
}

test('The highlighted column stays readable throughout a theme switch', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
  await page.goto('/zh/')
  for (const theme of ['dark', 'light']) {
    const result = await page.evaluate(() => {
      document.querySelector('#themeBtn').click()
      const button = document.querySelector('.a7s-btn-ink')
      const body = getComputedStyle(document.body)
      const channels = css => css.match(/[\d.]+/g).map(Number)
      const paper = channels(body.backgroundColor)
      function luminance(rgb) {
        return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
          const v = rgb[i] / 255
          return sum + weight * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        }, 0)
      }
      const ratios = [...document.querySelectorAll('#starters tr > :nth-child(2)')].map(cell => {
        const style = getComputedStyle(cell)
        const tint = channels(style.backgroundColor)
        const alpha = tint[3] ?? 1
        const bg = luminance(paper.map((v, i) => v * (1 - alpha) + tint[i] * alpha))
        const fg = luminance(channels(style.color))
        return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05)
      })
      return {
        palette: document.body.dataset.theme,
        synced: getComputedStyle(button).backgroundColor === body.color && getComputedStyle(button).color === body.backgroundColor,
        motion: getComputedStyle(button).transitionProperty,
        contrast: Math.min(...ratios),
      }
    })
    expect(result.palette).toBe(theme)
    expect(result.synced).toBe(true)
    expect(result.motion).toContain('transform')
    expect(result.contrast).toBeGreaterThanOrEqual(7)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.a7s-btn-ink').first()).toHaveCSS('transition-duration', '0s')
})

for (const [width, saveData] of [[390, false], [1440, true], [1440, false]]) {
  test('demo media selection at ' + width + 'px with Save-Data ' + saveData, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.addInitScript(value => Object.defineProperty(navigator, 'connection', { value: { saveData: value } }), saveData)
    const requests = []
    page.on('request', req => requests.push(new URL(req.url()).pathname))
    await page.goto('/zh/')
    await page.waitForLoadState('networkidle')
    const movie = page.locator('#a7s-movie')
    const image = page.locator('#a7s-screen picture img')
    await expect(image).toBeVisible()
    const poster = width <= 810 ? /^\/assets\/poster-768\.[\da-f]{16}\.webp$/ : /^\/assets\/poster\.[\da-f]{16}\.webp$/
    await expect.poll(() => image.evaluate(img => img.currentSrc.slice(location.origin.length))).toMatch(poster)
    expect(requests.filter(url => url.startsWith('/assets/poster'))).toEqual([expect.stringMatching(poster)])
    const download = page.locator('#a7s-save-movie')
    await expect(download).toHaveAttribute('href', /^\/assets\/next-stop\.[\da-f]{16}\.mp4$/)
    await page.locator('[data-ratio=tall]').click()
    await expect.poll(() => image.evaluate(img => img.currentSrc.slice(location.origin.length))).toMatch(/^\/assets\/poster-vertical\.[\da-f]{16}\.webp$/)
    await expect(download).toHaveAttribute('href', /^\/assets\/next-stop-vertical\.[\da-f]{16}\.mp4$/)
    expect(requests.filter(url => url.endsWith('.mp4'))).toEqual([])
    await page.locator('#a7s-cover').click()
    const small = width <= 810 || saveData
    await expect(movie).toHaveAttribute('src', small ? /-vertical-720p\.[\da-f]{16}\.mp4$/ : /-vertical\.[\da-f]{16}\.mp4$/)
    await page.locator('[data-ratio=wide]').click()
    await expect(movie).toHaveAttribute('src', small ? /next-stop-720p\.[\da-f]{16}\.mp4$/ : /next-stop\.[\da-f]{16}\.mp4$/)
    await expect.poll(() => image.evaluate(img => img.currentSrc.slice(location.origin.length))).toMatch(poster)
    await expect(download).toHaveAttribute('href', /^\/assets\/next-stop\.[\da-f]{16}\.mp4$/)
  })
}

test('all documentation links serve their localized social images on the preview worker', async ({ request }) => {
  const sitemap = await (await request.get('/sitemap.xml')).text()
  const docs = [...sitemap.matchAll(/<loc>([^<]+\/docs\/(?:[^/]+\/)?)<\/loc>/g)]
  expect(docs).toHaveLength(88)
  for (const [, url] of docs) {
    const path = new URL(url).pathname
    const lang = path.split('docs/')[0].split('/')[1] || 'en'
    const page = await request.get(path)
    expect(page.status(), path).toBe(200)
    const image = (await page.text()).match(/property="og:image" content="([^"]+)"/)?.[1]
    expect(image, path).toContain('https://builder.a7s.ai/assets/share-home-' + lang + '.')
    const response = await request.get(new URL(image).pathname)
    expect(response.status(), path).toBe(200)
    expect(response.headers()['content-type'], path).toBe('image/jpeg')
    const source = readFileSync(new URL('../assets/social/home-' + lang + '.jpg', import.meta.url))
    expect((await response.body()).equals(source), path).toBe(true)
  }
})

test('zero-CLS post-copy feedback, collapsible sections 04/05/07 with hash auto-open, and 3-tab demo copy CTA', async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL })

  // 1. Visible zero-CLS feedback across all 8 locales at 390px & 1440px, plus 3-step FAQ #2
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const lang of langs) {
      const { default: t } = await import(`../content/${lang}.mjs`)
      await page.goto(homePath(lang))
      await page.evaluate(() => {
        window.__postCopyCls = 0
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) window.__postCopyCls += entry.value
          }
        }).observe({ type: 'layout-shift', buffered: false })
      })
      const beforeBarTop = await page.locator('.a7s-casebar').evaluate((el) => el.getBoundingClientRect().top)
      await page.locator('[data-copy="heroPrompt"]').click()
      const fb = page.locator('#home .feedback')
      await expect(fb).toBeVisible()
      await expect(fb).not.toHaveClass(/\bsr\b/)
      await expect(fb).toHaveText(t.guide.copiedMsg)
      const check = await page.evaluate(() => {
        const fbRect = document.querySelector('#home .feedback').getBoundingClientRect()
        const barRect = document.querySelector('.a7s-casebar').getBoundingClientRect()
        return {
          cls: window.__postCopyCls,
          barTop: barRect.top,
          gap: Math.round(barRect.top - fbRect.bottom),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        }
      })
      expect(check.cls, `${lang}/${width} CLS`).toBe(0)
      expect(check.barTop, `${lang}/${width} casebar shift`).toBe(beforeBarTop)
      expect(check.gap, `${lang}/${width} gap to casebar`).toBeGreaterThanOrEqual(0)
      expect(check.overflow, `${lang}/${width} overflow`).toBe(0)

      // FAQ #2 mentions Node.js 24, Git, Approve, and Claude Code + Claude Opus 5.6 in 3 numbered steps
      const faq2 = page.locator('#faq details').nth(1)
      await faq2.locator('summary').click()
      const faq2Text = await faq2.locator('p').textContent()
      expect(faq2Text).toContain('1.')
      expect(faq2Text).toContain('2.')
      expect(faq2Text).toContain('3.')
      expect(faq2Text).toContain('Node.js 24')
      expect(faq2Text).toContain('Git')
      expect(faq2Text).toContain('Approve')
      expect(faq2Text).toContain('Claude Code')
      expect(faq2Text).toContain('Claude Opus 5.6')
    }
  }

  // 2. Post-copy auto-reset timer check with Playwright fake clock (8s)
  await page.clock.install()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/zh/')
  await page.locator('[data-copy="heroPrompt"]').click()
  await expect(page.locator('#home .feedback')).not.toHaveClass(/\bsr\b/)
  await page.clock.runFor(7500)
  await expect(page.locator('#home .feedback')).not.toHaveClass(/\bsr\b/)
  await page.clock.runFor(700)
  await expect(page.locator('#home .feedback')).toHaveClass(/\bsr\b/)
  await expect(page.locator('[data-copy="heroPrompt"]')).not.toHaveClass(/\bcopied\b/)

  // 3. WEB-11: sections 04, 05, 07 collapsed by default and auto-open on hash navigation
  await page.goto('/zh/')
  await expect(page.locator('#architecture-details')).not.toHaveAttribute('open', '')
  await expect(page.locator('#source-details')).not.toHaveAttribute('open', '')
  await expect(page.locator('#stack')).not.toHaveAttribute('open', '')
  await page.goto('/zh/#architecture')
  await expect(page.locator('#architecture-details')).toHaveAttribute('open', '')
  await page.goto('/zh/#source')
  await expect(page.locator('#source-details')).toHaveAttribute('open', '')

  // 4. WEB-15: 390px hides duplicate left copy button, shows result-card primary copy CTA, and copies 3 distinct case prompts
  await page.goto('/zh/')
  await expect(page.locator('.a7s-build > .a7s-outline')).toBeHidden()
  const copiedPrompts = []
  for (const [tabId, panelId, downloadId] of [
    ['#t-film', '#panel-film', '#a7s-save-movie'],
    ['#t-offer', '#panel-offer', '#a7s-export-offer'],
    ['#t-books', '#panel-books', '#a7s-save-books'],
  ]) {
    await page.locator(tabId).click()
    const cta = page.locator(`${panelId} .a7s-export .a7s-primary`)
    const dl = page.locator(downloadId)
    await expect(cta).toBeVisible()
    await expect(dl).toBeVisible()
    await expect(dl).toHaveClass(/a7s-export-link/)
    await cta.click()
    const clip = await page.evaluate(() => navigator.clipboard.readText())
    copiedPrompts.push(clip)
    await expect(page.locator('#a7s-toast')).toContainText('Claude Code')
  }
  expect(new Set(copiedPrompts).size).toBe(3)
  expect(copiedPrompts[0]).toContain('动画 MV 工作室')
  expect(copiedPrompts[1]).toContain('视频博主报价助手')
  expect(copiedPrompts[2]).toContain('电商对账助手')
})
