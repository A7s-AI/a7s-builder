import { expect } from '@playwright/test'
import { getAuthCopy } from '../src/commerce/auth/auth-copy.ts'
import { locales } from '../src/commerce/messages.ts'
import { test } from './fixtures'

test('authentication headings are localized in the original HTML before hydration', async ({ request, baseURL }) => {
  for (const lang of locales) {
    const copy = getAuthCopy(lang)
    const headings = {
      'sign-in': copy.signInTitle,
      'sign-up': copy.signUpTitle,
      'forgot-password': copy.forgotTitle,
      'reset-password': copy.resetTitle,
      'verify-email': copy.verifyTitle,
    }
    for (const [route, title] of Object.entries(headings)) {
      const url = `${baseURL}/${route}?lang=${lang}`
      const response = await request.get(url, { headers: { 'Accept-Language': 'en' } })
      expect(response.status(), url).toBe(200)
      const html = await response.text()
      expect(html.match(/<html\b[^>]*\blang="([^"]+)"/)?.[1], url).toBe(lang)
      expect(html.match(/<h1\b[^>]*>([^<]+)<\/h1>/)?.[1], url).toBe(title)
    }
  }
})
