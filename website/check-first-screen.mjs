// Render both sides in the same Chromium process so OS fonts and rasterization match.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { chromium } from '@playwright/test'

// Public v1.4.1, commit ddb68a8481de28420d6924ce92cbcd31a6006758.
// Pin the tree, not a mutable ref. A shallow checkout without this tree must fail.
const tree = 'b4e0b6f5d360ffd111fb6c2a0a0ab5b736b7cd1a'
const here = fileURLToPath(new URL('.', import.meta.url))
const output = mkdtempSync(join(tmpdir(), 'builder-first-screen-'))
const origin = 'http://127.0.0.1'
const languages = ['en', 'zh', 'ja', 'ko', 'de', 'es', 'fr', 'pt']
const viewports = [{ width: 1440, height: 900 }, { width: 390, height: 844 }]

// The only allowed pixel difference is the known responsive re-encoding of the film.
// Render it on the reference video too and require an exact match, including controls.
const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], { cwd: join(here, '..') })
const encodings = {
  390: git('cat-file', 'blob', '6e60fc77430df401c3cedbd2f5ef84c833705ab6'),
  1440: git('cat-file', 'blob', '1b60f4524e492e973df986345103d7113f4d051c'),
}

function renderReference(dir) {
  const archive = join(dir, 'reference.tar')
  git('archive', '--output', archive, tree, 'website', 'START.md', 'docs', 'scripts/lib')
  execFileSync('tar', ['-xf', archive, '-C', dir])
  const cwd = join(dir, 'website')
  symlinkSync(join(here, 'node_modules'), join(cwd, 'node_modules'), 'junction')
  execFileSync(process.execPath, ['generate.mjs'], { cwd, stdio: 'inherit' })
  return join(cwd, 'public')
}

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    const poster = document.querySelector('#a7s-screen picture img')
    if (poster) await poster.decode()
    else {
      const image = new Image()
      image.src = document.querySelector('#a7s-movie').poster
      await image.decode()
    }
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

function measure() {
  const rect = node => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return [x, y, width, height]
  }
  const elements = []
  for (const node of document.querySelectorAll('body *')) {
    if (node.closest('#a7s-screen picture')) continue // Compared directly to the original video below.
    const [x, y, w, h] = rect(node)
    if (!w || !h || x >= innerWidth || y >= innerHeight || x + w <= 0 || y + h <= 0) continue
    // Clip height to the viewport bottom so below-the-fold changes (e.g. collapsed lower sections)
    // do not register as first-screen diffs on ancestor containers like <main>.
    const visibleHeight = Math.min(y + h, innerHeight) - Math.max(y, 0)
    const text = [...node.childNodes].filter(n => n.nodeType === Node.TEXT_NODE && n.data.trim()).map(n => n.data).join('')
    elements.push([node.localName, node.id, x, y, w, visibleHeight, text])
  }
  const text = selector => document.querySelector(selector).textContent
  return {
    theme: document.body.dataset.theme,
    slogan: text('#home h1'),
    description: text('.a7s-hero-lead'),
    instruction: text('#heroPrompt'),
    link: document.querySelector('#heroPrompt a').href,
    agents: text('.a7s-hero-hints'),
    chapter: rect(document.querySelector('#a7s-case-num')),
    screen: rect(document.querySelector('#a7s-screen')),
    poster: rect(document.querySelector('#a7s-screen picture img') || document.querySelector('#a7s-movie')),
    elements,
  }
}

async function capture(browser, root, name, lang, viewport, colorScheme, reference) {
  const context = await browser.newContext({
    viewport, colorScheme, locale: lang, deviceScaleFactor: 1, reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  try {
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) return route.abort()
      const path = url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '')
      return route.fulfill({ path: join(root, path) })
    })
    await page.goto(origin + (lang === 'en' ? '/' : '/' + lang + '/'))
    await settle(page)
    const metrics = await page.evaluate(measure)
    const shot = suffix => page.screenshot({ path: join(output, name + suffix + '.png'), animations: 'disabled' })
    const raw = await shot(reference ? '-v1.4.1' : '-candidate')
    let normalized = raw
    if (reference) {
      const bytes = encodings[viewport.width]
      await page.locator('#a7s-movie').evaluate((v, url) => { v.poster = url }, 'data:image/webp;base64,' + bytes.toString('base64'))
      await settle(page)
      normalized = await shot('-reference-encoding')
    }
    // A stale clipboard must not let a broken handler pass.
    await page.evaluate(() => navigator.clipboard.writeText(''))
    await page.locator('[data-copy="heroPrompt"]').click()
    await page.locator('[data-copy="heroPrompt"].copied').waitFor({ timeout: 3000 })
    metrics.clipboard = await page.evaluate(() => navigator.clipboard.readText())
    if (metrics.theme !== colorScheme || errors.length) throw Error(name + ': wrong theme or page error ' + errors.join(', '))
    if (reference && metrics.clipboard !== metrics.instruction) throw Error(name + ': reference clipboard mismatch')
    return { metrics, raw, normalized }
  } finally {
    await context.close()
  }
}

function compare(baseline, candidate) {
  const differences = Object.keys(baseline.metrics).filter(key => !isDeepStrictEqual(baseline.metrics[key], candidate.metrics[key]))
  if (!baseline.raw.equals(candidate.raw) && !baseline.normalized.equals(candidate.raw)) differences.push('pixels')
  return differences
}

console.log('First-screen evidence:', output)
const tmp = mkdtempSync(join(tmpdir(), 'builder-v141-'))
const results = []
let browser
try {
  const original = renderReference(tmp)
  browser = await chromium.launch()
  for (const lang of languages) for (const viewport of viewports) for (const scheme of ['light', 'dark']) {
    const name = [lang, viewport.width, scheme].join('-')
    const baseline = await capture(browser, original, name, lang, viewport, scheme, true)
    const candidate = await capture(browser, 'public', name, lang, viewport, scheme, false)
    const differences = compare(baseline, candidate)
    const identical = baseline.raw.equals(candidate.raw)
    results.push({ name, differences, identical, baseline: baseline.metrics, candidate: candidate.metrics })
    console.log(name, differences.length ? 'FAIL ' + differences.join(', ') : 'PASS')
  }
  const failures = results.filter(row => row.differences.length)
  if (results.length !== 32 || failures.length) throw Error(failures.length + ' first-screen comparisons failed')
} finally {
  writeFileSync(join(output, 'report.json'), JSON.stringify({ tree, chromium: browser?.version(), results }, null, 2))
  await browser?.close()
  rmSync(tmp, { recursive: true, force: true })
}
