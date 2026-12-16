import { expect } from '@playwright/test'
import { test } from '../fixtures'

test('marketing links keep the document, locale and blog history while Studio opens a fresh page', async ({ page }) => {
  const documents: string[] = []
  page.on('request', request => {
    if (request.resourceType() === 'document') documents.push(new URL(request.url()).pathname)
  })
  await page.route('https://a7s.ai/js/a7s.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }))
  const [, response] = await Promise.all([page.waitForResponse('**/api/config'), page.goto('/landing?lang=zh')])
  expect(await response?.text()).toContain('href="/blog?lang=zh"')

  const nav = page.getByRole('navigation', { name: 'Marketing navigation' })
  await nav.locator('a[href="/blog?lang=zh"]').press('Enter')
  await expect(page).toHaveURL(/\/blog\?lang=zh$/)
  await expect(nav.locator('[aria-current="page"]')).toHaveAttribute('href', '/blog?lang=zh')

  expect(documents).toEqual(['/landing'])

  // Projects may replace all sample posts or leave the blog empty.
  const post = page.locator('article a[href^="/blog/"]').first()
  if (await post.count()) {
    const href = await post.evaluate(anchor => (anchor as HTMLAnchorElement).href)
    await post.click()
    await expect(page).toHaveURL(href)
    await expect(page.locator('article h1')).toBeVisible()
    await page.locator('.mkt-prose a[href="/blog?lang=zh"]').first().click()
    await expect(page).toHaveURL(/\/blog\?lang=zh$/)
  }

  await page.getByLabel('Language').selectOption('de')
  await nav.locator('a[href="/landing?lang=de"]').click()
  await page.locator('.mkt-banner a[href^="/waitlist"]').click()
  await expect(page).toHaveURL(/\/waitlist\?source=landing&lang=de$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/landing\?lang=de$/)
  expect(documents).toEqual(['/landing'])

  await page.locator('.mkt-header a[href="/studio?lang=de"]').click()
  await expect(page).toHaveURL(/\/studio\?lang=de$/)
  expect(documents).toEqual(['/landing', '/studio'])
})
