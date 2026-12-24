import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const homeFor = (lang) => (lang === 'en' ? '/docs/' : `/${lang}/docs/`)

test.describe('Docs search, lightbox, accessibility, and reading experience', () => {
  test('lazy-loads search engine and index with loading state, handles IME, closes dialog on same-page jump, keeps empty state unselected, and exposes combobox a11y', async ({ page }) => {
    const searchReqs = []
    const searchJsReqs = []
    let releaseIndex
    const indexGate = new Promise((r) => { releaseIndex = r })
    await page.route('**/assets/docs-search.*.js', async (route) => {
      searchJsReqs.push(route.request().url())
      await route.continue()
    })
    await page.route('**/docs/search-*.json', async (route) => {
      searchReqs.push(route.request().url())
      await indexGate
      await route.continue()
    })

    await page.goto('/zh/docs/getting-started/', { waitUntil: 'networkidle' })
    expect(searchJsReqs).toHaveLength(0)
    expect(searchReqs).toHaveLength(0)

    await page.click('#docsSearchBtn')
    await expect(page.locator('#docsSearchDialog')).toHaveAttribute('open', '')
    await expect.poll(() => searchJsReqs.length).toBe(1)
    await expect.poll(() => searchReqs.length).toBe(1)

    // Loading state shows while index is in flight (never flashes empty state)
    await expect(page.locator('#docsSearchResults')).toContainText('正在加载搜索索引')
    await expect(page.locator('#docsSearchResults')).not.toContainText('未找到')
    releaseIndex()
    await expect(page.locator('#docsSearchResults [role="option"]').first()).toBeVisible()

    // Combobox & listbox ARIA semantics
    const input = page.locator('#docsSearchInput')
    await expect(input).toHaveAttribute('role', 'combobox')
    await expect(input).toHaveAttribute('aria-controls', 'docsSearchResults')
    expect((await input.getAttribute('aria-label'))?.trim().length).toBeGreaterThan(0)
    await expect(page.locator('#docsSearchResults')).toHaveAttribute('role', 'listbox')
    await expect(page.locator('#docsSearchCount')).toHaveAttribute('aria-live', 'polite')

    for (const [query, expectedHrefPart] of [
      ['怎么部署', '/zh/docs/getting-started/#上线到你的-cloudflare'],
      ['域名', '/zh/docs/getting-started/#绑定自己的域名'],
      ['升级', '/zh/docs/getting-started/#升级已有项目'],
      ['wrangler', '/zh/docs/getting-started/#上线到你的-cloudflare'],
      ['谷歌登录', '/zh/docs/auth-account/'],
      ['微信支付', '/zh/docs/commerce/'],
      ['后台怎么进', '/zh/docs/admin-console/'],
      ['支付宝能用吗', '/zh/docs/commerce/'],
      ['怎么卖视频课', '/zh/docs/commerce/#怎么卖视频课'],
      ['能不能让 AI 看照片', '/zh/docs/media-containers/#能不能让-ai-看照片'],
    ]) {
      await input.fill(query)
      const first = page.locator('#docsSearchResults [role="option"]').first()
      await expect(first).toBeVisible()
      await expect(first).toHaveAttribute('href', new RegExp(expectedHrefPart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
      expect(await first.locator('mark').count()).toBeGreaterThan(0)
    }

    // Arrow key updates aria-selected and aria-activedescendant
    await input.fill('域名')
    await expect(input).toHaveAttribute('aria-activedescendant', 'docs-search-opt-0')
    await expect(page.locator('#docs-search-opt-0')).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('ArrowDown')
    await expect(input).toHaveAttribute('aria-activedescendant', 'docs-search-opt-1')
    await expect(page.locator('#docs-search-opt-1')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#docs-search-opt-0')).toHaveAttribute('aria-selected', 'false')

    // Axe WCAG AA passes with search dialog open
    const searchAxe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(searchAxe.violations).toEqual([])

    // IME composition Enter must not navigate or close dialog
    await input.fill('域名')
    const urlBeforeIme = page.url()
    await input.evaluate((el) => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))
      const e229 = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      Object.defineProperty(e229, 'keyCode', { value: 229 })
      el.dispatchEvent(e229)
    })
    await expect(page.locator('#docsSearchDialog')).toHaveAttribute('open', '')
    expect(page.url()).toBe(urlBeforeIme)

    // Empty state: no popular item is pre-selected and pressing Enter does not navigate
    await input.fill('no_such_topic_xyz_999')
    const empty = page.locator('.a7s-search-empty')
    await expect(empty).toContainText('no_such_topic_xyz_999')
    await expect(empty.locator('a[href="/start.md"]')).toBeVisible()
    await expect(page.locator('.a7s-search-popular .a7s-search-item')).toHaveCount(3)
    await expect(page.locator('.a7s-search-popular .a7s-search-item.is-active')).toHaveCount(0)
    expect(await input.getAttribute('aria-activedescendant')).toBeNull()
    await page.keyboard.press('Enter')
    await expect(page.locator('#docsSearchDialog')).toHaveAttribute('open', '')
    expect(page.url()).toBe(urlBeforeIme)

    // Same-page navigation closes the search dialog before jumping (both Enter and click)
    await input.fill('绑定自己的域名')
    await expect(page.locator('#docs-search-opt-0')).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page.locator('#docsSearchDialog')).not.toHaveAttribute('open', '')
    await expect.poll(() => decodeURIComponent(new URL(page.url()).hash)).toBe('#绑定自己的域名')

    await page.click('#docsSearchBtn')
    await expect(page.locator('#docsSearchDialog')).toHaveAttribute('open', '')
    await input.fill('升级已有项目')
    await page.locator('#docs-search-opt-0').click()
    await expect(page.locator('#docsSearchDialog')).not.toHaveAttribute('open', '')
    await expect.poll(() => decodeURIComponent(new URL(page.url()).hash)).toBe('#升级已有项目')
  })

  test('every HTTP error code in all 10x8 module guides ranks #1 (including mismatched status tolerance)', async ({ page }) => {
    const docsDir = join(repoRoot, 'docs', 'modules')
    const locales = ['en', 'zh', 'ja', 'ko', 'de', 'es', 'fr', 'pt']
    const byLang = new Map(locales.map((l) => [l, []]))
    for (const mod of readdirSync(docsDir).sort()) {
      const slug = mod.replace(/^\d+-/, '')
      for (const lang of locales) {
        const text = readFileSync(join(docsDir, mod, `${lang}.md`), 'utf8')
        const seen = new Set()
        for (const m of text.matchAll(/`([45]\d\d\s+[a-z][a-z0-9_]+)`/g)) {
          seen.add(m[1])
          seen.add(m[1].split(/\s+/)[1])
        }
        for (const query of seen) byLang.get(lang).push({ slug, query })
      }
    }

    let totalChecked = 0
    for (const [lang, cases] of byLang) {
      expect(cases.length, `${lang} error code count`).toBeGreaterThanOrEqual(16)
      await page.goto(`${homeFor(lang)}getting-started/`, { waitUntil: 'networkidle' })
      await page.click('#docsSearchBtn')
      await expect(page.locator('#docsSearchResults [role="option"]').first()).toBeVisible()
      for (const { slug, query } of cases) {
        await page.fill('#docsSearchInput', query)
        const firstHref = await page.locator('#docsSearchResults [role="option"]').first().getAttribute('href')
        expect(firstHref, `[${lang}] "${query}" must rank #1 in /docs/${slug}/`).toContain(`/docs/${slug}/#`)
        totalChecked += 1
      }
    }
    expect(totalChecked).toBeGreaterThanOrEqual(128)

    // Mismatched HTTP status prefix still ranks the real 403 view_as_read_only section #1
    await page.goto('/docs/getting-started/', { waitUntil: 'networkidle' })
    await page.click('#docsSearchBtn')
    await expect(page.locator('#docsSearchResults [role="option"]').first()).toBeVisible()
    await page.fill('#docsSearchInput', '409 view_as_read_only')
    const firstHref = await page.locator('#docsSearchResults [role="option"]').first().getAttribute('href')
    expect(firstHref).toContain('/docs/admin-console/#read-only-view-as')
  })

  test('opens native dialog lightbox with background scroll lock, restores focus on Esc, supports mobile 1:1 pan, no-JS fallback, and passes axe WCAG AA', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(`${baseURL}/zh/docs/commerce/`, { waitUntil: 'networkidle' })
    const trigger = page.locator('article a.a7s-zoom').first()
    const href = await trigger.getAttribute('href')
    expect(href).toMatch(/^\/assets\/docs\//)

    await trigger.click()
    await expect(page.locator('#docsLightbox')).toHaveAttribute('open', '')
    await expect(page.locator('#docsLightboxImg')).toHaveAttribute('src', href)
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden')

    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(axe.violations).toEqual([])

    await page.keyboard.press('Escape')
    await expect(page.locator('#docsLightbox')).not.toHaveAttribute('open', '')
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden')
    expect(await trigger.evaluate((el) => document.activeElement === el)).toBe(true)
    await ctx.close()

    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const mob = await mobCtx.newPage()
    await mob.goto(`${baseURL}/zh/docs/commerce/`, { waitUntil: 'networkidle' })
    await mob.locator('article a.a7s-zoom').first().click()
    await expect(mob.locator('#docsLightbox')).toHaveAttribute('open', '')
    expect(await mob.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden')
    const pan = await mob.evaluate(() => {
      const stage = document.querySelector('.a7s-lb-stage')
      return { scrollWidth: stage.scrollWidth, clientWidth: stage.clientWidth }
    })
    expect(pan.scrollWidth).toBeGreaterThan(pan.clientWidth)
    await mobCtx.close()

    const noJsCtx = await browser.newContext({ javaScriptEnabled: false })
    const noJsPage = await noJsCtx.newPage()
    await noJsPage.goto(`${baseURL}/docs/commerce/`, { waitUntil: 'load' })
    const rawHref = await noJsPage.locator('article a.a7s-zoom').first().getAttribute('href')
    await noJsPage.locator('article a.a7s-zoom').first().click()
    await noJsPage.waitForURL((url) => url.pathname === rawHref)
    await noJsCtx.close()
  })

  test('search closed while loading stays closed, and a failed load can be retried without losing the typed words', async ({ page }) => {
    const dialog = page.locator('#docsSearchDialog')
    const options = page.locator('#docsSearchResults [role="option"]')
    let release
    await page.route('**/assets/docs-search.*.js', async (route) => {
      await new Promise((resolve) => { release = resolve })
      await route.continue()
    })
    await page.goto('/zh/docs/getting-started/', { waitUntil: 'networkidle' })
    await page.click('#docsSearchBtn')
    await expect.poll(() => typeof release).toBe('function')
    await page.keyboard.press('Escape')
    await expect(dialog).not.toHaveAttribute('open', '')
    const loaded = page.waitForResponse('**/assets/docs-search.*.js')
    release()
    await (await loaded).finished()
    await page.waitForFunction(() => typeof window.__a7sDocsSearchInit === 'function')
    await page.waitForTimeout(200)
    await expect(dialog).not.toHaveAttribute('open', '')
    await page.unroute('**/assets/docs-search.*.js')

    for (const pattern of ['**/assets/docs-search.*.js', '**/docs/search-*.json']) {
      await page.route(pattern, (route) => route.abort())
      await page.goto('/zh/docs/commerce/', { waitUntil: 'networkidle' })
      await page.click('#docsSearchBtn')
      await page.keyboard.type('退款')
      const retry = page.getByRole('button', { name: '重试' })
      await expect(retry).toBeVisible()
      await page.keyboard.type('步骤')
      await expect(retry).toBeVisible()
      expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44)
      await page.unroute(pattern)
      await retry.click()
      await expect(options.first()).toBeVisible()
      await expect(page.locator('#docsSearchInput')).toHaveValue('退款步骤')
      await expect(page.locator('#docsSearchInput')).toBeFocused()
    }
  })

  test('mobile layouts avoid overflow at 360px/390px, search input stays >=16px, legacy marketing-blog anchors resolve, and TOC/lang switch work', async ({ browser, baseURL }) => {
    // 1. Japanese marketing page & key docs have zero horizontal overflow at 360px and 390px; search input >= 16px
    for (const width of [360, 390]) {
      const mobCtx = await browser.newContext({ viewport: { width, height: 844 } })
      const mob = await mobCtx.newPage()
      for (const path of ['/ja/docs/marketing-blog/', '/ja/docs/', '/zh/docs/commerce/', '/zh/docs/getting-started/']) {
        await mob.goto(`${baseURL}${path}`, { waitUntil: 'networkidle' })
        const overflow = await mob.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        expect(overflow, `${path} at ${width}px overflow`).toBeLessThanOrEqual(0)
      }
      await mob.click('#docsSearchBtn')
      await expect(mob.locator('#docsSearchDialog')).toHaveAttribute('open', '')
      const fontSize = await mob.locator('#docsSearchInput').evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize))
      expect(fontSize, `search input font-size at ${width}px`).toBeGreaterThanOrEqual(16)
      const closeBtn = mob.locator('#docsSearchClose')
      await expect(closeBtn).toBeVisible()
      const ariaLabel = await closeBtn.getAttribute('aria-label')
      expect((ariaLabel || '').trim().length, `close button aria-label at ${width}px`).toBeGreaterThan(0)
      const box = await closeBtn.boundingBox()
      expect(box && box.width, `close button width at ${width}px`).toBeGreaterThanOrEqual(44)
      expect(box && box.height, `close button height at ${width}px`).toBeGreaterThanOrEqual(44)
      const dialogOverflow = await mob.locator('#docsSearchDialog').evaluate((el) => el.scrollWidth - el.clientWidth)
      expect(dialogOverflow, `search dialog overflow at ${width}px`).toBeLessThanOrEqual(0)
      await expect(mob.locator('.a7s-search-hints')).toBeHidden()
      await closeBtn.click()
      await expect(mob.locator('#docsSearchDialog')).not.toHaveAttribute('open', '')
      await mobCtx.close()
    }

    // 2. Legacy 6-locale marketing-blog anchors exist in DOM
    const legacyAnchors = [
      ['de', 'deterministischer-merge-seo'],
      ['es', 'fusión-determinista-y-seo'],
      ['fr', 'fusion-déterministe-et-seo'],
      ['ja', '決定論的マージと-seo'],
      ['ko', '결정론적-병합-및-seo'],
      ['pt', 'mescla-determinística-e-seo'],
    ]
    const anchorCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const anchorPage = await anchorCtx.newPage()
    for (const [lang, legacyId] of legacyAnchors) {
      await anchorPage.goto(`${baseURL}/${lang}/docs/marketing-blog/#${encodeURIComponent(legacyId)}`, { waitUntil: 'networkidle' })
      const exists = await anchorPage.evaluate((id) => Boolean(document.getElementById(id)), legacyId)
      expect(exists, `${lang} legacy anchor #${legacyId}`).toBe(true)
    }
    await anchorCtx.close()

    // 3. Mobile collapsible TOC at 390px vs hidden at 1440px
    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const mob = await mobCtx.newPage()
    await mob.goto(`${baseURL}/zh/docs/getting-started/`, { waitUntil: 'networkidle' })
    const mobToc = mob.locator('.a7s-mobile-toc')
    await expect(mobToc).toBeVisible()
    await expect(mobToc).not.toHaveAttribute('open', '')
    await mobToc.locator('summary').click()
    await expect(mobToc).toHaveAttribute('open', '')
    const thirdLink = mobToc.locator('a[href^="#"]').nth(2)
    await thirdLink.click()
    await expect(mobToc).not.toHaveAttribute('open', '')
    await mobCtx.close()

    // 4. Desktop hides mobile TOC + cross-locale switch from EN section 3 lands on ZH section 3 (#s-3)
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await deskCtx.newPage()
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { get: () => 'Win32' })
      Object.defineProperty(navigator, 'userAgentData', { get: () => ({ platform: 'Windows' }) })
    })
    const shortcutJsReqs = []
    const shortcutIdxReqs = []
    await page.route('**/assets/docs-search.*.js', async (route) => {
      shortcutJsReqs.push(route.request().url())
      await route.continue()
    })
    await page.route('**/docs/search-*.json', async (route) => {
      shortcutIdxReqs.push(route.request().url())
      await route.continue()
    })
    await page.goto(`${baseURL}/docs/getting-started/`, { waitUntil: 'networkidle' })
    expect(shortcutJsReqs).toHaveLength(0)
    expect(shortcutIdxReqs).toHaveLength(0)
    await expect(page.locator('.a7s-mobile-toc')).toBeHidden()
    await expect(page.locator('#docsSearchBtn kbd')).toHaveText('Ctrl K')
    await page.keyboard.press('Control+k')
    await expect(page.locator('#docsSearchDialog')).toHaveAttribute('open', '')
    await expect.poll(() => shortcutJsReqs.length).toBe(1)
    await expect.poll(() => shortcutIdxReqs.length).toBe(1)
    await expect(page.locator('.a7s-search-hints')).toBeVisible()
    await page.click('#docsSearchClose')
    await expect(page.locator('#docsSearchDialog')).not.toHaveAttribute('open', '')

    await page.locator('.a7s-docs-toc a[href^="#"]').nth(2).click()
    await page.locator('#docsLanguages summary').click()
    const zhLink = page.locator('#docsLanguages a[data-lang="zh"]')
    await expect(zhLink).toHaveAttribute('href', '/zh/docs/getting-started/#s-3')
    await zhLink.click()
    await page.waitForURL('**/zh/docs/getting-started/#s-3')
    await page.waitForTimeout(100)
    const zhThirdTop = await page.evaluate(() => {
      const h2s = document.querySelectorAll('.a7s-prose h2[id]')
      return h2s[2].getBoundingClientRect().top
    })
    expect(zhThirdTop).toBeGreaterThanOrEqual(-40)
    expect(zhThirdTop).toBeLessThan(260)
    await deskCtx.close()
  })
})
