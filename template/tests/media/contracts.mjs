import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { mediaSql, migrationSql } from './migrations.mjs'
import starter from '../../starter.json' with { type: 'json' }
import { mediaHttp, liveTools, scopeTag, liveGuide, mediaHook } from '../../src/media/http.ts'
import { configuration } from '../../src/media/config.ts'
import { MediaService } from '../../src/media/service.ts'
import { liveMcpResponse } from '../../src/media/rpc.ts'

const projectRoot = fileURLToPath(new URL('../..', import.meta.url))
const commerceFixtureRoot = process.env.STARTER_COMMERCE_FIXTURE
  ? resolve(process.env.STARTER_COMMERCE_FIXTURE)
  : statSync(resolve(projectRoot, 'src/commerce/tasks.ts'), { throwIfNoEntry: false })?.isFile() &&
      statSync(resolve(projectRoot, 'commerce/migrations'), { throwIfNoEntry: false })?.isDirectory()
    ? projectRoot
    : ''
const commerceFixtureSkip = commerceFixtureRoot
  ? false
  : 'Requires Commerce module (install commerce or set STARTER_COMMERCE_FIXTURE)'

const origin = 'https://studio.test'
const me = { userId: 'person', accountId: 'primary', scopeVersion: 1 }
const team = { ...me, accountId: 'team' }
const fixtureSettings = {
  DEMO_MODE: 'false', MEDIA_LIVE: 'true', MEDIA_EXTERNAL: 'true', COMMERCE_AGENT: 'true', COMMERCE_ORIGIN: origin,
  MEDIA_UNITS: '{"image":3,"launch-assistant":10}', MEDIA_CALLBACK_ORIGIN: origin,
  EVOLINK_API_KEY: 'local-fixture', BF16_API_KEY: 'local-fixture',
  MEDIA_OUTPUT_HOSTS: 'outputs.test',
}
const form = { taskKey: 'test-media-key-001', kind: 'image', intro: 'Tidal calendar', confirmUnits: 3 }
const json = request => request.json().catch(() => null)
const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 5)

function localD1(database) {
  return {
    prepare(sql) {
      const stmt = database.prepare(sql)
      function bound(values) {
        return {
          bind: (...params) => bound(params),
          async first() { return stmt.get(...values) ?? null },
          async all() { return { results: stmt.all(...values) } },
          async run() { return { meta: { changes: Number(stmt.run(...values).changes) } } },
        }
      }
      return bound([])
    },
  }
}

function fixture(t, wire, renderer, settings = {}) {
  const database = new DatabaseSync(':memory:')
  t.after(() => database.close())
  database.exec(mediaSql)
  const ledger = new Map()
  const files = new Map()
  const queue = []
  const revoked = new Set()
  let now = 1_800_000
  const commerce = {
    resolveAccount: async request => {
      const authorization = request.headers.get('Authorization')
      if (authorization === 'Bearer team') return team
      if (authorization === 'Bearer personal' && !revoked.has(me.accountId)) return me
      if (!authorization && request.headers.get('Cookie') === 'account=personal' && !revoked.has(me.accountId)) return me
      return null
    },
    async reserveTask(_db, context, { taskKey, units }) {
      const existing = [...ledger.values()].find(task => task.taskKey === taskKey && task.accountId === context.accountId)
      if (existing) return { taskId: existing.taskId }
      const taskId = crypto.randomUUID()
      ledger.set(taskId, { taskId, taskKey, units, accountId: context.accountId, state: 'held', charges: 0 })
      return { taskId }
    },
    async recoverTaskReservation(_db, context, { taskKey, units }) {
      const existing = [...ledger.values()].find(task => task.taskKey === taskKey &&
        task.accountId === context.accountId && task.units === units)
      return existing ? { taskId: existing.taskId } : null
    },
    async taskOwner(_db, id) {
      const task = ledger.get(id)
      return task && { ...task, authorized: !revoked.has(task.accountId) }
    },
    async canReadTask(_db, id, context) { return ledger.get(id)?.accountId === context.accountId },
    async settleTask(_db, id) {
      const task = ledger.get(id)
      if (task.state === 'held') { task.state = 'spent'; task.charges++ }
      return task.state
    },
    async releaseTask(_db, id) {
      const task = ledger.get(id)
      if (task.state === 'held') task.state = 'released'
      return task.state
    },
    async availableCredits(_db, context) {
      return 100 - [...ledger.values()].filter(task => task.accountId === context.accountId && task.state !== 'released')
        .reduce((sum, task) => sum + task.units, 0)
    },
  }
  const env = { ...fixtureSettings, ...settings, MEDIA_RENDERER: renderer && { getByName: () => ({ fetch: renderer }) },
    MEDIA_MUSIC: 'true', COMMERCE_DB: localD1(database),
    MEDIA_QUEUE: { async send(taskId) { queue.push(taskId) } },
    MEDIA_BUCKET: {
      async put(key, bytes) { files.set(key, bytes) },
      async delete(keys) { for (const key of keys) files.delete(key) },
      async head(key) { const bytes = files.get(key); return bytes ? { size: bytes.length } : null },
      async get(key, options) {
        const bytes = files.get(key)
        if (!bytes) return null
        const slice = options ? bytes.subarray(options.range.offset, options.range.offset + options.range.length) : bytes
        const response = new Response(slice)
        return { size: bytes.length, body: response.body, arrayBuffer: () => response.arrayBuffer() }
      },
    },
  }
  const service = new MediaService(env, commerce, () => true, wire, () => now)
  const tick = (taskId, ms = 0) => { now += ms; return service.process(taskId) }
  const call = async (method, path, body, authorization = 'Bearer personal', extra = {}) =>
    mediaHttp(new Request(origin + path, {
      method, headers: { Authorization: authorization, 'Content-Type': 'application/json', ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), service, json)
  const rpc = async (method, params) => {
    const ctx = await service.account(new Request(origin + '/mcp', { headers: { Authorization: 'Bearer personal' } }), true)
    const reply = await liveMcpResponse({ jsonrpc: '2.0', id: 1, method, params }, '2025-11-25', liveTools(service, ctx))
    return reply.json()
  }
  return { service, env, commerce, ledger, files, tick, call, rpc, revoked, queue }
}

test('MCP timeout, REST replay, web history, private file ranges, and identical usage', async t => {
  let posts = 0
  const f = fixture(t, async (address, options) => {
    if (options.method === 'POST') {
      posts++
      assert.equal(new URL(address).pathname, '/v1/images/generations')
      assert.equal(JSON.parse(options.body).model, 'doubao-seedream-5.0-flash')
      return Response.json({ id: 'provider-image-one' })
    }
    if (address.includes('/tasks/')) {
      return Response.json({ id: 'provider-image-one', model: 'doubao-seedream-5.0-flash',
        status: 'completed', results: ['https://outputs.test/image.png'] })
    }
    return new Response(png)
  })
  const tool = await f.rpc('tools/call', { name: 'submit_media', arguments: form })
  const submitted = tool.result.structuredContent
  const recovered = await (await f.call('POST', '/api/v1/media/tasks', { ...form, intro: '  Tidal calendar  ' })).json()
  assert.equal(recovered.taskId, submitted.taskId)
  assert.equal(f.ledger.size, 1)
  assert.equal((await f.call('POST', '/api/v1/media/tasks', { ...form, intro: 'Different calendar' })).status, 409)
  await Promise.all([f.tick(submitted.taskId), f.tick(submitted.taskId)])
  assert.equal(posts, 1)
  await f.tick(submitted.taskId, 20_000)
  await f.tick(submitted.taskId)
  await f.tick(submitted.taskId)
  assert.equal(f.ledger.get(submitted.taskId).charges, 1)
  const web = { Cookie: 'account=personal', Origin: origin }
  const history = await (await f.call('GET', '/api/media/tasks', undefined, '', web)).json()
  assert.equal(history.tasks.length, 1)
  assert.equal(history.tasks[0].status, 'succeeded')
  const publicPath = '/api/v1/media/tasks/' + submitted.taskId
  assert.equal((await f.call('GET', publicPath, undefined, 'Bearer team')).status, 404)
  assert.equal((await f.call('GET', publicPath + '/assets/image', undefined, 'Bearer team')).status, 404)
  const image = await f.call('GET', publicPath + '/assets/image', undefined, 'Bearer personal', { Range: 'bytes=4-7' })
  assert.equal(image.status, 206)
  assert.equal(image.headers.get('Content-Range'), 'bytes 4-7/9')
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), png.slice(4, 8))
  const usage = { settledUnits: 3, reservedUnits: 0, availableUnits: 97 }
  assert.deepEqual((await f.rpc('tools/call', { name: 'get_media_usage' })).result.structuredContent, usage)
  assert.deepEqual(await (await f.call('GET', '/api/v1/media/usage')).json(), usage)
  assert.deepEqual(await (await f.call('GET', '/api/media/usage', undefined, '', web)).json(), usage)
  assert.equal((await f.call('POST', '/api/media/tasks', form, '', { ...web, 'X-Media-Scope': 'stale' })).status, 409)
  assert.equal((await f.call('POST', '/api/media/tasks', form, '', { ...web, 'X-Media-Scope': await scopeTag(me) })).status, 202)
  f.revoked.add(me.accountId)
  assert.equal((await f.call('GET', publicPath + '/assets/image')).status, 401)
})

test('read-only account keys cannot submit, cancel or start work over either API', async t => {
  const f = fixture(t, () => assert.fail('no external request expected'))
  f.commerce.resolveAccount = async () => ({ ...me, permission: 'read' })
  const listed = await f.rpc('tools/list', {})
  assert.deepEqual(listed.result.tools.map(tool => tool.name), ['get_media_task', 'get_media_usage'])
  for (const name of ['submit_media', 'cancel_media_task']) {
    assert.equal((await f.rpc('tools/call', { name, arguments: form })).error.code, -32602)
  }
  for (const path of ['/api/v1/media/tasks', '/api/v1/media/tasks/test-media-key-001/cancel', '/api/media/tasks']) {
    assert.equal((await f.call('POST', path, form, 'Bearer personal', { Origin: origin })).status, 403)
  }
  assert.equal((await f.call('GET', '/api/v1/media/usage')).status, 200)
  assert.equal(f.ledger.size, 0)
})

test('unknown paid submission waits for the original callback and checks provider state without another POST', async t => {
  let hint
  let posts = 0
  const f = fixture(t, async (address, options) => {
    if (options.method === 'POST') {
      posts++
      hint = JSON.parse(options.body).callback_url
      throw new Error('fixture disconnect')
    }
    assert.match(address, /\/tasks\/provider-timed-out$/)
    return Response.json({ id: 'provider-timed-out', model: 'doubao-seedream-5.0-flash', status: 'failed' })
  })
  const job = await f.service.submit(me, form)
  await f.tick(job.taskId)
  assert.equal((await f.service.store.task(job.taskId)).status, 'needs_review')
  assert.equal(f.ledger.get(job.taskId).state, 'held')
  await f.service.submit(me, form)
  await f.tick(job.taskId, 20_000)
  assert.equal(posts, 1)
  const callback = new Request(hint, { method: 'POST', body: JSON.stringify({ id: 'provider-timed-out', status: 'completed' }) })
  assert.equal((await mediaHook(callback, f.service, json)).status, 204)
  await f.tick(job.taskId)
  await f.tick(job.taskId)
  assert.equal((await f.service.store.task(job.taskId)).status, 'failed')
  assert.equal(f.ledger.get(job.taskId).state, 'released')
  assert.equal(posts, 1)
})

test('authorization revoked before execution and cancellation both release a reservation', async t => {
  const f = fixture(t, async () => { throw new Error('no paid requests should run') })
  assert.equal((await f.call('POST', '/api/v1/media/tasks', { ...form, confirmUnits: 2 })).status, 409)
  assert.equal(f.ledger.size, 0)
  const personal = await f.service.submit(me, form)
  const other = await f.service.submit(team, form)
  assert.notEqual(personal.taskId, other.taskId)
  f.revoked.add(me.accountId)
  await f.tick(personal.taskId)
  await f.tick(personal.taskId)
  await f.service.cancel(other, team)
  await f.tick(other.taskId)
  const own = await f.service.store.task(personal.taskId)
  assert.equal(own.status, 'failed')
  assert.equal(own.details.input.intro, '')
  assert.equal(f.ledger.get(personal.taskId).state, 'released')
  assert.equal((await f.service.store.task(other.taskId)).status, 'canceled')
  assert.equal(f.ledger.get(other.taskId).state, 'released')
})

test('protected official preset, missing billing, and external opt-in stay closed', t => {
  const f = fixture(t, async () => { throw new Error('fixture does not connect') })
  const forced = configuration({ ...f.env, TEST_PROTECTION: 'true' }, f.commerce, () => true)
  assert.equal(forced.requested, false)
  assert.equal(forced.external, false)
  assert.equal(forced.services.copy, false)
  const missing = configuration(f.env, null, () => true)
  assert.equal(missing.requested, true)
  assert.equal(missing.external, false)
  assert.deepEqual(missing.units, {})
  assert.equal(configuration({ ...f.env, COMMERCE_AGENT: 'false' }, f.commerce, () => true).external, false)
  assert.match(liveGuide(f.service.config), /image · 3 credits/)
  assert.doesNotMatch(liveGuide(f.service.config), /local-fixture|renderer.test/)
})

test('concurrent terminal callbacks can win the submit response race without running the step twice', async t => {
  let deliver
  let entered
  let posts = 0
  let polls = 0
  const started = new Promise(resolve => { entered = resolve })
  const f = fixture(t, async (address, options) => {
    if (options.method === 'POST') {
      posts++
      const waiting = new Promise(resolve => { deliver = resolve })
      entered(JSON.parse(options.body).callback_url)
      return waiting
    }
    if (address.includes('/tasks/')) {
      polls++
      return Response.json({ id: 'provider-image-two', model: 'doubao-seedream-5.0-flash',
        status: 'completed', results: ['https://outputs.test/image.png'] })
    }
    return new Response(png)
  })
  const job = await f.service.submit(me, form)
  const inFlight = f.tick(job.taskId)
  const callbackUrl = await started
  const sendCallback = () => mediaHook(new Request(callbackUrl, {
    method: 'POST', body: JSON.stringify({ id: 'provider-image-two' }),
  }), f.service, json)
  const callbacks = await Promise.all([sendCallback(), sendCallback(), sendCallback()])
  assert.ok(callbacks.some(response => response.status === 204))
  deliver(Response.json({ id: 'provider-image-two' }))
  await inFlight
  await Promise.all([f.tick(job.taskId), f.tick(job.taskId)])
  await f.tick(job.taskId)
  assert.equal(posts, 1)
  assert.equal(polls, 1)
  assert.equal(f.ledger.get(job.taskId).charges, 1)
  assert.equal((await f.service.store.task(job.taskId)).status, 'succeeded')
})

test('the actual commerce adapter can refund a committed reservation after an interrupted write and revocation', {
  skip: commerceFixtureSkip,
}, async t => {
  const { resolve } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const { adaptCommerce } = await import('../../src/media/commerce.ts')
  const { digest } = await import('../../src/media/contracts.ts')
  const root = commerceFixtureRoot
  const ledger = await import(pathToFileURL(resolve(root, 'src/commerce/tasks.ts')).href)
  const database = new DatabaseSync(':memory:')
  t.after(() => database.close())
  database.exec(migrationSql(resolve(root, 'commerce/migrations')))
  database.exec(mediaSql)
  database.exec(`
    INSERT INTO starter_users(id, login_hash, email_verified) VALUES ('person', 'fixture-login-hash', 1);
    INSERT INTO starter_accounts VALUES ('personal', 'personal', 'person'), ('team', 'team', NULL);
    INSERT INTO starter_members VALUES ('personal', 'person', 'owner'), ('team', 'person', 'owner');
    INSERT INTO starter_orders
      (id, account_id, buyer_id, request_key, provider, environment, sku, product_ref, kind,
       units, minor_amount, currency, created)
      VALUES ('order', 'team', 'person', 'fixture-order', 'stripe', 'test', 'fixture-sku',
              'fixture-sku', 'pack', 30, 100, 'usd', unixepoch());
    INSERT INTO starter_charges
      (id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
      VALUES ('charge', 'order', 'stripe', 'test', 'fixture-payment', 'one', 100, 'usd', 30);
    INSERT INTO starter_credit_batches(id, account_id, units, starts)
      VALUES ('charge', 'team', 30, unixepoch() - 1);
  `)
  const token = 'a'.repeat(64)
  const browserToken = 'b'.repeat(64)
  database.prepare(`INSERT INTO starter_agent_tokens VALUES (?, 'person', 'team', unixepoch() + 300)`).run(await digest(token))
  database.prepare(`INSERT INTO starter_sessions VALUES (?, 'person', 'team', 1, unixepoch() + 300)`).run(await digest(browserToken))
  const f = fixture(t, async () => assert.fail('unexpected upstream request'))
  const env = { ...f.env, COMMERCE_DB: localD1(database), COMMERCE_TEAMS: 'true' }
  const commerce = adaptCommerce(ledger)
  assert.ok(commerce)
  let reserveCommit
  let simulateFailure = true
  let now = Date.now()
  const service = new MediaService(env, {
    ...commerce,
    async reserveTask(...args) {
      const result = await commerce.reserveTask(...args)
      if (simulateFailure) {
        simulateFailure = false
        reserveCommit = result.taskId
        throw new Error('simulated interruption after committed hold')
      }
      return result
    },
  }, () => true, async () => assert.fail('revoked authorization should block inference'), () => now)
  const external = new Request(origin, { headers: { Authorization: 'Bearer ' + token } })
  const browser = new Request(origin, { headers: { Cookie: 'starter_account=' + browserToken } })
  const first = await service.account(external, true)
  const web = await service.account(browser, false)
  const pending = await service.submit(first, form)
  assert.equal((await service.submit(web, form)).id, pending.id)
  assert.equal(pending.taskId, null)
  const before = () => database.prepare('SELECT action FROM starter_credit_ledger WHERE task_id = ? ORDER BY action').all(reserveCommit)
    .map(row => row.action)
  assert.deepEqual(before(), ['hold'])
  database.exec("DELETE FROM starter_agent_tokens WHERE account_id = 'team'")
  await assert.rejects(() => service.account(external, true), { code: 'sign_in_required' })
  now += 151_000
  await Promise.all([service.sweep(), service.sweep()])
  await Promise.all([service.process(reserveCommit), service.process(reserveCommit)])
  assert.equal((await service.find(web, { taskKey: form.taskKey })).status, 'failed')
  assert.deepEqual(before(), ['hold', 'release'])
  assert.deepEqual(await service.usage(web), { availableUnits: 30, reservedUnits: 0, settledUnits: 0 })

  const next = await service.submit(web, { ...form, taskKey: 'fixture-revocation-002' })
  database.exec("DELETE FROM starter_members WHERE account_id = 'team'")
  await service.process(next.taskId)
  await service.process(next.taskId)
  assert.equal((await service.store.task(next.taskId)).status, 'failed')
  const switched = await service.account(browser, false)
  assert.equal(switched.accountId, 'personal')
  await assert.rejects(() => service.find(switched, { taskId: next.taskId }), { code: 'not_found' })
})

const sample = file => fileURLToPath(new URL('../../public/sample/' + file, import.meta.url))
const hasFile = path => statSync(new URL('../../' + path, import.meta.url), { throwIfNoEntry: false })?.isFile()
// The source template has no installed markers. Standalone video also ships the sample film.
const launchEnabled = starter.source === 'template' ||
  (hasFile('src/features/installed/media.ts') && hasFile('src/features/installed/launch-assistant.ts'))

test('launch runs all configured stages and stores the actual private 15-second film and asset bundle', {
  skip: !launchEnabled && 'Requires launch-assistant preset with media installed',
}, async t => {
  for (const path of [
    'public/sample/launch-film.mp4',
    'public/sample/poster.jpg',
    'public/sample/voiceover.mp3',
    'media/render.py',
    'media/migrations/0001_media_jobs.sql',
    'media/migrations/0002_job_indexes.sql',
  ]) {
    assert.ok(hasFile(path), 'Missing Launch fixture: ' + path)
  }
  const { checkFfmpegAvailable, formatMissingFfmpegMessage } = await import('../../scripts/ffmpeg-check.mjs')
  assert.ok(checkFfmpegAvailable(), formatMissingFfmpegMessage())
  const { digest } = await import('../../src/media/contracts.ts')
  const rendererDir = fileURLToPath(new URL('../../media', import.meta.url))
  const code = [
    'from render import render',
    'from tempfile import TemporaryDirectory',
    'from pathlib import Path',
    'import json, sys',
    'with TemporaryDirectory() as work:',
    '  print(json.dumps(render(json.load(sys.stdin), Path(work))))',
  ].join('\n')
  const posted = []
  const providerAssets = {
    image: readFileSync(sample('poster.jpg')),
    video: execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=270x480:r=30:d=5',
      '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1']),
    voice: execFileSync('ffmpeg', ['-v', 'error', '-ss', '0.5', '-i', sample('voiceover.mp3'), '-t', '2',
      '-c:a', 'libmp3lame', '-f', 'mp3', 'pipe:1']),
  }
  const tasks = new Map()
  const f = fixture(t, async (address, options) => {
    const url = new URL(address)
    if (url.hostname === 'outputs.test') return new Response(providerAssets[url.pathname.slice(1)])
    if (options.method === 'POST') {
      const { model, ...body } = JSON.parse(options.body)
      posted.push(url.pathname)
      if (url.pathname === '/v1/chat/completions') {
        assert.equal(body.max_tokens, 768)
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          copy: 'Fixture launch copy', scene: 'Clean product scene', lines: ['Product introduction', 'Try the demo today'],
        }) } }] }, { headers: { 'X-BF16-Cost-USD': '0.00023' } })
      }
      const id = 'provider-stage-' + posted.length
      const type = url.pathname.includes('images') ? 'image' : url.pathname.includes('videos') ? 'video' : 'voice'
      if (type === 'video') assert.equal(body.duration, 5)
      if (type === 'voice') {
        assert.equal(model, 'doubao-seed-audio-1-0')
        assert.equal(body.format, 'mp3')
        assert.ok(body.prompt.length <= 65)
      }
      tasks.set(id, { id, model, status: 'completed', results: ['https://outputs.test/' + type], usage: { credits_used: 1 } })
      return Response.json({ id })
    }
    return Response.json(tasks.get(url.pathname.split('/').at(-1)))
  }, async (address, options) => {
    if (new URL(address).pathname === '/health') return new Response(null, { status: 204 })
    assert.equal(JSON.parse(options.body).bookends, 'clip')
    return new Response(execFileSync('python3', ['-c', code], {
      cwd: rendererDir, input: options.body, maxBuffer: 18 * 1024 * 1024,
    }))
  }, { MEDIA_BOOKENDS: 'clip' })
  Object.assign(f.env, {
    MEDIA_ACCEPTANCE_ONLY: 'true', MEDIA_ACCEPTANCE_TASK_KEY: form.taskKey,
    MEDIA_ACCEPTANCE_QUOTE: JSON.stringify({ validUntil: 2700000, maxUsdNanos: 500_000_000, voiceModel: 'doubao-seed-audio-1-0', usdNanosPerCredit: 20_000_000,
      ceilings: { copy: 2_000_000, image: 30_000_000, voice0: 360_000_000, voice1: 360_000_000, video: 350_000_000 } }),
    MEDIA_ACCEPTANCE_SUBJECT_HASH: await digest(JSON.stringify([me.userId, me.accountId])),
  })
  const checked = { ...form, kind: 'launch-assistant', music: true, confirmUnits: 10 }
  await assert.rejects(() => f.service.submit(me, { ...checked, taskKey: 'different-acceptance-key' }), { code: 'acceptance_scope_required' })
  await assert.rejects(() => f.service.submit(team, checked), { code: 'acceptance_scope_required' })
  const accepted = await f.rpc('tools/call', { name: 'submit_media', arguments: {
    ...checked,
  } })
  assert.equal(accepted.result.isError, false)
  const { taskId } = accepted.result.structuredContent
  let status
  for (let attempt = 0; attempt < 15; attempt++) {
    await f.tick(taskId, 21_000)
    const result = await f.call('GET', '/api/v1/media/tasks/' + taskId)
    status = await result.json()
    if (status.status === 'succeeded') break
  }
  assert.equal(status.status, 'succeeded')
  assert.equal(status.mode, 'live')
  assert.equal(f.ledger.get(taskId).charges, 1)
  const audit = (await f.service.store.task(taskId)).details.audit
  assert.equal(audit.length, 5)
  assert.ok(audit.every(stage => stage.sha256.length === 64 && stage.bytes > 0))
  assert.equal(audit[0].providerCost, 0.00023)
  assert.equal(audit[1].currency, 'credits')
  assert.deepEqual(posted, ['/v1/chat/completions', '/v1/images/generations', '/v1/audios/generations',
    '/v1/audios/generations', '/v1/videos/generations'])
  assert.deepEqual(status.assets.map(file => file.asset).sort(),
    ['bundle', 'captions', 'clean', 'clip', 'copy', 'film', 'image', 'music', 'voice'])
  const bundle = status.assets.find(file => file.asset === 'bundle')
  const zip = await f.call('GET', bundle.path)
  assert.equal(zip.headers.get('Content-Type'), 'application/zip')
  assert.equal(Buffer.from(await zip.arrayBuffer()).toString('hex', 0, 4), '504b0304')
})

test('the acceptance budget checks settled narration and price ceilings before allowing the last video request', async () => {
  const { readAcceptanceQuote, verifyNextStage } = await import('../../src/media/acceptance.ts')
  const input = { validUntil: 1000, voiceModel: 'qwen-audio-3.1-tts-flash', usdNanosPerCredit: 15_000_000, maxUsdNanos: 500_000_000,
    ceilings: { copy: 2_000_000, image: 20_000_000, voice0: 10_000_000, voice1: 10_000_000, video: 350_000_000 } }
  const quote = readAcceptanceQuote(JSON.stringify(input))
  assert.ok(quote)
  assert.ok(readAcceptanceQuote(JSON.stringify({ ...input, maxUsdNanos: 10_000_000_000 })))
  assert.equal(readAcceptanceQuote(JSON.stringify({ ...input, maxUsdNanos: 10_000_000_001 })), null)
  assert.equal(readAcceptanceQuote(JSON.stringify({ ...input, maxUsdNanos: 300_000_000 })), null)
  const audit = [
    { step: 'copy', usdNanos: 500_000 }, { step: 'image', usdNanos: 15_000_000 },
    { step: 'voice0', usdNanos: 1_000_000 },
  ]
  assert.equal(verifyNextStage(quote, audit, 'video', 200), 'acceptance_cost_unconfirmed')
  assert.equal(verifyNextStage(quote, [...audit, { step: 'voice1', usdNanos: 20_000_001 }], 'video', 200), 'acceptance_stage_exceeded')
  assert.equal(verifyNextStage(quote, [...audit, { step: 'voice1', usdNanos: 2_000_000 }], 'video', 200), null)
  assert.equal(verifyNextStage(quote, [...audit, { step: 'voice1', usdNanos: 2_000_000 }], 'video', 1100), 'acceptance_window_closed')
  const seed = readAcceptanceQuote(JSON.stringify({ ...input, voiceModel: 'doubao-seed-audio-1-0',
    ceilings: { ...input.ceilings, voice0: 360_000_000, voice1: 360_000_000 } }))
  assert.ok(seed)
  assert.equal(verifyNextStage(seed, [...audit.slice(0, 2), { step: 'voice0', usdNanos: 180_000_000 }],
    'voice1', 200), 'acceptance_budget_exceeded')

})

test('live film completion emits the growth marker only once and never includes the task ID', async t => {
  const { reportCompletion } = await import('../../src/media/completion.ts')
  const { startAnalytics } = await import('../../src/analytics.ts')
  const storage = new Map()
  globalThis.window = { localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) } }
  globalThis.document = { querySelector: () => null, createElement: () => ({ dataset: {}, isConnected: true,
    addEventListener() {} }), head: { append() {} } }
  startAnalytics({ siteKey: 's_fixture', cookieless: true })
  const tracker = Reflect.get(globalThis.window, 'a7s')
  if (!tracker.q) tracker.q = []
  const signals = tracker.q
  t.after(() => { delete globalThis.window; delete globalThis.document })
  const before = { mode: 'live', status: 'processing', taskId: 'test-analytics-task', kind: 'launch-assistant' }
  const after = { ...before, status: 'succeeded', assets: [{ asset: 'film' }] }
  reportCompletion(undefined, after, 's_fixture')
  reportCompletion(before, { ...after, mode: 'demo' }, 's_fixture')
  reportCompletion(before, { ...after, assets: [] }, 's_fixture')
  reportCompletion(before, after, 's_different_site')
  assert.deepEqual(signals, [])
  reportCompletion(before, after, 's_fixture')
  reportCompletion(before, after, 's_fixture')
  assert.deepEqual(signals, [['studio_render_completed', { real_completion_v1: true }]])
})

test('self-hosted Seed Audio and default Qwen each use the pinned model and deliver authenticated MP3', async t => {
  for (const selected of [undefined, 'doubao-seed-audio-1-0']) {
    const model = selected ?? 'qwen-audio-3.1-tts-flash'
    const mp3 = Uint8Array.of(73, 68, 51, 4, 0, 0, 0, 0, 0, 0)
    let posts = 0
    const f = fixture(t, async (address, options) => {
      const url = new URL(address)
      if (options.method === 'POST') {
        posts++
        assert.equal(url.pathname, '/v1/audios/generations')
        const payload = JSON.parse(options.body)
        assert.equal(payload.model, model)
        assert.equal(payload.prompt, 'One brief line')
        assert.equal(selected ? payload.format : payload.response_format, 'mp3')
        return Response.json({ id: 'fixture-narration-job', status: 'pending' })
      }
      if (url.hostname === 'outputs.test') return new Response(mp3)
      assert.equal(url.pathname, '/v1/tasks/fixture-narration-job')
      return Response.json({ id: 'fixture-narration-job', model, status: 'completed', results: ['https://outputs.test/voice.mp3'] })
    }, undefined, { MEDIA_UNITS: '{"tts":2}', MEDIA_TTS_MODEL: selected })
    const job = await f.service.submit(me, { taskKey: 'fixture-voice-standard', kind: 'tts', intro: 'One brief line', confirmUnits: 2 })
    assert.equal(job.details.ttsModel, model)
    f.env.MEDIA_TTS_MODEL = selected ? undefined : 'doubao-seed-audio-1-0'
    await f.tick(job.taskId)
    assert.equal((await f.service.store.task(job.taskId)).status, 'processing')
    await f.tick(job.taskId, 20_000)
    await f.tick(job.taskId)
    assert.equal(posts, 1)
    assert.equal(f.ledger.get(job.taskId).charges, 1)
    const readback = await f.call('GET', '/api/v1/media/tasks/' + job.taskId + '/assets/voice')
    assert.equal(readback.headers.get('Content-Type'), 'audio/mpeg')
    assert.deepEqual(new Uint8Array(await readback.arrayBuffer()), mp3)
  }
})

test('NB1 real commerce ledger: lost DB ack after committing settling+files settles once for 10 credits with all 4 R2 deliverables readable', {
  skip: commerceFixtureSkip,
}, async t => {
  const { resolve } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const { adaptCommerce } = await import('../../src/media/commerce.ts')
  const { digest } = await import('../../src/media/contracts.ts')
  const root = commerceFixtureRoot
  const ledger = await import(pathToFileURL(resolve(root, 'src/commerce/tasks.ts')).href)
  const database = new DatabaseSync(':memory:')
  t.after(() => database.close())
  database.exec('PRAGMA foreign_keys = ON')
  database.exec(migrationSql(resolve(root, 'commerce/migrations')))
  database.exec(mediaSql)
  const credential = await digest('nb1-real-session-token')
  database.exec(`
    INSERT INTO starter_environment VALUES (1, '${origin}', 'test');
    INSERT INTO starter_users(id, login_hash, email_verified) VALUES ('nb1-user', 'nb1-hash', 1);
    INSERT INTO starter_accounts VALUES ('nb1-acc', 'personal', 'nb1-user');
    INSERT INTO starter_members VALUES ('nb1-acc', 'nb1-user', 'owner');
    INSERT INTO starter_sessions VALUES ('${credential}', 'nb1-user', 'nb1-acc', 0, unixepoch() + 3600);
    INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku, product_ref, kind, units, minor_amount, currency, status, created)
      VALUES ('nb1-ord', 'nb1-acc', 'nb1-user', 'nb1-rk', 'stripe', 'test', 'pack60', 'price_60', 'pack', 60, 600, 'USD', 'paid', unixepoch() - 60);
    INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
      VALUES ('nb1-chg', 'nb1-ord', 'stripe', 'test', 'nb1-pay', 'one', 600, 'USD', 60);
    INSERT INTO starter_credit_batches(id, account_id, units, starts)
      VALUES ('nb1-chg', 'nb1-acc', 60, unixepoch() - 60);
  `)

  const objects = new Map()
  const bucket = {
    async put(key, data) { objects.set(key, data) },
    async head(key) { return objects.has(key) ? { size: objects.get(key).length } : null },
    async get(key) {
      const val = objects.get(key)
      if (!val) return null
      const res = new Response(val)
      return { size: val.length, body: res.body, arrayBuffer: () => res.arrayBuffer() }
    },
    async delete(keys) { for (const k of Array.isArray(keys) ? keys : [keys]) objects.delete(k) },
  }
  const fakeRenderer = {
    getByName() {
      return {
        async fetch(url) {
          if (String(url).endsWith('/health')) return new Response(null, { status: 204 })
          const b64 = Buffer.from('real-commerce-nb1-bytes').toString('base64')
          return Response.json({ film: b64, voice: b64, captions: b64, bundle: b64 })
        },
      }
    },
  }

  let clock = 900_000
  const env = {
    DEMO_MODE: 'false',
    MEDIA_LIVE: 'true',
    COMMERCE_ORIGIN: origin,
    COMMERCE_DB: localD1(database),
    MEDIA_UNITS: '{"launch-assistant":10}',
    MEDIA_CALLBACK_ORIGIN: origin,
    BF16_API_KEY: 'fixture-bf16',
    EVOLINK_API_KEY: 'fixture-evo',
    MEDIA_QUEUE: { async send() {} },
    MEDIA_BUCKET: bucket,
    MEDIA_RENDERER: fakeRenderer,
  }
  const realCommerce = adaptCommerce(ledger)
  const service = new MediaService(env, realCommerce, () => true, fetch, () => clock)
  const ctx = { userId: 'nb1-user', accountId: 'nb1-acc', scopeVersion: 0, credential, source: 'session' }
  const job = await service.submit(ctx, {
    taskKey: 'nb1-real-commerce-001',
    kind: 'launch-assistant',
    intro: 'Focus timer',
    confirmUnits: 10,
  })
  const loaded = await service.store.task(job.taskId)
  await service.store.update(loaded, {
    status: 'processing',
    nextAt: clock,
    details: { ...loaded.details, step: loaded.details.total - 1, script: { copy: 'c', scene: 's', lines: ['a', 'b'] } },
  })

  const origUpdate = service.store.update.bind(service.store)
  let dropOnce = true
  service.store.update = async (current, patch) => {
    const committed = await origUpdate(current, patch)
    if (dropOnce && patch.status === 'settling' && patch.details?.files) {
      dropOnce = false
      throw new Error('SIMULATED_LOST_ACK')
    }
    return committed
  }

  clock += 5_000
  await service.process(job.taskId)
  clock += 5_000
  await service.process(job.taskId)

  const finished = await service.store.task(job.taskId)
  assert.equal(finished.status, 'succeeded')
  assert.equal(Object.keys(finished.details.files).length, 4)
  assert.equal(objects.size, 4)
  for (const key of Object.values(finished.details.files)) {
    const obj = await bucket.get(key)
    assert.ok(obj && obj.size > 0, `Deliverable ${key} must be readable`)
  }
  const balance = database.prepare('SELECT available, spent, held FROM starter_batch_balance WHERE id = ?').get('nb1-chg')
  assert.deepEqual({ available: balance.available, spent: balance.spent, held: balance.held }, { available: 50, spent: 10, held: 0 })
})

test('NB1 round-3 real commerce ledger: spent-ack-lost recovery succeeds after logout or session expiry, preserves 4 deliverables, rejects old session, and serves byte-exact 200 to new session', {
  skip: commerceFixtureSkip,
}, async t => {
  const { resolve } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const { adaptCommerce } = await import('../../src/media/commerce.ts')
  const { digest } = await import('../../src/media/contracts.ts')
  const root = commerceFixtureRoot
  const ledger = await import(pathToFileURL(resolve(root, 'src/commerce/tasks.ts')).href)

  for (const mode of ['logout', 'expired']) {
    const database = new DatabaseSync(':memory:')
    t.after(() => database.close())
    database.exec('PRAGMA foreign_keys = ON')
    database.exec(migrationSql(resolve(root, 'commerce/migrations')))
    database.exec(mediaSql)
    const rawOld = 'a'.repeat(64)
    const oldCred = await digest(rawOld)
    const rawNew = 'b'.repeat(64)
    const newCred = await digest(rawNew)
    database.exec(`
      INSERT INTO starter_environment VALUES (1, '${origin}', 'test');
      INSERT INTO starter_users(id, login_hash, email_verified) VALUES ('u-nb1', 'h-nb1', 1);
      INSERT INTO starter_accounts VALUES ('acc-nb1', 'personal', 'u-nb1');
      INSERT INTO starter_members VALUES ('acc-nb1', 'u-nb1', 'owner');
      INSERT INTO starter_sessions VALUES ('${oldCred}', 'u-nb1', 'acc-nb1', 0, unixepoch() + 3600);
      INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku, product_ref, kind, units, minor_amount, currency, status, created)
        VALUES ('ord-nb1', 'acc-nb1', 'u-nb1', 'rk-nb1', 'stripe', 'test', 'pack60', 'price_60', 'pack', 60, 600, 'USD', 'paid', unixepoch() - 60);
      INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
        VALUES ('chg-nb1', 'ord-nb1', 'stripe', 'test', 'pay-nb1', 'one', 600, 'USD', 60);
      INSERT INTO starter_credit_batches(id, account_id, units, starts)
        VALUES ('chg-nb1', 'acc-nb1', 60, unixepoch() - 60);
    `)

    const objects = new Map()
    const bucket = {
      async put(key, data) { objects.set(key, data) },
      async head(key) { return objects.has(key) ? { size: objects.get(key).length } : null },
      async get(key) {
        const val = objects.get(key)
        if (!val) return null
        const res = new Response(val)
        return { size: val.length, body: res.body, arrayBuffer: () => res.arrayBuffer() }
      },
      async delete(keys) { for (const k of Array.isArray(keys) ? keys : [keys]) objects.delete(k) },
    }
    const payloadBytes = {
      film: Buffer.from(`film-${mode}-bytes`),
      voice: Buffer.from(`voice-${mode}-bytes`),
      captions: Buffer.from(`captions-${mode}-bytes`),
      bundle: Buffer.from(`bundle-${mode}-bytes`),
    }
    const fakeRenderer = {
      getByName() {
        return {
          async fetch(url) {
            if (String(url).endsWith('/health')) return new Response(null, { status: 204 })
            return Response.json(Object.fromEntries(Object.entries(payloadBytes).map(([k, v]) => [k, v.toString('base64')])))
          },
        }
      },
    }

    let clock = 900_000
    const env = {
      DEMO_MODE: 'false',
      MEDIA_LIVE: 'true',
      COMMERCE_ORIGIN: origin,
      COMMERCE_DB: localD1(database),
      MEDIA_UNITS: '{"launch-assistant":10}',
      MEDIA_CALLBACK_ORIGIN: origin,
      BF16_API_KEY: 'fixture-bf16',
      EVOLINK_API_KEY: 'fixture-evo',
      MEDIA_QUEUE: { async send() {} },
      MEDIA_BUCKET: bucket,
      MEDIA_RENDERER: fakeRenderer,
    }
    const baseCommerce = adaptCommerce(ledger)
    let dropSettleAckOnce = true
    const wrappedCommerce = {
      ...baseCommerce,
      async settleTask(db, id) {
        const res = await baseCommerce.settleTask(db, id)
        if (dropSettleAckOnce && res === 'spent') {
          dropSettleAckOnce = false
          throw new Error('SIMULATED_SETTLE_ACK_LOST')
        }
        return res
      },
    }
    const service = new MediaService(env, wrappedCommerce, () => true, fetch, () => clock)
    const oldCtx = { userId: 'u-nb1', accountId: 'acc-nb1', scopeVersion: 0, credential: oldCred, source: 'session' }
    const job = await service.submit(oldCtx, {
      taskKey: `nb1-spent-${mode}-001`,
      kind: 'launch-assistant',
      intro: 'Focus timer',
      confirmUnits: 10,
    })
    const loaded = await service.store.task(job.taskId)
    await service.store.update(loaded, {
      status: 'processing',
      nextAt: clock,
      details: { ...loaded.details, step: loaded.details.total - 1, script: { copy: 'c', scene: 's', lines: ['a', 'b'] } },
    })

    // Step 1: render -> settling (4 files stored).
    clock += 1_000
    await service.process(job.taskId)
    // Step 2: settleTask commits 'spent' in DB then throws once (lost ack).
    clock += 1_000
    await assert.rejects(() => service.process(job.taskId), /SIMULATED_SETTLE_ACK_LOST/)
    assert.equal(objects.size, 4)

    // Step 3: user logs out OR original session expires before lease retry.
    if (mode === 'logout') {
      database.prepare('DELETE FROM starter_sessions WHERE token_hash = ?').run(oldCred)
    } else {
      database.prepare('UPDATE starter_sessions SET expires = unixepoch() - 10 WHERE token_hash = ?').run(oldCred)
    }

    // Step 4: advance 151s past lease and retry process -> MUST converge to succeeded & preserve all 4 files!
    clock += 151_000
    await service.process(job.taskId)

    const finished = await service.store.task(job.taskId)
    assert.equal(finished.status, 'succeeded', `${mode}: spent task must recover to succeeded`)
    assert.equal(Object.keys(finished.details.files).length, 4)
    assert.equal(objects.size, 4)
    const balance = database.prepare("SELECT available, spent, held FROM starter_batch_balance WHERE id = 'chg-nb1'").get()
    assert.deepEqual({ available: balance.available, spent: balance.spent, held: balance.held }, { available: 50, spent: 10, held: 0 })

    // Old session must be rejected on asset access; new session downloads all 4 assets HTTP 200 byte-for-byte.
    await assert.rejects(() => service.find(oldCtx, { taskId: job.taskId }), { code: 'not_found' })
    database.prepare("INSERT INTO starter_sessions VALUES (?, 'u-nb1', 'acc-nb1', 0, unixepoch() + 3600)").run(newCred)
    const newCtx = { userId: 'u-nb1', accountId: 'acc-nb1', scopeVersion: 0, credential: newCred, source: 'session' }
    const found = await service.find(newCtx, { taskId: job.taskId })
    for (const [asset, expected] of Object.entries(payloadBytes)) {
      const res = await service.asset(found, asset, new Request(`${origin}/api/media/tasks/${job.taskId}/assets/${asset}`), newCtx)
      assert.equal(res.status, 200)
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), expected)
    }
  }
})

test('I6 round-3 real commerce ledger: deleteSelfAccount racing inside first bucket.head prevents charge, leaves 0 personal objects, and keeps team objects intact', {
  skip: commerceFixtureSkip,
}, async t => {
  const { resolve } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const { adaptCommerce } = await import('../../src/media/commerce.ts')
  const { digest } = await import('../../src/media/contracts.ts')
  const root = commerceFixtureRoot
  const ledger = await import(pathToFileURL(resolve(root, 'src/commerce/tasks.ts')).href)
  const accountsMod = await import(pathToFileURL(resolve(root, 'src/commerce/accounts.ts')).href)

  const database = new DatabaseSync(':memory:')
  t.after(() => database.close())
  database.exec('PRAGMA foreign_keys = ON')
  database.exec(migrationSql(resolve(root, 'commerce/migrations')))
  database.exec(mediaSql)
  const rawToken = 'c'.repeat(64)
  const cred = await digest(rawToken)
  database.exec(`
    INSERT INTO starter_environment VALUES (1, '${origin}', 'test');
    INSERT INTO starter_users(id, login_hash, email_verified) VALUES ('u-i6', 'h-i6', 1), ('u-team-owner', 'h-to', 1);
    INSERT INTO starter_accounts VALUES ('acc-i6-personal', 'personal', 'u-i6'), ('acc-i6-team', 'team', NULL);
    INSERT INTO starter_members VALUES ('acc-i6-personal', 'u-i6', 'owner'), ('acc-i6-team', 'u-team-owner', 'owner');
    INSERT INTO starter_sessions VALUES ('${cred}', 'u-i6', 'acc-i6-personal', 0, unixepoch() + 3600);
    INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku, product_ref, kind, units, minor_amount, currency, status, created)
      VALUES ('ord-i6', 'acc-i6-personal', 'u-i6', 'rk-i6', 'stripe', 'test', 'pack60', 'price_60', 'pack', 60, 600, 'USD', 'paid', unixepoch() - 60);
    INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
      VALUES ('chg-i6', 'ord-i6', 'stripe', 'test', 'pay-i6', 'one', 600, 'USD', 60);
    INSERT INTO starter_credit_batches(id, account_id, units, starts)
      VALUES ('chg-i6', 'acc-i6-personal', 60, unixepoch() - 60);
  `)

  // Seed an independent team job + shared object that MUST stay untouched.
  const teamObjKey = 'media/team/shared-film.mp4'
  database.prepare(`INSERT INTO starter_media_jobs(id, task_id, account_id, task_key, input_hash, status, units, details, revision, next_at, created_at)
    VALUES ('job-team', 'task-team', 'acc-i6-team', 'team-key-001', 'h', 'succeeded', 10, ?, 1, 0, 100)`)
    .run(JSON.stringify({ input: { kind: 'image', intro: '', music: false }, step: 1, total: 1, source: {}, files: { film: teamObjKey } }))

  const d1 = localD1(database)
  // Full Database adapter with batch() for deleteSelfAccount
  const commerceDb = {
    prepare: q => d1.prepare(q),
    async batch(stmts) {
      database.exec('BEGIN')
      try {
        const res = []
        for (const s of stmts) res.push(await s.run())
        database.exec('COMMIT')
        return res
      } catch (e) {
        database.exec('ROLLBACK')
        throw e
      }
    },
  }

  const objects = new Map([[teamObjKey, Buffer.from('team-shared-bytes')]])
  const ctx = { userId: 'u-i6', accountId: 'acc-i6-personal', scopeVersion: 0, credential: cred, kind: 'personal', role: 'owner', source: 'session' }
  let deleteOnFirstHead = true
  const bucket = {
    async put(key, data) { objects.set(key, data) },
    async head(key) {
      const val = objects.get(key)
      if (deleteOnFirstHead) {
        deleteOnFirstHead = false
        // Race: deleteSelfAccount commits right inside the first bucket.head() call!
        await accountsMod.deleteSelfAccount(commerceDb, ctx, new URL(`${origin}/account`), 'DELETE', {
          async delete() { throw new Error('TRANSIENT_R2_DELETE_DURING_ACCOUNT_DELETE') },
        })
      }
      return val ? { size: val.length } : null
    },
    async get(key) {
      const val = objects.get(key)
      if (!val) return null
      const res = new Response(val)
      return { size: val.length, body: res.body, arrayBuffer: () => res.arrayBuffer() }
    },
    async delete(keys) { for (const k of Array.isArray(keys) ? keys : [keys]) objects.delete(k) },
  }
  const fakeRenderer = {
    getByName() {
      return {
        async fetch(url) {
          if (String(url).endsWith('/health')) return new Response(null, { status: 204 })
          const b64 = Buffer.from('i6-personal-bytes').toString('base64')
          return Response.json({ film: b64, voice: b64, captions: b64, bundle: b64 })
        },
      }
    },
  }

  let clock = 950_000
  const env = {
    DEMO_MODE: 'false',
    MEDIA_LIVE: 'true',
    COMMERCE_ORIGIN: origin,
    COMMERCE_DB: d1,
    MEDIA_UNITS: '{"launch-assistant":10}',
    MEDIA_CALLBACK_ORIGIN: origin,
    BF16_API_KEY: 'fixture-bf16',
    EVOLINK_API_KEY: 'fixture-evo',
    MEDIA_QUEUE: { async send() {} },
    MEDIA_BUCKET: bucket,
    MEDIA_RENDERER: fakeRenderer,
  }
  const service = new MediaService(env, adaptCommerce(ledger), () => true, fetch, () => clock)
  const job = await service.submit(ctx, {
    taskKey: 'i6-settle-delete-race-001',
    kind: 'launch-assistant',
    intro: 'Focus timer',
    confirmUnits: 10,
  })
  const loaded = await service.store.task(job.taskId)
  await service.store.update(loaded, {
    status: 'processing',
    nextAt: clock,
    details: { ...loaded.details, step: loaded.details.total - 1, script: { copy: 'c', scene: 's', lines: ['a', 'b'] } },
  })

  // Render -> settling (4 personal objects + 1 team object = 5).
  clock += 1_000
  await service.process(job.taskId)
  assert.equal(objects.size, 5)

  // Settle: deleteSelfAccount fires inside first bucket.head -> DB trigger blocks credit charge (0 spent!).
  clock += 1_000
  await service.process(job.taskId)
  await service.sweep()

  const balance = database.prepare("SELECT available, spent, held FROM starter_batch_balance WHERE id = 'chg-i6'").get()
  assert.deepEqual({ available: balance.available, spent: balance.spent, held: balance.held }, { available: 60, spent: 0, held: 0 })
  assert.equal((database.prepare('SELECT deleted_at FROM starter_user_status WHERE user_id = ?').get('u-i6')).deleted_at !== null, true)
  // Personal objects must be strictly 0; team object must remain 100% intact.
  assert.deepEqual([...objects.keys()], [teamObjKey])
  assert.equal((database.prepare('SELECT count(*) AS n FROM starter_file_purges').get()).n, 0)
  const teamJob = JSON.parse((database.prepare("SELECT details FROM starter_media_jobs WHERE id = 'job-team'").get()).details)
  assert.equal(teamJob.files.film, teamObjKey)
})

test('NB1 round-4 hardening: needs_review stays stable across 301s+, service.usage matches spent ledger, and truncated manifests fail/review instead of succeeding with 3 assets', {
  skip: commerceFixtureSkip,
}, async t => {
  const { resolve } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const { adaptCommerce } = await import('../../src/media/commerce.ts')
  const { digest } = await import('../../src/media/contracts.ts')
  const root = commerceFixtureRoot
  const ledger = await import(pathToFileURL(resolve(root, 'src/commerce/tasks.ts')).href)

  const setupRealLedger = async (dropSettleAck, upstream = fetch, settings = {}) => {
    const database = new DatabaseSync(':memory:')
    t.after(() => database.close())
    database.exec('PRAGMA foreign_keys = ON')
    database.exec(migrationSql(resolve(root, 'commerce/migrations')))
    database.exec(mediaSql)
    const cred = await digest('c'.repeat(64))
    database.exec(`
      INSERT INTO starter_environment VALUES (1, '${origin}', 'test');
      INSERT INTO starter_users(id, login_hash, email_verified) VALUES ('u-r4', 'h-r4', 1);
      INSERT INTO starter_accounts VALUES ('acc-r4', 'personal', 'u-r4');
      INSERT INTO starter_members VALUES ('acc-r4', 'u-r4', 'owner');
      INSERT INTO starter_sessions VALUES ('${cred}', 'u-r4', 'acc-r4', 0, unixepoch() + 3600);
      INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku, product_ref, kind, units, minor_amount, currency, status, created)
        VALUES ('ord-r4', 'acc-r4', 'u-r4', 'rk-r4', 'stripe', 'test', 'pack60', 'price_60', 'pack', 60, 600, 'USD', 'paid', unixepoch() - 60);
      INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
        VALUES ('chg-r4', 'ord-r4', 'stripe', 'test', 'pay-r4', 'one', 600, 'USD', 60);
      INSERT INTO starter_credit_batches(id, account_id, units, starts)
        VALUES ('chg-r4', 'acc-r4', 60, unixepoch() - 60);
    `)
    const objects = new Map()
    const bucket = {
      async put(key, data) { objects.set(key, data) },
      async head(key) { return objects.has(key) ? { size: objects.get(key).length } : null },
      async get(key) {
        const val = objects.get(key)
        if (!val) return null
        const res = new Response(val)
        return { size: val.length, body: res.body, arrayBuffer: () => res.arrayBuffer() }
      },
      async delete(keys) { for (const k of Array.isArray(keys) ? keys : [keys]) objects.delete(k) },
    }
    const fakeRenderer = {
      getByName() {
        return {
          async fetch(url) {
            if (String(url).endsWith('/health')) return new Response(null, { status: 204 })
            const b64 = Buffer.from('r4-nb1-bytes').toString('base64')
            return Response.json({ film: b64, voice: b64, captions: b64, bundle: b64 })
          },
        }
      },
    }
    let clock = 1_000_000
    const baseCommerce = adaptCommerce(ledger)
    let dropOnce = dropSettleAck
    const wrappedCommerce = {
      ...baseCommerce,
      async settleTask(db, id) {
        const res = await baseCommerce.settleTask(db, id)
        if (dropOnce && res === 'spent') {
          dropOnce = false
          throw new Error('SIMULATED_SETTLE_ACK_LOST')
        }
        return res
      },
    }
    const env = {
      DEMO_MODE: 'false',
      MEDIA_LIVE: 'true',
      COMMERCE_ORIGIN: origin,
      COMMERCE_DB: localD1(database),
      MEDIA_UNITS: '{"launch-assistant":10,"image":3}',
      MEDIA_OUTPUT_HOSTS: 'outputs.test',
      MEDIA_CALLBACK_ORIGIN: origin,
      BF16_API_KEY: 'fixture-bf16',
      EVOLINK_API_KEY: 'fixture-evo',
      MEDIA_QUEUE: { async send() {} },
      MEDIA_BUCKET: bucket,
      MEDIA_RENDERER: fakeRenderer,
      ...settings,
    }
    const service = new MediaService(env, wrappedCommerce, () => true, upstream, () => clock)
    const ctx = { userId: 'u-r4', accountId: 'acc-r4', scopeVersion: 0, credential: cred, source: 'session' }
    const prepareSettling = async (taskKey) => {
      const job = await service.submit(ctx, { taskKey, kind: 'launch-assistant', intro: 'Focus timer', confirmUnits: 10 })
      const loaded = await service.store.task(job.taskId)
      await service.store.update(loaded, {
        status: 'processing',
        nextAt: clock,
        details: { ...loaded.details, step: loaded.details.total - 1, script: { copy: 'c', scene: 's', lines: ['a', 'b'] } },
      })
      clock += 1_000
      await service.process(job.taskId)
      return service.store.task(job.taskId)
    }
    return {
      database, objects, service, ctx, prepareSettling,
      advanceClock: ms => { clock += ms },
    }
  }

  await t.test('review cancellation updates actual balances and the admin count before the queue runs', async () => {
    const { listAdminMediaJobs } = await import('../../src/media/admin-jobs.ts')
    const notices = []
    const requests = []
    const s = await setupRealLedger(false, async (url, init) => {
      if (url === 'https://notify.test/review') {
        notices.push(JSON.parse(init.body))
        return new Response(null, { status: 204 })
      }
      requests.push(url)
      throw new Error('upstream timeout')
    }, { OPS_NOTIFY_ENABLED: 'true', OPS_NOTIFY_WEBHOOK_URL: 'https://notify.test/review' })
    const { service, ctx, database } = s
    const admin = () => listAdminMediaJobs(localD1(database), { status: 'needs_review' })
    const { taskId } = await service.submit(ctx, form)
    await Promise.all([service.process(taskId), service.process(taskId)])
    const review = await service.store.task(taskId)
    const active = await admin()
    assert.equal(active.total, 1)
    assert.equal(active.statusCounts.needs_review, 1)
    assert.equal(active.items[0].taskId, taskId)
    assert.equal(notices.length, 1)
    assert.equal(notices[0].event, 'media.review')
    assert.deepEqual(notices[0].data, { taskId, reason: 'submission_unconfirmed' })
    assert.deepEqual(await service.usage(ctx), { availableUnits: 57, reservedUnits: 3, settledUnits: 0 })
    const headers = { Origin: origin, Cookie: 'starter_account=' + 'c'.repeat(64), 'X-Media-Scope': await scopeTag(ctx) }
    const cancel = () => mediaHttp(new Request(origin + '/api/media/tasks/' + taskId + '/cancel',
      { method: 'POST', headers }), service, json)
    const results = await Promise.all([cancel(), cancel(), cancel()])
    for (const result of results) {
      assert.equal(result.status, 202)
      assert.equal(result.headers.get('Cache-Control'), 'private, no-store')
    }
    assert.deepEqual(await service.usage(ctx), { availableUnits: 60, reservedUnits: 0, settledUnits: 0 })
    const final = await (await cancel()).json()
    assert.equal(final.status, 'canceled')
    assert.equal(final.creditState, 'released')
    const cleared = await admin()
    assert.equal(cleared.total, 0)
    assert.equal(cleared.statusCounts.needs_review, 0)
    s.advanceClock(25 * 3600_000)
    for (let n = 0; n < 10; n++) assert.equal((await sendHint(s, review)).status, 404)
    await service.sweep()
    await service.process(taskId)
    assert.equal((await service.submit(ctx, form)).status, 'canceled')
    assert.equal(requests.length, 1)
    assert.equal(notices.length, 1)
    assert.equal(s.objects.size, 0)
    const rows = database.prepare('SELECT action FROM starter_credit_ledger WHERE task_id = ? ORDER BY action').all(taskId)
    assert.deepEqual(rows.map(row => row.action), ['hold', 'release'])
  })

  for (const recover of [true, false]) {
    await t.test('real credit ledger after throttling and ' + (recover ? 'ten callbacks' : 'expiry'), async () => {
      let posts = 0
      const s = await setupRealLedger(false, async (url, options) => {
        if (options.method === 'POST') {
          posts++
          return !recover || posts < 3 ? limited() : Response.json({ id: 'provider-image-test' })
        }
        return url.includes('/tasks/') ? imageResult() : new Response(png)
      })
      const { taskId } = await s.service.submit(s.ctx, form)
      const run = () => s.service.process(taskId)
      for (const delay of [0, 20, 40]) {
        s.advanceClock(delay * 1000)
        await Promise.all([run(), run()])
      }
      assert.equal(posts, 3)
      if (recover) {
        const job = await s.service.store.task(taskId)
        await Promise.all(Array.from({ length: 10 }, () => sendHint(s, job)))
      } else s.advanceClock(34 * 60_000)
      await run()
      await Promise.all([run(), run()])
      const final = await s.service.store.task(taskId)
      assert.equal(final.status, recover ? 'succeeded' : 'failed')
      assert.equal(final.details.input.intro, '')
      assert.equal(s.objects.size, recover ? 1 : 0)
      assert.deepEqual(await s.service.usage(s.ctx), {
        settledUnits: recover ? 3 : 0, reservedUnits: 0, availableUnits: recover ? 57 : 60,
      })
      const rows = s.database.prepare('SELECT action FROM starter_credit_ledger WHERE task_id = ? ORDER BY action').all(taskId)
      assert.deepEqual(rows.map(row => row.action), ['hold', recover ? 'spend' : 'release'])
    })
  }

  // Case 1: Spent + missing R2 film -> 151s -> needs_review, usage matches ledger 50/10/0, advancing 301s+ NEVER jumps to releasing/authorization_revoked.
  {
    const s = await setupRealLedger(true)
    const settling = await s.prepareSettling('nb1-r4-stable-001')
    s.advanceClock(1_000)
    await assert.rejects(() => s.service.process(settling.taskId), /SIMULATED_SETTLE_ACK_LOST/)
    // Remove film object from R2.
    s.objects.delete(settling.details.files.film)

    s.advanceClock(151_000)
    await s.service.process(settling.taskId)
    const afterFirst = await s.service.store.task(settling.taskId)
    assert.equal(afterFirst.status, 'needs_review')
    assert.equal(afterFirst.details.issue, 'spent_deliverable_missing')
    assert.deepEqual(await s.service.usage(s.ctx), { settledUnits: 10, reservedUnits: 0, availableUnits: 50 })

    // Advance 301s and run both sweep() and process(): MUST stay strictly in needs_review!
    s.advanceClock(301_000)
    await s.service.sweep()
    await s.service.process(settling.taskId)
    const afterLater = await s.service.store.task(settling.taskId)
    assert.equal(afterLater.status, 'needs_review')
    assert.equal(afterLater.details.issue, 'spent_deliverable_missing')
    assert.equal(s.objects.size, 3)
    assert.deepEqual(await s.service.usage(s.ctx), { settledUnits: 10, reservedUnits: 0, availableUnits: 50 })
    // Fallback store.usage() without commerce summary must ALSO count spent needs_review as settled, not reserved.
    assert.deepEqual(await s.service.store.usage('acc-r4'), { settledUnits: 10, reservedUnits: 0 })
  }

  // Case 2a: Removing BOTH R2 film object AND details.files.film before first settle -> failed / deliverable_missing, 0 spent (60/0/0).
  {
    const s = await setupRealLedger(false)
    const settling = await s.prepareSettling('nb1-r4-trunc-held-001')
    s.objects.delete(settling.details.files.film)
    const truncatedFiles = { ...settling.details.files }
    delete truncatedFiles.film
    await s.service.store.update(settling, { details: { ...settling.details, files: truncatedFiles } })

    s.advanceClock(1_000)
    await s.service.process(settling.taskId)
    const finalJob = await s.service.store.task(settling.taskId)
    assert.equal(finalJob.status, 'failed')
    assert.equal(finalJob.details.issue, 'deliverable_missing')
    const balance = s.database.prepare("SELECT available, spent, held FROM starter_batch_balance WHERE id = 'chg-r4'").get()
    assert.deepEqual({ available: balance.available, spent: balance.spent, held: balance.held }, { available: 60, spent: 0, held: 0 })
  }

  // Case 2b: Removing BOTH R2 film object AND details.files.film after spent ack loss -> needs_review / spent_deliverable_missing (NEVER succeeded with 3 files!).
  {
    const s = await setupRealLedger(true)
    const settling = await s.prepareSettling('nb1-r4-trunc-spent-001')
    s.advanceClock(1_000)
    await assert.rejects(() => s.service.process(settling.taskId), /SIMULATED_SETTLE_ACK_LOST/)
    const current = await s.service.store.task(settling.taskId)
    s.objects.delete(current.details.files.film)
    const truncatedFiles = { ...current.details.files }
    delete truncatedFiles.film
    await s.service.store.update(current, { details: { ...current.details, files: truncatedFiles } })

    s.advanceClock(151_000)
    await s.service.process(settling.taskId)
    const recovered = await s.service.store.task(settling.taskId)
    assert.equal(recovered.status, 'needs_review')
    assert.equal(recovered.details.issue, 'spent_deliverable_missing')
    assert.deepEqual(recovered.details.compensation.missingAssets, ['film'])
    assert.deepEqual(await s.service.usage(s.ctx), { settledUnits: 10, reservedUnits: 0, availableUnits: 50 })
  }
})

const limited = (retryAfter, extra = {}) => Response.json({
  error: { code: 'rate_limit_exceeded', type: 'rate_limit_error' }, ...extra,
}, { status: 429, headers: retryAfter ? { 'Retry-After': retryAfter } : {} })
const imageResult = (status = 'completed') => Response.json({
  id: 'provider-image-test', model: 'doubao-seedream-5.0-flash', status, results: ['https://outputs.test/image.png'],
})

test('throttling retries only rejected submissions with one reservation and the original idempotency key', async t => {
  const keys = []
  let polls = 0
  const f = fixture(t, async (url, options) => {
    if (options.method === 'POST') {
      keys.push(options.headers['Idempotency-Key'])
      return keys.length <= 2 ? limited() : Response.json({ id: 'provider-image-test' })
    }
    if (url.includes('/tasks/')) return ++polls === 1 ? limited('70') : imageResult()
    return new Response(png)
  })
  const { taskId } = await f.service.submit(me, form)
  const read = () => f.service.store.task(taskId)
  await f.tick(taskId)
  assert.equal((await read()).details.issue, 'upstream_busy')
  await f.tick(taskId, 19_999)
  assert.equal(keys.length, 1)
  await Promise.all([f.tick(taskId, 1), f.tick(taskId)])
  await f.tick(taskId, 40_000)
  assert.equal((await read()).details.issue, undefined)
  assert.equal(keys.length, 3)
  assert.ok(keys[0] && new Set(keys).size === 1)
  await f.tick(taskId, 20_000)
  assert.equal((await read()).details.stage.providerId, 'provider-image-test')
  await f.tick(taskId, 69_999)
  assert.equal(polls, 1)
  await f.tick(taskId, 1)
  await Promise.all([f.tick(taskId), f.tick(taskId)])
  assert.equal(keys.length, 3)
  assert.equal(f.ledger.size, 1)
  assert.equal(f.ledger.get(taskId).charges, 1)
  assert.equal((await read()).status, 'succeeded')
})

test('throttling backs off to 300 seconds and releases once at 35 minutes from creation', async t => {
  let posts = 0
  const f = fixture(t, async () => { posts++; return limited() })
  const release = t.mock.method(f.commerce, 'releaseTask')
  const { taskId, createdAt } = await f.service.submit(me, form)
  const read = () => f.service.store.task(taskId)
  let elapsed = 0
  await f.tick(taskId)
  for (const delay of [20, 40, 80, 160, 300, 300, 300, 300, 300, 300]) {
    const job = await read()
    assert.equal(job.nextAt - createdAt - elapsed, delay * 1000)
    assert.equal(job.status, 'processing')
    assert.equal(job.details.stage, undefined)
    assert.equal((await f.service.usage(me)).reservedUnits, 3)
    elapsed += delay * 1000
    await f.tick(taskId, delay * 1000)
  }
  assert.equal(elapsed, 35 * 60_000)
  assert.equal(posts, 10)
  assert.equal((await read()).status, 'releasing')
  await Promise.all([f.tick(taskId), f.tick(taskId)])
  await f.tick(taskId, 60_000)
  assert.equal(release.mock.callCount(), 1)
  assert.equal((await read()).status, 'failed')
  assert.equal((await read()).details.input.intro, '')
  assert.equal((await f.service.usage(me)).reservedUnits, 0)
  assert.equal(f.ledger.get(taskId).charges, 0)
})

test('throttling respects Retry-After, never resubmits an accepted job or releases an unknown result', async t => {
  for (const [hint, delay] of [['65', 65], ['720', 300], ['invalid', 20], [new Date(1_851_000).toUTCString(), 51]]) {
    const f = fixture(t, async () => limited(hint))
    const job = await f.service.submit(me, form)
    await f.tick(job.taskId)
    assert.equal((await f.service.store.task(job.taskId)).nextAt - job.createdAt, delay * 1000)
  }
  let posts = 0
  const f = fixture(t, async (_, options) => {
    if (options.method !== 'POST') return limited()
    posts++
    return Response.json({ id: 'provider-image-test' })
  })
  const { taskId } = await f.service.submit(me, form)
  await f.tick(taskId)
  await f.tick(taskId, 20_000)
  await f.tick(taskId, 35 * 60_000)
  assert.equal((await f.service.store.task(taskId)).status, 'needs_review')
  assert.equal(f.ledger.get(taskId).state, 'held')
  assert.equal(posts, 1)
})

test('throttling never treats conflicting or ambiguous results as rejection and alerts operations once', async t => {
  for (const result of [() => limited(undefined, { id: 'provider-image-test' }),
    () => limited(undefined, { status: 'processing' }), () => new Response(null, { status: 429 }),
    () => Response.json({}, { status: 503 }), () => { throw new Error('timeout') }]) {
    const notices = []
    let posts = 0
    const f = fixture(t, async (url, options) => {
      if (url === 'https://notify.test/review') {
        notices.push(JSON.parse(options.body))
        throw new Error('offline')
      }
      posts++
      return result()
    }, undefined, { OPS_NOTIFY_ENABLED: 'true', OPS_NOTIFY_WEBHOOK_URL: 'https://notify.test/review' })
    const { taskId } = await f.service.submit(me, form)
    await Promise.all([f.tick(taskId), f.tick(taskId)])
    await f.tick(taskId, 25 * 3600_000)
    await f.service.sweep()
    assert.equal(posts, 1)
    assert.equal((await f.service.store.task(taskId)).status, 'needs_review')
    assert.equal(f.ledger.get(taskId).state, 'held')
    assert.equal(notices.length, 1)
    assert.equal(notices[0].event, 'media.review')
    assert.deepEqual(notices[0].data, { taskId, reason: 'submission_unconfirmed' })
  }
})

test('throttling on text retries explicit BF16 concurrency rejection only', async t => {
  const f = fixture(t, async () => Response.json({ error: { code: 'concurrency_limit_exceeded' } }, { status: 429 }),
    undefined, { MEDIA_UNITS: '{"agent-api":3}' })
  const job = await f.service.submit(me, { ...form, kind: 'agent-api' })
  await f.tick(job.taskId)
  assert.equal((await f.service.store.task(job.taskId)).details.issue, 'upstream_busy')
})

test('throttling cannot release spent credits or another account reservation', async t => {
  for (const foreign of [true, false]) {
    const f = fixture(t, async () => limited())
    const release = t.mock.method(f.commerce, 'releaseTask')
    const { taskId } = await f.service.submit(me, form)
    await f.tick(taskId)
    await f.tick(taskId, 35 * 60_000)
    assert.equal((await f.service.store.task(taskId)).status, 'releasing')
    if (foreign) f.ledger.get(taskId).accountId = team.accountId
    else f.ledger.get(taskId).state = 'spent'
    if (foreign) await assert.rejects(f.tick(taskId), /reservation_unavailable/)
    else await f.tick(taskId)
    assert.equal(release.mock.callCount(), 0)
  }
})

test('retry drafts are bounded, pruned by task and scope, and tolerate unavailable storage', async t => {
  const { rememberDraft, currentDrafts, clearDrafts } = await import('../../src/media/retry-drafts.ts')
  const storage = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key),
  } })
  const draft = { intro: 'Private draft', kind: 'image', music: false }
  for (let n = 0; n < 35; n++) rememberDraft('primary', 'task-' + n, draft)
  assert.equal(currentDrafts('primary', []).length, 30)
  const tasks = ['succeeded', 'canceled', 'failed'].map((status, i) => ({ taskKey: 'task-' + (i + 5), kind: 'image', status }))
  assert.equal(currentDrafts('primary', tasks).length, 28)
  assert.deepEqual(currentDrafts('team', tasks), [])
  assert.equal(storage.size, 0)
  if (hasFile('src/commerce/account-events.ts')) {
    const { announceChange, onOtherTabChange } = await import('../../src/commerce/account-events.ts')
    const channel = globalThis.BroadcastChannel
    const priorWindow = globalThis.window
    try {
      globalThis.window = new EventTarget()
      globalThis.BroadcastChannel = undefined
      const stop = onOtherTabChange(() => {})
      rememberDraft('primary', 'task-90', draft)
      window.dispatchEvent(Object.assign(new Event('storage'), { key: 'starter:account-changed' }))
      stop()
      assert.equal(storage.size, 0)
      rememberDraft('primary', 'task-91', draft)
      announceChange()
      assert.equal(storage.size, 0)
    } finally {
      globalThis.BroadcastChannel = channel
      if (priorWindow === undefined) delete globalThis.window
      else globalThis.window = priorWindow
    }
  }
  rememberDraft('primary', 'task-100', draft)
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 24 * 3600_000)
  assert.deepEqual(currentDrafts('primary', []), [])
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw new Error('blocked') } })
  rememberDraft('primary', 'task-100', draft)
  assert.deepEqual(currentDrafts('primary', []), [])
  clearDrafts()
})

const sendHint = (f, job, id = 'provider-image-test', token = job.details.stage.callback) =>
  mediaHook(new Request(origin + '/api/media-hooks/' + job.id + '/' + token, {
    method: 'POST', body: JSON.stringify({ id, status: 'completed', cost: 0, results: ['https://untrusted.test/file'] }),
  }), f.service, json)

test('completion hints wake a known job once, verify upstream, and never interrupt the upload lease', async t => {
  const requests = []
  const poll = Promise.withResolvers()
  const started = Promise.withResolvers()
  const f = fixture(t, async (url, options) => {
    requests.push(url)
    if (options.method === 'POST') return Response.json({ id: 'provider-image-test' })
    if (url.includes('/tasks/')) {
      started.resolve()
      return poll.promise
    }
    return new Response(png)
  })
  const put = t.mock.method(f.env.MEDIA_BUCKET, 'put')
  const settle = t.mock.method(f.commerce, 'settleTask')
  const { taskId, createdAt } = await f.service.submit(me, form)
  await f.tick(taskId)
  const job = await f.service.store.task(taskId)
  f.queue.length = 0
  assert.equal((await sendHint(f, job, 'another-image')).status, 404)
  assert.equal((await sendHint(f, job, undefined, crypto.randomUUID())).status, 404)
  assert.equal(f.queue.length, 0)
  const responses = await Promise.all(Array.from({ length: 10 }, () => sendHint(f, job)))
  assert.equal(f.queue.length, 1)
  assert.ok(responses.every(response => response.status === 204))
  assert.equal((await f.service.store.task(taskId)).nextAt, createdAt)
  const processing = f.tick(taskId)
  await started.promise
  await f.tick(taskId, 135_000)
  await sendHint(f, job)
  assert.equal((await f.service.store.task(taskId)).nextAt, createdAt + 150_000)
  poll.resolve(imageResult())
  await processing
  await Promise.all([f.tick(taskId), f.tick(taskId)])
  assert.equal((await sendHint(f, job)).status, 404)
  assert.deepEqual(requests.map(url => new URL(url).pathname), ['/v1/images/generations', '/v1/tasks/provider-image-test', '/image.png'])
  assert.equal(put.mock.callCount(), 1)
  assert.equal(settle.mock.callCount(), 1)
  assert.equal(f.ledger.get(taskId).charges, 1)
})

test('completion hints keep progressive polling without callbacks and wake delayed results', async t => {
  let ready = false
  const f = fixture(t, async (url, options) => {
    if (options.method === 'POST') return Response.json({ id: 'provider-image-test' })
    if (url.includes('/tasks/')) return imageResult(ready ? 'completed' : 'processing')
    return new Response(png)
  })
  const { taskId, createdAt } = await f.service.submit(me, form)
  let now = createdAt
  await f.tick(taskId)
  for (const seconds of [3, 5, 8, 12, 20, 20]) {
    const job = await f.service.store.task(taskId)
    assert.equal(job.nextAt - now, seconds * 1000)
    now = job.nextAt
    await f.tick(taskId, seconds * 1000)
  }
  await f.tick(taskId, 1000)
  ready = true
  await sendHint(f, await f.service.store.task(taskId))
  await f.tick(taskId)
  await f.tick(taskId)
  assert.equal((await f.service.store.task(taskId)).status, 'succeeded')
})

test('completion hints cannot bypass query throttling, claim success or revive cancellation', async t => {
  let polls = 0
  const f = fixture(t, async (_, options) => {
    if (options.method === 'POST') return Response.json({ id: 'provider-image-test' })
    return ++polls === 1 ? limited() : imageResult('processing')
  })
  const { taskId } = await f.service.submit(me, form)
  await f.tick(taskId)
  const job = await f.service.store.task(taskId)
  await sendHint(f, job)
  await f.tick(taskId)
  assert.equal(polls, 1)
  await sendHint(f, job)
  await f.tick(taskId, 19_999)
  assert.equal(polls, 1)
  await f.tick(taskId, 1)
  assert.equal(polls, 2)
  assert.equal(f.files.size, 0)
  await f.service.cancel(await f.service.store.task(taskId), me)
  assert.equal((await sendHint(f, job)).status, 404)
  await f.tick(taskId)
  assert.equal((await f.service.store.task(taskId)).status, 'canceled')
  assert.equal(f.ledger.get(taskId).state, 'released')
  assert.equal(f.ledger.get(taskId).charges, 0)
})

test('completion hints arriving before the submit response cannot replace a different accepted id', async t => {
  const pending = Promise.withResolvers()
  const started = Promise.withResolvers()
  const f = fixture(t, async (_, options) => {
    if (options.method === 'POST') {
      started.resolve()
      return pending.promise
    }
    return imageResult()
  })
  const { taskId } = await f.service.submit(me, form)
  const sending = f.tick(taskId)
  await started.promise
  const job = await f.service.store.task(taskId)
  await sendHint(f, job, 'different-provider-id')
  await f.tick(taskId)
  assert.equal(f.files.size, 0)
  pending.resolve(Response.json({ id: 'provider-image-test' }))
  await sending
  assert.equal((await f.service.store.task(taskId)).details.stage.providerId, 'provider-image-test')
  assert.equal((await sendHint(f, job, 'different-provider-id')).status, 404)
})

const openRouter = {
  MEDIA_TEXT_PROVIDER: 'openrouter', OPENROUTER_MODEL: 'openai/example', OPENROUTER_API_KEY: 'fixture',
  MEDIA_UNITS: '{"agent-api":3}',
}
const openRouterLimit = { code: 429, message: 'Rate limit exceeded', metadata: { error_type: 'rate_limit_exceeded' } }

for (const [provider, url, error, settings] of [
  ['EvoLink', 'https://api.evolink.ai/v1/images/generations',
    '{"error": {"code": "rate_limit_exceeded", "message": "Too many requests, please try again later", "type": "rate_limit_error"}}', {}],
  ['BF16', 'https://api.bf16.ai/v1/chat/completions',
    '{"error":{"code":"concurrency_limit_exceeded","message":"Too many concurrent requests"}}', { MEDIA_UNITS: '{"agent-api":3}' }],
  ['OpenRouter', 'https://openrouter.ai/api/v1/chat/completions', JSON.stringify({ error: openRouterLimit }), openRouter],
  ['OpenRouter without metadata', 'https://openrouter.ai/api/v1/chat/completions',
    '{"error":{"code":429,"message":"Rate limit exceeded"}}', openRouter],
]) {
  test('provider rate limits recover through the actual ' + provider + ' adapter', async t => {
    const submissions = []
    const f = fixture(t, async (address, options) => {
      if (options.method === 'POST') {
        submissions.push(address)
        if (submissions.length <= 2) return new Response(error, {
          status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '23' },
        })
        return provider === 'EvoLink' ? Response.json({ id: 'provider-image-test' })
          : Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'Tidal calendar' } }] })
      }
      return address.includes('/tasks/') ? imageResult() : new Response(png)
    }, undefined, settings)
    const { taskId, createdAt } = await f.service.submit(me, { ...form, kind: provider === 'EvoLink' ? 'image' : 'agent-api' })
    await f.tick(taskId)
    for (const [due, wait] of [[23, 23], [63, 40]]) {
      const job = await f.service.store.task(taskId)
      assert.equal(job.status, 'processing')
      assert.equal(job.details.issue, 'upstream_busy')
      assert.equal(job.nextAt, createdAt + due * 1000)
      await f.tick(taskId, wait * 1000)
    }
    await f.tick(taskId, 3000)
    await f.tick(taskId)
    assert.deepEqual(submissions, [url, url, url])
    assert.equal(f.ledger.get(taskId).charges, 1)
    assert.equal((await f.service.store.task(taskId)).status, 'succeeded')
  })
}

test('provider rate limits never resubmit ambiguous OpenRouter responses or publish partial output', async t => {
  for (const [label, response] of [
    ['no body', new Response(null, { status: 429 })],
    ['conflicting code', Response.json({ error: { code: 503, message: 'unknown' } }, { status: 429 })],
    ['generation id', Response.json({ error: openRouterLimit, id: 'gen-123' }, { status: 429 })],
    ['generation header', Response.json({ error: openRouterLimit }, { status: 429, headers: { 'X-Generation-Id': 'gen-123' } })],
    ['conflicting metadata', Response.json({ error: { ...openRouterLimit, metadata: { error_type: 'server' } } }, { status: 429 })],
    ['nested task', Response.json({ error: { ...openRouterLimit, metadata: { task_id: 'gen-123' } } }, { status: 429 })],
    ['output', Response.json({ error: openRouterLimit, choices: [{ message: { content: 'partial' } }] }, { status: 429 })],
    ['body error', Response.json({ error: openRouterLimit })],
    ['partial output', Response.json({ choices: [{ error: openRouterLimit, message: { content: 'partial' } }] })],
    ['incomplete', Response.json({ choices: [{ finish_reason: 'error', message: { content: 'partial' } }] })],
    ['SSE error', new Response('data: {"error":{"code":429}}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })],
  ]) {
    let posts = 0
    const f = fixture(t, async () => { posts++; return response }, undefined, openRouter)
    const { taskId } = await f.service.submit(me, { ...form, kind: 'agent-api' })
    await f.tick(taskId)
    await f.tick(taskId, 36 * 60_000)
    assert.equal((await f.service.store.task(taskId)).status, 'needs_review', label)
    assert.equal(posts, 1, label)
    assert.equal(f.files.size, 0, label)
    assert.equal(f.ledger.get(taskId).state, 'held', label)
  }
})

test('review cancellation requires the submitting user, a writable session and a held task', async t => {
  for (const variant of ['other member', 'read only', 'view as', 'already spent', 'revoked', 'foreign']) {
    const f = fixture(t, async () => { throw new Error('timeout') })
    const job = await f.service.submit(me, form)
    await f.tick(job.taskId)
    const actor = { ...me }
    if (variant === 'other member') actor.userId = 'another-member'
    if (variant === 'read only') actor.permission = 'read'
    if (variant === 'view as') actor.readOnlyViewAs = true
    if (variant === 'already spent') f.ledger.get(job.taskId).state = 'spent'
    if (variant === 'revoked') f.revoked.add(me.accountId)
    if (variant === 'foreign') actor.accountId = team.accountId
    f.commerce.resolveAccount = async () => actor
    const list = await (await f.call('GET', '/api/v1/media/tasks')).json()
    assert.equal(list.tasks.some(task => task.canCancel), false, variant)
    const result = await f.call('POST', '/api/v1/media/tasks/' + job.taskId + '/cancel', {})
    assert.ok([403, 404, 409].includes(result.status), variant + ' ' + result.status)
    const rpc = await liveTools(f.service, actor).call('cancel_media_task', { taskId: job.taskId })
    assert.equal(rpc.error, true)
    assert.equal((await f.service.store.task(job.taskId)).status, 'needs_review')
    assert.equal(f.ledger.get(job.taskId).state, variant === 'already spent' ? 'spent' : 'held')
  }
})

test('review cancellation rejects stale or missing scope and permits the original user only', async t => {
  const f = fixture(t, async () => { throw new Error('timeout') })
  const job = await f.service.submit(me, form)
  await f.tick(job.taskId)
  const web = { Origin: origin, Cookie: 'account=personal' }
  const path = '/api/media/tasks/' + job.taskId + '/cancel'
  for (const scope of ['', 'stale', await scopeTag(team)]) {
    const res = await f.call('POST', path, {}, '', { ...web, 'X-Media-Scope': scope })
    assert.equal(res.status, 409)
    assert.equal(f.ledger.get(job.taskId).state, 'held')
  }
  const list = await (await f.call('GET', '/api/media/tasks', undefined, '', web)).json()
  assert.equal(list.tasks[0].canCancel, true)
  assert.equal(list.tasks[0].creditState, 'held')
})

test('review notification does not repeat when a delayed provider callback is replayed', async t => {
  let notifications = 0
  const f = fixture(t, async (url, options) => {
    if (url === 'https://notify.test/review') {
      notifications++
      return new Response(null, { status: 204 })
    }
    if (options.method === 'POST') return Response.json({ id: 'provider-image-test' })
    return imageResult('processing')
  }, undefined, { OPS_NOTIFY_ENABLED: 'true', OPS_NOTIFY_WEBHOOK_URL: 'https://notify.test/review' })
  const { taskId } = await f.service.submit(me, form)
  await f.tick(taskId)
  await f.tick(taskId, 36 * 60_000)
  const job = await f.service.store.task(taskId)
  assert.equal(job.status, 'needs_review')
  for (let n = 0; n < 3; n++) {
    await sendHint(f, job)
    await f.tick(taskId)
    await f.service.sweep()
    await f.service.submit(me, form)
    await f.tick(taskId)
  }
  assert.equal(notifications, 1)
  assert.equal(f.ledger.get(taskId).state, 'held')
})

test('review notification does not offer admin resubmission when acceptance is unknown', async t => {
  const { getAdminMediaJob, retryAdminMediaJob } = await import('../../src/media/admin-jobs.ts')
  const f = fixture(t, async () => { throw new Error('timeout') })
  const { taskId, id } = await f.service.submit(me, form)
  await f.tick(taskId)
  const job = await getAdminMediaJob(f.env.COMMERCE_DB, id)
  assert.equal(job.summary.canRetry, false)
  await assert.rejects(retryAdminMediaJob(f.env.COMMERCE_DB, f.env, {}, id, 'Check held task'),
    { code: 'job_not_retryable' })
  assert.equal((await f.service.store.task(taskId)).status, 'needs_review')
})

test('review cancellation survives an interrupted release and late callbacks without a second release', async t => {
  const f = fixture(t, async () => { throw new Error('timeout') })
  const { taskId } = await f.service.submit(me, form)
  await f.tick(taskId)
  const job = await f.service.store.task(taskId)
  const release = f.commerce.releaseTask
  let calls = 0
  f.commerce.releaseTask = async (...args) => {
    calls++
    await release(...args)
    throw new Error('release committed, acknowledgement lost')
  }
  const pending = await f.service.cancel(job, me)
  assert.equal(pending.status, 'releasing')
  assert.equal((await sendHint(f, job)).status, 404)
  await Promise.all([f.tick(taskId), f.tick(taskId), f.service.cancel(job, me).catch(error => {
    assert.equal(error.code, 'task_not_cancelable')
  })])
  const final = await f.service.store.task(taskId)
  assert.equal(final.status, 'canceled')
  assert.equal(final.details.creditState, 'released')
  assert.equal(calls, 1)
  assert.equal(f.ledger.get(taskId).charges, 0)
})

async function teamReviewFixture(t) {
  const { resolve } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const load = file => import(pathToFileURL(resolve(commerceFixtureRoot, file)).href)
  const { fixture, seedIdentity, origin } = await load('commerce/tests/fixture.ts')
  const { removeMember, transferTeamOwnership } = await load('src/commerce/accounts.ts')
  const { digest } = await import('../../src/media/contracts.ts')
  const { adaptCommerce } = await import('../../src/media/commerce.ts')
  const commerce = adaptCommerce(await load('src/commerce/tasks.ts'))
  const { db, sqlite, env } = fixture()
  t.after(() => sqlite.close())
  sqlite.exec(mediaSql)
  const teamId = crypto.randomUUID()
  sqlite.prepare("INSERT INTO starter_accounts VALUES (?, 'team', NULL)").run(teamId)
  const users = {}
  for (const label of ['creator', 'owner', 'peer']) {
    const { cookie, context } = await seedIdentity(sqlite, label)
    const role = label === 'owner' ? 'owner' : 'member'
    sqlite.prepare('INSERT INTO starter_members VALUES (?, ?, ?)').run(teamId, context.userId, role)
    sqlite.prepare('UPDATE starter_sessions SET account_id = ? WHERE token_hash = ?').run(teamId, context.credential)
    users[label] = { cookie, personal: context.accountId, id: context.userId }
  }
  for (const [space, id, units] of [['team', teamId, 60], ['personal', users.creator.personal, 15], ['owner', users.owner.personal, 21]]) {
    sqlite.prepare(`INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku, product_ref,
      kind, units, minor_amount, currency, status, created)
      VALUES (?, ?, ?, ?, 'stripe', 'test', 'pack', 'price_pack', 'pack', ?, 600, 'USD', 'paid', unixepoch() - 60)`)
      .run('order-' + space, id, space === 'personal' ? users.creator.id : users.owner.id, 'request-' + space, units)
    sqlite.prepare(`INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
      VALUES (?, ?, 'stripe', 'test', ?, 'once', 600, 'USD', ?)`).run('batch-' + space, 'order-' + space, 'payment-' + space, units)
    sqlite.prepare('INSERT INTO starter_credit_batches(id, account_id, units, starts) VALUES (?, ?, ?, unixepoch() - 60)')
      .run('batch-' + space, id, units)
  }
  const posts = []
  const service = new MediaService({ ...fixtureSettings, ...env, MEDIA_CALLBACK_ORIGIN: origin,
    MEDIA_QUEUE: { async send() {} }, MEDIA_BUCKET: { async delete() {} },
  }, commerce, () => true, async url => { posts.push(url); throw new Error('unconfirmed') })
  const session = name => service.account(new Request(origin, { headers: { Cookie: users[name].cookie } }), false)
  const grant = async (name, permission = 'media') => {
    const token = await digest(crypto.randomUUID())
    const key = await digest(token)
    sqlite.prepare('INSERT INTO starter_agent_tokens VALUES (?, ?, ?, unixepoch() + 3600)').run(key, users[name].id, teamId)
    sqlite.prepare('UPDATE starter_key_history SET permission = ? WHERE token_hash = ?').run(permission, key)
    return { Authorization: 'Bearer ' + token }
  }
  const call = (headers, path, method = 'GET') => mediaHttp(new Request(origin + path, { method, headers }), service, json)
  const web = async (name, path, method = 'GET', extra = {}) => call({
    Cookie: users[name].cookie, Origin: origin, 'X-Media-Scope': await scopeTag(await session(name)), ...extra,
  }, '/api/media/tasks' + path, method)
  const creator = await session('creator')
  const owner = await session('owner')
  const peer = await session('peer')
  const leave = () => removeMember(db, creator)
  const transfer = () => transferTeamOwnership(db, owner, peer.userId)
  const { taskId } = await service.submit(creator, form)
  const cancel = '/' + taskId + '/cancel'
  await service.process(taskId)
  const job = await service.store.task(taskId)
  assert.equal(job.status, 'needs_review')
  assert.equal((await service.usage(owner)).reservedUnits, 3)
  return { owner, creator, peer, users, env, db, sqlite, teamId, service, session, call, web, grant, leave, transfer,
    job, taskId, cancel, posts, load }
}

const teamReviewOptions = { skip: commerceFixtureSkip }

test('team review shows the current owner a held task even after the creator leaves', teamReviewOptions, async t => {
  const f = await teamReviewFixture(t)
  const departedKey = await f.grant('creator')
  assert.equal((await f.service.accountView(f.job, '', f.creator)).canCancel, true)
  await f.leave()
  assert.equal((await f.web('creator', '/' + f.taskId)).status, 404)
  assert.equal((await f.call(departedKey, '/api/v1/media/tasks/' + f.taskId)).status, 401)
  const result = await f.web('owner', '')
  assert.equal(result.headers.get('Cache-Control'), 'private, no-store')
  const list = await result.json()
  assert.equal(list.tasks[0].taskId, f.taskId)
  assert.equal(list.tasks[0].creditState, 'held')
  assert.equal(JSON.stringify(list).includes(form.intro), false)
  assert.equal(list.tasks[0].canCancel, true)
  assert.equal(list.tasks[0].teamReview, true)
  assert.equal((await f.service.accountView(f.job, '', f.creator)).canCancel, false)
})

test('team review follows live ownership, never a cached role, view-as or administrative claim', teamReviewOptions, async t => {
  const f = await teamReviewFixture(t)
  const allowed = async context => (await f.service.accountView(f.job, '', context)).canCancel
  assert.equal(await allowed(f.creator), true)
  assert.equal(await allowed({ ...f.peer, role: 'owner', isAdmin: true, isEnvOwner: true }), false)
  assert.equal(await allowed({ ...f.owner, source: 'view_as' }), false)
  assert.equal(await allowed({ ...f.owner, readOnlyViewAs: true }), false)
  assert.equal(await allowed({ ...f.owner, permission: 'read' }), false)
  assert.equal(await allowed(f.owner), true)
  await f.transfer()
  assert.equal(await allowed(f.owner), false)
  assert.equal(await allowed(await f.session('peer')), true)
  assert.equal(await allowed(f.creator), true)
  const stale = await f.web('owner', f.cancel, 'POST', { 'X-Role': 'owner' })
  assert.equal(stale.status, 403)
  for (const scope of ['', 'expired', await scopeTag(f.owner)]) {
    assert.equal((await f.web('peer', f.cancel, 'POST', { 'X-Media-Scope': scope })).status, 409)
  }
  assert.equal((await f.service.usage(f.creator)).reservedUnits, 3)
})

test('team review only offers cancellation for a matching writable team key and a live hold', teamReviewOptions, async t => {
  const f = await teamReviewFixture(t)
  const writable = await f.grant('owner')
  const reader = await f.grant('owner', 'read')
  const api = headers => f.service.account(new Request(f.env.COMMERCE_ORIGIN, { headers }), true)
  const caller = await api(writable)
  const readonly = await api(reader)
  const lookup = user => liveTools(f.service, user).call('get_media_task', { taskId: f.taskId })
  assert.equal((await lookup(caller)).value.canCancel, true)
  assert.equal((await lookup(readonly)).value.canCancel, false)
  assert.equal((await f.call(reader, '/api/v1/media/tasks' + f.cancel, 'POST')).status, 403)
  assert.equal((await liveTools(f.service, readonly).call('cancel_media_task', { taskId: f.taskId })).error, true)
  f.sqlite.prepare('DELETE FROM starter_agent_tokens WHERE token_hash = ?').run(caller.credential)
  assert.equal((await lookup(caller)).error, true)
  for (const status of ['processing', 'queued', 'settling', 'releasing']) {
    assert.equal((await f.service.accountView({ ...f.job, status }, '', f.owner)).canCancel, false)
  }
  const ledger = await f.load('src/commerce/tasks.ts')
  assert.equal((await ledger.settleTask(f.db, f.taskId)).state, 'spent')
  assert.equal((await f.service.accountView(f.job, '', f.owner)).canCancel, false)
  assert.equal((await f.service.accountView(f.job, '', f.creator)).canCancel, false)
})

function assertTeamRelease(f) {
  const entries = f.sqlite.prepare('SELECT batch_id, action, units FROM starter_credit_ledger WHERE task_id=? ORDER BY action')
    .all(f.taskId)
  assert.deepEqual(entries.map(row => [row.batch_id, row.action, row.units]), [
    ['batch-team', 'hold', 3], ['batch-team', 'release', 3],
  ])
  const balances = f.sqlite.prepare("SELECT id, available FROM starter_batch_balance WHERE id != 'batch-team' ORDER BY id").all()
  assert.deepEqual(balances.map(row => [row.id, row.available]), [['batch-owner', 21], ['batch-personal', 15]])
  assert.equal(f.posts.length, 1)
}

test('team release returns a departed creator’s hold to the original team once and fences replays', teamReviewOptions, async t => {
  const f = await teamReviewFixture(t)
  await f.leave()
  assert.equal((await f.web('creator', f.cancel, 'POST')).status, 404)
  assert.equal((await f.web('peer', f.cancel, 'POST', { 'X-Role': 'owner' })).status, 403)
  await assert.rejects(f.service.cancel(f.job, f.creator), { code: 'forbidden' })
  const result = await f.web('owner', f.cancel, 'POST')
  assert.equal(result.status, 202)
  assert.equal((await result.json()).creditState, 'released')
  assert.deepEqual(await f.service.usage(f.owner), { availableUnits: 60, reservedUnits: 0, settledUnits: 0 })
  assert.equal((await f.web('owner', f.cancel, 'POST')).status, 202)
  for (let i = 0; i < 10; i++) assert.equal((await sendHint(f, f.job)).status, 404)
  await f.service.sweep()
  await f.service.process(f.taskId)
  const { tasks } = await (await f.web('owner', '')).json()
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].status, 'canceled')
  assert.equal(tasks[0].canCancel, false)
  assert.equal(JSON.stringify(tasks).includes(form.intro), false)
  assert.equal((await f.service.store.task(f.taskId)).details.input.intro, '')
  assertTeamRelease(f)
})

test('team release is idempotent when the creator and current owner race', teamReviewOptions, async t => {
  const f = await teamReviewFixture(t)
  const results = await Promise.all(['creator', 'owner', 'owner'].map(name => f.web(name, f.cancel, 'POST')))
  assert.deepEqual(results.map(r => r.status), [202, 202, 202])
  assert.equal((await f.service.submit(f.creator, form)).status, 'canceled')
  assert.equal((await sendHint(f, f.job)).status, 404)
  assertTeamRelease(f)
})

test('team release on REST and MCP rejects a previous owner and respects token permission', teamReviewOptions, async t => {
  for (const route of ['rest', 'mcp']) {
    const f = await teamReviewFixture(t)
    const previous = await f.grant('owner')
    const next = await f.grant('peer')
    const readonly = await f.grant('peer', 'read')
    await f.transfer()
    await f.leave()
    const request = headers => f.call(headers, '/api/v1/media/tasks' + f.cancel, 'POST')
    const rpc = async headers => liveTools(f.service, await f.service.account(
      new Request(f.env.COMMERCE_ORIGIN, { headers }), true)).call('cancel_media_task', { taskId: f.taskId })
    for (const blocked of [previous, readonly]) {
      assert.equal((await request(blocked)).status, 403)
      assert.equal((await rpc(blocked)).error, true)
    }
    if (route === 'rest') assert.equal((await request(next)).status, 202)
    else assert.equal((await rpc(next)).value.status, 'canceled')
    assertTeamRelease(f)
  }
})

test('team release checks membership at the write, including transfer or revocation during cancellation', teamReviewOptions, async t => {
  for (const change of ['transfer', 'revoke', 'read', 'suspend']) {
    const f = await teamReviewFixture(t)
    const headers = await f.grant('owner')
    const caller = change === 'read' ? await f.service.account(new Request(f.env.COMMERCE_ORIGIN, { headers }), true) : f.owner
    let invoked = false
    const update = f.service.store.update.bind(f.service.store)
    f.service.store.update = async (...args) => {
      if (!invoked) {
        invoked = true
        if (change === 'transfer') await f.transfer()
        if (change === 'revoke') f.sqlite.prepare('DELETE FROM starter_sessions WHERE token_hash=?').run(caller.credential)
        if (change === 'read') f.sqlite.prepare("UPDATE starter_key_history SET permission='read' WHERE token_hash=?").run(caller.credential)
        if (change === 'suspend') f.sqlite.prepare('INSERT INTO starter_user_status(user_id,banned_at) VALUES (?,unixepoch())').run(caller.userId)
      }
      return update(...args)
    }
    await assert.rejects(f.service.cancel(f.job, caller), { code: 'forbidden' })
    assert.equal(invoked, true)
    assert.equal((await f.service.store.task(f.taskId)).status, 'needs_review')
    assert.equal((await f.service.usage(f.creator)).reservedUnits, 3)
  }
})

test('team release denies cross-space, inconsistent, non-review, spent, and impersonated attempts', teamReviewOptions, async t => {
  const f = await teamReviewFixture(t)
  const { job, owner } = f
  f.sqlite.prepare("INSERT INTO starter_accounts VALUES ('second-team','team',NULL)").run()
  f.sqlite.prepare("INSERT INTO starter_members VALUES ('second-team',?,'owner')").run(owner.userId)
  const writable = await f.grant('owner')
  for (const accountId of ['second-team', f.users.owner.personal]) {
    f.sqlite.prepare('UPDATE starter_agent_tokens SET account_id=? WHERE user_id=?').run(accountId, owner.userId)
    f.sqlite.prepare('UPDATE starter_key_history SET account_id=? WHERE user_id=?').run(accountId, owner.userId)
    assert.equal((await f.call(writable, '/api/v1/media/tasks' + f.cancel, 'POST')).status, 404)
  }
  for (const actor of [{ ...owner, source: 'view_as' }, { ...owner, readOnlyViewAs: true },
    { ...f.peer, role: 'owner', isAdmin: true }, { ...owner, permission: 'read' }]) {
    await assert.rejects(f.service.cancel(job, actor), { code: 'forbidden' })
  }
  for (const changed of [{ ...job, status: 'processing' }, { ...job, status: 'queued' },
    { ...job, units: job.units + 1 }, { ...job, inputHash: '0'.repeat(64) }]) {
    await assert.rejects(f.service.cancel(changed, owner), { code: 'forbidden' })
  }
  const ledger = await f.load('src/commerce/tasks.ts')
  assert.equal((await ledger.settleTask(f.db, f.taskId)).state, 'spent')
  const response = await f.web('owner', f.cancel, 'POST')
  assert.ok([403, 409].includes(response.status))
  assert.equal((await ledger.taskOwner(f.db, f.taskId)).state, 'spent')
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM starter_credit_ledger WHERE action='release'").get().n, 0)
})

test('team release leaves a disputed batch frozen and cannot duplicate refund or reclaim', teamReviewOptions, async t => {
  const f = await teamReviewFixture(t)
  const { applyEvent } = await f.load('src/commerce/billing.ts')
  const event = (id, details) => applyEvent(f.db, f.env, 'stripe', 'test', id, {
    payment: 'payment-team', amount: 600, currency: 'USD', ...details,
  })
  await f.leave()
  await event('evt_open', { type: 'dispute', dispute: 'du_team', status: 'open', at: 10000 })
  assert.equal((await f.web('owner', f.cancel, 'POST')).status, 202)
  assert.deepEqual(await f.service.usage(f.owner), { availableUnits: 0, reservedUnits: 0, settledUnits: 0 })
  await event('evt_won', { type: 'dispute', dispute: 'du_team', status: 'won', at: 20000 })
  assert.equal((await f.service.usage(f.owner)).availableUnits, 60)
  for (const id of ['evt_refund', 'evt_refund', 'evt_refund_again']) {
    await event(id, { type: 'refund', refund: 'refund_team', full: true })
    await f.web('owner', f.cancel, 'POST')
  }
  assert.equal((await f.service.usage(f.owner)).availableUnits, 0)
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM starter_credit_ledger WHERE action='reclaim' AND batch_id='batch-team'").get().n, 1)
  assertTeamRelease(f)
})

test('team review keeps a departed member’s held task discoverable beyond recent history', teamReviewOptions, async t => {
  const f = await teamReviewFixture(t)
  await f.leave()
  for (let i = 1; i <= 31; i++) {
    await f.service.store.create({ ...f.job, id: crypto.randomUUID(), taskKey: 'newer-task-key-' + i,
      taskId: crypto.randomUUID(), status: 'failed', createdAt: f.job.createdAt + i,
      details: { input: { ...form, intro: '' }, step: 0, total: 1, files: {}, source: {} } })
  }
  const recent = await (await f.web('owner', '')).json()
  assert.equal(recent.tasks.filter(task => task.taskId === f.taskId && task.canCancel).length, 1)
  assert.equal(recent.tasks.filter(task => task.status === 'failed').length, 30)
  assert.equal(JSON.stringify(recent).includes(form.intro), false)
  const peer = await (await f.web('peer', '')).json()
  assert.equal(peer.tasks.length, 30)
  await f.web('owner', f.cancel, 'POST')
  assert.equal((await (await f.web('owner', '')).json()).tasks.length, 30)
})

test('SV-14: GET /api/media/tasks?include=usage returns createdAt and live usage in one private response while enforcing X-Media-Scope', teamReviewOptions, async t => {
  const f = await teamReviewFixture(t)
  const res = await f.web('owner', '?include=usage')
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('Cache-Control'), 'private, no-store')
  const payload = await res.json()
  assert.equal(payload.tasks.length, 1)
  assert.equal(typeof payload.tasks[0].createdAt, 'number')
  assert.equal(payload.tasks[0].createdAt, f.job.createdAt)
  assert.deepEqual(payload.usage, await f.service.usage(f.owner))
  const stale = await f.web('owner', '?include=usage', 'GET', { 'X-Media-Scope': 'stale-scope-tag' })
  assert.equal(stale.status, 409)
  const plain = await (await f.web('owner', '')).json()
  assert.equal('usage' in plain, false)
})
