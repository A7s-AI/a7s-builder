import { locales } from '../locales.mjs'
import { test, expect } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'

const audit = async (page) => {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  return result.violations.flatMap(({ id, nodes }) => nodes.map((n) => [id, n.target, n.failureSummary]))
}

for (const [lang, width, theme] of [
  ...Object.keys(locales).flatMap((lang) => [
    [lang, 320, 'light'],
    [lang, 390, 'dark'],
  ]),
  ['zh', 1440, 'light'],
  ['zh', 1440, 'dark'],
  ['en', 1440, 'light'],
  ['en', 1440, 'dark'],
  ['zh', 390, 'light'],
  ['en', 320, 'dark'],
]) {
  test(`${lang} · axe-core WCAG AA audit at ${width}px in ${theme}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort(),
    )
    for (const path of ['', 'guide/']) {
      await page.goto(`/${lang}/${path}`)
      await page.evaluate(() => document.fonts.ready)
      if (!path && width < 500) {
        await page.locator('#testBtn').click()
        await page.locator('#product summary').click()
        await page.locator('#stack summary').click()
        await page.locator('[data-opt=case] button').last().click()
      }
      expect.soft(await audit(page), `${lang}/${path || 'home'}-film`).toEqual([])
      if (!path && (lang === 'zh' || lang === 'en')) {
        await page.locator('#t-offer').click()
        expect.soft(await audit(page), `${lang}/home-offer`).toEqual([])
        await page.locator('#t-books').click()
        expect.soft(await audit(page), `${lang}/home-books`).toEqual([])
      }
    }
  })
}
