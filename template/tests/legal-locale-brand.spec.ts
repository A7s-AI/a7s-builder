import { existsSync, readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import site from '../site.config.json' with { type: 'json' }
import { test } from './fixtures'

const officialDemo = 'officialDemo' in site && site.officialDemo === true
const hasCommerce =
  existsSync('src/features/installed/commerce.ts') || existsSync('src/commerce/entry.ts')
const isCreatedAtLeastV170 = (() => {
  if (!existsSync('starter.json')) return false
  try {
    const parsed = JSON.parse(readFileSync('starter.json', 'utf8')) as { createdVersion?: unknown }
    if (typeof parsed?.createdVersion !== 'string') return false
    const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(parsed.createdVersion.trim())
    if (!match) return false
    const major = Number(match[1])
    const minor = Number(match[2])
    return major > 1 || (major === 1 && (minor > 7 || (minor === 7 && !match[4])))
  } catch {
    return false
  }
})()
const refundEnabled = hasCommerce || !isCreatedAtLeastV170
const hasAdmin =
  hasCommerce ||
  existsSync('src/features/installed/a7s.ts') ||
  existsSync('src/features/installed/marketing.ts') ||
  existsSync('src/features/installed/media.ts')

test('zh-CN browser without ?lang= renders localized Chinese head/meta, clean bracket-free legal pages, unified logo, and localized /admin denied page', async ({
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
    const legalChecks: ReadonlyArray<{ path: string; heading: string }> = [
      { path: '/privacy', heading: '隐私政策' },
      { path: '/terms', heading: '服务条款' },
      ...(refundEnabled ? [{ path: '/refund', heading: '退款政策' }] : []),
    ]

    for (const check of legalChecks) {
      const response = await page.goto(check.path, { waitUntil: 'domcontentloaded' })
      expect(response?.status()).toBe(200)

      // Both SSR HTML head and hydrated DOM must negotiate Chinese without ?lang=
      const ssrHtml = await response!.text()
      expect(ssrHtml).toContain('<html lang="zh"')
      expect(ssrHtml).toMatch(new RegExp(`<title>[^<]*${check.heading}`))

      await expect(page.locator('html')).toHaveAttribute('lang', 'zh')
      await expect(page).toHaveTitle(new RegExp(check.heading))
      await expect(page.locator('h1')).toHaveText(check.heading)

      const description = await page.locator('meta[name="description"]').getAttribute('content')
      expect(description ?? '').toMatch(/[\u4e00-\u9fff]/)
      expect(description ?? '').not.toMatch(/Privacy Policy|Terms of Service|Refund and cancellation/i)

      const mainText = (await page.locator('main').innerText()).trim()
      expect(mainText).not.toMatch(/\[[^\]]+\]/)
      expect(mainText).not.toMatch(/模板|Placeholder template/i)
      expect(mainText).not.toMatch(/site\.config|refundDays|refundProcessingDays|上线前/)
      await expect(page.locator('main aside[role="note"]')).toHaveCount(0)

      if (!officialDemo) {
        const headerLogo = page.locator('header img[data-brand-logo]').first()
        await expect(headerLogo).toBeVisible()
        const src = await headerLogo.getAttribute('src')
        expect(src).toBeTruthy()
        const footerLogo = page.locator('footer img[data-brand-logo]').first()
        await expect(footerLogo).toBeVisible()
      }

      if (!refundEnabled) {
        await expect(page.locator('a[href*="/refund"]')).toHaveCount(0)
      }
      if (!hasCommerce && check.path !== '/refund') {
        expect(mainText).not.toMatch(/订单|支付渠道|财务对账|付款/)
      }
    }

    if (!refundEnabled) {
      const refundRes = await page.goto('/refund', { waitUntil: 'domcontentloaded' })
      expect(refundRes?.status()).toBe(404)
    }

    if (hasAdmin && !officialDemo) {
      const adminRes = await page.goto('/admin', { waitUntil: 'domcontentloaded' })
      expect(adminRes?.status()).toBe(403)
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh')
      await expect(page).toHaveTitle(/需要管理员权限/)
      await expect(page.locator('h1')).toHaveText('需要管理员权限')
      const bodyText = await page.locator('body').innerText()
      expect(bodyText).not.toContain('Admin access required')
      await expect(page.locator('img.brand-logo')).toBeVisible()
    }
  } finally {
    await context.close()
  }
})
