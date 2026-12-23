import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const ORIGIN = 'https://reminders-d1.example.test'

test('payment reminders write (POST /api/commerce/checkout/return) and read (GET /api/admin/orders/payment-reminders) succeed on real local Cloudflare workerd D1 under 5-term compound SELECT limit', async t => {
  const realTmp = await realpath(tmpdir())
  const app = await mkdtemp(join(realTmp, 'builder-reminders-d1-'))
  t.after(() => rm(app, { recursive: true, force: true }))

  execFileSync(process.execPath, [
    join(import.meta.dirname, 'create.mjs'),
    '--target',
    app,
    '--name',
    'reminders-d1-test',
    '--add',
    'commerce',
  ])
  execFileSync('pnpm', ['install', '--frozen-lockfile', '--silent'], { cwd: app })

  const dbId = randomUUID()
  const cfEnv = { ...process.env, CI: 'true' }
  // 1. Apply all Commerce migrations (0001..0015) using the official `cf` CLI on local D1.
  execFileSync(
    'pnpm',
    ['exec', 'cf', 'd1', 'migrations', 'apply', dbId, '--dir', 'commerce/migrations', '--local'],
    { cwd: app, env: cfEnv, stdio: 'pipe' },
  )
  // Replay must be a clean no-op (`[]`).
  const replayOut = execFileSync(
    'pnpm',
    ['exec', 'cf', 'd1', 'migrations', 'apply', dbId, '--dir', 'commerce/migrations', '--local'],
    { cwd: app, env: cfEnv, encoding: 'utf8' },
  ).trim()
  assert.equal(replayOut, '[]')

  const configUrl = pathToFileURL(join(app, 'cloudflare.config.ts'))
  const { compatibilityDate, compatibilityFlags } = (await import(configUrl.href)).default.worker
  const cfPkg = createRequire(configUrl).resolve('cf/package.json')
  const { Miniflare } = createRequire(cfPkg)('miniflare')

  const mf = new Miniflare({
    cf: false,
    resourcePersistencePath: join(app, '.cloudflare/state/v3'),
    workers: [
      {
        config: {
          name: 'reminders-d1-worker',
          compatibilityDate,
          compatibilityFlags,
          manifest: {
            mainModule: 'index.js',
            modules: {
              'index.js': {
                type: 'esm',
                contents: 'export default { fetch() { return new Response("ok") } }',
              },
            },
          },
          env: {
            COMMERCE_DB: { type: 'd1', id: dbId },
          },
        },
      },
    ],
  })
  t.after(() => mf.dispose())

  const d1 = await mf.getD1Database('COMMERCE_DB')

  // 2. Self-verify that this local Cloudflare workerd D1 enforces the real 5-term SQLITE_MAX_COMPOUND_SELECT limit.
  await assert.rejects(
    () =>
      d1
        .prepare(
          'SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6',
        )
        .first(),
    /too many terms in compound SELECT/i,
    'Local workerd D1 must enforce the 5-term SQLITE_MAX_COMPOUND_SELECT limit',
  )

  await d1
    .prepare("INSERT INTO starter_environment(slot, origin, mode) VALUES (1, ?, 'test')")
    .bind(ORIGIN)
    .run()

  // 3. Import generated Commerce runtime + Admin control plane directly against the real D1 binding.
  const [{ commerce }, { digest }, { resolveCookiePrefix }, { commerceAdminOperations }, { AdminOperationRegistry }, { executeAdminControlPlane }] =
    await Promise.all([
      import(pathToFileURL(join(app, 'src/commerce/worker.ts')).href),
      import(pathToFileURL(join(app, 'src/commerce/db.ts')).href),
      import(pathToFileURL(join(app, 'src/commerce/cookie-name.ts')).href),
      import(pathToFileURL(join(app, 'src/commerce/admin-operations.ts')).href),
      import(pathToFileURL(join(app, 'src/admin/control-plane/registry.ts')).href),
      import(pathToFileURL(join(app, 'src/admin/control-plane/executor.ts')).href),
    ])

  const env = {
    COMMERCE_DB: d1,
    COMMERCE_MODE: 'test',
    DEMO_MODE: 'false',
    COMMERCE_ORIGIN: ORIGIN,
    COMMERCE_AUTH_SECRET: randomBytes(32).toString('hex'),
    COMMERCE_TEAMS: 'true',
    COMMERCE_AGENT: 'true',
  }

  // Seed two buyers + active session for buyer 1.
  const tNow = Math.floor(Date.now() / 1000)
  const u1 = randomUUID()
  const a1 = randomUUID()
  const u2 = randomUUID()
  const a2 = randomUUID()
  const sessionToken = randomBytes(32).toString('hex')
  const sessionHash = await digest(sessionToken)
  const cookie = `${resolveCookiePrefix(env, new URL(ORIGIN))}_account=${sessionToken}`

  await d1.batch([
    d1.prepare('INSERT INTO starter_users(id, login_hash, email_verified) VALUES (?, ?, 1)').bind(u1, 'hash-u1'),
    d1.prepare("INSERT INTO starter_accounts(id, kind, personal_user) VALUES (?, 'personal', ?)").bind(a1, u1),
    d1.prepare("INSERT INTO starter_members(account_id, user_id, role) VALUES (?, ?, 'owner')").bind(a1, u1),
    d1.prepare('INSERT INTO starter_sessions VALUES (?, ?, ?, 0, ?)').bind(sessionHash, u1, a1, tNow + 3600),
    d1.prepare('INSERT INTO starter_users(id, login_hash, email_verified) VALUES (?, ?, 1)').bind(u2, 'hash-u2'),
    d1.prepare("INSERT INTO starter_accounts(id, kind, personal_user) VALUES (?, 'personal', ?)").bind(a2, u2),
    d1.prepare("INSERT INTO starter_members(account_id, user_id, role) VALUES (?, ?, 'owner')").bind(a2, u2),
  ])

  const seedOrder = (id, accountId, buyerId, provider, created) =>
    d1
      .prepare(
        `INSERT INTO starter_orders(
          id, account_id, buyer_id, request_key, provider, environment, sku, product_ref, kind,
          units, minor_amount, currency, allow_discount, status, created, checkout_ref
        ) VALUES (?, ?, ?, ?, ?, 'test', 'credits-100', 'prod_credits-100', 'pack', 100, 1000, 'USD', 0, 'open', ?, ?)`,
      )
      .bind(id, accountId, buyerId, `req-${id.padEnd(16, '0')}`, provider, created, `cs_${id}`)

  await d1.batch([
    seedOrder('ord-d1-stripe', a1, u1, 'stripe', tNow - 120),
    // Dodo received a valid notice 8h ago + 6 unpaid checkouts across 2 buyers => must stay healthy (no false yellow warning).
    d1
      .prepare(
        "INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('dodo', 'test', 'evt_dodo_recent', ?)",
      )
      .bind(tNow - 8 * 3600),
    ...[0, 1, 2, 3, 4, 5].map(i =>
      seedOrder(`ord-d1-dodo-${i}`, i % 2 === 0 ? a1 : a2, i % 2 === 0 ? u1 : u2, 'dodo', tNow - 3600 + i * 60),
    ),
    // Waffo has NEVER received a valid notice + 5 checkouts across 2 buyers >=30m => must raise check_config.
    ...[0, 1, 2, 3, 4].map(i =>
      seedOrder(`ord-d1-waffo-${i}`, i % 2 === 0 ? a1 : a2, i % 2 === 0 ? u1 : u2, 'waffo', tNow - 3600 + i * 60),
    ),
  ])

  // 4. Write path on real D1: POST /api/commerce/checkout/return MUST return 200 (never 503).
  const returnReq = () =>
    new Request(`${ORIGIN}/api/commerce/checkout/return`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
        Cookie: cookie,
        'X-Account-Scope': `${a1}:0`,
      },
      body: JSON.stringify({ orderId: 'ord-d1-stripe', provider: 'stripe', outcome: 'success' }),
    })

  const firstRes = await commerce(returnReq(), env)
  assert.equal(firstRes.status, 200, await firstRes.clone().text())
  const firstBody = await firstRes.json()
  assert.equal(firstBody.recorded, true)
  assert.equal(firstBody.duplicate, false)
  assert.equal(typeof firstBody.firstReturnAt, 'number')

  // Repeated return is idempotent and preserves original firstReturnAt.
  const dupRes = await commerce(returnReq(), env)
  assert.equal(dupRes.status, 200)
  const dupBody = await dupRes.json()
  assert.equal(dupBody.recorded, false)
  assert.equal(dupBody.duplicate, true)
  assert.equal(dupBody.firstReturnAt, firstBody.firstReturnAt)

  // 5. Read path on real D1: GET /api/admin/orders/payment-reminders via Admin Control Plane.
  const registry = new AdminOperationRegistry()
  for (const op of commerceAdminOperations) registry.register(op)

  const readReport = async nowEpoch => {
    const execRes = await executeAdminControlPlane({
      registry,
      operationId: 'orders.payment_reminders.get',
      input: {},
      channel: 'http',
      db: d1,
      env,
      environment: 'test',
      principal: {
        kind: 'human_admin',
        actorId: 'admin:d1-test',
        userId: u1,
        roles: ['owner'],
        capabilities: new Set(['admin.access', 'admin.orders.read']),
        authMethod: 'session',
        isEnvOwner: true,
      },
      nowEpoch,
    })
    return execRes.data
  }

  // At 9m59s: zero order reminders yet.
  const at599 = await readReport(firstBody.firstReturnAt + 599)
  assert.equal(at599.orderReminders.length, 0)
  assert.equal(at599.orderRemindersMeta.totalCount, 0)

  // At 10m00s: order reminder appears, Dodo stays healthy, Waffo warns check_config.
  const at600 = await readReport(firstBody.firstReturnAt + 600)
  assert.deepEqual(
    at600.orderReminders.map(r => r.orderId),
    ['ord-d1-stripe'],
  )
  assert.deepEqual(at600.orderRemindersMeta, {
    totalCount: 1,
    shownCount: 1,
    limit: 50,
    lookbackDays: 14,
    hasMore: false,
  })
  assert.equal(at600.channels.find(c => c.provider === 'dodo').status, 'healthy')
  assert.equal(at600.channels.find(c => c.provider === 'waffo').status, 'check_config')

  // 6. Unresolved billing review suppresses reminder; resolving it resurfaces the still-unsettled order on real D1.
  await d1
    .prepare(
      "INSERT INTO starter_billing_reviews(provider, environment, event_ref, order_id, reason, created) VALUES ('stripe', 'test', 'evt_d1_rev', 'ord-d1-stripe', 'amount_mismatch', ?)",
    )
    .bind(firstBody.firstReturnAt + 10)
    .run()
  const suppressed = await readReport(firstBody.firstReturnAt + 620)
  assert.equal(suppressed.orderReminders.length, 0)

  await d1
    .prepare(
      "INSERT INTO starter_review_resolutions(kind, provider, environment, ref, resolved_at, resolved_by, note) VALUES ('exception', 'stripe', 'test', 'evt_d1_rev', ?, 'admin:d1-test', 'resolved')",
    )
    .bind(firstBody.firstReturnAt + 625)
    .run()
  const resurfaced = await readReport(firstBody.firstReturnAt + 630)
  assert.deepEqual(
    resurfaced.orderReminders.map(r => r.orderId),
    ['ord-d1-stripe'],
  )

  // 7. Real D1 verification of R4 neutral insufficient_signal state (>7d silence without reaching threshold)
  //    and immediate recovery to green `healthy` when a new valid notice arrives.
  await d1
    .prepare(
      "INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('stripe', 'test', 'evt_d1_stripe_90d', ?)",
    )
    .bind(tNow - 90 * 86400)
    .run()
  const repNeutral = await readReport(tNow)
  const stripeNeutral = repNeutral.channels.find(c => c.provider === 'stripe')
  assert.equal(stripeNeutral.status, 'insufficient_signal')
  assert.equal(stripeNeutral.daysSinceLastEvent, 90)
  assert.equal(stripeNeutral.dedupeKey, null)

  await d1
    .prepare(
      "INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('stripe', 'test', 'evt_d1_stripe_now', ?)",
    )
    .bind(tNow + 5)
    .run()
  const repRecovered = await readReport(tNow + 10)
  const stripeRecovered = repRecovered.channels.find(c => c.provider === 'stripe')
  assert.equal(stripeRecovered.status, 'healthy')
  assert.equal(stripeRecovered.daysSinceLastEvent, 0)
  assert.equal(stripeRecovered.dedupeKey, null)

  // 8. Real D1 verification of per-buyer 2-page cap on post-notice outage detection (SUM(MIN(buyer_cnt, 2))):
  //    Establish 10-event / 10-order baseline on Dodo (threshold = 10), then 1 buyer opens 12 pages + 4 buyers
  //    open 1 page each => capped 6 < 10 stays healthy; adding a 2nd page for those 4 buyers => capped 10 triggers check_config.
  const capBuyers = []
  for (let idx = 0; idx < 5; idx++) {
    const bu = randomUUID()
    const ba = randomUUID()
    capBuyers.push({ u: bu, a: ba })
    await d1.batch([
      d1.prepare('INSERT INTO starter_users(id, login_hash, email_verified) VALUES (?, ?, 1)').bind(bu, `hash-cap-${idx}`),
      d1.prepare("INSERT INTO starter_accounts(id, kind, personal_user) VALUES (?, 'personal', ?)").bind(ba, bu),
      d1.prepare("INSERT INTO starter_members(account_id, user_id, role) VALUES (?, ?, 'owner')").bind(ba, bu),
    ])
  }
  const dodoCapLast = tNow + 100
  const dodoCapNow = dodoCapLast + 7200
  const capBatch = []
  for (let i = 0; i < 10; i++) {
    capBatch.push(
      d1
        .prepare("INSERT INTO starter_payment_events(provider, environment, event_ref, received) VALUES ('dodo', 'test', ?, ?)")
        .bind(`evt_d1_dodo_cap_${i}`, i === 9 ? dodoCapLast : dodoCapLast - (10 - i) * 60),
    )
  }
  // 1 buyer spams 12 checkout pages + 4 buyers open 1 page each => raw 16 >= 10, capped = 2+1+1+1+1 = 6 < 10
  for (let k = 0; k < 12; k++) {
    capBatch.push(seedOrder(`ord-d1-cap-spam-${k}`, capBuyers[0].a, capBuyers[0].u, 'dodo', dodoCapLast + 60 + k * 30))
  }
  for (let idx = 1; idx < 5; idx++) {
    capBatch.push(seedOrder(`ord-d1-cap-b${idx}-a`, capBuyers[idx].a, capBuyers[idx].u, 'dodo', dodoCapLast + 600 + idx * 30))
  }
  await d1.batch(capBatch)
  const dodoSpamRep = await readReport(dodoCapNow)
  const dodoSpam = dodoSpamRep.channels.find(c => c.provider === 'dodo')
  assert.equal(dodoSpam.adaptiveThreshold, 10)
  assert.equal(dodoSpam.status, 'healthy', 'Real D1: single-buyer spam capped at 2 pages (total 6 < 10) must stay healthy')

  // 8b. Exact 7d boundary on real D1: at +7d cap=2 still applies (6 < 10 -> healthy);
  //     at +7d+1s cap lifts (16 raw >= 10 across 5 buyers -> check_config)!
  const sevenDays = 7 * 86400
  const dodoAt7d = (await readReport(dodoCapLast + sevenDays)).channels.find(c => c.provider === 'dodo')
  assert.equal(dodoAt7d.status, 'healthy', 'Real D1: at exact 7d boundary, per-buyer cap=2 still holds (6 < 10)')
  const dodoAfter7d = (await readReport(dodoCapLast + sevenDays + 1)).channels.find(c => c.provider === 'dodo')
  assert.equal(dodoAfter7d.status, 'check_config', 'Real D1: at 7d+1s silence, per-buyer cap lifts (16 raw >= 10)')

  await d1.batch(
    [1, 2, 3, 4].map(idx =>
      seedOrder(`ord-d1-cap-b${idx}-b`, capBuyers[idx].a, capBuyers[idx].u, 'dodo', dodoCapLast + 1200 + idx * 30),
    ),
  )
  const dodoCapped10Rep = await readReport(dodoCapNow)
  const dodoCapped10 = dodoCapped10Rep.channels.find(c => c.provider === 'dodo')
  assert.equal(dodoCapped10.status, 'check_config', 'Real D1: 5 buyers x 2 pages = capped 10 must trigger check_config')

  // 9. Confirm zero ledger or order state mutations happened on real D1.
  const chargesCount = await d1.prepare('SELECT COUNT(*) AS n FROM starter_charges').first()
  const ledgerCount = await d1.prepare('SELECT COUNT(*) AS n FROM starter_credit_ledger').first()
  const orderRow = await d1.prepare("SELECT status FROM starter_orders WHERE id = 'ord-d1-stripe'").first()
  assert.equal(Number(chargesCount.n), 0)
  assert.equal(Number(ledgerCount.n), 0)
  assert.equal(orderRow.status, 'open')
})
