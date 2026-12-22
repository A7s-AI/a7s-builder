import assert from 'node:assert/strict'
import { existsSync, globSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import { createAdminOperationRegistry } from '../../src/admin/operations/index.ts'
import type { AdminDatabase, AdminPrincipal } from '../../src/admin/control-plane/contracts.ts'
import { emailFingerprint } from '../../src/commerce/accounts.ts'
import {
  adminAdjustAccountCredits,
  adminBanOrUnbanUser,
  adminSetUserPassword,
  getAdminFunnel,
  getAdminOverview,
  listAdminUsers,
} from '../../src/commerce/admin-service.ts'
import { commerceAdminOperations } from '../../src/commerce/admin-operations.ts'
import { applyEvent, registerPaymentLifecycleHooks, type PaymentAdapter } from '../../src/commerce/billing.ts'
import { buildDirectGrantSubscriptionRef, grantPlanToAccount } from '../../src/commerce/direct-grant.ts'
import { executeProactiveRefund, REFUND_CLAIM_TIMEOUT_SECONDS } from '../../src/commerce/refund-claim.ts'
import { createSupportTicket, replyAdminSupportTicket } from '../../src/commerce/support.ts'
import { availableCredits, reserveTask } from '../../src/commerce/tasks.ts'
import { VIEW_AS_EXIT_PATH, VIEW_AS_START_PATH, VIEW_AS_STATUS_PATH } from '../../src/kernel/view-as-guard.ts'
import { mediaAdminOperations } from '../../src/media/admin-jobs.ts'
import { host, registration, statsDouble } from '../../tests/admin-stats.ts'
import { fixture, seedIdentity, setting } from './fixture.ts'

const superOwner: AdminPrincipal = {
  kind: 'human_owner',
  actorId: 'owner:test',
  userId: 'owner-user',
  roles: ['super_admin'],
  capabilities: new Set(['*']),
  authMethod: 'account_session',
  isEnvOwner: true,
}

test('local dashboard reads never fetch analytics and the legacy overview still returns the report', async t => {
  const { sqlite, db, env } = fixture()
  t.after(() => sqlite.close())
  await seedIdentity(sqlite, 'overview')
  const registry = createAdminOperationRegistry(commerceAdminOperations)
  const operation = registry.get('analytics.overview.get')!
  assert.equal(operation.capability, 'admin.analytics.read')
  assert.equal(registry.get('analytics.report.get')?.capability, operation.capability)
  const calls: string[] = []
  const configured = { ...env, A7S_DOMAIN: host, A7S_SITE_ID: registration.id, A7S_STATS_API_KEY: crypto.randomUUID() }
  const adminDb = db as unknown as AdminDatabase
  const fetchImpl = statsDouble('', url => calls.push(url.pathname))
  const now = Math.floor(Date.now() / 1000)
  const { output } = await operation.parseAndRun({ days: 7, localOnly: true }, {
    requestId: 'overview-local', principal: superOwner, channel: 'web', env: configured,
    db: adminDb, environment: 'test', origin: 'https://starter.example.test', nowEpoch: now,
    fetch: fetchImpl, markAuditWritten() {},
  })
  const local = output as Awaited<ReturnType<typeof getAdminOverview>>
  assert.equal(calls.length, 0)
  assert.equal(local.kpis.totalUsers, 1)
  assert.equal(local.nextSteps.some(step => step.id === 'setup_a7s'), false)
  const legacy = await getAdminOverview(adminDb, configured, 'test', 7, fetchImpl, now)
  assert.deepEqual(local.kpis, legacy.kpis)
  assert.deepEqual(local.series, legacy.series)
  assert.equal(legacy.a7s.status, 'ok')
  assert.ok('previous' in legacy.a7s && legacy.a7s.previous.from)
  assert.ok('sections' in legacy.a7s)
  assert.equal((legacy.a7s.sections.previous as { visitors: number }).visitors, 847)
  assert.ok(calls.includes('/api/sites'))
})

test('the local funnel skips analytics and keeps legacy counts and direct filters compatible', async t => {
  const { sqlite, db, env } = fixture()
  t.after(() => sqlite.close())
  const { context } = await seedIdentity(sqlite, 'funnel-local')
  sqlite.prepare('INSERT INTO starter_user_attributions(user_id, created_at) VALUES (?, unixepoch())').run(context.userId)
  const operation = createAdminOperationRegistry(commerceAdminOperations).get('analytics.funnel.get')!
  assert.equal(operation.capability, 'admin.analytics.read')
  const calls: string[] = []
  const run = async (input: Record<string, unknown>) => {
    const { output } = await operation.parseAndRun({ days: 7, ...input }, {
      requestId: 'funnel-local', principal: superOwner, channel: 'web',
      env: { ...env, A7S_DOMAIN: host, A7S_SITE_ID: registration.id, A7S_STATS_API_KEY: crypto.randomUUID() },
      db: db as unknown as AdminDatabase, environment: 'test', origin: 'https://starter.example.test',
      nowEpoch: Math.floor(Date.now() / 1000), fetch: statsDouble('', url => calls.push(url.pathname)), markAuditWritten() {},
    })
    return output as Awaited<ReturnType<typeof getAdminFunnel>>
  }
  const local = await run({ localOnly: true })
  assert.deepEqual(local.steps.map(step => step.count), [null, 1, 0, 0, 0])
  assert.equal(local.steps[1].conversionFromPrevPct, null)
  const direct = await run({ utm_source: '' })
  assert.equal(direct.steps[0].count, null)
  assert.deepEqual(calls, [])
  const legacy = await run({})
  assert.equal(legacy.steps[0].count, 1022)
  assert.equal(legacy.steps[1].conversionFromPrevPct, 0.1)
  assert.deepEqual(legacy.breakdown, local.breakdown)
  assert.deepEqual(legacy.facets, local.facets)
  assert.equal(calls.filter(path => path === '/api/sites').length, 1)
})

test('direct plan grant writes deterministic non-null subscription_ref passing 0008 triggers, extends same SKU, and blocks conflicts', async () => {
  const { sqlite, db, env } = fixture()
  const adminDb = db as unknown as AdminDatabase
  const user = await seedIdentity(sqlite, 'grant-user')
  const proSub = setting({ sku: 'pro-monthly', kind: 'subscription', units: 500, amount: 2900, interval: 'monthly' })
  const maxSub = setting({ sku: 'max-monthly', kind: 'subscription', units: 1500, amount: 7900, interval: 'monthly', refs: { stripe: 'price_max', dodo: 'pdt_max', waffo: 'PROD_max' } })
  env.COMMERCE_CATALOG = JSON.stringify({ defaultProvider: 'stripe', products: [proSub, maxSub] })

  const t0 = Math.floor(Date.now() / 1000) - 60
  const first = await grantPlanToAccount(adminDb, env, 'test', superOwner, {
    accountId: user.context.accountId,
    sku: 'pro-monthly',
    periods: 1,
    reason: 'Beta partner onboarding',
  }, t0)

  assert.equal(first.ok, true)
  assert.equal(first.subscriptionRef, buildDirectGrantSubscriptionRef(user.context.accountId, 'pro-monthly'))
  assert.equal(first.grantedUnits, 500)
  // Credits must be immediately spendable (proves 0008 non-null subscription_ref + active service window match!).
  assert.equal((await availableCredits(db, user.context)).units, 500)

  // Same SKU direct grant seamlessly extends without overlap.
  const ext = await grantPlanToAccount(adminDb, env, 'test', superOwner, {
    accountId: user.context.accountId,
    sku: 'pro-monthly',
    periods: 2,
    reason: 'Extension reward',
  }, t0 + 60)
  assert.equal(ext.extended, true)
  assert.equal(ext.orderId, first.orderId)
  assert.equal(ext.startsAt, first.expiresAt)

  // Different SKU while direct subscription is active returns 409 different_plan.
  await assert.rejects(
    grantPlanToAccount(adminDb, env, 'test', superOwner, {
      accountId: user.context.accountId,
      sku: 'max-monthly',
      periods: 1,
      reason: 'Wrong tier switch',
    }, t0 + 120),
    err => Boolean(err && typeof err === 'object' && 'code' in err && err.code === 'different_plan' && 'status' in err && err.status === 409),
  )

  // Re-granting the same SKU AFTER expiry cleanly reactivates the existing order instead of failing UNIQUE constraint.
  const afterExpiry = (ext.expiresAt ?? t0) + 3600
  const reactivated = await grantPlanToAccount(adminDb, env, 'test', superOwner, {
    accountId: user.context.accountId,
    sku: 'pro-monthly',
    periods: 1,
    reason: 'Post-expiry reactivation',
  }, afterExpiry)
  assert.equal(reactivated.ok, true)
  assert.equal(reactivated.orderId, first.orderId)
  assert.equal(reactivated.extended, false)

  // Direct-granted revenue must be strictly excluded from paid overview KPIs.
  const overview = await getAdminOverview(adminDb, env as unknown as Record<string, unknown>, 'test', 30, fetch, t0 + 120)
  assert.equal(overview.kpis.activePaidSubscriptions, 0)
  assert.equal(overview.kpis.revenueByCurrency.length, 0)
  sqlite.close()
})

test('proactive refund enforces 5-minute claim lock, reuses applyEvent single-batch reclaim, and warns when credits were spent', async () => {
  const { sqlite, db, env } = fixture()
  const adminDb = db as unknown as AdminDatabase
  const user = await seedIdentity(sqlite, 'refund-user')
  const pack = setting({ sku: 'pack-100', kind: 'pack', units: 100, amount: 1500 })
  env.COMMERCE_CATALOG = JSON.stringify({ defaultProvider: 'stripe', products: [pack] })

  const nowSec = Math.floor(Date.now() / 1000)
  sqlite.prepare(`
    INSERT INTO starter_orders(id, account_id, buyer_id, request_key, provider, environment, sku, product_ref, kind, units, minor_amount, currency, status, created)
    VALUES ('ord-ref-1', ?, ?, 'rk-ref-1', 'stripe', 'test', 'pack-100', 'price_pack', 'pack', 100, 1500, 'USD', 'paid', ?)
  `).run(user.context.accountId, user.context.userId, nowSec)
  sqlite.prepare(`
    INSERT INTO starter_charges(id, order_id, provider, environment, payment_ref, cycle_ref, minor_amount, currency, units)
    VALUES ('chg-ref-1', 'ord-ref-1', 'stripe', 'test', 'pi_ref_1', 'one', 1500, 'USD', 100)
  `).run()
  sqlite.prepare('INSERT INTO starter_credit_batches(id, account_id, units, starts) VALUES (?, ?, 100, ?)').run(
    'chg-ref-1',
    user.context.accountId,
    nowSec - 10,
  )

  // Spend 30 credits before refunding so partialReclaimWarning triggers.
  const hold = await reserveTask(db, user.context, { taskKey: 'spend-before-refund-1', inputHash: 'a'.repeat(64), units: 30 })
  sqlite.prepare("UPDATE starter_tasks SET state = 'spent', completed = unixepoch() WHERE id = ?").run(hold.task.id)

  // Simulate a stale crashed claim older than 5 minutes -> must be safely reclaimable.
  sqlite.prepare(`
    INSERT INTO starter_order_refund_claims(charge_id, order_id, provider, environment, idempotency_key, status, actor, reason, created_at, updated_at)
    VALUES ('chg-ref-1', 'ord-ref-1', 'stripe', 'test', 'starter-refund-chg-ref-1', 'in_progress', 'owner:old', 'crashed', ?, ?)
  `).run(nowSec - REFUND_CLAIM_TIMEOUT_SECONDS - 60, nowSec - REFUND_CLAIM_TIMEOUT_SECONDS - 10)

  let refundCalls = 0
  const fakeStripe: PaymentAdapter = {
    async create() { return { id: 'cs_1', url: 'https://checkout.stripe.com/1' } },
    async read() { return { eventId: 'evt_1' } },
    async portal() { return 'https://billing.stripe.com/1' },
    async refund(input) {
      refundCalls += 1
      assert.equal(input.idempotencyKey, 'starter-refund-chg-ref-1')
      return { refundRef: 're_admin_1', status: 'succeeded' }
    },
  }

  const res = await executeProactiveRefund(
    adminDb,
    env,
    'test',
    { stripe: fakeStripe },
    superOwner,
    { orderId: 'ord-ref-1', reason: 'Customer requested full refund' },
    nowSec,
  )

  assert.equal(refundCalls, 1)
  assert.equal(res.status, 'succeeded')
  assert.equal(res.reclaimedUnits, 70)
  assert.equal(res.spentUnits, 30)
  assert.ok(res.partialReclaimWarning?.includes('30 credits'))
  assert.equal((await availableCredits(db, user.context)).units, 0)

  // Re-running is idempotent and does NOT call upstream again.
  const replay = await executeProactiveRefund(
    adminDb,
    env,
    'test',
    { stripe: fakeStripe },
    superOwner,
    { orderId: 'ord-ref-1', reason: 'Duplicate click' },
    nowSec + 5,
  )
  assert.equal(replay.idempotent, true)
  assert.equal(refundCalls, 1)
  sqlite.close()
})

test('support tickets store NULL reply email without master key, encrypt with master key, and dispatch localized reply mail', async () => {
  const { sqlite, db, env, passwordless } = fixture()
  const adminDb = db as unknown as AdminDatabase
  const user = await seedIdentity(sqlite, 'ticket-user')

  // Case A: Without RUNTIME_CONFIG_MASTER_KEY -> reply_email_encrypted MUST be NULL.
  const noKeyTicket = await createSupportTicket(db, env as unknown as Record<string, unknown>, user.context, {
    subject: 'Missing master key ticket',
    body: 'Please verify plaintext email is never saved.',
    replyEmail: 'secret-user@example.test',
    language: 'zh',
  })
  const noKeyRow = sqlite
    .prepare('SELECT reply_email_encrypted FROM starter_support_tickets WHERE id = ?')
    .get(noKeyTicket.ticketId) as { reply_email_encrypted: string | null }
  assert.equal(noKeyRow.reply_email_encrypted, null)

  // Case B: With >=32-char master key -> encrypted ciphertext stored & decrypted on admin reply to send 8-lang mail
  // while stripping CRLF injection sequences from ticket subjects.
  const secureEnv = { ...env, RUNTIME_CONFIG_MASTER_KEY: 'k'.repeat(48) }
  const encryptedTicket = await createSupportTicket(db, secureEnv as unknown as Record<string, unknown>, user.context, {
    subject: 'Billing question\r\nBcc: attacker@evil.test',
    body: 'When does my cycle renew?',
    replyEmail: 'customer@example.test',
    language: 'zh',
  })
  const encRow = sqlite
    .prepare('SELECT reply_email_encrypted, subject FROM starter_support_tickets WHERE id = ?')
    .get(encryptedTicket.ticketId) as { reply_email_encrypted: string | null; subject: string }
  assert.ok(encRow.reply_email_encrypted && !encRow.reply_email_encrypted.includes('customer@example.test'))
  assert.equal(/[\r\n]/.test(encRow.subject), false)

  const reply = await replyAdminSupportTicket(adminDb, secureEnv as unknown as Record<string, unknown>, superOwner, {
    ticketId: encryptedTicket.ticketId,
    body: 'Your subscription renews on the 1st of next month.',
    status: 'resolved',
  })
  assert.equal(reply.emailNotified, true)
  assert.equal(passwordless.length, 1)
  assert.equal(passwordless[0].to, 'customer@example.test')
  assert.match(passwordless[0].subject, /你的客服工单收到了新回复/)
  assert.equal(/[\r\n]/.test(passwordless[0].subject), false)
  sqlite.close()
})

test('password reset revokes sessions, single-query user list aggregates balances, and funnel distinguishes empty vs unfiltered', async () => {
  const { sqlite, db, env } = fixture()
  const adminDb = db as unknown as AdminDatabase
  const userA = await seedIdentity(sqlite, 'funnel-a')
  const userB = await seedIdentity(sqlite, 'funnel-b')

  sqlite.prepare("INSERT INTO starter_user_attributions(user_id, utm_source, country, locale, created_at) VALUES (?, 'google', 'US', 'en', unixepoch())")
    .run(userA.context.userId)
  sqlite.prepare("INSERT INTO starter_user_attributions(user_id, utm_source, country, locale, created_at) VALUES (?, NULL, 'JP', 'ja', unixepoch())")
    .run(userB.context.userId)

  // Credit adjustment + single-query list balance check.
  const adj = await adminAdjustAccountCredits(adminDb, 'test', superOwner, {
    accountId: userA.context.accountId,
    delta: 250,
    reason: 'Welcome bonus',
    requestId: 'req-adjust-0001',
  })
  assert.equal(adj.balanceAfter, 250)

  const listed = await listAdminUsers(adminDb, env, 'test', { page: 1, pageSize: 20 })
  const foundA = listed.items.find(u => u.userId === userA.context.userId)
  assert.equal(foundA?.balance, 250)

  // Funnel distinguishes unfiltered (2 signups) vs explicit empty string utm_source='' (1 direct signup),
  // enforces strict causal 5-step ordering, and returns per-dimension conversion breakdown.
  const allFunnel = await getAdminFunnel(
    adminDb,
    env as unknown as Record<string, unknown>,
    'test',
    { days: 30, groupBy: 'utm_source' },
    fetch,
  )
  assert.deepEqual(
    allFunnel.steps.map(s => s.key),
    ['visitors', 'signups', 'active', 'checkouts', 'paid'],
  )
  assert.equal(allFunnel.steps.find(s => s.key === 'signups')?.count, 2)
  assert.equal(allFunnel.groupBy, 'utm_source')
  assert.ok(allFunnel.breakdown.some(row => row.value === 'google' && row.signups === 1))
  assert.ok(allFunnel.breakdown.some(row => row.value === '' && row.signups === 1))
  const directFunnel = await getAdminFunnel(adminDb, env as unknown as Record<string, unknown>, 'test', { days: 30, utm_source: '' }, fetch)
  assert.equal(directFunnel.steps.find(s => s.key === 'signups')?.count, 1)

  // Admin password reset revokes all active sessions.
  assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM starter_sessions WHERE user_id = ?').get(userA.context.userId) as { n: number }).n, 1)
  await adminSetUserPassword(adminDb, superOwner, {
    userId: userA.context.userId,
    newPassword: 'StrongPassword99',
    reason: 'Verified owner password rescue',
  })
  assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM starter_sessions WHERE user_id = ?').get(userA.context.userId) as { n: number }).n, 0)

  // Ban + Unban works cleanly.
  await adminBanOrUnbanUser(adminDb, superOwner, { userId: userB.context.userId, action: 'ban', reason: 'Abuse check' })
  await adminBanOrUnbanUser(adminDb, superOwner, { userId: userB.context.userId, action: 'unban', reason: 'Cleared' })

  // Verify commerceAdminOperations registers cleanly into the shared control plane with zero conflicts & canonical mcpNames.
  const registry = createAdminOperationRegistry(commerceAdminOperations)
  assert.ok(registry.listAll().length >= 35)
  for (const op of registry.listAll()) {
    assert.equal(op.mcpName, op.id.replaceAll('.', '_'))
  }
  sqlite.close()
})

test('configured A7S_OWNER_EMAIL root owner is strictly protected from lower-privileged RBAC password reset and ban', async () => {
  const { sqlite, db, env } = fixture()
  const adminDb = db as unknown as AdminDatabase
  const rootOwnerUser = await seedIdentity(sqlite, 'root-owner')
  const otherUser = await seedIdentity(sqlite, 'other-user')
  const ownerEmail = 'founder@example.test'
  const ownerEnv = { ...env, A7S_OWNER_EMAIL: ownerEmail }
  const ownerHash = (await emailFingerprint(ownerEnv, ownerEmail))!

  // Root owner is ONLY configured via A7S_OWNER_EMAIL (zero rows in starter_admin_user_roles).
  sqlite.prepare('UPDATE starter_users SET login_hash = ? WHERE id = ?').run(ownerHash, rootOwnerUser.context.userId)

  const rbacSupportAdmin: AdminPrincipal = {
    kind: 'human_rbac',
    actorId: 'rbac:u-support',
    userId: 'u-support',
    roles: ['support'],
    capabilities: new Set(['admin.access', 'admin.users.read', 'admin.passwords.reset', 'admin.users.ban']),
    authMethod: 'account_session',
    isEnvOwner: false,
  }

  // Lower-privileged RBAC admin MUST NOT reset Root Owner password or ban Root Owner.
  await assert.rejects(
    adminSetUserPassword(
      adminDb,
      rbacSupportAdmin,
      { userId: rootOwnerUser.context.userId, newPassword: 'HijackedPassword99', reason: 'Attempted takeover' },
      ownerEnv,
    ),
    err => Boolean(err && typeof err === 'object' && 'code' in err && err.code === 'root_owner_protected'),
  )
  await assert.rejects(
    adminBanOrUnbanUser(
      adminDb,
      rbacSupportAdmin,
      { userId: rootOwnerUser.context.userId, action: 'ban', reason: 'Attempted lockout' },
      ownerEnv,
    ),
    err => Boolean(err && typeof err === 'object' && 'code' in err && err.code === 'root_owner_protected'),
  )

  // Even a non-env super_admin cannot reset or ban the configured env Root Owner.
  const dbSuperAdmin: AdminPrincipal = {
    kind: 'human_rbac',
    actorId: 'rbac:u-db-super',
    userId: 'u-db-super',
    roles: ['super_admin'],
    capabilities: new Set(['*']),
    authMethod: 'account_session',
    isEnvOwner: false,
  }
  await assert.rejects(
    adminSetUserPassword(
      adminDb,
      dbSuperAdmin,
      { userId: rootOwnerUser.context.userId, newPassword: 'OtherSuperPassword99', reason: 'Non-env super attempt' },
      ownerEnv,
    ),
    err => Boolean(err && typeof err === 'object' && 'code' in err && err.code === 'root_owner_protected'),
  )
  await assert.rejects(
    adminBanOrUnbanUser(
      adminDb,
      superOwner,
      { userId: rootOwnerUser.context.userId, action: 'ban', reason: 'Even owner cannot ban root owner' },
      ownerEnv,
    ),
    err => Boolean(err && typeof err === 'object' && 'code' in err && err.code === 'root_owner_protected'),
  )

  // Env root owner CAN reset their own password.
  const okPw = await adminSetUserPassword(
    adminDb,
    superOwner,
    { userId: rootOwnerUser.context.userId, newPassword: 'OwnerValidPassword99', reason: 'Self rotation' },
    ownerEnv,
  )
  assert.equal(okPw.ok, true)

  // IDOR check on users.plan.grant: passing another user's accountId must be rejected with 403 account_user_mismatch.
  const grantOp = commerceAdminOperations.find(op => op.id === 'users.plan.grant')!
  const pack = setting({ sku: 'pack-100', kind: 'pack', units: 100, amount: 1500 })
  ownerEnv.COMMERCE_CATALOG = JSON.stringify({ defaultProvider: 'stripe', products: [pack] })
  await assert.rejects(
    grantOp.parseAndRun(
      {
        id: rootOwnerUser.context.userId,
        accountId: otherUser.context.accountId,
        sku: 'pack-100',
        periods: 1,
        reason: 'IDOR attempt',
      },
      {
        principal: superOwner,
        env: ownerEnv as unknown as Record<string, unknown>,
        db: adminDb,
        waitlistDb: null,
        mediaDb: null,
        environment: 'test',
        channel: 'web',
        nowEpoch: Math.floor(Date.now() / 1000),
      },
    ),
    err => Boolean(err && typeof err === 'object' && 'code' in err && err.code === 'account_user_mismatch' && 'status' in err && err.status === 403),
  )

  // PaymentLifecycleHooks register async notification promises with waitUntil in applyEvent.
  const waitUntilPromises: Promise<unknown>[] = []
  let hookResolved = false
  const unregister = registerPaymentLifecycleHooks({
    async onReviewCreated() {
      await Promise.resolve()
      hookResolved = true
    },
  })
  try {
    await applyEvent(
      db,
      ownerEnv,
      'stripe',
      'test',
      'evt_waituntil_review_1',
      { type: 'review', reason: 'manual_check' },
      undefined,
      p => {
        waitUntilPromises.push(p)
      },
    )
    assert.ok(waitUntilPromises.length >= 1)
    await Promise.all(waitUntilPromises)
    assert.equal(hookResolved, true)
  } finally {
    unregister()
  }

  sqlite.close()
})

// Run ADMIN_HTTP_TRACE=1 pnpm test:commerce in the full generated project for a call-site report.
// Like server.ts, load the real operations, including Marketing only when installed.
const marketing = existsSync('src/marketing')
const marketingAdminOperations = marketing
  ? (await import(new URL('../../src/marketing/admin-operations.ts', import.meta.url).href)).marketingAdminOperations
  : []
const registry = createAdminOperationRegistry([
  ...commerceAdminOperations, ...marketingAdminOperations, ...mediaAdminOperations,
])

// These requests are dispatched before (or outside) AdminOperationRegistry.matchHttp.
// Keep exceptions narrow: a new method or an unknown path in these namespaces must fail.
function directHandler(method: string, path: string) {
  const key = `${method} ${path}`
  if (key === 'GET /api/admin/session' || key === 'GET /api/admin/analytics') return 'http-adapter.ts'
  if ([`POST ${VIEW_AS_START_PATH}`, `POST ${VIEW_AS_EXIT_PATH}`, `GET ${VIEW_AS_STATUS_PATH}`].includes(key)) {
    return 'view-as-guard.ts'
  }
  if (/^GET \/api\/owner\/(agent\/operations|executions)$/.test(key)) return 'control-plane/http.ts'
  if (/^(GET|POST) \/api\/owner\/agents(\/param\/keys)?$/.test(key) ||
      /^PATCH \/api\/owner\/agents\/param$/.test(key) ||
      /^POST \/api\/owner\/agents\/param\/(disable|enable|keys\/param\/revoke)$/.test(key) ||
      key === 'GET /api/owner/approvals' || /^POST \/api\/owner\/approvals\/param\/(approve|reject)$/.test(key)) {
    return 'owner-plane.ts'
  }
  if (key === 'GET /api/owner/directory' || /^POST \/api\/owner\/directory\/(ban|credits|reviews\/resolve)$/.test(key)) {
    return 'commerce/directory.ts'
  }
  if (key === 'GET /api/commerce/status' || key === 'GET /api/commerce/support-context') {
    return 'commerce/worker.ts (site UI)'
  }
}

function location(node: ts.Node) {
  const file = node.getSourceFile()
  return `${file.fileName}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
}

function requestMethod(options?: ts.Expression) {
  if (!options) return 'GET'
  assert(ts.isObjectLiteralExpression(options), 'dynamic request options')
  let method = 'GET'
  for (const prop of options.properties) {
    assert(!ts.isSpreadAssignment(prop) && !ts.isComputedPropertyName(prop.name), 'dynamic option keys')
    if (prop.name.getText().replace(/['"]/g, '') !== 'method') continue
    assert(ts.isPropertyAssignment(prop) && ts.isStringLiteralLike(prop.initializer), 'dynamic method')
    method = prop.initializer.text
  }
  return method
}

function callsIn(file: ts.SourceFile) {
  const calls: ts.CallExpression[] = []
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) calls.push(node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return calls
}

// Resolve local forwarding parameters (fetchLocalMetrics, legacy directory mutate),
// encoded identifiers and typed action unions. Never guess an unknown action is an ID.
function pathsFor(expr: ts.Expression, checker: ts.TypeChecker, calls: ts.CallExpression[], depth = 0): string[] {
  assert(depth < 10, 'recursive URL expression')
  const resolve = (part: ts.Expression) => pathsFor(part, checker, calls, depth + 1)
  if (ts.isStringLiteralLike(expr)) return [expr.text]
  if (ts.isCallExpression(expr) && expr.expression.getText() === 'encodeURIComponent') return ['param']
  if (ts.isConditionalExpression(expr)) return [...resolve(expr.whenTrue), ...resolve(expr.whenFalse)]
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return resolve(expr.left).flatMap(left => /[?#]/.test(left) ? [left] : resolve(expr.right).map(right => left + right))
  }
  if (ts.isTemplateExpression(expr)) {
    let paths = [expr.head.text]
    for (const span of expr.templateSpans) {
      paths = paths.flatMap(path => /[?#]/.test(path) ? [path] :
        resolve(span.expression).map(value => path + value + span.literal.text))
    }
    return paths
  }
  const type = checker.getTypeAtLocation(expr)
  const variants = type.isUnion() ? type.types : [type]
  if (variants.every(t => t.isStringLiteral())) return variants.map(t => t.value)
  const declaration = checker.getSymbolAtLocation(expr)?.valueDeclaration
  if (declaration && ts.isParameter(declaration) && ts.isFunctionDeclaration(declaration.parent)) {
    const fn = declaration.parent
    const index = fn.parameters.indexOf(declaration)
    const callers = calls.filter(call => checker.getSymbolAtLocation(call.expression)?.valueDeclaration === fn)
    assert(callers.length, `no callers for ${fn.name?.text}`)
    return callers.flatMap(call => resolve(call.arguments[index]!))
  }
  throw new Error(`unresolved URL part ${expr.getText()}`)
}

function match(method: string, raw: string): { kind: 'direct' | 'registered'; target: string } {
  const url = new URL(raw, 'https://local.test')
  assert.equal(url.origin, 'https://local.test')
  const path = url.pathname
  const direct = directHandler(method, path)
  if (direct) return { kind: 'direct', target: direct }
  const matched = registry.matchHttp(method, path)
  if (matched) return { kind: 'registered', target: matched.spec.http.path }
  const methods = new Set(registry.listAll().map(op => op.http.method))
  const allowed = [...methods].filter(candidate => registry.matchHttp(candidate, path))
  throw new Error(allowed.length ? 'expected ' + allowed.join('/') : 'unregistered path')
}

test('admin UI requests match the installed HTTP operations and explicit non-registry handlers', t => {
  const files = globSync([
    'src/routes/admin/**/*.{ts,tsx,js}', 'src/admin/ui/**/*.{ts,tsx,js}', 'src/components/**/*.{ts,tsx,js}',
    'src/lib/**/*.{ts,tsx,js}', 'src/hooks/**/*.{ts,tsx,js}',
    'src/admin/client.js', 'src/commerce/directory.js',
  ]).sort()
  const program = ts.createProgram(files, { allowJs: true, noResolve: true, types: [], jsx: ts.JsxEmit.ReactJSX })
  assert.deepEqual(program.getSyntacticDiagnostics().map(d => d.messageText), [])
  const checker = program.getTypeChecker()
  const problems: string[] = []
  const counts = { sites: 0, registered: 0, direct: 0, uninstalled: 0, unresolved: 0, unmatched: 0 }
  const routes = new Set<string>()
  let transport = 0
  for (const name of files) {
    const file = program.getSourceFile(name)!
    const calls = callsIn(file)
    for (const call of calls) {
      const imported = checker.getSymbolAtLocation(call.expression)?.declarations?.[0]
      const callee = imported && ts.isImportSpecifier(imported) && imported.propertyName
        ? imported.propertyName.text : call.expression.getText()
      if (!/(^|\.)(adminFetch|fetch)$/.test(callee)) continue
      const [url, options] = call.arguments
      // adminFetch is the transport for the calls checked below, not a separate endpoint.
      if (name === 'src/admin/ui/api.ts' && callee === 'fetch') {
        assert.equal(url.getText(), 'url.pathname + url.search')
        assert.match(options!.getText(), /^\{\s*method,/)
        assert.match(file.text, /const method = options\.method \?\? 'GET'/)
        assert.match(file.text, /const url = new URL\(path,/)
        transport++
        continue
      }
      const site = location(call)
      counts.sites++
      try {
        const method = requestMethod(options)
        for (const raw of pathsFor(url, checker, calls)) {
          const description = `${site} ${method} ${raw}`
          if (!marketing && /^src\/routes\/admin\/(categories|posts|waitlist)\.tsx$/.test(name) &&
              /^\/api\/admin\/(blog|waitlist)(\/|$)/.test(raw)) {
            counts.uninstalled++
            t.diagnostic(description + ' -> Marketing not installed')
            continue
          }
          try {
            const { kind, target } = match(method, raw)
            counts[kind]++
            if (kind === 'registered') routes.add(method + ' ' + target)
            if (process.env.ADMIN_HTTP_TRACE || kind === 'direct') t.diagnostic(description + ' -> ' + target)
          } catch (error) {
            counts.unmatched++
            problems.push(description + ' ' + String(error))
          }
        }
      } catch (error) {
        counts.unresolved++
        problems.push(site + ' ' + String(error))
      }
    }
  }
  t.diagnostic(JSON.stringify({ ...counts, distinct: routes.size, registry: registry.listAll().length }))
  assert.equal(transport, 1)
  assert.deepEqual(problems, [])
  assert(routes.has('PATCH /api/admin/tickets/:id'))
})

test('admin HTTP checks distinguish methods, nested paths and query strings', () => {
  assert.equal(match(requestMethod(), '/api/admin/users/param/timeline?page=1').target, '/api/admin/users/:id/timeline')
  assert.throws(() => match('PUT', '/api/admin/tickets/param'), /expected GET\/PATCH/)
  assert.throws(() => match('PATCH', '/api/admin/tickets/param/status'), /unregistered path/)
})
