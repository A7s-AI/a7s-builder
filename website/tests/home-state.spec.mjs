import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { homePath, locales } from '../locales.mjs'

const langs = Object.keys(locales)
const websiteDir = fileURLToPath(new URL('..', import.meta.url))
const repoDir = fileURLToPath(new URL('../..', import.meta.url))
const referenceTree = 'b4e0b6f5d360ffd111fb6c2a0a0ab5b736b7cd1a'

function renderReferenceSite(tempDir) {
  const archive = join(tempDir, 'reference.tar')
  execFileSync('git', ['--no-replace-objects', 'archive', '--output', archive, referenceTree, 'website', 'START.md', 'docs', 'scripts/lib'], {
    cwd: repoDir,
  })
  execFileSync('tar', ['-xf', archive, '-C', tempDir])
  const refWebsite = join(tempDir, 'website')
  symlinkSync(join(websiteDir, 'node_modules'), join(refWebsite, 'node_modules'), 'junction')
  execFileSync(process.execPath, ['generate.mjs'], { cwd: refWebsite })
  return join(refWebsite, 'public')
}

async function captureExpandedSectionData(browser, publicDir, { lang = 'zh', expandFolds, width, colorScheme }) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    colorScheme,
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  })
  try {
    const page = await context.newPage()
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== 'http://127.0.0.1') return route.abort()
      const pathname = url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '')
      return route.fulfill({ path: join(publicDir, pathname) })
    })
    await page.goto(`http://127.0.0.1${homePath(lang)}`)
    await page.evaluate(() => document.fonts.ready)

    let collapsedMetricsVisible = true
    if (expandFolds) {
      collapsedMetricsVisible = await page.evaluate(() => {
        const metrics = document.querySelector('#source .a7s-metrics')
        const inventory = document.querySelector('#source .a7s-inventory')
        const details = document.querySelector('#source-details')
        if (!metrics || !inventory || !details) return false
        return !details.open
          && !details.contains(metrics)
          && !details.contains(inventory)
          && metrics.getBoundingClientRect().height > 0
          && inventory.getBoundingClientRect().height > 0
      })
      await page.locator('#architecture-details > summary').click()
      await page.locator('#source-details > summary').click()
    }
    await page.locator('#stack > summary').click()
    const captured = await page.evaluate(() => {
      const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim()
      const pickText = (el) => {
        const s = getComputedStyle(el)
        return {
          fontSize: s.fontSize,
          lineHeight: s.lineHeight,
          color: s.color,
          marginTop: s.marginTop,
          marginBottom: s.marginBottom,
          paddingTop: s.paddingTop,
          paddingBottom: s.paddingBottom,
        }
      }
      const styles = {}
      const archDeck = document.querySelector('#architecture .a7s-deck')
      const deckStyle = getComputedStyle(archDeck)
      styles.archDeck = { fontSize: deckStyle.fontSize, lineHeight: deckStyle.lineHeight, color: deckStyle.color }
      document.querySelectorAll('#architecture .a7s-case-study').forEach((article, i) => {
        const paragraphs = article.querySelectorAll('p')
        styles[`archCase${i}Risk`] = pickText(paragraphs[0])
        styles[`archCase${i}Guard`] = pickText(paragraphs[1])
      })
      const metrics = document.querySelector('#source .a7s-metrics')
      const inventory = document.querySelector('#source .a7s-inventory')
      styles.sourceInventory = pickText(inventory)
      styles.sourceMetricsMarginBottom = getComputedStyle(metrics).marginBottom
      styles.inventoryBelowMetrics = inventory.getBoundingClientRect().top >= metrics.getBoundingClientRect().bottom - 1
      document.querySelectorAll('#source .split p').forEach((p, i) => {
        styles[`sourceSplitP${i}`] = pickText(p)
      })
      const stackP = document.querySelector('#stack p')
      if (stackP) styles.stackP = pickText(stackP)

      const sentences = {
        architecture: [
          norm(document.querySelector('#architecture-title')?.textContent),
          norm(archDeck?.textContent),
          ...Array.from(document.querySelectorAll('#architecture .a7s-case-study h3, #architecture .a7s-case-study p')).map((n) => norm(n.textContent)),
        ],
        source: [
          norm(document.querySelector('#source-title')?.textContent),
          ...Array.from(document.querySelectorAll('#source .a7s-metrics dt, #source .a7s-metrics dd')).map((n) => norm(n.textContent)),
          norm(inventory?.textContent),
          ...Array.from(document.querySelectorAll('#source .split h3, #source .split dt, #source .split dd, #source .split p, #source .split li')).map((n) => norm(n.textContent)),
        ],
        stack: [
          norm(document.querySelector('#stack > summary')?.textContent),
          ...Array.from(document.querySelectorAll('#stack dt, #stack dd b, #stack dd p')).map((n) => norm(n.textContent)),
        ],
      }
      return { styles, sentences }
    })
    return { ...captured, collapsedMetricsVisible }
  } finally {
    await context.close()
  }
}

function normalizeDynamicSchemaCounts(sentences) {
  const normalizeLine = (line) =>
    String(line || '')
      .replace(/\b(?:63|67)\s*\/\s*(?:37|39)\b/g, '<TABLES> / <TRIGGERS>')
      .replace(/\b(?:63|67)\b/g, '<TABLES>')
      .replace(/\b(?:37|39)\b/g, '<TRIGGERS>')
      .replace(/\b(?:69|73)\b/g, '<TOTAL_TABLES>')
  return {
    ...sentences,
    source: sentences.source.map(normalizeLine),
  }
}

test('expanded sections 04, 05, and 07 match v1.4.1 typography, copy across all 8 locales, and keep section 05 metrics outside the fold', async ({ browser }) => {
  const tempDir = mkdtempSync(join(tmpdir(), 'builder-expanded-regression-'))
  try {
    const refPublic = renderReferenceSite(tempDir)
    const candidatePublic = join(websiteDir, 'public')
    for (const width of [1440, 390]) {
      for (const colorScheme of ['light', 'dark']) {
        const baseline = await captureExpandedSectionData(browser, refPublic, { lang: 'zh', expandFolds: false, width, colorScheme })
        const candidate = await captureExpandedSectionData(browser, candidatePublic, { lang: 'zh', expandFolds: true, width, colorScheme })
        expect(candidate.collapsedMetricsVisible, `${width}/${colorScheme} metrics & inventory visible before expanding`).toBe(true)
        expect(candidate.styles.inventoryBelowMetrics, `${width}/${colorScheme} inventory below metrics`).toBe(true)
        expect(candidate.styles, `${width}/${colorScheme} expanded styles`).toEqual(baseline.styles)
      }
    }
    for (const lang of langs) {
      const baseline = await captureExpandedSectionData(browser, refPublic, { lang, expandFolds: false, width: 1440, colorScheme: 'light' })
      const candidate = await captureExpandedSectionData(browser, candidatePublic, { lang, expandFolds: true, width: 1440, colorScheme: 'light' })
      expect(candidate.collapsedMetricsVisible, `${lang} metrics outside fold`).toBe(true)
      expect(
        normalizeDynamicSchemaCounts(candidate.sentences),
        `${lang} expanded section 04/05/07 sentences vs v1.4.1`,
      ).toEqual(normalizeDynamicSchemaCounts(baseline.sentences))
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
})

test('storyboard frames use 480x270 sharp assets on 2x displays and advisor portrait is lazy-loaded', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    await page.goto(`${baseURL}/zh/`)
    const portrait = page.locator('#raphael img')
    await expect(portrait).toHaveAttribute('loading', 'lazy')

    const frames = page.locator('.a7s-frames img')
    await expect(frames).toHaveCount(4)
    for (let i = 0; i < 4; i += 1) {
      await frames.nth(i).scrollIntoViewIfNeeded()
      const info = await frames.nth(i).evaluate(async (img) => {
        if (!img.complete) await img.decode()
        return { w: img.naturalWidth, h: img.naturalHeight, attrW: img.getAttribute('width'), attrH: img.getAttribute('height') }
      })
      expect(info, `shot-${i + 1}`).toEqual({ w: 480, h: 270, attrW: '480', attrH: '270' })
    }
  } finally {
    await context.close()
  }
})

test('post-copy feedback has zero overlap with hero elements across all 8 locales, follows 8s/Tab/scroll rules, and keeps copy-failure prompt pinned', async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL })

  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 })
    for (const lang of langs) {
      await page.goto(homePath(lang))
      await page.evaluate(() => {
        window.__copyStateCls = 0
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) window.__copyStateCls += entry.value
          }
        }).observe({ type: 'layout-shift', buffered: false })
      })
      const beforeBarTop = await page.locator('.a7s-casebar').evaluate((el) => el.getBoundingClientRect().top)
      await page.locator('[data-copy="heroPrompt"]').click()
      const fb = page.locator('#home .feedback')
      await expect(fb).toBeVisible()
      await expect(fb).not.toHaveClass(/\bsr\b/)
      const metrics = await page.evaluate(() => {
        const overlaps = (a, b) => {
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
          return w > 0.5 && h > 0.5
        }
        const fbRect = document.querySelector('#home .feedback').getBoundingClientRect()
        const barRect = document.querySelector('.a7s-casebar').getBoundingClientRect()
        const targets = {
          cmdBox: document.querySelector('#home .a7s-cmd-box').getBoundingClientRect(),
          heroPrompt: document.querySelector('#heroPrompt').getBoundingClientRect(),
          heading: document.querySelector('#home h1').getBoundingClientRect(),
          lead: document.querySelector('#home .a7s-hero-lead').getBoundingClientRect(),
          copyBtn: document.querySelector('#home [data-copy="heroPrompt"]').getBoundingClientRect(),
          casebar: barRect,
        }
        const colliding = Object.entries(targets)
          .filter(([, rect]) => overlaps(fbRect, rect))
          .map(([name]) => name)
        return {
          cls: window.__copyStateCls,
          barTop: barRect.top,
          gap: Math.round(barRect.top - fbRect.bottom),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          colliding,
        }
      })
      expect(metrics.cls, `${lang}/${width} CLS`).toBe(0)
      expect(metrics.barTop, `${lang}/${width} barTop`).toBe(beforeBarTop)
      expect(metrics.gap, `${lang}/${width} gap above case tabs`).toBeGreaterThanOrEqual(0)
      expect(metrics.overflow, `${lang}/${width} horizontal overflow`).toBe(0)
      expect(metrics.colliding, `${lang}/${width} overlapping hero elements`).toEqual([])
    }
  }

  // Interaction dismissal rules with deterministic clock
  await page.clock.install()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/zh/')
  const copyBtn = page.locator('[data-copy="heroPrompt"]')
  const fb = page.locator('#home .feedback')
  const hints = page.locator('#home .a7s-hero-hints')

  // 1) Tab closes immediately
  await copyBtn.click()
  await expect(fb).not.toHaveClass(/\bsr\b/)
  await page.keyboard.press('Tab')
  await expect(fb).toHaveClass(/\bsr\b/)
  await expect(hints).toBeVisible()

  // 2) Clicking elsewhere does NOT dismiss
  await copyBtn.click()
  await expect(fb).not.toHaveClass(/\bsr\b/)
  await page.locator('#home h1').click()
  await expect(fb).not.toHaveClass(/\bsr\b/)

  // 3) Scrolling >120px within 2.5s does NOT dismiss
  await page.clock.runFor(1500)
  await page.evaluate(() => window.scrollTo(0, 200))
  await expect(fb).not.toHaveClass(/\bsr\b/)
  await page.evaluate(() => window.scrollTo(0, 0))

  // 4) After >=2.5s, scrolling <=120px does NOT dismiss; scrolling >120px DOES dismiss
  await page.clock.runFor(1200)
  await page.evaluate(() => window.scrollTo(0, 120))
  await expect(fb).not.toHaveClass(/\bsr\b/)
  await page.evaluate(() => window.scrollTo(0, 140))
  await expect(fb).toHaveClass(/\bsr\b/)
  await expect(hints).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 0))

  // 5) Auto-dismiss at 8 seconds (still visible at 7.5s, hidden at 8.2s)
  await copyBtn.click()
  await expect(fb).not.toHaveClass(/\bsr\b/)
  await page.clock.runFor(7500)
  await expect(fb).not.toHaveClass(/\bsr\b/)
  await page.clock.runFor(700)
  await expect(fb).toHaveClass(/\bsr\b/)
  await expect(copyBtn).not.toHaveClass(/\bcopied\b/)

  // 6) Copy failure stays pinned across long-press, right-click, text selection, scroll, Tab, and >10s until next copy click
  await page.evaluate(() => {
    window.__origClipboard = navigator.clipboard
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('denied')) },
    })
    window.__origExecCommand = document.execCommand
    document.execCommand = () => false
  })
  await copyBtn.click()
  await expect(fb).not.toHaveClass(/\bsr\b/)
  await expect(fb).toHaveClass(/a7s-feedback-warn/)
  const failBtnLabel = await copyBtn.locator('span').textContent()
  expect(failBtnLabel).not.toBe('复制指令')

  // Simulate long press, right-click, selecting text, Tab, scrolling 300px, and waiting 12 seconds
  const promptEl = page.locator('#heroPrompt')
  const box = await promptEl.boundingBox()
  await page.mouse.move(box.x + 20, box.y + 10)
  await page.mouse.down()
  await page.clock.runFor(600)
  await page.mouse.up()
  await promptEl.click({ button: 'right' })
  await page.evaluate(() => {
    const r = document.createRange()
    r.selectNodeContents(document.getElementById('heroPrompt'))
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(r)
  })
  await page.keyboard.press('Tab')
  await page.clock.runFor(3500)
  await page.evaluate(() => window.scrollTo(0, 300))
  await page.clock.runFor(9000)
  await expect(fb).not.toHaveClass(/\bsr\b/)
  await expect(fb).toHaveClass(/a7s-feedback-warn/)
  await expect(copyBtn.locator('span')).toHaveText(failBtnLabel)

  // Clicking copy again after clipboard recovers transitions to normal copied state
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: window.__origClipboard })
    document.execCommand = window.__origExecCommand
    window.scrollTo(0, 0)
  })
  await copyBtn.click()
  await expect(fb).not.toHaveClass(/a7s-feedback-warn/)
  await expect(copyBtn).toHaveClass(/\bcopied\b/)
})
