import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort())
})

for (const width of [390, 1440]) {
  for (const script of ['disabled', 'blocked', 'delayed']) {
    test.describe(`film poster at ${width}px with JavaScript ${script}`, () => {
      test.use({ javaScriptEnabled: script !== 'disabled', viewport: { width, height: 844 } })

      test('paints the correct image without waiting for the site script', async ({ page }) => {
        const media = []
        page.on('request', req => {
          const path = new URL(req.url()).pathname
          if (path.startsWith('/assets/poster') || path.endsWith('.mp4')) media.push(path)
        })
        const gate = Promise.withResolvers()
        const intercepted = Promise.withResolvers()
        await page.route('**/assets/site.*.js', async route => {
          intercepted.resolve()
          if (script === 'blocked') return route.abort()
          await gate.promise
          await route.continue()
        })
        const screen = page.locator('#a7s-screen')
        const image = screen.locator('picture img')
        const pattern = width === 390 ? /^\/assets\/poster-768\.[\da-f]{16}\.webp$/ : /^\/assets\/poster\.[\da-f]{16}\.webp$/
        const expected = [expect.stringMatching(pattern)]
        try {
          await page.goto('/zh/', { waitUntil: script === 'delayed' ? 'commit' : 'load' })
          if (script !== 'disabled') await intercepted.promise
          await expect(screen).toBeVisible()
          await expect(image).toHaveCount(1)
          await expect(image).toBeVisible()
          await expect(image).toHaveJSProperty('naturalWidth', width === 390 ? 768 : 1280)
          expect(await image.evaluate(img => new URL(img.currentSrc).pathname)).toMatch(pattern)
          await screen.scrollIntoViewIfNeeded()
          const rect = await screen.boundingBox()
          expect(await image.boundingBox()).toEqual(rect)
          // Ensure the decoded image is actually painted above the empty video.
          const before = await screen.screenshot()
          await image.evaluate(img => { img.hidden = true })
          expect((await screen.screenshot()).equals(before)).toBe(false)
          await image.evaluate(img => { img.hidden = false })
          expect(media).toEqual(expected)
          if (script === 'delayed') {
            gate.resolve()
            await page.waitForLoadState('load')
            await expect(page.locator('body')).toHaveAttribute('data-theme', 'light')
            expect(await screen.boundingBox()).toEqual(rect)
            expect((await screen.screenshot()).equals(before)).toBe(true)
            expect(media).toEqual(expected)
          }
        } finally {
          gate.resolve()
        }
      })
    })
  }
}

test('film poster stays until playback, recovers from media failure and permits a retry', async ({ page }) => {
  const gate = Promise.withResolvers()
  const pending = Promise.withResolvers()
  await page.route('**/*.mp4', async route => {
    pending.resolve()
    await gate.promise
    await route.abort()
  })
  await page.goto('/zh/')
  const movie = page.locator('#a7s-movie')
  const image = page.locator('#a7s-screen picture img')
  const play = page.locator('#a7s-cover')
  try {
    await play.click()
    await pending.promise
    await expect(movie).toHaveJSProperty('paused', false)
    await expect(image).toBeVisible()
  } finally {
    gate.resolve()
  }
  await expect(movie).not.toHaveAttribute('src')
  // Late events from the failed source must not dismiss the recovered poster.
  await movie.evaluate(v => {
    v.dispatchEvent(new Event('seeked'))
    v.dispatchEvent(new Event('playing'))
  })
  await expect(image).toBeVisible()
  await page.unroute('**/*.mp4')
  await play.click()
  await expect.poll(() => movie.evaluate(v => v.currentTime)).toBeGreaterThan(0)
  await expect(image).toBeHidden()
  await page.locator('#t-offer').click()
  await expect(movie).toHaveJSProperty('paused', true)
  await page.locator('#t-film').click()
  await expect(image).toBeHidden()
  const vertical = Promise.withResolvers()
  await page.route('**/*vertical*.mp4', async route => {
    await vertical.promise
    await route.continue()
  })
  try {
    await page.locator('[data-ratio=tall]').click()
    await expect(image).toBeVisible()
    await expect.poll(() => image.evaluate(img => img.currentSrc)).toMatch(/\/poster-vertical\.[\da-f]{16}\.webp$/)
  } finally {
    vertical.resolve()
  }
  await play.click()
  await expect(image).toBeHidden()
  await page.locator('.a7s-frames button').nth(2).click()
  await expect.poll(() => movie.evaluate(v => v.currentTime)).toBeGreaterThanOrEqual(7.5)
  await page.locator('[data-ratio=wide]').click()
  await expect(movie).toHaveAttribute('src', /next-stop\.[\da-f]{16}\.mp4$/)
  await expect(image).toBeHidden()
  await expect.poll(() => movie.evaluate(v => v.currentTime)).toBeGreaterThanOrEqual(7.5)
  await page.route('**/broken.mp4', route => route.abort())
  await movie.evaluate(v => {
    v.src = '/broken.mp4'
    v.load()
  })
  await expect(image).toBeVisible()
})

async function expectPausedFrame(page, time, tall) {
  const movie = page.locator('#a7s-movie')
  await expect.poll(() => movie.evaluate((v, target) => {
    return v.paused && !v.seeking && v.readyState >= v.HAVE_CURRENT_DATA &&
      (v.videoHeight > v.videoWidth) === target.tall && Math.abs(v.currentTime - target.time) < 0.05
  }, { time, tall })).toBe(true)

  // Compare the actual pixels with the unobstructed frame from the same compositor.
  const screen = page.locator('#a7s-screen')
  const image = screen.locator('picture img')
  const actual = await screen.screenshot()
  await image.evaluate(img => { img.hidden = true })
  const frame = await screen.screenshot()
  await movie.evaluate(v => { v.hidden = true })
  const empty = await screen.screenshot()
  await movie.evaluate(v => { v.hidden = false })
  await image.evaluate(img => { img.hidden = false })
  expect(frame.equals(empty), 'the video must paint a frame').toBe(false)
  expect(actual.equals(frame), 'the selected frame must be unobstructed').toBe(true)
  await expect(movie).toHaveJSProperty('paused', true)
}

test('scrubbing before playback displays the selected frame without starting the film', async ({ page }) => {
  await page.goto('/zh/')
  await page.locator('#a7s-scrub').fill('8')
  await expectPausedFrame(page, 8, false)
})

test('switching ratios while paused displays the same moment in the new format', async ({ page }) => {
  await page.goto('/zh/')
  const movie = page.locator('#a7s-movie')
  await page.locator('.a7s-frames button').nth(2).click()
  await expect.poll(() => movie.evaluate(v => v.currentTime)).toBeGreaterThan(7.6)
  await page.locator('#a7s-play').click()
  const pausedAt = await movie.evaluate(v => v.currentTime)
  await page.locator('[data-ratio=tall]').click()
  await expectPausedFrame(page, pausedAt, true)
  await page.locator('[data-ratio=wide]').click()
  await expectPausedFrame(page, pausedAt, false)
})
