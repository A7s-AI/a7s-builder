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
  expect(await res.text()).toContain('# a7S Builder')

  const upper = await request.get('/START.md', {
    maxRedirects: 0,
    headers: { 'Accept-Language': 'zh-CN' },
  })
  expect(upper.status()).toBe(308)
  expect(upper.headers()['location']).toBe('/start.md')
})

const buttons = (page, key) => page.locator(`[data-opt="${key}"] button`)

test('language selection, regional codes, legacy /en/ and /guide redirects, and unsupported language fallback', async ({
  request,
}) => {
  const rootEn = await request.get('/', { headers: { 'Accept-Language': 'nl' }, maxRedirects: 0 })
  expect(rootEn.status()).toBe(200)
  expect(rootEn.headers()['content-language']).toBe('en')
  expect(rootEn.headers()['vary']).toBe('Accept-Language, Cookie')
  expect(rootEn.headers()['cache-control']).toBe('private, no-store')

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
      expect(rootDirect.headers()['cache-control']).toBe('private, no-store')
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
        expect(finalRes.headers()['cache-control']).toBe('private, no-store')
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
      expect(await note.locator('img').evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true)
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
      const footerLinks = page.locator('footer .footer-links a')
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

      // Credit ledger receipts & a7S funnel numbers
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
      await page.locator('#stack summary').click()
      await expect(page.locator('#stack dt:visible')).toHaveCount(6)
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
  expect(wideFile && tallFile).toBeTruthy()

  for (const [hashed, src] of [
    [wideFile, 'next-stop.mp4'],
    [tallFile, 'next-stop-vertical.mp4'],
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
