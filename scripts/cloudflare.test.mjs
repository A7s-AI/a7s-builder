import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { checkRuntime } from '../template/scripts/runtime.ts'
import { targetOrigin, validateSecrets, validateWorker } from '../template/scripts/deployment.mjs'
import { activeVersion, discoverOrigin, verifyProfile } from '../template/scripts/cloudflare.mjs'
import { databaseStatus, ensureMedia, mediaStatus, queueByName } from '../template/scripts/resources.mjs'

const name = 'example-studio'
const origin = 'https://example-studio.workspace.workers.dev'
const resource = name + '-media'
const site = { testProtection: true, officialDemo: true }
const secret = { type: 'secret' }
const text = value => ({ type: 'text', value })
const worker = { name, workersDev: true, previewUrls: false, assets: { runWorkerFirst: true },
  env: { ASSETS: { type: 'assets' }, CF_VERSION_METADATA: { type: 'version-metadata' },
    DEMO_MODE: text('true'), TEST_PROTECTION: text('true'), OFFICIAL_DEMO: text('true'),
    DEMO_ACCESS_CODE: secret, SESSION_SECRET: secret, VERSION_READ_TOKEN: secret } }

test('official Demo rejects mixed modes and incomplete protection at config and output checks', () => {
  assert.throws(() => checkRuntime({ officialDemo: true, testProtection: false }), /testProtection/)
  assert.throws(() => checkRuntime({ ...site, media: { enabled: true } }), /protected Demo/)
  assert.throws(() => checkRuntime({ ...site, officialDemo: 'false' }), /boolean/)
  for (const key of ['STARTER_COMMERCE_ACTIVE', 'STARTER_STRIPE_ENABLED', 'STARTER_DODO_ENABLED', 'STARTER_WAFFO_KEEP_EXISTING']) {
    const previous = process.env[key]
    try {
      process.env[key] = 'true'
      assert.throws(() => checkRuntime(site), /protected Demo/)
    } finally {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    }
  }
  for (const field of Object.keys(worker.env)) {
    const broken = structuredClone(worker)
    delete broken.env[field]
    assert.throws(() => validateWorker(site, { name }, broken))
  }
  assert.throws(() => validateWorker(site, { name }, { ...worker, assets: { runWorkerFirst: false } }))
  for (const key of ['BF16_API_KEY', 'EVOLINK_API_KEY', 'COMMERCE_DB', 'STRIPE_SECRET_KEY', 'MEDIA_BUCKET']) {
    assert.throws(() => validateWorker(site, { name }, { ...worker, env: { ...worker.env, [key]: secret } }))
  }
})

test('secret names are taken from the actual bindings and checked without printing values', () => {
  const plan = validateWorker(site, { name }, worker)
  const values = Object.fromEntries(plan.secrets.map(k => [k, randomUUID()]))
  validateSecrets(plan, values)
  validateSecrets(plan, {}, plan.secrets)
  assert.throws(() => validateSecrets(plan, {}), /Missing Worker secret/)
  assert.throws(() => validateSecrets(plan, { ...values, BF16_API_KEY: randomUUID() }), /undeclared/)
  assert.throws(() => validateSecrets(plan, { ...values, VERSION_READ_TOKEN: 'short' }), /minimum 32/)
  assert.throws(() => validateSecrets(plan, { ...values, SESSION_SECRET: values.DEMO_ACCESS_CODE }), /separate/)
})

test('profile, workers.dev address and 100 percent active deployment are independent checks', () => {
  const profile = { authenticated: true, tokenValid: true, profile: { name: 'default' }, accounts: [{ id: 'scoped' }] }
  assert.equal(verifyProfile(() => profile, 'default'), 'scoped')
  assert.throws(() => verifyProfile(() => profile, 'other'))
  assert.throws(() => verifyProfile(() => ({ ...profile, accounts: [{}, {}] }), 'default'))
  assert.equal(discoverOrigin(null, name, { subdomain: { url: origin } }), origin)
  assert.equal(discoverOrigin(() => [{ name: 'another', subdomain: { url: origin.replace(name, 'another') } }], name), origin)
  for (const other of [origin + '/other', origin.replace(name, 'other'), origin.replace('https', 'http'), origin + '.example.org']) {
    assert.throws(() => targetOrigin(other, name))
  }
  const version_id = randomUUID()
  assert.equal(activeVersion(() => [{ versions: [{ version_id, percentage: 100 }] }], name), version_id)
  assert.throws(() => activeVersion(() => [{ versions: [{ version_id, percentage: 50 }] }], name))
})

test('D1 preflight uses only SELECT and refuses another site or a populated unmarked database', async () => {
  const plan = { db: randomUUID(), origin, mode: 'test' }
  for (const rows of [[['starter_environment']], [['foreign_table']], [['starter_owner_environment']]]) {
    const cf = args => {
      assert.deepEqual(args.slice(0, 4), ['d1', 'raw', plan.db, '--sql'])
      assert.match(args[4], /^SELECT /)
      return [{ success: true, results: { rows: args[4].includes('sqlite_schema') ? rows : [['https://wrong.test', 'live']] } }]
    }
    await assert.rejects(databaseStatus(cf, plan), /another origin|separate databases|unmarked/)
  }
})

test('queue discovery paginates and selects the exact queue', () => {
  const cf = args => {
    if (args[1] === 'get') return { queue_name: resource, queue_id: args[2] }
    return args[3] === '1' ? Array(100).fill({ queue_name: resource + '-other' }) : [{ queue_name: resource, queue_id: 'match' }]
  }
  assert.equal(queueByName(cf, resource).queue_id, 'match')
})

test('private media recovery accepts cf script fields, rejects other producers and creates only the missing queue', () => {
  const plan = { name, resource }
  const calls = []
  let queue = false, publicAccess = false, producer = name
  const cf = args => {
    const key = args.slice(0, 3).join(' ')
    if (key === 'r2 buckets list') return { buckets: [{ name: resource }] }
    if (key === 'r2 buckets domains') return args[3] === 'managed' ? { enabled: publicAccess } : { domains: [] }
    if (args[1] === 'create') { calls.push(args[0]); queue = true; return {} }
    if (args[1] === 'list') return queue ? [{ queue_name: resource, queue_id: 'q' }] : []
    if (args[1] === 'get') return { queue_name: resource, queue_id: 'q', producers: [{ script: producer, type: 'worker' }] }
    if (key === 'queues consumers list') return [{ script: name, type: 'worker' }]
    assert.fail(key)
  }
  const initial = mediaStatus(cf, plan)
  assert.throws(() => ensureMedia(cf, plan, initial, false))
  ensureMedia(cf, plan, initial, true)
  ensureMedia(cf, plan, mediaStatus(cf, plan, true), true)
  assert.deepEqual(calls, ['queues'])
  producer = 'another'
  assert.throws(() => mediaStatus(cf, plan), /another producer/)
  publicAccess = true
  assert.throws(() => mediaStatus(cf, plan), /private R2/)
})

test('image recovery uses the exact managed repository and an explicitly verified tag', async () => {
  const { registryImage } = await import('../template/scripts/resources.mjs')
  const plan = { resource, renderer: true }
  const account = 'a'.repeat(32)
  const cf = args => {
    assert.deepEqual(args, ['containers', 'images', 'list', '--filter', '^' + resource + '$'])
    return [{ name: resource, tags: ['verified'] }]
  }
  assert.equal(registryImage(cf, plan, account, 'verified'), 'registry.cloudflare.com/' + account + '/' + resource + ':verified')
  assert.throws(() => registryImage(cf, plan, account, 'wrong'))
  assert.throws(() => registryImage(cf, plan, account, '../other'))
  assert.throws(() => registryImage(() => [{ name: 'other', tags: ['verified'] }], plan, account, 'verified'))
})

test('renderer shares readiness, observes exit, and submits a concurrent encode only once', async () => {
  const { readFile } = await import('node:fs/promises')
  const { stripTypeScriptTypes } = await import('node:module')
  const source = await readFile(new URL('../template/src/media/renderer.ts', import.meta.url), 'utf8')
  const js = stripTypeScriptTypes(source.replace("import { DurableObject } from 'cloudflare:workers'", 'class DurableObject {}'), { mode: 'transform' })
  const { MediaRenderer } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  const ready = Promise.withResolvers()
  const exited = Promise.withResolvers()
  let probes = 0, encodes = 0, starts = 0, monitored
  const container = {
    running: false,
    start(options) {
      assert.equal(options.enableInternet, false)
      starts++
      this.running = true
    },
    setInactivityTimeout: async () => {},
    monitor: () => exited.promise,
    getTcpPort: () => ({
      fetch: async (url, options) => {
        if (url.endsWith('/health')) {
          probes++
          await ready.promise
          return new Response(null, { status: 204 })
        }
        encodes++
        assert(options.body instanceof ArrayBuffer)
        return new Response('encoded')
      },
    }),
  }
  const renderer = new MediaRenderer({ container, waitUntil(promise) { monitored = promise } }, {})
  const render = () => renderer.fetch(new Request('http://internal/render', { method: 'POST', body: '{}' }))
  const health = renderer.fetch(new Request('http://internal/health'))
  const first = render()
  assert.equal((await render()).status, 503)
  ready.resolve()
  assert.equal((await health).status, 204)
  assert.equal(await (await first).text(), 'encoded')
  assert.deepEqual([starts, probes, encodes], [1, 1, 1])
  exited.resolve()
  await monitored
  container.running = false
  container.monitor = () => Promise.reject(new Error('unexpected exit code: 2'))
  container.getTcpPort = () => ({ fetch: async () => { throw new Error('cold') } })
  const failure = await render()
  assert.equal(failure.status, 503)
  assert.equal(failure.headers.get('X-Renderer-Status'), 'exit-2')
  assert.equal(encodes, 1)
})

test('a Container rollout checks the individual application and its actual DO namespace', () => {
  let script = name
  const cf = args => {
    const key = args.slice(0, 3).join(' ')
    if (key === 'r2 buckets list') return { buckets: [] }
    if (args[0] === 'queues') return []
    if (key === 'containers applications list') return [{ name: resource, id: 'app', configuration: { image: 'old' } }]
    if (key === 'containers applications get') {
      assert.equal(args[3], 'app')
      return { name: resource, id: 'app', configuration: { image: 'current' }, max_instances: 1,
        scheduling_policy: 'default', durable_objects: { namespace_id: 'ns' } }
    }
    if (key === 'durable-objects namespaces list') return [{ id: 'ns', script, class: 'MediaRenderer', use_sqlite: true }]
    assert.fail(key)
  }
  const plan = { name, resource, renderer: true }
  assert.equal(mediaStatus(cf, plan).app.configuration.image, 'current')
  script = 'unrelated'
  assert.throws(() => mediaStatus(cf, plan), /namespace/)
})
