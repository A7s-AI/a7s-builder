import { expect, type Page } from '@playwright/test'
import site from '../site.config.json' with { type: 'json' }
import { test } from './fixtures'
import {
  hasCustomStudioRoute,
  hasExampleStudio,
  homeHasStudio,
  STUDIO_REMOVED_SKIP_REASON,
  studioPath,
} from './studio-entry'

const official = 'officialDemo' in site && site.officialDemo === true

function gate() {
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  return { waiting, release }
}

async function deferClient(page: Page) {
  const scripts = gate()
  const config = gate()
  const requested = gate()
  const hydrated = gate()
  await page.route('**/*', async route => {
    if (route.request().resourceType() === 'script') {
      requested.release()
      await scripts.waiting
    }
    await route.fallback()
  })
  await page.route('**/api/config', async route => {
    hydrated.release()
    await config.waiting
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), analytics: null } })
  })
  return { scripts, config, requested, hydrated }
}

async function checkCustomRoute(page: Page, origin: string, routePath: string, file: string) {
  const label = routePath === '/' ? 'homepage' : `route ${routePath}`
  const pageErrors: string[] = []
  const onPageError = (err: Error) => pageErrors.push(err.message)
  page.on('pageerror', onPageError)
  // Owner services are unavailable in the isolated fixture. Judge the rendered
  // document even when one of those requests fails, while still blocking cross-origin requests.
  await page.route(url => url.origin !== origin, route => route.abort())
  const inspectVisibleState = () =>
    page.evaluate(() => {
      const bodyText = document.body?.textContent ?? ''
      if (/\bSomething went wrong!\b/.test(bodyText) && document.querySelector('button')) {
        return 'error'
      }
      let content = false
      for (const el of document.querySelectorAll('body, body *')) {
        if (el.closest('[aria-label="Live theme preview dock"], .starter-commerce-nav, [data-sonner-toaster]')) continue
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
        // External image CDNs are blocked in the isolated fixture, so a visible <img>
        // with a non-empty src counts as content even if naturalWidth is 0.
        if (el instanceof HTMLImageElement && Boolean(el.getAttribute('src')?.trim())) {
          content = true
          continue
        }
        const box = el.getBoundingClientRect()
        if (!box.width || !box.height || box.bottom <= 0 || box.right <= 0 ||
          box.left >= innerWidth || box.top >= innerHeight) continue
        if (el.matches('strong') && el.textContent?.trim() === 'Something went wrong!' &&
          el.nextElementSibling?.matches('button')) return 'error'
        if (el.matches('a[href], button, input, select, textarea, video, canvas, svg, iframe, [aria-busy="true"], [role="progressbar"]')) {
          content = true
        }
        const style = getComputedStyle(el)
        if (style.backgroundImage && style.backgroundImage !== 'none') content = true
        if (style.animationName && style.animationName !== 'none' && Number.parseFloat(style.animationDuration) > 0) {
          content = true
        }
        if (Array.from(el.childNodes).some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) {
          content = true
        }
      }
      return content ? 'visible' : 'empty'
    })
  try {
    const response = await page.goto(routePath, { waitUntil: 'load' }).catch(cause => {
      const detail = cause instanceof Error ? cause.message : String(cause)
      if (/ERR_TOO_MANY_REDIRECTS/i.test(detail)) {
        throw new Error(`${file}: ${label} redirect loop`, { cause })
      }
      throw new Error(`${file}: could not open ${label}`, { cause })
    })
    if (!response) throw new Error(`${file}: could not open ${label}`)

    // Allow same-origin redirects (for example /landing, /studio, or a custom app route),
    // while rejecting cross-origin jumps, redirect loops, or failing landing pages.
    const seenUrls = new Set<string>()
    let hops = 0
    for (let req: ReturnType<typeof response.request> | null = response.request(); req; req = req.redirectedFrom()) {
      const reqUrl = req.url()
      if (new URL(reqUrl).origin !== origin) {
        throw new Error(`${file}: ${label} redirected outside this site (${reqUrl})`)
      }
      if (seenUrls.has(reqUrl) || ++hops > 10) {
        throw new Error(`${file}: ${label} redirect loop`)
      }
      seenUrls.add(reqUrl)
    }
    if (!response.ok()) throw new Error(`${file}: ${label} returned HTTP ${response.status()}`)
    const finalUrl = page.url()
    if (finalUrl && new URL(finalUrl).origin !== origin) {
      throw new Error(`${file}: ${label} redirected outside this site (${finalUrl})`)
    }

    await expect.poll(async () => {
      if (pageErrors.length > 0) {
        throw new Error(`${file}: ${label} threw uncaught runtime error: ${pageErrors[0]}`)
      }
      const currentUrl = page.url()
      if (currentUrl && new URL(currentUrl).origin !== origin) {
        throw new Error(`${file}: ${label} redirected outside this site (${currentUrl})`)
      }
      const state = await inspectVisibleState()
      if (state === 'error') throw new Error(`${file}: ${label} rendered the default error boundary`)
      return state
    }, { message: `${file}: ${label} has no visible content`, timeout: 15_000 }).toBe('visible')

    // Wait for client hydration and initial useEffect hooks to settle before declaring the custom route healthy.
    // Prevents false greens when SSR markup renders fine but client mount / useEffect throws.
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {})
    await page.evaluate(
      () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 350)))),
    )
    if (pageErrors.length > 0) {
      throw new Error(`${file}: ${label} threw uncaught client error after hydration: ${pageErrors[0]}`)
    }
    const postHydrationState = await inspectVisibleState()
    if (postHydrationState === 'error') {
      throw new Error(`${file}: ${label} rendered the error boundary after hydration`)
    }
    if (postHydrationState !== 'visible') {
      throw new Error(`${file}: ${label} became empty after client hydration`)
    }
  } finally {
    page.off('pageerror', onPageError)
  }
}

test('negotiates each home document independently and honors explicit locale', async ({ request, page, baseURL }) => {
  if (!homeHasStudio) await checkCustomRoute(page, baseURL!, '/', 'src/routes/index.tsx')
  if (hasCustomStudioRoute) await checkCustomRoute(page, baseURL!, '/studio', 'src/routes/studio.tsx')
  if (!studioPath) {
    console.log(`[studio-entry] ${STUDIO_REMOVED_SKIP_REASON}`)
    // Example studio removed: verify core SSR document negotiation remains healthy on a built-in route.
    for (const [path, header, expected] of [
      ['', 'en;q=0.3, zh-CN;q=0.9', 'zh'],
      ['?lang=ja', 'zh-CN', 'ja'],
    ]) {
      const response = await request.get('/privacy' + path, { headers: { 'Accept-Language': header } })
      expect(response.ok()).toBe(true)
      expect(await response.text()).toContain('<html lang="' + expected + '"')
    }
    return
  }
  for (const [path, header, expected] of [
    ['', 'en;q=0.3, zh-CN;q=0.9', 'zh'],
    ['', 'fr;q=0, en-US', 'en'],
    ['?lang=ja', 'zh-CN', 'ja'],
    ['?lang=invalid', 'ko-KR', 'ko'],
  ]) {
    const response = await request.get(studioPath + path, { headers: { 'Accept-Language': header } })
    expect(response.ok()).toBe(true)
    expect(response.headers()['cache-control']).toContain('no-store')
    expect(response.headers().vary.toLowerCase()).toContain('accept-language')
    expect(await response.text()).toContain('<html lang="' + expected + '"')
  }
})

test.describe('first input on a slow connection', () => {
  test.skip(!official, 'The wish composer is opt-in.')
  test.skip(!hasExampleStudio, STUDIO_REMOVED_SKIP_REASON)
  test.use({ locale: 'zh-CN' })

  for (const method of ['typing', 'paste', 'composition', 'clear']) {
    test('keeps ' + method + ' before hydration, through locale changes and a delayed config', async ({ page, context }, info) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'])
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      page.on('console', message => {
        if (/hydra(t|tion)|did not match|server rendered HTML|uncontrolled (input|textarea)/i.test(message.text())) {
          errors.push(message.text())
        }
      })
      const { scripts, config, requested, hydrated } = await deferClient(page)
      const field = page.locator('.wish textarea')
      const copy = page.locator('.wish .primary')
      const input = '  设计一本旅行手账\n保留原文 🌙  '
      const session = await context.newCDPSession(page)
      try {
        await page.goto(studioPath!, { waitUntil: 'commit' })
        await requested.waiting
        await expect(field).toBeEditable()
        await expect(copy).toBeDisabled()
        await expect(page.locator('html')).toHaveAttribute('lang', 'zh')
        await expect(page.locator('h1')).toContainText('许愿式编程')
        await field.focus()
        if (method === 'paste') {
          await page.evaluate(value => navigator.clipboard.writeText(value), input)
          await page.keyboard.press('ControlOrMeta+v')
        } else if (method === 'composition') {
          await session.send('Input.imeSetComposition', { text: '旅行', selectionStart: 2, selectionEnd: 2 })
        } else {
          await page.keyboard.type('Draft')
          await field.fill(method === 'clear' ? '' : input)
          if (method === 'clear') await field.blur()
        }
        const before = method === 'clear' ? '' : method === 'composition' ? '旅行' : input
        expect(await field.inputValue()).toBe(before)
        if (method === 'typing') await page.screenshot({ path: info.outputPath('before-hydration.png'), caret: 'initial' })
        scripts.release()
        await hydrated.waiting
        expect(await field.inputValue()).toBe(before)
        if (method === 'composition') await session.send('Input.insertText', { text: input })
        const value = method === 'clear' ? '' : input
        expect(await field.inputValue()).toBe(value)
        await page.locator('select').selectOption('en')
        await expect(page.locator('html')).toHaveAttribute('lang', 'en')
        expect(await field.inputValue()).toBe(value)
        const response = page.waitForResponse('**/api/config')
        config.release()
        await response
        await page.locator('select').selectOption('zh')
        await expect(page.locator('html')).toHaveAttribute('lang', 'zh')
        expect(await field.inputValue()).toBe(value)
        if (value) {
          await copy.click()
          await expect(page.locator('.copy-state')).not.toBeEmpty()
          const command = await page.evaluate(() => navigator.clipboard.readText())
          expect(command).toContain('https://builder.a7s.ai/start.md')
          expect(command).toContain('「' + value + '」')
        } else {
          await expect(copy).toBeDisabled()
        }
        expect(errors).toEqual([])
      } finally {
        scripts.release()
        config.release()
        await session.detach()
      }
    })
  }
})
