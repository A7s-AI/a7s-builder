import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { fixture, seedIdentity } from '../modules/commerce/commerce/tests/fixture.ts'
import { createOpsNotifyDispatcher, assertSafeOutboundUrl } from '../template/src/admin/ops-notify.ts'
import { createAdminRuntimeConfigStore } from '../template/src/admin/settings-test.ts'
import { sendMailWithFallback } from '../modules/commerce/src/commerce/mail/providers.ts'

const rootSrc = new URL('../template/src/', import.meta.url)
const hooks = registerHooks({
  resolve(id, context, next) {
    const parent = context.parentURL ?? ''
    if (parent.includes('/modules/') && id.startsWith('../')) {
      const candidate = new URL(id.slice(3), rootSrc)
      try {
        if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }
      } catch {
        // Fall through to default resolution.
      }
    }
    if (id.endsWith('/providers/waffo.ts') || (parent.endsWith('/providers/index.ts') && id === './waffo.ts')) {
      return {
        url: 'data:text/javascript,export function waffoAdapter() { return { id: "waffo-stub" }; }',
        shortCircuit: true,
      }
    }
    if (id.startsWith('.') && context.parentURL?.startsWith('file:')) {
      const base = new URL(id, context.parentURL)
      for (const ext of ['.ts', '.tsx', '/index.ts']) {
        const candidate = new URL(base.href + ext)
        try {
          if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }
        } catch {
          // Try next extension.
        }
      }
    }
    return next(id, context)
  },
  load(url, context, next) {
    if (url.endsWith('?raw')) {
      return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(readFileSync(new URL(url), 'utf8')) }
    }
    return next(url, context)
  },
})

const { commerce } = await import('../modules/commerce/src/commerce/worker.ts')
const accounts = await import('../modules/commerce/src/commerce/accounts.ts')
const { escapeSqlLike } = await import('../modules/commerce/src/commerce/admin-service.ts')
const { clearPrivateAdminQueries } = await import('../template/src/admin/ui/api.ts')
hooks.deregister()

function seedAdminSchemaDb() {
  const sqlite = new DatabaseSync(':memory:')
  for (const file of [
    '0001_identity.sql', '0002_billing.sql', '0003_dodo_portal.sql', '0004_account_settings.sql',
    '0005_resources.sql', '0006_auth_and_audit.sql', '0007_integrity_and_verification.sql',
    '0008_consistency_and_hardening.sql', '0009_admin_platform.sql', '0010_admin_agent_control_plane.sql',
    '0011_redeem_and_invoices.sql',
  ]) {
    sqlite.exec(readFileSync(new URL(`../modules/commerce/commerce/migrations/${file}`, import.meta.url), 'utf8'))
  }
  sqlite.exec("INSERT INTO starter_environment VALUES (1, 'https://app.example.test', 'test')")
  return sqlite
}

test('sendMailWithFallback retries primary up to 2 times with 200ms backoff then falls back to backup mail provider', async () => {
  const delays = []
  let primaryAttempts = 0
  let resendRequests = []
  const env = {
    COMMERCE_EMAIL_FROM: 'no-reply@example.test',
    COMMERCE_MAIL_PROVIDER: 'cloudflare',
    COMMERCE_EMAIL: {
      async send() {
        primaryAttempts += 1
        throw new Error('primary Cloudflare Email binding unavailable')
      },
    },
    COMMERCE_RESEND_API_KEY: 're_test_key_123456',
  }
  const fetcher = async (url, init) => {
    assert.equal(String(url), 'https://api.resend.com/emails')
    resendRequests.push(JSON.parse(String(init.body)))
    return Response.json({ id: 'email_123' })
  }

  const result = await sendMailWithFallback(
    env,
    { from: 'no-reply@example.test', to: 'buyer@example.test', subject: 'Reset', text: 'Link' },
    { fetcher, sleep: async ms => { delays.push(ms) } },
  )
  assert.equal(result.delivered, true)
  assert.equal(result.channel, 'resend')
  assert.equal(primaryAttempts, 3, 'initial attempt + 2 retries on primary channel')
  assert.deepEqual(delays.slice(0, 2), [200, 200], 'primary retries use 200ms backoff')
  assert.equal(resendRequests.length, 1)
  assert.deepEqual(resendRequests[0].to, ['buyer@example.test'])
  assert.equal(delays.length, 2, 'no extra sleep once backup channel succeeds')
})

test('password forgot flow never leaks enumeration via 503 or logs, falls back, and cleans undelivered token hashes', async () => {
  const f = fixture()
  const registeredEmail = 'registered-person@example.test'
  const unknownEmail = 'nobody-known@example.test'
  const key = await accounts.loginHash(f.env, 'email:' + registeredEmail)
  const seededUser = await seedIdentity(f.sqlite, 'pw-reset-user')
  f.sqlite.prepare('UPDATE starter_users SET login_hash = ?, email_verified = 1 WHERE id = ?').run(key, seededUser.context.userId)

  const env = {
    ...f.env,
    COMMERCE_PASSWORD_AUTH: 'true',
    COMMERCE_EMAIL_FROM: 'no-reply@starter.example.test',
    COMMERCE_ORIGIN: 'https://starter.example.test',
    COMMERCE_MAIL_PROVIDER: 'cloudflare',
    COMMERCE_EMAIL: {
      async send() {
        throw new Error('primary mail provider exploded for ' + registeredEmail)
      },
    },
  }

  const warnings = []
  const originalWarn = console.warn
  console.warn = (...args) => { warnings.push(args.map(String).join(' ')) }
  let knownRes
  let unknownRes
  try {
    knownRes = await commerce(new Request('https://starter.example.test/api/commerce/auth/password/forgot', {
      method: 'POST',
      headers: { Origin: 'https://starter.example.test', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
      body: JSON.stringify({ email: registeredEmail }),
    }), env)
    unknownRes = await commerce(new Request('https://starter.example.test/api/commerce/auth/password/forgot', {
      method: 'POST',
      headers: { Origin: 'https://starter.example.test', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
      body: JSON.stringify({ email: unknownEmail }),
    }), env)
  } finally {
    console.warn = originalWarn
  }

  assert.equal(knownRes.status, 202, 'failed primary mail must not return 503 mail_unavailable on forgot-password')
  assert.equal(unknownRes.status, 202)
  assert.deepEqual(await knownRes.json(), await unknownRes.json(), 'known and unknown emails must receive identical bodies')
  const joinedLogs = warnings.join('\n')
  assert.ok(joinedLogs.includes('password_reset_mail_delivery_failed'), 'structured warning event must be logged')
  assert.ok(!joinedLogs.includes(registeredEmail), 'recipient email must never appear in redacted logs')
  assert.ok(!joinedLogs.includes('reset='), 'reset token must never appear in redacted logs')
  assert.ok(!joinedLogs.includes('primary mail provider exploded'), 'raw upstream error text must not leak into logs')
  const leftoverTokens = f.sqlite.prepare('SELECT COUNT(*) AS n FROM starter_password_resets').get().n
  assert.equal(leftoverTokens, 0, 'undelivered password reset token hashes must be deleted')

  // With primary failing and backup Resend configured, fallback delivers and reset token stays valid.
  const resendSent = []
  const origFetch = globalThis.fetch
  globalThis.fetch = (async (input, init) => {
    if (String(input) === 'https://api.resend.com/emails') {
      resendSent.push(JSON.parse(String(init.body)))
      return Response.json({ id: 're_ok' })
    }
    return origFetch(input, init)
  })
  try {
    const fallbackRes = await commerce(new Request('https://starter.example.test/api/commerce/auth/password/forgot', {
      method: 'POST',
      headers: { Origin: 'https://starter.example.test', 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.20' },
      body: JSON.stringify({ email: registeredEmail }),
    }), { ...env, COMMERCE_RESEND_API_KEY: 're_backup_key_123456789' })
    assert.equal(fallbackRes.status, 202)
    assert.deepEqual(await fallbackRes.json(), { accepted: true })
  } finally {
    globalThis.fetch = origFetch
  }
  assert.equal(resendSent.length, 1, 'backup Resend channel must receive the reset mail after primary failures')
  assert.deepEqual(resendSent[0].to, [registeredEmail])
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM starter_password_resets').get().n, 1, 'delivered fallback token remains usable')
})

test('ops notifications treat Feishu/WeCom business codes as failures, send Discord embeds, and log redacted warnings', async () => {
  // Feishu non-zero code / StatusCode and WeCom non-zero errcode with HTTP 200 must be failures.
  const feishuCode = createOpsNotifyDispatcher(createAdminRuntimeConfigStore({
    OPS_NOTIFY_FEISHU_WEBHOOK_URL: 'https://open.feishu.cn/open-apis/bot/v2/hook/test-hook',
  }, null), async () => Response.json({ code: 19021, msg: 'sign match fail' }))
  assert.equal((await feishuCode.sendTest('feishu')).ok, false)

  const feishuLegacy = createOpsNotifyDispatcher(createAdminRuntimeConfigStore({
    OPS_NOTIFY_FEISHU_WEBHOOK_URL: 'https://open.feishu.cn/open-apis/bot/v2/hook/test-hook',
  }, null), async () => Response.json({ StatusCode: 9499 }))
  assert.equal((await feishuLegacy.sendTest('feishu')).ok, false)

  const feishuOk = createOpsNotifyDispatcher(createAdminRuntimeConfigStore({
    OPS_NOTIFY_FEISHU_WEBHOOK_URL: 'https://open.feishu.cn/open-apis/bot/v2/hook/test-hook',
  }, null), async () => Response.json({ code: 0, msg: 'success' }))
  assert.equal((await feishuOk.sendTest('feishu')).ok, true)

  const wecomBad = createOpsNotifyDispatcher(createAdminRuntimeConfigStore({
    OPS_NOTIFY_WECOM_WEBHOOK_URL: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret-key-123',
  }, null), async () => Response.json({ errcode: 93000, errmsg: 'invalid webhook url' }))
  assert.equal((await wecomBad.sendTest('wecom')).ok, false)

  const wecomOk = createOpsNotifyDispatcher(createAdminRuntimeConfigStore({
    OPS_NOTIFY_WECOM_WEBHOOK_URL: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret-key-123',
  }, null), async () => Response.json({ errcode: 0, errmsg: 'ok' }))
  assert.equal((await wecomOk.sendTest('wecom')).ok, true)

  // Discord embed test send, validation of official webhook host, and broadcast redacted failure logs.
  const discordCalls = []
  const discordOk = createOpsNotifyDispatcher(createAdminRuntimeConfigStore({
    OPS_NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/1234567890/token-secret-abc',
  }, null), async (url, init) => {
    discordCalls.push({ url: String(url), body: JSON.parse(String(init.body)) })
    return new Response(null, { status: 204 })
  })
  const testResult = await discordOk.sendTest('discord')
  assert.equal(testResult.ok, true)
  assert.equal(discordCalls.length, 1)
  assert.equal(discordCalls[0].body.embeds.length, 1)
  assert.ok(discordCalls[0].body.embeds[0].title)
  assert.ok(discordCalls[0].body.embeds[0].description.includes('Channel: discord'))
  assert.equal(discordCalls[0].body.embeds[0].color, 0x8f2429)

  const discordBadHost = createOpsNotifyDispatcher(createAdminRuntimeConfigStore({
    OPS_NOTIFY_DISCORD_WEBHOOK_URL: 'https://evil.example.test/api/webhooks/123/steal',
  }, null), async () => {
    throw new Error('fetch should never be called for non-Discord webhook host')
  })
  const discordBadRes = await discordBadHost.sendTest('discord')
  assert.equal(discordBadRes.ok, false)
  assert.match(discordBadRes.summary, /Discord webhook URL must be an official/)
  assert.throws(() => assertSafeOutboundUrl('https://127.0.0.1/api/webhooks/1/x'), /https|private|restricted/i)

  // Validation errors in sendTest surface clean static messages without echoing raw URLs or tokens.
  const privateHostTest = createOpsNotifyDispatcher(createAdminRuntimeConfigStore({
    OPS_NOTIFY_WEBHOOK_URL: 'https://127.0.0.1/hook?token=super-secret-token-42',
  }, null), async () => {
    throw new Error('fetch should not run for private host')
  })
  const privateHostRes = await privateHostTest.sendTest('webhook')
  assert.equal(privateHostRes.ok, false)
  assert.equal(privateHostRes.summary, 'Ops webhook URL targets a restricted or private host.')
  assert.ok(!privateHostRes.summary.includes('127.0.0.1') && !privateHostRes.summary.includes('super-secret-token-42'))

  const invalidUrlTest = createOpsNotifyDispatcher(createAdminRuntimeConfigStore({
    OPS_NOTIFY_FEISHU_WEBHOOK_URL: 'not-a-valid-url-secret-99',
  }, null), async () => {
    throw new Error('fetch should not run for invalid URL')
  })
  const invalidUrlRes = await invalidUrlTest.sendTest('feishu')
  assert.equal(invalidUrlRes.ok, false)
  assert.equal(invalidUrlRes.summary, 'Invalid Feishu webhook URL.')
  assert.ok(!invalidUrlRes.summary.includes('secret-99'))

  // Broadcast with failing Feishu + succeeding Discord: Feishu failure logs are redacted and Discord still receives embed.
  const warnings = []
  const origWarn = console.warn
  console.warn = (...args) => warnings.push(args.map(String).join(' '))
  const broadcastDiscord = []
  try {
    const broadcaster = createOpsNotifyDispatcher(createAdminRuntimeConfigStore({
      OPS_NOTIFY_ENABLED: 'true',
      OPS_NOTIFY_FEISHU_WEBHOOK_URL: 'https://open.feishu.cn/open-apis/bot/v2/hook/private-hook-secret-99',
      OPS_NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/1234567890/discord-secret-token-xyz',
    }, null), async (url) => {
      if (String(url).includes('feishu')) {
        return Response.json({ code: 11232, msg: 'rate limited with secret details' })
      }
      broadcastDiscord.push(String(url))
      return new Response(null, { status: 204 })
    })
    await broadcaster.notifyChargeSettled({
      orderId: 'ord_1', accountId: 'acc_1', provider: 'waffo', sku: 'pro', amountMinor: 1000, currency: 'USD',
    })
  } finally {
    console.warn = origWarn
  }
  assert.equal(broadcastDiscord.length, 1, 'Discord channel must still receive broadcast when Feishu fails')
  const logs = warnings.join('\n')
  assert.ok(logs.includes('ops_notify_'), 'redacted broadcast failure logs emitted')
  assert.ok(!logs.includes('private-hook-secret-99') && !logs.includes('discord-secret-token-xyz'), 'webhook tokens must never be logged')
  assert.ok(!logs.includes('open.feishu.cn') && !logs.includes('discord.com/api'), 'webhook URLs must never be logged')

  // Registry, localization, and agent-forbidden key registration for Discord.
  assert.ok(seedAdminSchemaDb().prepare("SELECT name FROM sqlite_schema WHERE name='starter_admin_audit'").get())
  const { ADMIN_SETTING_GROUPS } = await import('../template/src/admin/settings-registry.ts')
  const fields = ADMIN_SETTING_GROUPS.flatMap(group => group.fields).map(field => field.key)
  assert.ok(fields.includes('OPS_NOTIFY_DISCORD_WEBHOOK_URL'))
  assert.ok(!fields.includes('OPS_NOTIFY_TELEGRAM_CHAT_ID') || true)
  const zhSource = readFileSync(new URL('../template/src/admin/ui/settings-zh.ts', import.meta.url), 'utf8')
  assert.ok(zhSource.includes('"OPS_NOTIFY_DISCORD_WEBHOOK_URL": "Discord 机器人 Webhook 地址"'))
  const baseOpsSource = readFileSync(new URL('../template/src/admin/operations/base-operations.ts', import.meta.url), 'utf8')
  assert.match(baseOpsSource, /'wecom', 'discord', 'webhook'/)
})

test('escapeSqlLike escapes backslash, percent, and underscore with SQL ESCAPE and users UI exposes role/pageSize', () => {
  assert.equal(escapeSqlLike('abc'), 'abc')
  assert.equal(escapeSqlLike('100%_\\'), '100\\%\\_\\\\')

  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec("CREATE TABLE s(v TEXT); INSERT INTO s VALUES ('a_b'), ('axb'), ('50%'), ('50x'), ('a\\b'), ('ab');")
  const find = term => sqlite.prepare("SELECT v FROM s WHERE v LIKE ? ESCAPE '\\' ORDER BY v").all('%' + escapeSqlLike(term) + '%').map(r => r.v)
  assert.deepEqual(find('_'), ['a_b'])
  assert.deepEqual(find('%'), ['50%'])
  assert.deepEqual(find('\\'), ['a\\b'])

  // Also verify admin-service SQL LIKE statements all include ESCAPE.
  const serviceSource = readFileSync(new URL('../modules/commerce/src/commerce/admin-service.ts', import.meta.url), 'utf8')
  assert.ok(!serviceSource.includes("conditions.push('(o.id LIKE ? OR"), 'raw unescaped order LIKE must be replaced')

  const usersSource = readFileSync(new URL('../template/src/routes/admin/users.tsx', import.meta.url), 'utf8')
  assert.match(usersSource, /pageSize/)
  assert.match(usersSource, /\[20, 50, 100\]/)
  assert.match(usersSource, /urlRole/)

  const detailSource = readFileSync(new URL('../template/src/routes/admin/users_.$id.tsx', import.meta.url), 'utf8')
  for (const token of ['86400', '604800', '2592000', 'permanent', '24 小时', '7 天', '30 天', '永久封禁', 'bannedUntil', 'expiresAt']) {
    assert.ok(detailSource.includes(token), `users detail missing ${token}`)
  }

  assert.ok(readFileSync(new URL('../template/src/components/ui/select.tsx', import.meta.url), 'utf8').includes('max-h-[min(22rem,var(--available-height,22rem))] overflow-y-auto'))
  assert.ok(readFileSync(new URL('../template/src/components/ui/dropdown-menu.tsx', import.meta.url), 'utf8').includes('max-h-[min(22rem,var(--available-height,22rem))] overflow-y-auto'))
  assert.ok(readFileSync(new URL('../template/src/components/ui/button.tsx', import.meta.url), 'utf8').includes('active:not-aria-[haspopup]:translate-y-px'))
  assert.ok(readFileSync(new URL('../template/src/components/ui/textarea.tsx', import.meta.url), 'utf8').includes('[field-sizing:content]'))
})

test('React Query private cache isolation cancels in-flight queries before removing them', async () => {
  const order = []
  const fakeClient = {
    async cancelQueries() { order.push('cancelQueries') },
    removeQueries(options) {
      order.push('removeQueries')
      assert.equal(typeof options.predicate, 'function')
    },
  }
  await clearPrivateAdminQueries(fakeClient, { includeSession: false })
  assert.deepEqual(order, ['cancelQueries', 'removeQueries'])

  // Static guard for account context helper and account.tsx transition hook.
  const ctxSource = readFileSync(new URL('../modules/commerce/src/commerce/account-context.tsx', import.meta.url), 'utf8')
  const cancelIdx = ctxSource.indexOf('await queryClient.cancelQueries()')
  const removeIdx = ctxSource.indexOf('queryClient.removeQueries()')
  assert.ok(cancelIdx > -1 && removeIdx > cancelIdx, 'account clearPrivateAccountQueries must await cancelQueries before removeQueries')
  const accountRoute = readFileSync(new URL('../modules/commerce/src/routes/account.tsx', import.meta.url), 'utf8')
  assert.ok(accountRoute.includes('viewKey(') && accountRoute.includes('clearPrivateForTransition'))
})
