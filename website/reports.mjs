// Optional editorial refresh. Render only the real template's disconnected sample panel.
// There is no deployed panel, tracking script or analytics credential on this website.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { panel } from '../template/src/admin/route.ts'
import { labels } from '../template/src/admin/copy.ts'
import { locales } from './locales.mjs'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const css = readFileSync('../template/src/admin/panel.css','utf8')
const client = readFileSync('../template/src/admin/client.js','utf8')
mkdirSync('assets/reports',{recursive:true})
const browser = await chromium.launch()
try {
  for (const lang of Object.keys(locales)) {
    const page = await browser.newPage({ offline:true, viewport:{width:1440, height:940} })
    const url = new URL('https://example.invalid/analytics-preview?lang=' + lang)
    const html = panel(url, 'preview', css, client)
    const headers = Object.fromEntries(html.headers)
    const body = await html.text()
    assert.ok(headers['content-security-policy'].includes("connect-src 'none'"))
    const outbound = []
    await page.route('**/*', route => {
      if (route.request().isNavigationRequest() && route.request().url() === url.href) {
        return route.fulfill({ body, headers })
      }
      outbound.push(route.request().url())
      return route.abort()
    })
    await page.goto(url.href)
    assert.equal(await page.locator('#identity').innerText(), labels(lang).example)
    assert.equal(await page.locator('input[type=password], a[href^="/admin"]').count(),0)
    for (const colorScheme of ['light','dark']) {
      await page.emulateMedia({colorScheme, reducedMotion: 'reduce'})
      const size = await page.evaluate(async () => {
        await document.fonts.ready
        return [document.documentElement.scrollWidth, document.documentElement.scrollHeight, getComputedStyle(document.documentElement).colorScheme]
      })
      assert.equal(size[0],1440)
      assert.equal(size[2],colorScheme)
      const shot = await page.screenshot({ fullPage:true, animations:'disabled' })
      const compressed = execFileSync('cwebp', ['-quiet','-lossless','-m','6','-o','-','--','-'], { input:shot, maxBuffer:3000000 })
      writeFileSync(`assets/reports/${lang}-${colorScheme}.webp`,compressed)
      console.log(lang, colorScheme, size[0], size[1], compressed.length)
    }
    assert.deepEqual(outbound,[])
    await page.close()
  }
} finally {
  await browser.close()
}
