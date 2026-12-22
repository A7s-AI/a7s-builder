import assert from 'node:assert/strict'
import test from 'node:test'
import { emailFingerprint } from '../../src/commerce/accounts.ts'
import { commerce } from '../../src/commerce/worker.ts'
import { fixture, request, seedIdentity } from './fixture.ts'

const email = 'signin@example.test'
const login = (address = email) => request('login', { email: address, language: 'en' })
const accepted = { accepted: true }

async function check(response: Response, status: number, body: object) {
  assert.equal(response.status, status)
  assert.deepEqual(await response.json(), body)
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
  assert.equal(response.headers.has('Set-Cookie'), false)
}

async function limited(response: Response, seconds: number) {
  await check(response, 429, { error: 'rate_limited', retryAfter: seconds })
  assert.equal(response.headers.get('Retry-After'), String(seconds))
}

test('a concurrent login burst sends three links per address and recovers at the fixed quarter hour', async t => {
  const { env, passwordless } = fixture()
  let time = 1_800_000_123
  t.mock.method(Date, 'now', () => time * 1000)
  const burst = await Promise.all(Array.from({ length: 6 }, () => commerce(login(), env)))
  assert.deepEqual(burst.map(r => r.status).sort(), [202, 202, 202, 429, 429, 429])
  for (const response of burst) {
    if (response.status === 429) await limited(response, 777)
    else await check(response, 202, accepted)
  }
  assert.equal(passwordless.length, 3)
  await check(await commerce(login('another@example.test'), env), 202, accepted)
  time += 776
  await limited(await commerce(login(), env), 1)
  time++
  await check(await commerce(login(), env), 202, accepted)
  assert.equal(passwordless.length, 5)
})

test('the 21st login from one IP has the same retry deadline even for a new address', async t => {
  const { env, passwordless } = fixture()
  let time = 1_800_000_000
  t.mock.method(Date, 'now', () => time * 1000)
  for (let i = 0; i < 20; i++) await check(await commerce(login(i + email), env), 202, accepted)
  await limited(await commerce(login(), env), 900)
  assert.equal(passwordless.length, 20)
  const other = login()
  other.headers.set('CF-Connecting-IP', '192.0.2.1')
  await check(await commerce(other, env), 202, accepted)
  time += 900
  await check(await commerce(login(), env), 202, accepted)
})

for (const failure of ['500', 'timeout'] as const) {
  test('login returns a redacted failure after ' + failure + ' and can retry without losing another link', async t => {
    const { env, sqlite } = fixture()
    await check(await commerce(login(), env), 202, accepted)
    const saved = sqlite.prepare('SELECT token_hash FROM starter_login_links').all()
    const warnings: string[] = []
    t.mock.method(console, 'warn', (message: string) => warnings.push(message))
    let attempts = 0
    t.mock.method(globalThis, 'fetch', async () => {
      attempts++
      if (failure === 'timeout') throw new DOMException(email, 'TimeoutError')
      return new Response(email, { status: 500 })
    })
    const offline = { ...env, COMMERCE_EMAIL: undefined, COMMERCE_RESEND_API_KEY: 'test-only' }
    await check(await commerce(login(), offline), 503, { error: 'mail_unavailable' })
    assert.equal(attempts, 3)
    assert.deepEqual(warnings.map(line => JSON.parse(line)), [
      { event: 'login_link_mail_delivery_failed', channel: 'resend', attempts: 3 },
    ])
    assert.deepEqual(sqlite.prepare('SELECT token_hash FROM starter_login_links').all(), saved)
    await check(await commerce(login(), env), 202, accepted)
    assert.equal((await commerce(login(), env)).status, 429)
  })
}

test('login accepts backup delivery and fails only after both providers fail', async t => {
  const { env, sqlite } = fixture()
  let primary = 0
  let backup = 0
  let ok = true
  t.mock.method(globalThis, 'fetch', async () => {
    backup++
    return new Response(null, { status: ok ? 202 : 500 })
  })
  const channels = {
    ...env, COMMERCE_MAIL_PROVIDER: 'cloudflare', COMMERCE_RESEND_API_KEY: 'test-only',
    COMMERCE_EMAIL: { async send() { primary++; throw new Error('offline') } },
  }
  await check(await commerce(login(), channels), 202, accepted)
  assert.deepEqual([primary, backup], [3, 1])
  ok = false
  await check(await commerce(login(), channels), 503, { error: 'mail_unavailable' })
  assert.deepEqual([primary, backup], [6, 3])
  assert.equal(sqlite.prepare('SELECT * FROM starter_login_links').all().length, 1)
  ok = true
  const backupOnly = { ...channels, COMMERCE_EMAIL: undefined }
  assert.equal((await (await commerce(request('status'), backupOnly)).json()).canEmail, true)
  await check(await commerce(login(), backupOnly), 202, accepted)
  assert.equal(backup, 4)
})

test('delivery failures do not identify existing accounts or change the password reset response', async t => {
  const { env, sqlite } = fixture()
  const { context } = await seedIdentity(sqlite, 'mail')
  sqlite.prepare('UPDATE starter_users SET login_hash = ? WHERE id = ?')
    .run((await emailFingerprint(env, email))!, context.userId)
  let attempts = 0
  t.mock.method(globalThis, 'fetch', async () => {
    attempts++
    return new Response(null, { status: 500 })
  })
  const offline = {
    ...env, COMMERCE_PASSWORD_AUTH: 'true', COMMERCE_EMAIL: undefined, COMMERCE_RESEND_API_KEY: 'test-only',
  }
  for (const address of [email, 'unknown@example.test']) {
    await check(await commerce(request('auth/password/forgot', { email: address }), offline), 202, accepted)
    assert.equal(attempts, address === email ? 3 : 6)
    await check(await commerce(login(address), offline), 503, { error: 'mail_unavailable' })
    await check(await commerce(login(address), env), 202, accepted)
  }
  assert.equal(attempts, 9)
  assert.equal(sqlite.prepare('SELECT * FROM starter_password_resets').all().length, 0)
  await check(await commerce(login('invalid'), offline), 400, { error: 'invalid_email' })
  assert.equal(attempts, 9)
})

test('suspended users receive the same mail responses but still cannot redeem a link', async t => {
  const { env, sqlite, passwordless } = fixture()
  const { context } = await seedIdentity(sqlite, 'suspended')
  sqlite.prepare('UPDATE starter_users SET login_hash = ? WHERE id = ?')
    .run((await emailFingerprint(env, email))!, context.userId)
  sqlite.prepare('INSERT INTO starter_user_status(user_id, banned_at) VALUES (?, unixepoch())').run(context.userId)
  const mail = { ...env, COMMERCE_PASSWORD_AUTH: 'true' }
  await check(await commerce(request('auth/password/forgot', { email }), mail), 202, accepted)
  assert.equal(passwordless.length, 0)
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 500 }))
  await check(await commerce(login(), {
    ...mail, COMMERCE_EMAIL: undefined, COMMERCE_RESEND_API_KEY: 'test-only',
  }), 503, { error: 'mail_unavailable' })
  await check(await commerce(login(), mail), 202, accepted)
  const token = new URL(passwordless[0].text.split('\n\n')[1]).hash.slice('#login='.length)
  await check(await commerce(request('redeem', { token }), mail), 403, { error: 'account_suspended' })
})
