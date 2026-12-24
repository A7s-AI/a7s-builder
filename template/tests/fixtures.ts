import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, test as base, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { fixtureOrigin } from './fixture-ready'

/**
 * Parses Chromium's two-line DevToolsActivePort file only once both lines are
 * fully written and yield a valid loopback WebSocket URL.
 */
export function parseDevToolsEndpoint(raw: string): string | null {
  const lines = raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
  if (lines.length < 2) return null
  const [portText, wsPath] = lines
  if (!/^\d+$/.test(portText)) return null
  const port = Number(portText)
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  if (!wsPath.startsWith('/') || wsPath.length < 2) return null
  try {
    const endpoint = new URL(`ws://127.0.0.1:${port}${wsPath}`)
    return endpoint.href
  } catch {
    return null
  }
}

export function readDevToolsEndpoint(portFile: string): string | null {
  try {
    return parseDevToolsEndpoint(readFileSync(portFile, 'utf8'))
  } catch {
    return null
  }
}

export async function waitForDevToolsEndpoint(
  portFile: string,
  timeoutMs = 15_000,
  intervalMs = 25,
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const endpoint = readDevToolsEndpoint(portFile)
    if (endpoint) return endpoint
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for complete DevToolsActivePort file at ${portFile}`)
    }
    await new Promise(resolve => setTimeout(resolve, intervalMs))
  }
}

async function isolated(context: BrowserContext, origin: string | undefined, run: () => Promise<void>) {
  const blocked: string[] = []
  await context.route('**/*', route => {
    const target = new URL(route.request().url())
    if (target.origin === origin) return route.continue()
    blocked.push(target.origin)
    return route.abort()
  })
  await run()
  expect(blocked, 'Unexpected external requests from the isolated browser').toEqual([])
}

export const test = base.extend({
  baseURL: async ({}, use) => { await use(fixtureOrigin()) },
  context: async ({ context, baseURL }, use) => isolated(context, baseURL, () => use(context)),
})

async function getPageWindowId(browser: Browser, context: BrowserContext, page: Page): Promise<number> {
  const pageCdp = await context.newCDPSession(page)
  const browserCdp = await browser.newBrowserCDPSession()
  try {
    const { targetInfo } = await pageCdp.send('Target.getTargetInfo')
    const { windowId } = await browserCdp.send('Browser.getWindowForTarget', {
      targetId: targetInfo.targetId,
    })
    return windowId
  } finally {
    await pageCdp.detach().catch(() => {})
    await browserCdp.detach().catch(() => {})
  }
}

async function openSameWindowTab(
  browser: Browser,
  context: BrowserContext,
  page: Page,
  maxAttempts = 3,
): Promise<Page> {
  const pageWindowId = await getPageWindowId(browser, context, page)
  let lastOtherWindowId: number | null = null

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let candidate: Page | null = null
    if (attempt === 2) {
      try {
        const [popup] = await Promise.all([
          context.waitForEvent('page', { timeout: 5_000 }),
          page.evaluate(() => {
            window.open('about:blank', '_blank')
          }),
        ])
        candidate = popup
      } catch {
        candidate = await context.newPage()
      }
    } else {
      candidate = await context.newPage()
    }

    const otherWindowId = await getPageWindowId(browser, context, candidate)
    if (otherWindowId === pageWindowId) {
      return candidate
    }
    lastOtherWindowId = otherWindowId
    await candidate.close().catch(() => {})
  }

  throw new Error(
    `Expected both real tabs in the same browser window, got page windowId=${pageWindowId} and other windowId=${lastOtherWindowId}.`,
  )
}

// Playwright normally keeps every page active. Use its full headless Chromium
// with a private temporary profile and no focus overrides, including on CI.
export async function withRealTabs(origin: string, use: (page: Page, other: Page) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'starter-tabs-'))
  const portFile = join(dir, 'DevToolsActivePort')
  const child = spawn(chromium.executablePath(), [
    '--headless=new', '--use-mock-keychain', '--password-store=basic', '--disable-extensions',
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--remote-debugging-port=0', '--user-data-dir=' + dir, 'about:blank',
  ], { stdio: 'ignore' })
  const exited = once(child, 'exit')
  const stop = () => {
    if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
  }
  process.once('exit', stop)
  try {
    const endpoint = await waitForDevToolsEndpoint(portFile, 15_000)
    const browser = await chromium.connectOverCDP(endpoint, { noDefaults: true })
    try {
      const [context] = browser.contexts()
      const page = context.pages()[0] ?? await context.newPage()
      const other = await openSameWindowTab(browser, context, page)
      await page.bringToFront()
      await isolated(context, origin, () => use(page, other))
    } finally {
      const session = await browser.newBrowserCDPSession()
      await session.send('Browser.close')
      await browser.close()
    }
  } finally {
    process.off('exit', stop)
    stop()
    await exited
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

export async function switchTabs(page: Page, whileHidden?: (other: Page) => Promise<void>) {
  const [other] = page.context().pages().filter(tab => tab !== page)
  expect(await page.evaluate(() => document.visibilityState)).toBe('visible')
  const events = await page.evaluateHandle(() => {
    const states: Array<{ state: string; time: number; trusted?: boolean }> = [
      { state: document.visibilityState, time: performance.now() },
    ]
    const record = (event: Event) => states.push({ state: document.visibilityState, time: performance.now(), trusted: event.isTrusted })
    document.addEventListener('visibilitychange', record)
    return () => {
      document.removeEventListener('visibilitychange', record)
      return states
    }
  })
  let attempts = 0
  await expect.poll(async () => {
    // The browser may already count the other tab as active and ignore the switch: go back once, then switch again.
    if (attempts++) await page.bringToFront()
    await other.bringToFront()
    return page.evaluate(() => document.visibilityState)
  }).toBe('hidden')
  expect(await other.evaluate(() => document.visibilityState)).toBe('visible')
  await Promise.all([other.waitForTimeout(1500), whileHidden?.(other)])
  await expect.poll(async () => {
    await page.bringToFront()
    return page.evaluate(() => document.visibilityState)
  }).toBe('visible')
  expect(await other.evaluate(() => document.visibilityState)).toBe('hidden')
  const states = await events.evaluate(stop => stop())
  await events.dispose()
  console.log('Tab visibility', JSON.stringify(states))
  expect(states.map(s => s.state)).toEqual(['visible', 'hidden', 'visible'])
  expect(states.slice(1).every(s => s.trusted)).toBe(true)
  expect(states[2].time - states[1].time).toBeGreaterThanOrEqual(1500)
}
