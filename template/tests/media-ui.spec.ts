import { expect } from '@playwright/test'
import { test } from './fixtures'
import { hasExampleStudio, STUDIO_REMOVED_SKIP_REASON, studioPath as detectedStudioPath } from './studio-entry'
import site from '../site.config.json' with { type: 'json' }
import { existsSync, readFileSync } from 'node:fs'
import type { MediaView } from '../src/media/contracts'

const officialDemo = 'officialDemo' in site && site.officialDemo === true
const hasMediaFeature = existsSync(new URL('../src/features/installed/media.ts', import.meta.url))
const hasLaunchAssistantFeature = existsSync(new URL('../src/features/installed/launch-assistant.ts', import.meta.url))
const enabled = hasMediaFeature && hasLaunchAssistantFeature
const starterModules = (() => {
  try {
    const raw = JSON.parse(readFileSync(new URL('../starter.json', import.meta.url), 'utf8')) as { modules?: unknown }
    return Array.isArray(raw.modules) ? raw.modules.filter((m): m is string => typeof m === 'string') : []
  } catch {
    return []
  }
})()
const expectsFullMediaPreset =
  (starterModules.includes('media') && starterModules.includes('launch-assistant')) ||
  (hasMediaFeature && hasLaunchAssistantFeature)
const explicitlyTargeted =
  process.env.REQUIRE_MEDIA_UI_SPEC === '1' ||
  process.argv.some(arg => arg.includes('media-ui.spec'))
const checkingRelease = process.env.BUILDER_CHECKING_GENERATED === '1'

if ((explicitlyTargeted || (expectsFullMediaPreset && checkingRelease)) && (!enabled || !hasExampleStudio || officialDemo)) {
  throw new Error(
    `media-ui.spec.ts refused silent whole-suite skip (enabled=${String(enabled)}, hasExampleStudio=${String(hasExampleStudio)}, officialDemo=${String(officialDemo)}).`,
  )
}

test.skip(!hasExampleStudio, STUDIO_REMOVED_SKIP_REASON)
test.skip(officialDemo || !enabled, 'Live generation UI is exercised on the full media preset')
const studioPath = detectedStudioPath ?? '/'

test('recovers a browser submission by key and keeps the demo separate', async ({ page }) => {
  const scope = 'current-account-scope'
  let task: MediaView | null = null
  let posts = 0
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', agentGuidePublic: true, signedIn: true, protected: false,
    media: { requested: true, accountReady: true, external: true,
      services: { copy: true, image: true, video: true, tts: true, composition: true, music: true },
      units: { 'launch-assistant': 10 },
    },
  } }))
  await page.route('**/api/media/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname.endsWith('/usage')) {
      return route.fulfill({ json: { availableUnits: 30, reservedUnits: 0, settledUnits: 0 } })
    }
    if (request.method() === 'POST') {
      posts++
      const input = request.postDataJSON()
      expect(request.headers()['x-media-scope']).toBe(scope)
      expect(input).toMatchObject({ kind: 'launch-assistant', confirmUnits: 10, music: true })
      task = {
        taskId: 'test-media-task-123', taskKey: input.taskKey, kind: 'launch-assistant', mode: 'live',
        status: 'succeeded', completedSteps: 7, totalSteps: 7, units: 10,
        assets: [{ asset: 'bundle', file: 'launch-kit.zip', path: '/api/media/tasks/test-media-task-123/assets/bundle' }],
      }
      return route.abort()
    }
    const key = url.searchParams.get('taskKey')
    if (key) return key === task?.taskKey ? route.fulfill({ json: task }) : route.fulfill({ status: 404 })
    return route.fulfill({ json: { scope, tasks: task ? [task] : [] } })
  })
  await page.goto(studioPath)
  await expect(page.getByRole('heading', { name: 'Live generation' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Product description' }).fill('A calendar for the tides')
  await page.getByRole('checkbox', { name: 'Add background music' }).check()
  await page.getByRole('button', { name: 'Confirm and generate · 10 credits' }).click()
  await expect(page.getByRole('alert')).toHaveText('Submission status is unknown. Check the task list before submitting again.')
  await page.getByRole('button', { name: 'Confirm and generate · 10 credits' }).click()
  await expect(page.getByRole('textbox', { name: 'Product description' })).toHaveValue('')
  await expect(page.getByRole('link', { name: /launch-kit.zip/ })).toHaveAttribute('href',
    '/api/media/tasks/test-media-task-123/assets/bundle?download')
  expect(posts).toBe(1)
  await page.getByRole('button', { name: 'Try the sample' }).click()
  await expect(page.getByRole('heading', { name: 'Live generation' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Return to live generation' })).toBeVisible()
})

test('shows only the active account during live retries and separates localized pricing from free previews', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let state = 'unavailable'
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, external: false, services: { music: false }, units: { 'launch-assistant': 9 } },
  } }))
  await page.route('**/api/media/**', async route => {
    expect(route.request().method()).toBe('GET')
    if (state === 'unavailable') return route.fulfill({ status: 503 })
    if (state === 'guest') return route.fulfill({ status: 401 })
    if (route.request().url().endsWith('/usage')) return route.fulfill({ json: {
      reservedUnits: 0, settledUnits: 0, availableUnits: state === 'personal' ? 50 : 22,
    } })
    return route.fulfill({ json: { scope: state, tasks: [] } })
  })
  await page.goto(studioPath)
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  state = 'personal'
  await page.getByRole('button', { name: 'Retry' }).click()
  const brief = page.locator('#media-brief')
  await brief.fill('Personal draft')
  for (const locale of ['en', 'zh', 'ja', 'ko', 'fr', 'de', 'es', 'pt']) {
    await page.locator('select').selectOption(locale)
    await expect(page.locator('.live-studio .primary')).toContainText('9')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  }
  await expect(brief).toHaveValue('Personal draft')
  state = 'team'
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.locator('.live-studio')).toContainText('22')
  await expect(brief).toBeEmpty()
  state = 'guest'
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(brief).toHaveCount(0)
  await expect(page.locator('.live-studio')).not.toContainText('22')
  await expect(page.locator('.live-studio a[href="/account?lang=pt"]')).toBeVisible()
})

async function failedTask(page: import('@playwright/test').Page) {
  const inputs: { taskKey: string; intro: string; music: boolean; confirmUnits: number }[] = []
  let scope = 'scope-personal'
  const tasks: MediaView[] = []
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, external: false,
      services: { music: true }, units: { 'launch-assistant': 10 } },
  } }))
  await page.route('**/api/media/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (!scope) return route.fulfill({ status: 401 })
    if (url.pathname.endsWith('/usage')) {
      return route.fulfill({ json: { availableUnits: 30, reservedUnits: 0, settledUnits: 0 } })
    }
    if (request.method() === 'POST') {
      expect(request.headers()['x-media-scope']).toBe(scope)
      const input = request.postDataJSON()
      inputs.push(input)
      tasks.unshift({ taskId: 'failed-media-' + inputs.length, taskKey: input.taskKey, kind: input.kind, mode: 'live',
        status: 'failed', issue: 'upstream_rejected', completedSteps: 0, totalSteps: 7, units: 10, assets: [] })
      return route.fulfill({ json: tasks[0] })
    }
    if (url.searchParams.has('taskKey')) return route.fulfill({ status: 404 })
    return route.fulfill({ json: { scope, tasks } })
  })
  const switchScope = async (next: string) => {
    scope = next
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  }
  return { inputs, tasks, switchScope }
}

test('failed media shows a safe reason, keeps tab drafts and confirms one fresh retry', async ({ page }) => {
  const { inputs, tasks, switchScope } = await failedTask(page)
  await page.goto(studioPath)
  const brief = page.locator('#media-brief')
  const article = page.locator('.media-task').first()
  const intro = 'Private tides ' + '🌊'.repeat(60)
  await brief.fill(intro)
  await page.locator('.media-music input').check()
  await page.locator('.live-studio .primary').click()
  await expect(article).toContainText('declined')
  await expect(article).toContainText('Credits returned')
  await expect(article).toContainText(Array.from(intro).slice(0, 60).join('') + '…')
  await expect(brief).toBeEmpty()
  await page.reload()
  await article.getByText('Edit and retry').click()
  await expect(brief).toHaveValue(intro)
  expect(inputs.length).toBe(1)
  await brief.fill('')
  const retry = article.getByRole('button', { name: 'Retry original · 10 credits' })
  page.once('dialog', dialog => dialog.dismiss())
  await retry.click()
  expect(inputs.length).toBe(1)
  page.once('dialog', dialog => dialog.accept())
  await retry.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click() })
  await expect.poll(() => inputs.length).toBe(2)
  await expect(page.locator('.media-task')).toHaveCount(2)
  expect(inputs[0]!.taskKey).not.toBe(inputs[1]!.taskKey)
  expect(inputs[1]).toMatchObject({ intro, music: true, confirmUnits: 10 })
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Private tides')
  tasks[0]!.issue = 'secret provider payload'
  await switchScope('scope-team')
  await expect(article).toContainText('Enter a new description')
  await expect(article).not.toContainText('secret provider payload')
  await expect(article).not.toContainText('Private tides')
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Private tides')
  await switchScope('scope-personal')
  await expect(article).not.toContainText('Private tides')
  await brief.fill('New private draft')
  await page.locator('.live-studio .primary').click()
  await expect(article).toContainText('New private draft')
  await switchScope('')
  await expect(brief).toHaveCount(0)
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('New private draft')
})

test('failed media distinguishes a hold, a release and a settled review in all locales', async ({ page }) => {
  const { tasks, switchScope } = await failedTask(page)
  await page.goto(studioPath)
  await page.locator('#media-brief').fill('Tidal calendar')
  await page.locator('.live-studio .primary').click()
  const card = page.locator('.media-task').first()
  await expect(card).toBeVisible()
  for (const locale of ['zh', 'ja', 'ko', 'fr', 'de', 'es', 'pt', 'en']) {
    await page.locator('select').selectOption(locale)
    await expect(card.getByRole('button')).toHaveCount(2)
    await expect(card).not.toContainText('undefined')
  }
  const update = async (status: MediaView['status'], issue: string, expected: string) => {
    Object.assign(tasks[0]!, { status, issue })
    await switchScope('scope-personal')
    await expect(card).toContainText(expected)
    await expect(card).not.toContainText('Credits returned')
  }
  await update('processing', 'upstream_busy', 'retrying automatically')
  Object.assign(tasks[0]!, { creditState: 'held', canCancel: true })
  await update('needs_review', 'submission_unconfirmed', 'Credits on hold')
  await update('needs_review', 'spent_deliverable_missing', 'Credits already charged')
  await expect(card.getByRole('button')).toHaveCount(0)
  await update('releasing', 'upstream_failed', 'Releasing credits')
  await update('failed', 'account_deleted', 'Check your balance')
})

test('canceling a held review requires confirmation and updates both tabs immediately', async ({ page, context }) => {
  let cancels = 0
  const task: MediaView = {
    taskKey: 'reviewed-task-key', taskId: 'reviewed-media-id', kind: 'launch-assistant', mode: 'live',
    status: 'needs_review', issue: 'submission_unconfirmed', completedSteps: 0, totalSteps: 7, units: 10,
    assets: [], creditState: 'held', canCancel: true,
  }
  await context.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, external: false, services: { music: true }, units: { 'launch-assistant': 10 } },
  } }))
  await context.route('**/api/media/**', route => {
    const request = route.request()
    if (request.method() === 'POST') {
      expect(request.url()).toContain('/tasks/reviewed-media-id/cancel')
      expect(request.headers()['x-media-scope']).toBe('scope-personal')
      cancels++
      Object.assign(task, { status: 'canceled', creditState: 'released', canCancel: false, issue: undefined })
      return route.fulfill({ status: 202, json: task })
    }
    if (request.url().endsWith('/usage')) return route.fulfill({ json: {
      reservedUnits: cancels ? 0 : 10, availableUnits: cancels ? 30 : 20, settledUnits: 0,
    } })
    return route.fulfill({ json: { scope: 'scope-personal', tasks: [task] } })
  })
  const other = await context.newPage()
  await other.goto(studioPath + '?lang=en')
  await expect(other.locator('.media-task')).toContainText('Credits on hold')
  await page.goto(studioPath + '?lang=zh')
  const card = page.locator('.media-task')
  await expect(card).toContainText('正在和生成服务核对结果，积分暂时冻结。不想等可以取消，积分会立即退回。', { timeout: 3500 })
  const button = card.getByRole('button', { name: '取消' })
  page.once('dialog', dialog => dialog.dismiss())
  await button.click()
  expect(cancels).toBe(0)
  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('生成服务')
    await dialog.accept()
  })
  await button.evaluate(element => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click() })
  await expect(card).toContainText('积分已退回', { timeout: 2500 })
  await expect(page.locator('.live-studio')).toContainText('已冻结 0')
  await expect(other.locator('.media-task')).toContainText('Credits returned', { timeout: 2500 })
  await expect(other.locator('.live-studio')).toContainText('Available 30')
  await expect(button).toHaveCount(0)
  expect(cancels).toBe(1)
})

test('workspace changes and logout clear drafts in an open studio and on the account page', async ({ page, context }) => {
  test.skip(!existsSync('src/routes/account.tsx'), 'Requires the account module')
  await failedTask(page)
  await page.goto(studioPath)
  const brief = page.locator('#media-brief')
  const saved = (tab: typeof page) => tab.evaluate(() => sessionStorage.getItem('starter.mediaDrafts'))
    .catch(error => {
      if (String(error).includes('Execution context was destroyed')) return 'navigating'
      throw error
    })
  const submit = async (text: string) => {
    await brief.fill(text)
    await page.locator('.live-studio .primary').click()
    await expect(page.locator('.media-task').first()).toContainText(text)
    expect(await saved(page)).toContain(text)
  }
  await submit('Private tide plan')
  const account = await context.newPage()
  const spaces = [{ id: 'personal', kind: 'personal', role: 'owner' }, { id: 'team', kind: 'team', role: 'owner' }]
  let index = 0
  let signedOut = false
  await account.route('**/api/config', route => route.fulfill({
    json: { signedIn: true, access: 'local', protected: false, analytics: null, mode: 'demo' },
  }))
  await account.route('**/api/commerce/**', route => {
    const action = new URL(route.request().url()).pathname.split('/').pop()
    const current = spaces[index]
    if (action === 'status') return route.fulfill({ json: { status: 'ready', canEmail: true } })
    if (action === 'account') return route.fulfill({ json: {
      accountId: current.id, kind: current.kind, role: current.role, accounts: spaces, teams: true,
      session: 'session-' + current.id, scopeVersion: index, agent: false, settings: {
        profile: { name: 'Owner', lowBalance: false, revision: 0 }, method: 'email', emailVerified: true, sessions: [],
      },
    } })
    if (action === 'switch') index = 1
    if (action === 'logout') signedOut = true
    if (action === 'billing') return route.fulfill({ json: { products: [], orders: [] } })
    if (action === 'dashboard' || action === 'entitlements') return route.fulfill({
      json: { units: 30, features: [], subscriptions: [], frozenDisputeCredits: 0, openDisputes: [] },
    })
    return route.fulfill({ json: { ok: true, items: [] } })
  })
  await account.goto('/account?lang=en')
  expect(await saved(account)).toBeNull()
  const workspace = account.getByLabel('Active workspace')
  await workspace.selectOption('team')
  await expect(workspace).toHaveValue('team')
  await expect.poll(() => saved(page)).toBeNull()
  await expect(page.locator('.media-task')).not.toContainText('Private tide plan')
  await submit('Second private plan')
  await account.evaluate(() => sessionStorage.setItem('starter.mediaDrafts', 'local draft'))
  await account.getByRole('button', { name: 'Sign out' }).first().click()
  await expect.poll(() => signedOut).toBe(true)
  await expect.poll(() => saved(page)).toBeNull()
  await expect(account).toHaveURL(/sign-in/)
  expect(await saved(account)).toBeNull()
})

test('a team review identifies the task and confirms the return to the team without a prompt', async ({ page }) => {
  let canceled = false
  let checks = 0
  let posts = 0
  let respond!: () => void
  const delayed = new Promise<void>(resolve => { respond = resolve })
  const taskId = '18c31ac6-76cf-4142-a65d-dff5f74cf9c7'
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, external: false, services: { music: false }, units: { 'launch-assistant': 10 } },
  } }))
  await page.route('**/api/media/**', async route => {
    const request = route.request()
    if (request.url().endsWith('/usage')) return route.fulfill({ json: {
      reservedUnits: canceled ? 0 : 3, availableUnits: canceled ? 60 : 57, settledUnits: 0,
    } })
    if (request.method() === 'POST') {
      expect(request.url()).toContain('/tasks/' + taskId + '/cancel')
      expect(request.headers()['x-media-scope']).toBe('team-owner-scope')
      posts++
      canceled = true
    }
    const task: MediaView = { taskId, taskKey: 'private-team-task-key', mode: 'live', kind: 'image',
      status: canceled ? 'canceled' : 'needs_review', completedSteps: 0, totalSteps: 1, units: 3, assets: [],
      canCancel: !canceled, teamReview: !canceled, creditState: canceled ? 'released' : 'held' }
    if (request.url().endsWith('/tasks/' + taskId) || request.method() === 'POST') {
      expect(request.headers()['x-media-scope']).toBe('team-owner-scope')
      if (request.method() === 'GET') {
        checks++
        if (checks === 1) await delayed
        if (checks === 2) return route.abort()
      }
      return route.fulfill({ json: task })
    }
    return route.fulfill({ json: { tasks: [task], scope: 'team-owner-scope' } })
  })
  await page.goto(studioPath + '?lang=zh')
  const card = page.locator('.media-task')
  await expect(card).toContainText(taskId, { timeout: 8000 })
  await expect(card).toContainText('团队')
  await expect(card).not.toContainText('private-team-task-key')
  await expect(card.getByRole('button')).toHaveCount(1)
  await expect(card).toContainText('本项已冻结 3 积分', { timeout: 3000 })
  await expect(card.getByRole('button')).toHaveAccessibleName(/取消.*已冻结 3 积分/)
  const button = card.getByRole('button')
  const alert = page.locator('.live-studio').getByRole('alert')
  const prompts: string[] = []
  let accept = false
  page.on('dialog', async dialog => {
    prompts.push(dialog.message())
    if (accept) await dialog.accept()
    else await dialog.dismiss()
  })
  const started = Date.now()
  await button.evaluate(element => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click() })
  await expect(button).toBeDisabled()
  await expect(alert).toHaveText('请求未完成。', { timeout: 15_000 })
  expect(Date.now() - started).toBeGreaterThanOrEqual(9900)
  await expect(button).toBeEnabled()
  expect(checks).toBe(1)
  respond()
  await button.click()
  await expect.poll(() => checks).toBe(2)
  await expect(button).toBeEnabled()
  await expect(alert).toHaveText('请求未完成。')
  expect(prompts).toEqual([])
  expect(posts).toBe(0)
  accept = true
  await button.click()
  await expect(card).toContainText('积分已退回')
  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toContain('本项已冻结 3 积分')
  expect(prompts[0]).toContain(taskId)
  expect(prompts[0]).toContain('退回团队')
  expect(prompts[0]).toContain('生成服务')
  expect(checks).toBe(3)
  expect(posts).toBe(1)
  await expect(page.locator('.live-studio')).toContainText('已冻结 0')
  await expect(card.getByRole('button')).toHaveCount(0)
  await expect(card).not.toContainText('本项已冻结')
})

test('a failed poll before confirmation stops a team cancellation with request failure instead of review changed', async ({ page }) => {
  const task: MediaView = { taskId: 'held-image', taskKey: 'private-image-key', mode: 'live', kind: 'image',
    status: 'needs_review', completedSteps: 0, totalSteps: 1, units: 11, assets: [],
    teamReview: true, canCancel: true, creditState: 'held' }
  let posts = 0
  let details = 0
  let failPoll = false
  let releaseDetail!: () => void
  let releasePoll: (() => void) | undefined
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, services: {}, units: { 'launch-assistant': 19 } },
  } }))
  await page.route('**/api/media/**', async route => {
    const request = route.request()
    if (request.method() === 'POST') { posts++; return route.fulfill({ status: 409 }) }
    if (request.url().endsWith('/usage')) return route.fulfill({ json: { reservedUnits: 14, availableUnits: 46, settledUnits: 0 } })
    if (request.url().endsWith('/tasks/' + task.taskId)) {
      details++
      if (details === 1) {
        failPoll = true
        await new Promise<void>(resolve => { releaseDetail = resolve })
      }
      return route.fulfill({ json: task })
    }
    if (failPoll) {
      failPoll = false
      await new Promise<void>(resolve => { releasePoll = resolve })
      return route.fulfill({ status: 503 })
    }
    return route.fulfill({ json: { scope: 'team-owner-scope', tasks: [task] } })
  })
  await page.goto(studioPath + '?lang=zh')
  const studio = page.locator('.live-studio')
  const button = studio.locator('.media-task').getByRole('button')
  const prompts: string[] = []
  page.on('dialog', async dialog => { prompts.push(dialog.message()); await dialog.dismiss() })
  await button.click()
  await expect.poll(() => Boolean(releasePoll), { timeout: 8000 }).toBe(true)
  releasePoll!()
  await expect(studio).toContainText('请求未完成。', { timeout: 6000 })
  releaseDetail()
  await expect(button).toBeEnabled({ timeout: 8000 })
  await expect(studio.getByRole('alert')).toHaveText('请求未完成。', { timeout: 6000 })
  expect(prompts).toEqual([])
  expect(posts).toBe(0)
  await button.click()
  await expect(button).toBeEnabled({ timeout: 6000 })
  expect(details).toBe(2)
  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toContain('本项已冻结 11 积分。确认取消')
  expect(posts).toBe(0)
})

for (const profile of [
  { name: '2s delay', delay: () => 2000 },
  { name: '3s delay', delay: () => 3000 },
  { name: 'random 1.5s-2.5s delay', delay: () => 1500 + Math.floor(Math.random() * 1000) },
] as const) {
  test(`slow network (${profile.name}) loads tasks without self-preemption and lets team owners cancel`, async ({ page }) => {
    const task: MediaView = {
      taskId: 'slow-team-task', taskKey: 'slow-private-key', mode: 'live', kind: 'image',
      status: 'needs_review', completedSteps: 0, totalSteps: 1, units: 9, assets: [],
      teamReview: true, canCancel: true, creditState: 'held',
    }
    let canceled = false
    let cancelPosts = 0
    await page.route('**/api/config', route => route.fulfill({ json: {
      access: 'local', signedIn: true, protected: false, analytics: null,
      media: { requested: true, accountReady: true, services: {}, units: { 'launch-assistant': 19 } },
    } }))
    await page.route('**/api/media/**', async route => {
      const request = route.request()
      const wait = profile.delay()
      await new Promise(resolve => setTimeout(resolve, wait))
      if (request.method() === 'POST' && request.url().endsWith('/cancel')) {
        cancelPosts++
        canceled = true
        return route.fulfill({ json: { ok: true } })
      }
      if (request.url().endsWith('/usage')) {
        return route.fulfill({ json: { reservedUnits: canceled ? 0 : 9, availableUnits: canceled ? 55 : 46, settledUnits: 0 } })
      }
      const view = canceled
        ? { ...task, status: 'canceled' as const, canCancel: false, creditState: 'released' as const }
        : task
      if (request.url().endsWith('/tasks/' + task.taskId)) return route.fulfill({ json: view })
      return route.fulfill({ json: { scope: 'team-owner-scope', tasks: [view] } })
    })
    await page.goto(studioPath + '?lang=zh')
    const studio = page.locator('.live-studio')
    const card = studio.locator('.media-task')
    // Must load on the first refresh cycle despite taking >4s (/tasks + /usage).
    await expect(card).toContainText('slow-team-task', { timeout: 15_000 })
    const prompts: string[] = []
    page.on('dialog', async dialog => { prompts.push(dialog.message()); await dialog.accept() })
    await card.getByRole('button').click()
    await expect(card).toContainText('积分已退回', { timeout: 18_000 })
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('本项已冻结 9 积分')
    expect(cancelPosts).toBe(1)
  })
}

test('a hung history refresh times out after 20 seconds and recovers on the next poll', async ({ page }) => {
  test.setTimeout(45_000)
  const task: MediaView = {
    taskId: 'recovered-after-timeout', taskKey: 'recovered-key', mode: 'live', kind: 'image',
    status: 'succeeded', completedSteps: 1, totalSteps: 1, units: 5, assets: [],
    canCancel: false, creditState: 'spent',
  }
  let listCalls = 0
  let releaseFirst!: () => void
  const hung = new Promise<void>(resolve => { releaseFirst = resolve })
  const started = Date.now()
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, services: {}, units: { 'launch-assistant': 19 } },
  } }))
  await page.route('**/api/media/**', async route => {
    const request = route.request()
    if (request.url().endsWith('/usage')) return route.fulfill({ json: { reservedUnits: 0, availableUnits: 40, settledUnits: 5 } })
    listCalls++
    if (Date.now() - started < 18_000) {
      await hung
      return route.abort()
    }
    return route.fulfill({ json: { scope: 'user-scope', tasks: [task] } })
  })
  try {
    await page.goto(studioPath + '?lang=zh')
    const studio = page.locator('.live-studio')
    await expect.poll(() => listCalls, { timeout: 6000 }).toBeGreaterThanOrEqual(1)
    await page.waitForTimeout(300)
    const initialCalls = listCalls
    // Verify no overlapping refresh starts across the 4s poll tick while the first is still in flight.
    await page.waitForTimeout(6000)
    expect(listCalls).toBe(initialCalls)
    await expect(studio.locator('.media-task')).toHaveCount(0)
    // After 20s the hung refresh aborts and the next poll loads the list cleanly.
    await expect(studio.locator('.media-task')).toHaveCount(1, { timeout: 22_000 })
    expect(Date.now() - started).toBeGreaterThanOrEqual(19_500)
    expect(listCalls).toBeGreaterThan(initialCalls)
  } finally {
    releaseFirst()
  }
})

test('team confirmations use only the selected hold and never a stale or invalid amount', async ({ page }) => {
  const review = (id: string, units: number): MediaView => ({
    taskId: 'team-review-' + id, taskKey: 'team-private-key-' + id, kind: 'image', mode: 'live',
    status: 'needs_review', creditState: 'held', canCancel: true, teamReview: true,
    units, completedSteps: 0, totalSteps: 1, assets: [],
  })
  const tasks = [review('small', 1), review('large', 11)]
  const invalid = [
    { units: undefined }, { units: 0 }, { units: -1 }, { units: 1.5 }, { units: '3' }, { creditState: undefined },
    { creditState: 'spent' }, { creditState: 'released' }, { canCancel: false }, { status: 'canceled' },
    { status: 'settling' }, { status: 'processing' }, { issue: 'spent_deliverable_missing' },
  ].map((patch, index) => ({ ...review('invalid-' + index, 7), ...patch }))
  let posts = 0
  let stale = false
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, services: {}, units: { 'launch-assistant': 17 } },
  } }))
  await page.route('**/api/media/**', route => {
    const request = route.request()
    if (request.method() === 'POST') posts++
    if (request.url().endsWith('/usage')) return route.fulfill({ json: { reservedUnits: 12, availableUnits: 48, settledUnits: 0 } })
    const selected = tasks.find(task => request.url().endsWith('/tasks/' + task.taskId))
    if (selected) {
      if (stale) Object.assign(selected, { status: 'succeeded', creditState: 'spent', canCancel: false, teamReview: false })
      return route.fulfill({ json: selected })
    }
    return route.fulfill({ json: { tasks: [...tasks, ...invalid], scope: 'team-owner-scope' } })
  })
  await page.goto(studioPath + '?lang=en')
  const cards = page.locator('.media-task')
  await expect(cards).toHaveCount(tasks.length + invalid.length)
  const questions: string[] = []
  page.on('dialog', async dialog => {
    questions.push(dialog.message())
    await dialog.dismiss()
  })
  for (const locale of ['en', 'de', 'fr', 'es', 'pt', 'ko', 'ja', 'zh']) {
    await page.locator('select').selectOption(locale)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    for (const [index, task] of tasks.entries()) {
      const card = cards.nth(index)
      const button = card.getByRole('button')
      const opened = page.waitForEvent('dialog')
      await button.click()
      const prompt = (await opened).message()
      const spacing = locale === 'zh' || locale === 'ja' ? /^[^。]+。\S/ : /^[^.]+\. \S/
      expect(await card.locator('.media-reason').innerText()).toMatch(spacing)
      expect(prompt).toMatch(spacing)
      expect(prompt).toContain(task.taskId)
      expect(prompt.match(/\d+/g)).toEqual([String(task.units)])
      expect((await card.innerText()).match(/\d+/g)).toEqual([String(task.units)])
      await expect(button).toHaveAccessibleName(new RegExp('(^|\\D)' + task.units + '(\\D|$)'))
    }
  }
  await expect(page.locator('.media-task button')).toHaveCount(2)
  for (const card of (await cards.all()).slice(2)) {
    await expect(card).not.toContainText('已冻结 7 积分')
    await expect(card).not.toContainText('退回团队')
    await expect(card).not.toContainText('积分已退回')
  }
  stale = true
  await cards.first().getByRole('button').click()
  await expect(page.locator('.live-studio').getByRole('alert')).toHaveText('任务信息已更新，请核对后再试。')
  await expect(cards.first().getByRole('button')).toHaveCount(0)
  await expect(cards.first()).not.toContainText('退回团队')
  expect(questions).toHaveLength(16)
  expect(posts).toBe(0)
})

test('adaptive polling checks every 60s in foreground idle, 0 times in background idle, shows progress, and alerts on background completion', async ({ page }) => {
  const start = 1_750_000_000_000
  await page.clock.install({ time: start })
  await page.addInitScript(() => {
    let reqCount = 0
    ;(window as unknown as Record<string, unknown>).__notifyPermCalls = () => reqCount
    const fakeNotification = function mockNotification() {} as unknown as {
      permission: NotificationPermission
      requestPermission: () => Promise<NotificationPermission>
    }
    fakeNotification.permission = 'default'
    fakeNotification.requestPermission = async () => {
      reqCount += 1
      fakeNotification.permission = 'granted'
      return 'granted' as NotificationPermission
    }
    Object.defineProperty(window, 'Notification', { configurable: true, value: fakeNotification })
  })

  let listCalls = 0
  let usageCalls = 0
  let currentServerNow = start
  let tasks: MediaView[] = []
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, external: false, services: { music: false }, units: { 'launch-assistant': 10 } },
  } }))
  await page.route('**/api/media/**', route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/usage')) {
      usageCalls += 1
      return route.fulfill({ json: { availableUnits: 40, reservedUnits: 0, settledUnits: 10 } })
    }
    listCalls += 1
    return route.fulfill({
      json: {
        scope: 'scope-polling',
        serverNow: currentServerNow,
        tasks,
        usage: { availableUnits: 40, reservedUnits: tasks.some(t => t.status === 'processing') ? 10 : 0, settledUnits: 10 },
      },
    })
  })

  await page.goto(studioPath + '?lang=zh')
  await expect(page.locator('.live-studio')).toContainText('暂无任务')
  expect(usageCalls).toBe(0)
  const callsAfterLoad = listCalls

  // Foreground idle for 5 full minutes -> ~5 low-frequency 60s checks
  for (let minute = 1; minute <= 5; minute += 1) {
    currentServerNow = start + minute * 60_000
    const beforeTick = listCalls
    await page.clock.fastForward(60_000)
    await expect.poll(() => listCalls, { timeout: 3000 }).toBeGreaterThan(beforeTick)
  }
  const foregroundIdlePolls = listCalls - callsAfterLoad
  expect(foregroundIdlePolls).toBeGreaterThanOrEqual(4)
  expect(foregroundIdlePolls).toBeLessThanOrEqual(6)

  // Background idle for 5 full minutes -> 0 polling requests
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const callsBeforeBgIdle = listCalls
  for (let minute = 6; minute <= 10; minute += 1) {
    currentServerNow = start + minute * 60_000
    await page.clock.fastForward(60_000)
  }
  expect(listCalls).toBe(callsBeforeBgIdle)
  expect(await page.evaluate(() => (window as unknown as { __notifyPermCalls: () => number }).__notifyPermCalls())).toBe(0)

  // Another tab / MCP submits a running task; returning to foreground immediately loads it
  const taskCreatedAt = currentServerNow - 48_000
  tasks = [{
    taskId: 'running-task-1',
    taskKey: 'running-task-key-001',
    mode: 'live',
    kind: 'launch-assistant',
    status: 'processing',
    completedSteps: 2,
    totalSteps: 7,
    units: 10,
    createdAt: taskCreatedAt,
    assets: [],
    canCancel: true,
  }]
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const progressBox = page.locator('[data-media-progress="true"]').first()
  await expect(progressBox).toBeVisible({ timeout: 5000 })
  await expect(progressBox).toContainText('第 3 步，共 7 步')
  await expect(progressBox).toContainText(/已用 0:(4[89]|5\d)/)
  await expect(progressBox).toContainText('可以离开这个页面，完成后会保留在这里。')

  const notifyBtn = page.locator('[data-media-notify-toggle="true"]')
  await expect(notifyBtn).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __notifyPermCalls: () => number }).__notifyPermCalls())).toBe(0)

  // Move tab to background, mark task succeeded -> within 15s poll, document.title changes to ✓ ...已完成
  const originalTitle = await page.title()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  currentServerNow += 15_000
  tasks = [{
    ...tasks[0]!,
    status: 'succeeded',
    completedSteps: 7,
    completedAt: currentServerNow,
    canCancel: false,
  }]
  await page.clock.fastForward(15_500)
  await expect.poll(() => page.title(), { timeout: 5000 }).toMatch(/^✓ .+已完成$/)

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => page.title(), { timeout: 5000 }).toBe(originalTitle)
  await expect(page.locator('[data-media-completion-banner="true"]')).toBeVisible()
})

test('transient 500/offline/timeout errors preserve the loaded list and auto-recover, while 401/403/409 clear and stop polling', async ({ page }) => {
  const start = 1_750_000_000_000
  await page.clock.install({ time: start })
  let mode: 'ok' | '500' | 'offline' | 'timeout' | '401' | '403' | '409' = 'ok'
  let listCalls = 0
  const releaseHung: (() => void)[] = []
  let tasks: MediaView[] = [{
    taskId: 'keep-visible-1',
    taskKey: 'keep-visible-key',
    mode: 'live',
    kind: 'image',
    status: 'succeeded',
    completedSteps: 1,
    totalSteps: 1,
    units: 5,
    assets: [],
  }]
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, external: false, services: { music: false }, units: { 'launch-assistant': 10, image: 5 } },
  } }))
  await page.route('**/api/media/**', async route => {
    listCalls += 1
    if (mode === '500') return route.fulfill({ status: 500 })
    if (mode === 'offline') return route.abort('internetdisconnected')
    if (mode === 'timeout') {
      await new Promise<void>(resolve => { releaseHung.push(resolve) })
      return route.abort()
    }
    if (mode === '401') return route.fulfill({ status: 401 })
    if (mode === '403') return route.fulfill({ status: 403 })
    if (mode === '409') return route.fulfill({ status: 409, json: { error: 'scope_changed' } })
    return route.fulfill({
      json: {
        scope: 'scope-stable',
        serverNow: start,
        tasks,
        usage: { availableUnits: 45, reservedUnits: 0, settledUnits: 5 },
      },
    })
  })

  try {
    await page.goto(studioPath + '?lang=zh')
    const studio = page.locator('.live-studio')
    await expect(studio.locator('.media-task')).toHaveCount(1)
    await expect(studio).toContainText('可用 45')

    // 1. Transient 500 keeps list & usage visible and auto-recovers in ~4s without manual click
    mode = '500'
    await page.clock.fastForward(60_000)
    await expect(studio.locator('.media-task')).toHaveCount(1)
    await expect(studio).toContainText('可用 45')
    await expect(studio.getByRole('alert')).toBeVisible()
    mode = 'ok'
    tasks = [...tasks, {
      taskId: 'recovered-after-500', taskKey: 'recovered-500-key', mode: 'live', kind: 'image',
      status: 'succeeded', completedSteps: 1, totalSteps: 1, units: 5, assets: [],
    }]
    await page.clock.fastForward(4_500)
    await expect(studio.locator('.media-task')).toHaveCount(2)
    await expect(studio.getByRole('alert')).toHaveCount(0)

    // 2. Network drop keeps list visible and auto-recovers
    mode = 'offline'
    await page.clock.fastForward(60_000)
    await expect(studio.locator('.media-task')).toHaveCount(2)
    mode = 'ok'
    await page.clock.fastForward(4_500)
    await expect(studio.locator('.media-task')).toHaveCount(2)
    await expect(studio.getByRole('alert')).toHaveCount(0)

    // 3. 20s timeout keeps list visible and auto-recovers on the next 4s retry
    mode = 'timeout'
    await page.clock.fastForward(60_000)
    await page.clock.fastForward(20_500)
    await expect(studio.locator('.media-task')).toHaveCount(2)
    await expect(studio.getByRole('alert')).toBeVisible()
    mode = 'ok'
    await page.clock.fastForward(4_500)
    await expect(studio.locator('.media-task')).toHaveCount(2)
    await expect(studio.getByRole('alert')).toHaveCount(0)

    // 4. 401 / 403 / 409 immediately clear list & usage and stop polling completely
    for (const statusMode of ['401', '403', '409'] as const) {
      mode = 'ok'
      await page.reload()
      await expect(studio.locator('.media-task')).toHaveCount(2)
      mode = statusMode
      await page.clock.fastForward(60_000)
      await expect(studio.locator('.media-task')).toHaveCount(0)
      await expect(studio).not.toContainText('可用 45')
      const callsAfterClear = listCalls
      await page.clock.fastForward(65_000)
      expect(listCalls).toBe(callsAfterClear)
    }
  } finally {
    for (const fn of releaseHung) fn()
  }
})

test('draft isolation covers multi-kind guest migration, cross-tab switch, 401 same-account restore, and 401 different-account wipe', async ({ page, context }) => {
  let scope: string | null = 'scope-alice'
  await context.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: {
      requested: true, accountReady: true, external: false, services: { music: false },
      units: { 'launch-assistant': 10, image: 5, video: 10 },
    },
  } }))
  await context.route('**/api/media/**', route => {
    if (!scope) return route.fulfill({ status: 401 })
    return route.fulfill({
      json: {
        scope,
        serverNow: Date.now(),
        tasks: [],
        usage: { availableUnits: 40, reservedUnits: 0, settledUnits: 0 },
      },
    })
  })

  // Scenario 1: Same tab — guest writes on video kind -> signs into Alice -> video migrates once & guest deleted -> explicit logout -> Bob sees empty
  scope = null
  await page.goto(studioPath + '?lang=zh')
  await expect(page.locator('.live-studio')).toContainText('登录')
  // Guest switches to sample mode and types a draft under video
  await page.getByRole('button', { name: '体验预制样例' }).click()
  const videoTab = page.locator('.mode-nav button').filter({ hasText: '视频' }).first()
  if (await videoTab.count()) {
    await videoTab.click()
  }
  const demoBrief = page.locator('#brief')
  await demoBrief.fill('访客在视频标签写的草稿')
  await page.waitForTimeout(400)
  // Sign in as Alice and reload onto default tab; video guest draft migrates once and guest slot is removed
  scope = 'scope-alice'
  await page.reload()
  const brief = page.locator('#media-brief')
  await expect(brief).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:video'))).toBeNull()
  if (await videoTab.count()) {
    await videoTab.click()
    await expect(brief).toHaveValue('访客在视频标签写的草稿')
  }
  // Explicit logout clears all drafts -> Bob signs in and sees nothing
  scope = 'scope-bob'
  await page.evaluate(() => window.dispatchEvent(new Event('starter:account-changed')))
  await expect(brief).toHaveValue('')
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('访客在视频标签写的草稿')

  // Scenario 2: Cross-tab account switch — Tab A writes as Alice -> Tab B broadcasts logout/switch to Bob -> Tab A clears immediately
  scope = 'scope-alice'
  await page.reload()
  await brief.fill('标签A里Alice的私密草稿')
  await page.waitForTimeout(400)
  const tabB = await context.newPage()
  await tabB.goto(studioPath + '?lang=zh')
  scope = 'scope-bob'
  await tabB.evaluate(() => {
    if (typeof BroadcastChannel === 'function') {
      const bus = new BroadcastChannel('starter:account-changed')
      bus.postMessage(null)
      bus.close()
    } else {
      localStorage.setItem('starter:account-changed', crypto.randomUUID())
    }
  })
  await expect(brief).toHaveValue('')
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('标签A里Alice的私密草稿')
  await tabB.close()

  // Scenario 3: Temporary 401 expiry -> Alice signs back in -> Alice's draft automatically restores
  scope = 'scope-alice'
  await page.reload()
  await brief.fill('Alice 401 后应恢复的草稿')
  await page.waitForTimeout(400)
  scope = null
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(brief).toHaveCount(0)
  await expect(page.locator('.live-studio')).not.toContainText('可用 40')
  scope = 'scope-alice'
  await page.reload()
  await expect(brief).toHaveValue('Alice 401 后应恢复的草稿')

  // Scenario 4: Temporary 401 expiry -> Bob signs in -> Alice's draft is destroyed and invisible to Bob
  scope = null
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(brief).toHaveCount(0)
  scope = 'scope-bob'
  await page.reload()
  await expect(brief).toHaveValue('')
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Alice 401 后应恢复的草稿')
})

test('submitting a task shows submitting state, clears draft, and broadcasts balanceChanged to another idle tab', async ({ page, context }) => {
  const tasks: MediaView[] = []
  let availableUnits = 40
  const submitGate: { release: (() => void) | null } = { release: null }
  await context.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, external: false, services: { music: false }, units: { 'launch-assistant': 10 } },
  } }))
  await context.route('**/api/media/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'POST') {
      await new Promise<void>(resolve => { submitGate.release = resolve })
      const input = request.postDataJSON()
      const created: MediaView = {
        taskId: 'cross-tab-submit-1',
        taskKey: input.taskKey,
        mode: 'live',
        kind: 'launch-assistant',
        status: 'queued',
        completedSteps: 0,
        totalSteps: 7,
        units: 10,
        createdAt: Date.now(),
        assets: [],
        canCancel: true,
      }
      tasks.unshift(created)
      availableUnits = 30
      return route.fulfill({ status: 202, json: created })
    }
    if (url.searchParams.has('taskKey')) return route.fulfill({ status: 404 })
    return route.fulfill({
      json: {
        scope: 'scope-sync',
        serverNow: Date.now(),
        tasks,
        usage: { availableUnits, reservedUnits: tasks.length ? 10 : 0, settledUnits: 0 },
      },
    })
  })

  const tabB = await context.newPage()
  await tabB.goto(studioPath + '?lang=zh')
  await expect(tabB.locator('.live-studio')).toContainText('暂无任务')
  await expect(tabB.locator('.live-studio')).toContainText('可用 40')

  await page.goto(studioPath + '?lang=zh')
  const brief = page.locator('#media-brief')
  await brief.fill('跨标签同步测试草稿')
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('跨标签同步测试草稿')
  await page.reload()
  await expect(brief).toHaveValue('跨标签同步测试草稿')

  const submitBtn = page.locator('.live-studio button[type="submit"]').first()
  await submitBtn.click()
  await expect(submitBtn).toBeDisabled()
  await expect(submitBtn).toContainText('正在提交…')
  await expect.poll(() => Boolean(submitGate.release), { timeout: 5000 }).toBe(true)
  submitGate.release!()
  await expect(brief).toHaveValue('')

  // Tab B updates immediately via balanceChanged broadcast without waiting 60s
  await expect(tabB.locator('.media-task')).toHaveCount(1, { timeout: 3000 })
  await expect(tabB.locator('.live-studio')).toContainText('可用 30', { timeout: 3000 })
  await tabB.close()
})

for (const skewMinutes of [-5, 5] as const) {
  test(`calibrates ${skewMinutes > 0 ? '+5m' : '-5m'} client clock skew, renders clean single-step progress, and alerts on background task failure`, async ({ page }) => {
    const serverBase = 1_750_000_000_000
    await page.clock.install({ time: serverBase + skewMinutes * 60_000 })
    await page.addInitScript(() => {
      let reqCount = 0
      ;(window as unknown as Record<string, unknown>).__notifyPermCalls = () => reqCount
      const fakeNotification = function mockNotification() {} as unknown as {
        permission: NotificationPermission
        requestPermission: () => Promise<NotificationPermission>
      }
      fakeNotification.permission = 'default'
      fakeNotification.requestPermission = async () => {
        reqCount += 1
        return 'default' as NotificationPermission
      }
      Object.defineProperty(window, 'Notification', { configurable: true, value: fakeNotification })
    })

    let serverNow = serverBase
    let task: MediaView = {
      taskId: `single-step-${skewMinutes}`,
      taskKey: `single-step-key-${skewMinutes}`,
      mode: 'live',
      kind: 'image',
      status: 'processing',
      completedSteps: 0,
      totalSteps: 1,
      units: 5,
      createdAt: serverBase - 48_000,
      assets: [],
      canCancel: true,
    }
    await page.route('**/api/config', route => route.fulfill({ json: {
      access: 'local', signedIn: true, protected: false, analytics: null,
      media: { requested: true, accountReady: true, external: false, services: { music: false }, units: { 'launch-assistant': 10, image: 5 } },
    } }))
    await page.route('**/api/media/**', route => route.fulfill({
      json: {
        scope: 'scope-clock',
        serverNow,
        tasks: [task],
        usage: { availableUnits: 35, reservedUnits: task.status === 'processing' ? 5 : 0, settledUnits: 0 },
      },
    }))

    await page.goto(studioPath + '?lang=zh')
    const card = page.locator('.media-task').first()
    const progressBox = card.locator('[data-media-progress="true"]')
    await expect(progressBox).toBeVisible()
    // Calibrated elapsed clock starts at 0:48 (never stuck at 0:00 or jumped to 5:48) and ticks up each second
    await expect(progressBox).toContainText('已用 0:48')
    await page.clock.fastForward(2_000)
    await expect(progressBox).toContainText('已用 0:50')

    // Single-step task hides "0/1", "第 1 步，共 1 步", and static aria-valuenow percentage
    await expect(card).not.toContainText('0/1')
    await expect(progressBox).not.toContainText('第 1 步，共 1 步')
    await expect(progressBox.locator('[role="progressbar"]')).not.toHaveAttribute('aria-valuenow', /.+/)
    await expect(progressBox.locator('.a7s-progress-indeterminate')).toHaveCount(1)

    // Move to background and fail the task -> updates document.title with ✕ and shows failure banner on return
    const originalTitle = await page.title()
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    serverNow += 15_000
    task = { ...task, status: 'failed', issue: 'upstream_rejected', canCancel: false, creditState: 'released' }
    await page.clock.fastForward(15_500)
    await expect.poll(() => page.title(), { timeout: 5000 }).toMatch(/^✕ .+失败$/)

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect.poll(() => page.title(), { timeout: 5000 }).toBe(originalTitle)
    await expect(page.locator('[data-media-completion-banner="true"]')).toContainText('失败')
    expect(await page.evaluate(() => (window as unknown as { __notifyPermCalls: () => number }).__notifyPermCalls())).toBe(0)
  })
}

test('Google OAuth callback, Google One Tap, and post-reset sign-in preserve guest/401-same-account drafts and wipe on account switch', async ({ page }) => {
  test.skip(!existsSync('src/routes/account.tsx') || !existsSync('src/routes/sign-in.tsx'), 'Requires account and sign-in routes')
  let scope: string | null = null
  let currentAccountId = 'acc-alice'
  let enableOneTap = false
  await page.addInitScript(() => {
    let savedCallback: ((result: { credential?: string }) => void) | null = null
    ;(window as unknown as Record<string, unknown>).__triggerOneTap = () => {
      savedCallback?.({ credential: 'mock-google-id-token' })
    }
    ;(window as unknown as Record<string, unknown>).google = {
      accounts: {
        id: {
          initialize(opts: { callback: (result: { credential?: string }) => void }) {
            savedCallback = opts.callback
            ;(window as unknown as Record<string, unknown>).__oneTapReady = true
          },
          prompt() {},
          cancel() {},
          disableAutoSelect() {},
          renderButton() {},
        },
      },
    }
  })
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: {
      requested: true, accountReady: true, external: false, services: { music: false },
      units: { 'launch-assistant': 10, image: 5, video: 10 },
    },
  } }))
  await page.route('**/api/media/**', route => {
    if (!scope) return route.fulfill({ status: 401 })
    return route.fulfill({
      json: {
        scope,
        serverNow: Date.now(),
        tasks: [],
        usage: { availableUnits: 40, reservedUnits: 0, settledUnits: 0 },
      },
    })
  })
  await page.route('**/api/commerce/**', route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname.endsWith('/status')) {
      return route.fulfill({ json: {
        status: 'ready', signedIn: Boolean(scope), canEmail: true, canPassword: true, canGoogle: true,
        ...(enableOneTap ? { googleOneTapClientId: 'mock-one-tap-client' } : {}),
      } })
    }
    if (pathname.endsWith('/google/one-tap/start')) {
      return route.fulfill({ json: { nonce: 'mock-nonce-123' } })
    }
    if (pathname.endsWith('/auth/password/login') || pathname.endsWith('/google/one-tap') || pathname.endsWith('/auth/password/reset')) {
      return route.fulfill({ json: { ok: true } })
    }
    if (pathname.endsWith('/account')) {
      if (!scope) return route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
      return route.fulfill({ json: {
        accountId: currentAccountId, kind: 'personal', role: 'owner',
        accounts: [{ id: currentAccountId, kind: 'personal', role: 'owner' }],
        teams: false, session: 'sess-' + currentAccountId, scopeVersion: 1, agent: false,
        settings: { profile: { name: currentAccountId, lowBalance: false, revision: 0 }, method: 'google', emailVerified: true, sessions: [] },
      } })
    }
    return route.fulfill({ json: { ok: true, items: [], products: [], orders: [], units: 40, features: [], subscriptions: [] } })
  })

  // 1. Google OAuth callback (/account?auth=complete&returnTo=/studio): guest draft survives redirect to /studio and migrates once
  await page.goto(studioPath + '?lang=zh')
  await expect(page.locator('.live-studio')).toContainText('登录')
  await page.evaluate(() => {
    sessionStorage.setItem('studio.draft:guest:launch-assistant', 'Google 登录前写的访客草稿')
  })
  scope = 'scope-alice'
  currentAccountId = 'acc-alice'
  await page.goto(`/account?auth=complete&lang=zh&returnTo=${encodeURIComponent(studioPath)}`, { waitUntil: 'commit' })
  await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
  const brief = page.locator('#media-brief')
  await expect(brief).toHaveValue('Google 登录前写的访客草稿')
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()

  const expireOnStudio = async () => {
    scope = null
    // CommerceNavigation also observes visibilitychange and reloads the page on session loss.
    const reloaded = page.waitForEvent('load', { timeout: 5_000 }).catch(() => null)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await reloaded
    await expect(brief).toHaveCount(0)
  }

  // 2. 401 expiry -> Google OAuth callback returning as same account Alice restores Alice's draft
  await brief.fill('Alice 401 后经 Google 恢复的草稿')
  await page.waitForTimeout(400)
  await expireOnStudio()
  scope = 'scope-alice'
  await page.goto(`/account?auth=complete&lang=zh&returnTo=${encodeURIComponent(studioPath)}`, { waitUntil: 'commit' })
  await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
  await expect(brief).toHaveValue('Alice 401 后经 Google 恢复的草稿')

  // 3. 401 expiry -> Google OAuth callback returning as Bob wipes Alice's draft completely
  await expireOnStudio()
  scope = 'scope-bob'
  currentAccountId = 'acc-bob'
  await page.goto(`/account?auth=complete&lang=zh&returnTo=${encodeURIComponent(studioPath)}`, { waitUntil: 'commit' })
  await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
  await expect(brief).toHaveValue('')
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Alice 401 后经 Google 恢复的草稿')

  // 4. Reset password -> /sign-in password login: 401 pending draft restores for same account Bob
  await brief.fill('Bob 重置密码后应恢复的草稿')
  await page.waitForTimeout(400)
  await expireOnStudio()
  await page.goto(`/reset-password?lang=zh&returnTo=${encodeURIComponent(studioPath)}#reset=demo-reset-token-123`)
  await page.locator('#reset-password').fill('StrongPass123!')
  await page.locator('#reset-confirm').fill('StrongPass123!')
  await page.locator('main button[type="submit"]').click()
  await expect(page.locator('main [role="status"]')).toBeVisible()
  await page.locator('main button').click()
  await page.waitForURL(url => url.pathname === '/sign-in', { timeout: 10_000 })
  await page.locator('input[type="email"]').fill('bob@example.com')
  await page.locator('input[type="password"]').fill('StrongPass123!')
  scope = 'scope-bob'
  await page.locator('main button[type="submit"]').click()
  await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
  await expect(brief).toHaveValue('Bob 重置密码后应恢复的草稿')

  // 5. Google One Tap in-place sign-in: migrates guest draft on first sign-in and wipes on account switch after 401
  await page.evaluate(() => {
    sessionStorage.clear()
    sessionStorage.setItem('studio.draft:guest:launch-assistant', 'One Tap 访客草稿')
  })
  enableOneTap = true
  scope = null
  await page.goto(`/sign-in?lang=zh&returnTo=${encodeURIComponent(studioPath)}`)
  await page.waitForFunction(() => Boolean((window as unknown as { __oneTapReady?: boolean }).__oneTapReady), undefined, { timeout: 10_000 })
  scope = 'scope-carol'
  currentAccountId = 'acc-carol'
  await page.evaluate(() => (window as unknown as { __triggerOneTap: () => void }).__triggerOneTap())
  await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
  await expect(brief).toHaveValue('One Tap 访客草稿')
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()

  // 401 -> One Tap switching to Dave wipes Carol's draft
  await brief.fill('Carol 401 前的私密草稿')
  await page.waitForTimeout(400)
  await expireOnStudio()
  await page.goto(`/sign-in?lang=zh&returnTo=${encodeURIComponent(studioPath)}`)
  await page.waitForFunction(() => Boolean((window as unknown as { __oneTapReady?: boolean }).__oneTapReady), undefined, { timeout: 10_000 })
  scope = 'scope-dave'
  currentAccountId = 'acc-dave'
  await page.evaluate(() => (window as unknown as { __triggerOneTap: () => void }).__triggerOneTap())
  await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
  await expect(brief).toHaveValue('')
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Carol 401 前的私密草稿')
})

test('cross-tab magic-link sign-in, account linking, post-expiry account switch, and workspace switch enforce draft privacy without flicker', async ({ page, context }) => {
  test.skip(!existsSync('src/routes/account.tsx') || !existsSync('src/routes/sign-in.tsx'), 'Requires account and sign-in routes')
  let scope: string | null = null
  let currentAccountId = 'acc-alice'
  let holdMediaOnce = false
  const mediaGate = { entered: false, pending: [] as (() => void)[] }
  const releaseMedia = () => {
    while (mediaGate.pending.length) mediaGate.pending.shift()?.()
  }

  await context.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: {
      requested: true, accountReady: true, external: false, services: { music: false },
      units: { 'launch-assistant': 10, image: 5, video: 10 },
    },
  } }))
  await context.route('**/api/media/**', async route => {
    if (holdMediaOnce) {
      holdMediaOnce = false
      mediaGate.entered = true
      await new Promise<void>(resolve => { mediaGate.pending.push(resolve) })
    }
    if (!scope) return route.fulfill({ status: 401 })
    return route.fulfill({
      json: {
        scope,
        serverNow: Date.now(),
        tasks: [],
        usage: { availableUnits: 40, reservedUnits: 0, settledUnits: 0 },
      },
    })
  })
  await context.route('**/api/commerce/**', route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname.endsWith('/status')) {
      return route.fulfill({ json: {
        status: 'ready', signedIn: Boolean(scope), canEmail: true, canPassword: true, canGoogle: true,
      } })
    }
    if (pathname.endsWith('/redeem') || pathname.endsWith('/auth/password/login')) {
      return route.fulfill({ json: { ok: true } })
    }
    if (pathname.endsWith('/account')) {
      if (!scope) return route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
      return route.fulfill({ json: {
        accountId: currentAccountId, kind: 'personal', role: 'owner',
        accounts: [{ id: currentAccountId, kind: 'personal', role: 'owner' }],
        teams: false, session: 'sess-' + currentAccountId, scopeVersion: 1, agent: false,
        settings: { profile: { name: currentAccountId, lowBalance: false, revision: 0 }, method: 'email', emailVerified: true, sessions: [] },
      } })
    }
    return route.fulfill({ json: { ok: true, items: [], products: [], orders: [], units: 40, features: [], subscriptions: [] } })
  })

  const tabB = await context.newPage()
  try {
    // 1. Cross-tab magic-link sign-in preserves Tab A guest draft and migrates it once
    await page.goto(studioPath + '?lang=zh')
    await expect(page.locator('.live-studio')).toContainText('登录')
    await page.evaluate(() => {
      sessionStorage.setItem('studio.draft:guest:launch-assistant', '跨标签邮件登录访客草稿')
    })
    await page.goto(`/sign-in?lang=zh&returnTo=${encodeURIComponent(studioPath)}`)
    await expect(page.locator('input[type="email"]')).toBeVisible()

    await tabB.goto('/sign-in?lang=zh#login=mock-magic-token-1')
    const confirmBtn1 = tabB.locator('main button').first()
    await expect(confirmBtn1).toBeVisible()
    scope = 'scope-alice'
    currentAccountId = 'acc-alice'
    await confirmBtn1.click()

    await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
    const brief = page.locator('#media-brief')
    await expect(brief).toHaveValue('跨标签邮件登录访客草稿')
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()

    // 2. Alice expires in Tab A -> signs back in via magic link in Tab B -> Tab A restores Alice's draft
    await brief.fill('Alice 跨标签邮件重登恢复草稿')
    await page.waitForTimeout(400)
    scope = null
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(brief).toHaveCount(0)

    await tabB.goto('/sign-in?lang=zh#login=mock-magic-token-2')
    const confirmBtn2 = tabB.locator('main button').first()
    await expect(confirmBtn2).toBeVisible()
    scope = 'scope-alice'
    currentAccountId = 'acc-alice'
    await confirmBtn2.click()
    await expect(brief).toHaveValue('Alice 跨标签邮件重登恢复草稿', { timeout: 10_000 })

    // 3. Linking Google on /account (no 401) keeps Alice's draft intact
    await page.goto('/account?auth=linked&lang=zh')
    await expect(page.locator('main')).toBeVisible()
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).toContain('Alice 跨标签邮件重登恢复草稿')
    await page.goto(studioPath + '?lang=zh')
    await expect(brief).toHaveValue('Alice 跨标签邮件重登恢复草稿')

    // 4. Session expires while on /account (studio never sees 401) -> Alice signs back in -> studio keeps draft
    await page.goto('/account?lang=zh')
    await expect(page.locator('main')).toBeVisible()
    scope = null
    await page.goto('/account?lang=zh', { waitUntil: 'commit' })
    await page.waitForURL(url => url.pathname === '/sign-in', { timeout: 10_000 })
    await page.locator('input[type="email"]').fill('alice@example.com')
    await page.locator('input[type="password"]').fill('StrongPass123!')
    scope = 'scope-alice'
    currentAccountId = 'acc-alice'
    await page.locator('main button[type="submit"]').click()
    await page.waitForURL(url => url.pathname.startsWith('/account'), { timeout: 10_000 })
    await page.goto(studioPath + '?lang=zh')
    await expect(brief).toHaveValue('Alice 跨标签邮件重登恢复草稿')

    // 5. Alice expires -> post-expiry guest draft written -> Bob signs in on /account (never opening /studio yet):
    //    Alice's draft is wiped immediately on /account while post-expiry guest draft survives and migrates to Bob
    scope = null
    const reloadedAfterExpiry = page.waitForEvent('load', { timeout: 5_000 }).catch(() => null)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await reloadedAfterExpiry
    await expect(brief).toHaveCount(0)
    await page.evaluate(() => {
      sessionStorage.setItem('studio.draft:guest:launch-assistant', '过期后新建的访客草稿')
    })
    scope = 'scope-bob'
    currentAccountId = 'acc-bob'
    await page.goto('/account?auth=complete&lang=zh')
    await expect.poll(
      () => page.evaluate(() => sessionStorage.getItem('studio.draft:__account')),
      { timeout: 10_000 },
    ).toBe('acc-bob:1')
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Alice 跨标签邮件重登恢复草稿')
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBe('过期后新建的访客草稿')

    await page.goto(studioPath + '?lang=zh')
    await expect(brief).toHaveValue('过期后新建的访客草稿')
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Alice 跨标签邮件重登恢复草稿')

    // 6. Cross-tab account switch clears displayed draft immediately before network reload finishes (no flicker)
    await brief.fill('Bob 切换前应立即隐藏的私密草稿')
    await page.waitForTimeout(400)
    holdMediaOnce = true
    mediaGate.entered = false
    scope = 'scope-carol'
    currentAccountId = 'acc-carol'
    await tabB.goto(studioPath + '?lang=zh')
    await tabB.evaluate(() => {
      const bus = new BroadcastChannel('starter:account-changed')
      bus.postMessage('sign-in')
      bus.close()
    })
    await expect.poll(() => mediaGate.entered, { timeout: 5_000 }).toBe(true)
    // Before /api/media returns for Carol, Bob's draft must already be hidden from the DOM
    await expect(page.locator('#media-brief')).toHaveCount(0)
    releaseMedia()
    await expect(brief).toHaveValue('', { timeout: 10_000 })
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Bob 切换前应立即隐藏的私密草稿')

    // 7. Cross-tab workspace-switch wipes all drafts including guest slots
    await brief.fill('工作空间切换前草稿')
    await page.waitForTimeout(400)
    await page.evaluate(() => {
      sessionStorage.setItem('studio.draft:guest:image', '工作空间切换前访客草稿')
    })
    await tabB.evaluate(() => {
      const bus = new BroadcastChannel('starter:account-changed')
      bus.postMessage('workspace-switch')
      bus.close()
    })
    await expect(brief).toHaveValue('', { timeout: 5_000 })
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('工作空间切换前草稿')
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:image'))).toBeNull()
  } finally {
    releaseMedia()
    await tabB.close()
  }
})

test('403 and 409 pause scheduled polling and retry once when the window regains focus', async ({ page }) => {
  const start = 1_750_000_000_000
  await page.clock.install({ time: start })
  let mode: 'ok' | '401' | '403' | '409' = 'ok'
  let listCalls = 0
  const tasks: MediaView[] = [{
    taskId: 'focus-retry-task-1',
    taskKey: 'focus-retry-key-1',
    mode: 'live',
    kind: 'image',
    status: 'succeeded',
    completedSteps: 1,
    totalSteps: 1,
    units: 5,
    assets: [],
  }]
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, external: false, services: { music: false }, units: { 'launch-assistant': 10, image: 5 } },
  } }))
  await page.route('**/api/media/**', route => {
    listCalls += 1
    if (mode === '401') return route.fulfill({ status: 401 })
    if (mode === '403') return route.fulfill({ status: 403 })
    if (mode === '409') return route.fulfill({ status: 409, json: { error: 'scope_changed' } })
    return route.fulfill({
      json: {
        scope: 'scope-focus-retry',
        serverNow: start,
        tasks,
        usage: { availableUnits: 50, reservedUnits: 0, settledUnits: 5 },
      },
    })
  })

  await page.goto(studioPath + '?lang=zh')
  const studio = page.locator('.live-studio')
  await expect(studio.locator('.media-task')).toHaveCount(1)
  await expect(studio).toContainText('可用 50')

  for (const statusMode of ['403', '409'] as const) {
    mode = statusMode
    await page.clock.fastForward(60_000)
    await expect(studio.locator('.media-task')).toHaveCount(0)
    await expect(studio).not.toContainText('可用 50')
    const callsAfterPause = listCalls
    await page.clock.fastForward(120_000)
    expect(listCalls).toBe(callsAfterPause)

    // Restoring access and focusing the window triggers one retry and recovers the list
    mode = 'ok'
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(studio.locator('.media-task')).toHaveCount(1, { timeout: 5_000 })
    await expect(studio).toContainText('可用 50')
    expect(listCalls).toBeGreaterThan(callsAfterPause)
  }

  // 401 pauses both scheduled polling and focus retries until an explicit sign-in event
  mode = '401'
  await page.clock.fastForward(60_000)
  await expect(studio.locator('.media-task')).toHaveCount(0)
  const callsAfter401 = listCalls
  mode = 'ok'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.clock.fastForward(5_000)
  expect(listCalls).toBe(callsAfter401)
})

test('expired session while drafting (idle or continuing to type on the same page) never writes prior user text to guest drafts or leaks it to the next signed-in user', async ({ page, context }) => {
  test.skip(!existsSync('src/routes/account.tsx') || !existsSync('src/routes/sign-in.tsx'), 'Requires account and sign-in routes')
  let activeScope: string | null = 'scope-alice'
  let activeAccountId: string | null = 'acc-alice'
  let commerceSignedIn = true
  let nextLoginScope = 'scope-bob'
  let nextLoginAccountId = 'acc-bob'
  let holdExpiry = false
  let releaseExpiry = () => {}
  const expiryGate = { entered: false }

  await context.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, external: false, services: { music: false }, units: { 'launch-assistant': 10, image: 5 } },
  } }))
  await context.route('**/api/media/**', async route => {
    if (holdExpiry) {
      holdExpiry = false
      expiryGate.entered = true
      await new Promise<void>(resolve => { releaseExpiry = resolve })
    }
    if (!activeScope) return route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
    return route.fulfill({
      json: {
        scope: activeScope,
        serverNow: Date.now(),
        tasks: [],
        usage: { availableUnits: 40, reservedUnits: 0, settledUnits: 0 },
      },
    })
  })
  await context.route('**/api/commerce/**', route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname.endsWith('/status')) {
      return route.fulfill({ json: { status: 'ready', canEmail: true, canPassword: true, signedIn: commerceSignedIn } })
    }
    if (pathname.endsWith('/auth/password/login')) {
      activeScope = nextLoginScope
      activeAccountId = nextLoginAccountId
      commerceSignedIn = true
      return route.fulfill({ json: { ok: true } })
    }
    if (pathname.endsWith('/account')) {
      if (!activeAccountId) return route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
      return route.fulfill({ json: {
        accountId: activeAccountId, kind: 'personal', role: 'owner',
        accounts: [{ id: activeAccountId, kind: 'personal', role: 'owner' }],
        teams: false, session: 'sess-' + activeAccountId, scopeVersion: 1, agent: false,
        settings: { profile: { name: activeAccountId, lowBalance: false, revision: 0 }, method: 'email', emailVerified: true, sessions: [] },
      } })
    }
    return route.fulfill({ json: { ok: true, items: [], products: [], orders: [], units: 40, features: [], subscriptions: [] } })
  })

  const tabB = await context.newPage()

  try {
    // --- Scenario A: Alice drafts -> 401 expiry -> page stays idle on /studio -> Bob signs in ---
    await page.goto(studioPath + '?lang=zh')
    const brief = page.locator('#media-brief')
    await expect(brief).toBeVisible()
    const secretA = 'ALICE_PRE_EXPIRY_SECRET_A'
    await brief.fill(secretA)
    // Trigger 401 while the 300ms debounce is still pending (testing flush + scope->null + unmount/reload)
    activeScope = null
    activeAccountId = null
    commerceSignedIn = false
    const reloadedA = page.waitForEvent('load', { timeout: 5_000 }).catch(() => null)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await reloadedA
    await expect(brief).toHaveCount(0, { timeout: 10_000 })

    // Stay idle on the same page; Alice's text must NEVER be written into any studio.draft:guest:* slot
    await page.waitForTimeout(500)
    const storageAfterExpiryA = await page.evaluate(() => {
      const entries: Record<string, string> = {}
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i)
        if (k) entries[k] = sessionStorage.getItem(k) ?? ''
      }
      return entries
    })
    for (const [k, v] of Object.entries(storageAfterExpiryA)) {
      if (k.startsWith('studio.draft:guest:')) {
        expect(v).not.toContain(secretA)
      }
    }

    // Bob signs in via Tab B while Alice's page stayed idle on /studio
    nextLoginScope = 'scope-bob'
    nextLoginAccountId = 'acc-bob'
    await tabB.goto('/sign-in?lang=zh')
    await tabB.locator('input[type="email"]').fill('bob@example.com')
    await tabB.locator('input[type="password"]').fill('StrongPass123!')
    const tabAReloadedForBob = page.waitForEvent('load', { timeout: 5_000 }).catch(() => null)
    await tabB.locator('main button[type="submit"]').click()
    await tabB.waitForURL(url => url.pathname.startsWith('/account'), { timeout: 10_000 })
    await tabAReloadedForBob

    // Page A loads Bob's studio; Bob must NEVER see any character of Alice's pre-expiry draft
    await expect(brief).toBeVisible({ timeout: 10_000 })
    await expect(brief).toHaveValue('')
    const storageForBobA = await page.evaluate(() => JSON.stringify(sessionStorage))
    expect(storageForBobA).not.toContain(secretA)
    expect(await page.locator('body').innerText()).not.toContain(secretA)

    // --- Scenario B: Alice drafts -> in-place 401 while continuing to type + typing on same page after expiry -> Bob signs in ---
    activeScope = 'scope-alice'
    activeAccountId = 'acc-alice'
    commerceSignedIn = true
    await page.goto(studioPath + '?lang=zh')
    await expect(brief).toBeVisible()
    const secretB = 'ALICE_PRE_EXPIRY_SECRET_B'
    await brief.fill(secretB)
    await page.waitForTimeout(400)

    // Trigger in-place media 401 (no full page reload yet) while Alice continues typing before 401 settles
    holdExpiry = true
    expiryGate.entered = false
    activeScope = null
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect.poll(() => expiryGate.entered, { timeout: 5_000 }).toBe(true)
    await brief.pressSequentially('_MORE_TYPING')
    releaseExpiry()
    await expect(brief).toHaveCount(0, { timeout: 10_000 })

    // Stay on the exact same page, open on-page demo composer (#brief), and continue typing after expiry
    const toggleBtn = page.locator('button.media-toggle')
    await expect(toggleBtn).toBeVisible()
    await toggleBtn.click()
    const demoBrief = page.locator('#brief')
    await expect(demoBrief).toBeVisible()
    // Demo composer must NOT inherit Alice's pre-expiry live draft
    await expect(demoBrief).toHaveValue('')
    const postExpiryTyping = 'POST_EXPIRY_GUEST_TYPING_B'
    await demoBrief.fill(postExpiryTyping)
    await page.waitForTimeout(450)

    // Verify guest storage contains zero characters from Alice's pre-expiry draft
    const guestDraftAfterB = await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant') ?? '')
    expect(guestDraftAfterB).toBe(postExpiryTyping)
    expect(guestDraftAfterB).not.toContain(secretB)
    expect(guestDraftAfterB).not.toContain('_MORE_TYPING')

    // Switch back to live view; Bob signs in via Tab B
    await toggleBtn.click()
    activeAccountId = null
    commerceSignedIn = false
    nextLoginScope = 'scope-bob'
    nextLoginAccountId = 'acc-bob'
    await tabB.goto('/sign-in?lang=zh')
    await tabB.locator('input[type="email"]').fill('bob2@example.com')
    await tabB.locator('input[type="password"]').fill('StrongPass123!')
    const tabAReloadedForBobB = page.waitForEvent('load', { timeout: 5_000 }).catch(() => null)
    await tabB.locator('main button[type="submit"]').click()
    await tabB.waitForURL(url => url.pathname.startsWith('/account'), { timeout: 10_000 })
    await tabAReloadedForBobB

    // Bob opens /studio: must NEVER see any text from Alice's pre-expiry draft
    await expect(brief).toBeVisible({ timeout: 10_000 })
    const bobVal = await brief.inputValue()
    expect(bobVal).not.toContain(secretB)
    expect(bobVal).not.toContain('_MORE_TYPING')
    const storageForBobB = await page.evaluate(() => JSON.stringify(sessionStorage))
    expect(storageForBobB).not.toContain(secretB)
    expect(storageForBobB).not.toContain('_MORE_TYPING')
    expect(await page.locator('body').innerText()).not.toContain(secretB)
  } finally {
    releaseExpiry()
    await tabB.close()
  }
})

type LoginMethod = 'magic-link' | 'password' | 'google' | 'one-tap'

async function verifySampleComposerCrossAccountIsolation(
  page: import('@playwright/test').Page,
  method: LoginMethod,
) {
  let activeScope: string | null = 'scope-alice'
  let activeAccountId: string | null = 'acc-alice'
  let commerceSignedIn = true
  let deferNavStatus = false
  let nextLoginScope = 'scope-bob'
  let nextLoginAccountId = 'acc-bob'

  if (method === 'one-tap') {
    await page.addInitScript(() => {
      let savedCallback: ((result: { credential?: string }) => void) | null = null
      ;(window as unknown as Record<string, unknown>).__triggerOneTap = () => {
        savedCallback?.({ credential: 'mock-google-id-token-sample' })
      }
      ;(window as unknown as Record<string, unknown>).google = {
        accounts: {
          id: {
            initialize(opts: { callback: (result: { credential?: string }) => void }) {
              savedCallback = opts.callback
              ;(window as unknown as Record<string, unknown>).__oneTapReady = true
            },
            prompt() {},
            cancel() {},
            disableAutoSelect() {},
            renderButton() {},
          },
        },
      }
    })
  }

  await page.route('**/api/config', route =>
    route.fulfill({
      json: {
        access: 'local',
        signedIn: true,
        protected: false,
        analytics: null,
        media: {
          requested: true,
          accountReady: true,
          external: false,
          services: { music: false },
          units: { 'launch-assistant': 10, image: 5, video: 10 },
        },
      },
    }),
  )
  await page.route('**/api/media/**', route => {
    if (!activeScope) return route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
    return route.fulfill({
      json: {
        scope: activeScope,
        serverNow: Date.now(),
        tasks: [],
        usage: { availableUnits: 40, reservedUnits: 0, settledUnits: 0 },
      },
    })
  })
  await page.route('**/api/commerce/**', route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname.endsWith('/status')) {
      if (deferNavStatus) return route.fulfill({ status: 503, json: { error: 'temporarily_unavailable' } })
      return route.fulfill({
        json: {
          status: 'ready',
          signedIn: commerceSignedIn,
          canEmail: true,
          canPassword: true,
          canGoogle: true,
          ...(method === 'one-tap' ? { googleOneTapClientId: 'mock-one-tap-client' } : {}),
        },
      })
    }
    if (pathname.endsWith('/google/one-tap/start')) {
      return route.fulfill({ json: { nonce: 'mock-nonce-sample' } })
    }
    if (
      pathname.endsWith('/redeem') ||
      pathname.endsWith('/auth/password/login') ||
      pathname.endsWith('/google/one-tap')
    ) {
      activeScope = nextLoginScope
      activeAccountId = nextLoginAccountId
      commerceSignedIn = true
      return route.fulfill({ json: { ok: true } })
    }
    if (pathname.endsWith('/account')) {
      if (!activeAccountId) return route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
      return route.fulfill({
        json: {
          accountId: activeAccountId,
          kind: 'personal',
          role: 'owner',
          accounts: [{ id: activeAccountId, kind: 'personal', role: 'owner' }],
          teams: false,
          session: 'sess-' + activeAccountId,
          scopeVersion: 1,
          agent: false,
          settings: {
            profile: { name: activeAccountId, lowBalance: false, revision: 0 },
            method: method === 'google' || method === 'one-tap' ? 'google' : 'email',
            emailVerified: true,
            sessions: [],
          },
        },
      })
    }
    return route.fulfill({ json: { ok: true, items: [], products: [], orders: [], units: 40, features: [], subscriptions: [] } })
  })

  const liveBrief = page.locator('#media-brief')
  const sampleBrief = page.locator('#brief')
  const toggleBtn = page.locator('button.media-toggle')

  const expireInPlaceOnSample = async () => {
    // Simulate MediaStudio discovering 401 in-place (before a navigation reload) so we directly observe
    // starter:studio-expiring (debounce flush) + markDraftsPendingReauth + starter:studio-expired (UI clear).
    activeScope = null
    activeAccountId = null
    commerceSignedIn = false
    deferNavStatus = true
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(sampleBrief).toHaveValue('', { timeout: 5_000 })
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('studio.draft:__reauth'))).toBe('1')
    deferNavStatus = false
  }

  const signInAs = async (targetScope: string, targetAccountId: string, tokenSuffix: string) => {
    deferNavStatus = false
    nextLoginScope = targetScope
    nextLoginAccountId = targetAccountId
    if (method === 'magic-link') {
      await page.goto(`/sign-in?lang=zh&returnTo=${encodeURIComponent(studioPath)}#login=mock-magic-${tokenSuffix}`)
      const confirmBtn = page.locator('main button').first()
      await expect(confirmBtn).toBeVisible()
      await confirmBtn.click()
      await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
      return
    }
    if (method === 'password') {
      await page.goto(`/sign-in?lang=zh&returnTo=${encodeURIComponent(studioPath)}`)
      await page.locator('input[type="email"]').fill(`${targetAccountId}@example.com`)
      await page.locator('input[type="password"]').fill('StrongPass123!')
      await page.locator('main button[type="submit"]').click()
      await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
      return
    }
    if (method === 'google') {
      activeScope = targetScope
      activeAccountId = targetAccountId
      commerceSignedIn = true
      await page.goto(`/account?auth=complete&lang=zh&returnTo=${encodeURIComponent(studioPath)}`, { waitUntil: 'commit' })
      await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
      return
    }
    await page.goto(`/sign-in?lang=zh&returnTo=${encodeURIComponent(studioPath)}`)
    await page.waitForFunction(
      () => Boolean((window as unknown as { __oneTapReady?: boolean }).__oneTapReady),
      undefined,
      { timeout: 10_000 },
    )
    await page.evaluate(() => (window as unknown as { __triggerOneTap: () => void }).__triggerOneTap())
    await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
  }

  // Case 1: Alice writes in "Try sample" composer (#brief) -> 401 expiry (idle, no guest typing) -> Bob signs in
  // Must show 0 Alice text in DOM and sessionStorage, and 0 leftover guest keys
  activeScope = 'scope-alice'
  activeAccountId = 'acc-alice'
  commerceSignedIn = true
  await page.goto(studioPath + '?lang=zh')
  await expect(liveBrief).toBeVisible()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('studio.draft:__account'))).toBe('acc-alice:1')
  await toggleBtn.click()
  await expect(sampleBrief).toBeVisible()
  const aliceSecretIdle = `ALICE_SAMPLE_IDLE_${method.toUpperCase()}`
  // Type and immediately trigger 401 within the 300ms debounce window to test starter:studio-expiring flush
  await sampleBrief.fill(aliceSecretIdle)
  await expireInPlaceOnSample()
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:scope-alice:launch-assistant'))).toBe(aliceSecretIdle)

  await signInAs('scope-bob', 'acc-bob', `${method}-idle-bob`)
  await expect(liveBrief).toBeVisible({ timeout: 10_000 })
  await expect(liveBrief).toHaveValue('')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('studio.draft:__account'))).toBe('acc-bob:1')
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(aliceSecretIdle)
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()
  await toggleBtn.click()
  await expect(sampleBrief).toHaveValue('')
  expect(await page.locator('body').innerText()).not.toContain(aliceSecretIdle)

  // Case 2: Alice writes in sample composer -> 401 expiry -> post-expiry guest types new draft in sample composer -> Bob signs in
  // Must wipe Alice's pre-expiry sample text while preserving and migrating the post-expiry guest draft once to Bob
  activeScope = 'scope-alice'
  activeAccountId = 'acc-alice'
  commerceSignedIn = true
  await page.goto(studioPath + '?lang=zh')
  await expect(liveBrief).toBeVisible()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('studio.draft:__account'))).toBe('acc-alice:1')
  await toggleBtn.click()
  await expect(sampleBrief).toBeVisible()
  const aliceSecretPost = `ALICE_SAMPLE_PRE_EXPIRY_${method.toUpperCase()}`
  await sampleBrief.fill(aliceSecretPost)
  await page.waitForTimeout(400)
  await expireInPlaceOnSample()

  const bobGuestDraft = `BOB_POST_EXPIRY_GUEST_${method.toUpperCase()}`
  await sampleBrief.fill(bobGuestDraft)
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBe(bobGuestDraft)

  await signInAs('scope-bob', 'acc-bob', `${method}-guest-bob`)
  await expect(liveBrief).toBeVisible({ timeout: 10_000 })
  await expect(liveBrief).toHaveValue(bobGuestDraft)
  // Ensure follow-up CommerceNavigation account reconciliation does NOT wipe Bob's migrated draft
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('studio.draft:__account'))).toBe('acc-bob:1')
  await expect(liveBrief).toHaveValue(bobGuestDraft)
  const storageBob2 = await page.evaluate(() => JSON.stringify(sessionStorage))
  expect(storageBob2).not.toContain(aliceSecretPost)
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()

  // Case 3: Alice writes in sample composer -> 401 expiry -> Alice signs back in herself -> original draft restores intact
  activeScope = 'scope-alice'
  activeAccountId = 'acc-alice'
  commerceSignedIn = true
  await page.goto(studioPath + '?lang=zh')
  await expect(liveBrief).toBeVisible()
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('studio.draft:__account'))).toBe('acc-alice:1')
  await toggleBtn.click()
  await expect(sampleBrief).toBeVisible()
  const aliceRestoreDraft = `ALICE_SAMPLE_RESTORE_${method.toUpperCase()}`
  await sampleBrief.fill(aliceRestoreDraft)
  await page.waitForTimeout(400)
  await expireInPlaceOnSample()

  await signInAs('scope-alice', 'acc-alice', `${method}-restore-alice`)
  await expect(liveBrief).toBeVisible({ timeout: 10_000 })
  await expect(liveBrief).toHaveValue(aliceRestoreDraft)
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()

  // Case 4: Unnoticed background expiry (no media 401 before sign-in) while Alice drafted in sample composer -> Bob signs in
  // account-events.ts must claim Alice's sample draft back into scope-alice before Bob wipes prior owner drafts
  await toggleBtn.click()
  await expect(sampleBrief).toBeVisible()
  const aliceSilentSecret = `ALICE_SAMPLE_SILENT_${method.toUpperCase()}`
  await sampleBrief.fill(aliceSilentSecret)
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBe(aliceSilentSecret)

  activeScope = null
  activeAccountId = null
  commerceSignedIn = false
  await signInAs('scope-bob', 'acc-bob', `${method}-silent-bob`)
  await expect(liveBrief).toBeVisible({ timeout: 10_000 })
  await expect(liveBrief).toHaveValue('')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('studio.draft:__account'))).toBe('acc-bob:1')
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(aliceSilentSecret)
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()
}

test('sample composer draft after expiry never leaks across accounts via magic-link sign-in, keeps post-expiry guest draft, and restores for same owner', async ({ page }) => {
  test.skip(!existsSync('src/routes/account.tsx') || !existsSync('src/routes/sign-in.tsx'), 'Requires account and sign-in routes')
  await verifySampleComposerCrossAccountIsolation(page, 'magic-link')
})

test('sample composer draft after expiry never leaks across accounts via password sign-in, keeps post-expiry guest draft, and restores for same owner', async ({ page }) => {
  test.skip(!existsSync('src/routes/account.tsx') || !existsSync('src/routes/sign-in.tsx'), 'Requires account and sign-in routes')
  await verifySampleComposerCrossAccountIsolation(page, 'password')
})

test('sample composer draft after expiry never leaks across accounts via Google sign-in, keeps post-expiry guest draft, and restores for same owner', async ({ page }) => {
  test.skip(!existsSync('src/routes/account.tsx') || !existsSync('src/routes/sign-in.tsx'), 'Requires account and sign-in routes')
  await verifySampleComposerCrossAccountIsolation(page, 'google')
})

test('sample composer draft after expiry never leaks across accounts via Google One Tap sign-in, keeps post-expiry guest draft, and restores for same owner', async ({ page }) => {
  test.skip(!existsSync('src/routes/account.tsx') || !existsSync('src/routes/sign-in.tsx'), 'Requires account and sign-in routes')
  await verifySampleComposerCrossAccountIsolation(page, 'one-tap')
})

test('403 and 409 pause scheduled polling and retry once on visibilitychange without focus while 401 stays silent', async ({ page }) => {
  const start = 1_750_000_000_000
  await page.clock.install({ time: start })
  let mode: 'ok' | '401' | '403' | '409' = 'ok'
  let listCalls = 0
  const tasks: MediaView[] = [{
    taskId: 'vis-retry-task-1',
    taskKey: 'vis-retry-key-1',
    mode: 'live',
    kind: 'image',
    status: 'succeeded',
    completedSteps: 1,
    totalSteps: 1,
    units: 5,
    assets: [],
  }]
  await page.route('**/api/config', route => route.fulfill({ json: {
    access: 'local', signedIn: true, protected: false, analytics: null,
    media: { requested: true, accountReady: true, external: false, services: { music: false }, units: { 'launch-assistant': 10, image: 5 } },
  } }))
  await page.route('**/api/media/**', route => {
    listCalls += 1
    if (mode === '401') return route.fulfill({ status: 401 })
    if (mode === '403') return route.fulfill({ status: 403 })
    if (mode === '409') return route.fulfill({ status: 409, json: { error: 'scope_changed' } })
    return route.fulfill({
      json: {
        scope: 'scope-visibility-retry',
        serverNow: start,
        tasks,
        usage: { availableUnits: 60, reservedUnits: 0, settledUnits: 5 },
      },
    })
  })

  await page.goto(studioPath + '?lang=zh')
  const studio = page.locator('.live-studio')
  await expect(studio.locator('.media-task')).toHaveCount(1)
  await expect(studio).toContainText('可用 60')

  for (const statusMode of ['403', '409'] as const) {
    mode = statusMode
    await page.clock.fastForward(60_000)
    await expect(studio.locator('.media-task')).toHaveCount(0)
    await expect(studio).not.toContainText('可用 60')
    const callsAfterPause = listCalls
    await page.clock.fastForward(120_000)
    expect(listCalls).toBe(callsAfterPause)

    // Returning to the tab via visibilitychange alone (no window focus) retries once and recovers
    mode = 'ok'
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(studio.locator('.media-task')).toHaveCount(1, { timeout: 5_000 })
    await expect(studio).toContainText('可用 60')
    expect(listCalls).toBeGreaterThan(callsAfterPause)
  }

  // 401 pauses scheduled polling and stays silent (0 requests) on visibilitychange
  mode = '401'
  await page.clock.fastForward(60_000)
  await expect(studio.locator('.media-task')).toHaveCount(0)
  const callsAfter401 = listCalls
  mode = 'ok'
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.clock.fastForward(5_000)
  expect(listCalls).toBe(callsAfter401)
})

test('signed-in user whose /api/media/tasks returns 500 (no __owner) holds sample draft: switching to Bob wipes it completely, while Alice signing back in restores it', async ({ page }) => {
  test.skip(!existsSync('src/routes/account.tsx') || !existsSync('src/routes/sign-in.tsx'), 'Requires account and sign-in routes')
  let activeAccountId: string | null = 'acc-alice'
  let activeScope: string | null = 'scope-alice'
  let mediaStatus: 200 | 500 = 500
  let commerceSignedIn = true
  let nextLoginAccountId = 'acc-bob'
  let nextLoginScope = 'scope-bob'

  await page.route('**/api/config', route =>
    route.fulfill({
      json: {
        access: 'local',
        signedIn: true,
        protected: false,
        analytics: null,
        media: {
          requested: true,
          accountReady: true,
          external: false,
          services: { music: false },
          units: { 'launch-assistant': 10, image: 5 },
        },
      },
    }),
  )
  await page.route('**/api/media/**', route => {
    if (mediaStatus === 500) {
      return route.fulfill({ status: 500, json: { error: 'media_temporarily_unavailable' } })
    }
    if (!activeScope) return route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
    return route.fulfill({
      json: {
        scope: activeScope,
        serverNow: Date.now(),
        tasks: [],
        usage: { availableUnits: 40, reservedUnits: 0, settledUnits: 0 },
      },
    })
  })
  await page.route('**/api/commerce/**', route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname.endsWith('/status')) {
      return route.fulfill({ json: { status: 'ready', signedIn: commerceSignedIn, canEmail: true, canPassword: true } })
    }
    if (pathname.endsWith('/auth/password/login')) {
      activeAccountId = nextLoginAccountId
      activeScope = nextLoginScope
      commerceSignedIn = true
      return route.fulfill({ json: { ok: true } })
    }
    if (pathname.endsWith('/account')) {
      if (!activeAccountId) return route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
      return route.fulfill({
        json: {
          accountId: activeAccountId,
          kind: 'personal',
          role: 'owner',
          accounts: [{ id: activeAccountId, kind: 'personal', role: 'owner' }],
          teams: false,
          session: 'sess-' + activeAccountId,
          scopeVersion: 1,
          agent: false,
          settings: {
            profile: { name: activeAccountId, lowBalance: false, revision: 0 },
            method: 'email',
            emailVerified: true,
            sessions: [],
          },
        },
      })
    }
    return route.fulfill({ json: { ok: true, items: [], products: [], orders: [], units: 40, features: [], subscriptions: [] } })
  })

  // Part A: Alice signs in (account identity loaded -> __account = acc-alice:1), /api/media/tasks keeps returning 500 (no __owner).
  // Alice types in the sample composer (#brief), then Bob signs in -> Bob sees 0 Alice content in DOM and sessionStorage.
  await page.goto('/account?lang=zh')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('studio.draft:__account'))).toBe('acc-alice:1')
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:__owner'))).toBeNull()

  await page.goto(studioPath + '?lang=zh&sample=1')
  const sampleBrief = page.locator('#brief')
  await expect(sampleBrief).toBeVisible({ timeout: 10_000 })
  const alice500Secret = 'ALICE_SAMPLE_UNDER_MEDIA_500_SECRET'
  await sampleBrief.fill(alice500Secret)
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:__owner'))).toBeNull()
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBe(alice500Secret)

  // Alice's session expires before switching to /sign-in (tasks API still 500, no __owner)
  activeAccountId = null
  activeScope = null
  commerceSignedIn = false
  nextLoginAccountId = 'acc-bob'
  nextLoginScope = 'scope-bob'
  await page.goto(`/sign-in?lang=zh&returnTo=${encodeURIComponent(studioPath + '?sample=1')}`)
  await page.locator('input[type="email"]').fill('bob@example.com')
  await page.locator('input[type="password"]').fill('StrongPass123!')
  await page.locator('main button[type="submit"]').click()
  await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('studio.draft:__account'))).toBe('acc-bob:1')
  await expect(sampleBrief).toBeVisible({ timeout: 10_000 })
  await expect(sampleBrief).toHaveValue('')
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:held:launch-assistant'))).toBeNull()
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(alice500Secret)

  // Part B: Alice signs in under persistent /api/media/tasks 500, types in sample composer, then Alice herself signs back in ->
  // held draft restores cleanly to guest (visible in sample composer even while 500 continues) and migrates once media recovers.
  await page.evaluate(() => sessionStorage.clear())
  activeAccountId = 'acc-alice'
  activeScope = 'scope-alice'
  mediaStatus = 500
  commerceSignedIn = true
  await page.goto('/account?lang=zh')
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('studio.draft:__account'))).toBe('acc-alice:1')
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:__owner'))).toBeNull()

  await page.goto(studioPath + '?lang=zh&sample=1')
  await expect(sampleBrief).toBeVisible({ timeout: 10_000 })
  const aliceRestorable = 'ALICE_HELD_SAMPLE_RESTORED_ON_REAUTH'
  await sampleBrief.fill(aliceRestorable)
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBe(aliceRestorable)

  // Alice's session expires before she signs back in (tasks API still 500, no __owner)
  activeAccountId = null
  activeScope = null
  commerceSignedIn = false
  nextLoginAccountId = 'acc-alice'
  nextLoginScope = 'scope-alice'
  await page.goto(`/sign-in?lang=zh&returnTo=${encodeURIComponent(studioPath + '?sample=1')}`)
  await page.locator('input[type="email"]').fill('alice@example.com')
  await page.locator('input[type="password"]').fill('StrongPass123!')
  await page.locator('main button[type="submit"]').click()
  await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })
  await expect(sampleBrief).toBeVisible({ timeout: 10_000 })
  await expect(sampleBrief).toHaveValue(aliceRestorable)
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:held:launch-assistant'))).toBeNull()
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBe(aliceRestorable)

  // Once /api/media/tasks recovers (200), Alice's restored draft migrates cleanly into the live studio composer
  mediaStatus = 200
  await page.goto(studioPath + '?lang=zh')
  const liveBrief = page.locator('#media-brief')
  await expect(liveBrief).toBeVisible({ timeout: 10_000 })
  await expect(liveBrief).toHaveValue(aliceRestorable)
  expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()
})

test('pure guest signing in for the first time from a fresh tab preserves and migrates sample draft', async ({ browser, baseURL }) => {
  test.skip(!existsSync('src/routes/account.tsx') || !existsSync('src/routes/sign-in.tsx'), 'Requires account and sign-in routes')
  const freshContext = await browser.newContext({ baseURL })
  const page = await freshContext.newPage()
  let signedIn = false

  try {
    await page.route('**/api/config', route =>
      route.fulfill({
        json: {
          access: 'local',
          signedIn: true,
          protected: false,
          analytics: null,
          media: {
            requested: true,
            accountReady: true,
            external: false,
            services: { music: false },
            units: { 'launch-assistant': 10, image: 5 },
          },
        },
      }),
    )
    await page.route('**/api/media/**', route => {
      if (!signedIn) return route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
      return route.fulfill({
        json: {
          scope: 'scope-first-signin',
          serverNow: Date.now(),
          tasks: [],
          usage: { availableUnits: 40, reservedUnits: 0, settledUnits: 0 },
        },
      })
    })
    await page.route('**/api/commerce/**', route => {
      const pathname = new URL(route.request().url()).pathname
      if (pathname.endsWith('/status')) {
        return route.fulfill({ json: { status: 'ready', signedIn, canEmail: true, canPassword: true } })
      }
      if (pathname.endsWith('/auth/password/login')) {
        signedIn = true
        return route.fulfill({ json: { ok: true } })
      }
      if (pathname.endsWith('/account')) {
        if (!signedIn) return route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
        return route.fulfill({
          json: {
            accountId: 'acc-first-signin',
            kind: 'personal',
            role: 'owner',
            accounts: [{ id: 'acc-first-signin', kind: 'personal', role: 'owner' }],
            teams: false,
            session: 'sess-first-signin',
            scopeVersion: 1,
            agent: false,
            settings: {
              profile: { name: 'First User', lowBalance: false, revision: 0 },
              method: 'email',
              emailVerified: true,
              sessions: [],
            },
          },
        })
      }
      return route.fulfill({ json: { ok: true, items: [], products: [], orders: [], units: 40, features: [], subscriptions: [] } })
    })

    await page.goto(studioPath + '?lang=zh&sample=1')
    const sampleBrief = page.locator('#brief')
    await expect(sampleBrief).toBeVisible({ timeout: 10_000 })
    const pureGuestText = 'PURE_GUEST_FRESH_TAB_FIRST_SIGNIN'
    await sampleBrief.fill(pureGuestText)
    await page.waitForTimeout(400)
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:__owner'))).toBeNull()
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:__account'))).toBeNull()
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBe(pureGuestText)

    await page.goto(`/sign-in?lang=zh&returnTo=${encodeURIComponent(studioPath)}`)
    await page.locator('input[type="email"]').fill('newuser@example.com')
    await page.locator('input[type="password"]').fill('StrongPass123!')
    await page.locator('main button[type="submit"]').click()
    await page.waitForURL(url => url.pathname === studioPath, { timeout: 10_000 })

    const liveBrief = page.locator('#media-brief')
    await expect(liveBrief).toBeVisible({ timeout: 10_000 })
    await expect(liveBrief).toHaveValue(pureGuestText)
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBeNull()
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:held:launch-assistant'))).toBeNull()
  } finally {
    await freshContext.close()
  }
})

test('pure guest typing in sample composer keeps draft and enabled Preview sample button when hidden MediaStudio receives a delayed 401', async ({ browser, baseURL }) => {
  const freshContext = await browser.newContext({ baseURL })
  const page = await freshContext.newPage()
  let releaseDelayed401!: () => void
  const delayed401Ready = new Promise<void>(resolve => {
    releaseDelayed401 = resolve
  })
  let media401Hits = 0

  try {
    await page.route('**/api/config', route =>
      route.fulfill({
        json: {
          access: 'local',
          signedIn: true,
          protected: false,
          analytics: null,
          media: {
            requested: true,
            accountReady: true,
            external: false,
            services: { music: false },
            units: { 'launch-assistant': 10, image: 5 },
          },
        },
      }),
    )
    await page.route('**/api/media/tasks**', async route => {
      media401Hits += 1
      await delayed401Ready
      await route.fulfill({ status: 401, json: { error: 'sign_in_required' } })
    })

    await page.goto(studioPath + '?lang=en&sample=1')
    const sampleBrief = page.locator('#brief')
    await expect(sampleBrief).toBeVisible({ timeout: 10_000 })
    const guestInput = 'A short deterministic fixture brief.'
    await sampleBrief.fill(guestInput)
    const previewButton = page.getByRole('button', { name: 'Preview sample' })
    await expect(previewButton).toBeEnabled()

    // Release the delayed background 401 from hidden MediaStudio while the pure guest is drafting.
    releaseDelayed401()
    await expect.poll(() => media401Hits).toBeGreaterThan(0)
    await page.waitForTimeout(400)

    await expect(sampleBrief).toHaveValue(guestInput)
    await expect(previewButton).toBeEnabled()
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:__reauth'))).toBeNull()
    expect(await page.evaluate(() => sessionStorage.getItem('studio.draft:guest:launch-assistant'))).toBe(guestInput)
  } finally {
    releaseDelayed401()
    await freshContext.close()
  }
})

test('clicking a recent preview of another kind never overwrites the current kind draft', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL })
  const page = await ctx.newPage()
  try {
    await page.route('**/api/config', route =>
      route.fulfill({
        json: {
          access: 'local',
          signedIn: true,
          protected: false,
          analytics: null,
          media: {
            requested: true,
            accountReady: true,
            external: false,
            services: { music: false },
            units: { 'launch-assistant': 10, image: 5, video: 8 },
          },
        },
      }),
    )
    await page.route('**/api/generate', route =>
      route.fulfill({
        json: {
          id: 'demo-poster-recent-1',
          mode: 'demo',
          kind: 'image',
          assets: ['poster'],
        },
      }),
    )
    await page.goto(studioPath + '?lang=en&sample=1')
    const sampleBrief = page.locator('#brief')
    await expect(sampleBrief).toBeVisible({ timeout: 10_000 })

    // 1. Switch to Poster (image), generate a sample preview so it enters Recent Previews.
    await page.getByRole('button', { name: 'Poster' }).click()
    const posterIntro = 'Poster preview brief for recent history check.'
    await sampleBrief.fill(posterIntro)
    await page.getByRole('button', { name: 'Preview sample' }).click()
    const recentItem = page.locator('aside.sidebar button.side-link').filter({ hasText: posterIntro }).first()
    await expect(recentItem).toBeVisible({ timeout: 10_000 })

    // 2. Switch to Video and type an unfinished draft in Video mode.
    await page.getByRole('button', { name: 'Video' }).click()
    const videoDraft = 'Unfinished video draft that must survive clicking recent poster.'
    await sampleBrief.fill(videoDraft)

    // 3. Click the Poster entry in Recent Previews (different kind).
    await recentItem.click()
    await expect(sampleBrief).toHaveValue(posterIntro)

    // 4. Switch back to Video: the original unfinished video draft must remain completely intact.
    await page.getByRole('button', { name: 'Video' }).click()
    await expect(sampleBrief).toHaveValue(videoDraft)
  } finally {
    await ctx.close()
  }
})
