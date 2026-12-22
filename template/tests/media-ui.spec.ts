import { expect } from '@playwright/test'
import { test } from './fixtures'
import { studioPath } from './studio-entry'
import site from '../site.config.json' with { type: 'json' }
import { existsSync } from 'node:fs'
import type { MediaView } from '../src/media/contracts'

const enabled = existsSync(new URL('../src/features/installed/media.ts', import.meta.url)) &&
  existsSync(new URL('../src/features/installed/launch-assistant.ts', import.meta.url))

test.skip(('officialDemo' in site && site.officialDemo === true) || !enabled, 'Live generation UI is exercised on the full media preset')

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
