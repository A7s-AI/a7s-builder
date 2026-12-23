import assert from 'node:assert/strict'
import test from 'node:test'
import { isOwner, originsMatchForAdminEnvironment } from '../template/src/admin/auth.ts'
import { assertBoundEnvironment } from '../template/src/admin/control-plane/auth.ts'
import { adminRoute, recoverAdminNavigation } from '../template/src/admin/route.ts'

test('local /admin loopback parity matches http localhost and 127.0.0.1 on the same port in test mode only', async () => {
  assert.equal(originsMatchForAdminEnvironment('http://127.0.0.1:5173', 'http://localhost:5173', 'test'), true)
  assert.equal(originsMatchForAdminEnvironment('http://localhost:5173', 'http://127.0.0.1:5173', 'test'), true)
  assert.equal(originsMatchForAdminEnvironment('http://127.0.0.1:5173', 'http://localhost:5174', 'test'), false)
  assert.equal(originsMatchForAdminEnvironment('http://127.0.0.1:5173', 'http://localhost:5173', 'live'), false)
  assert.equal(originsMatchForAdminEnvironment('https://app.example.com', 'http://localhost:5173', 'test'), false)
  assert.equal(originsMatchForAdminEnvironment('http://127.0.0.1:5173', 'http://evil.example:5173', 'test'), false)

  const mockDb = {
    async batch() {
      return []
    },
    prepare(sql) {
      return {
        bind() {
          return {
            async first() {
              if (sql.includes('starter_environment')) return { origin: 'http://127.0.0.1:5173', mode: 'test' }
              if (sql.includes('email_verified')) return { email_verified: 1 }
              return null
            },
            async all() {
              return { results: [] }
            },
          }
        },
      }
    },
  }
  const mockAccounts = {
    async resolveAccount() {
      return { source: 'session', kind: 'personal', role: 'owner', userId: 'u1', emailVerified: true }
    },
    async reviewAuthorized() {
      return true
    },
  }
  const adminEnv = {
    DEMO_MODE: 'false',
    A7S_ADMIN_AUTH: 'account',
    A7S_OWNER_EMAIL: 'owner@example.com',
    COMMERCE_DB: mockDb,
    COMMERCE_ORIGIN: 'http://127.0.0.1:5173',
    COMMERCE_MODE: 'test',
    COMMERCE_AUTH_SECRET: 'a'.repeat(64),
  }
  const makeReq = (url, extra = {}) => new Request(url, { headers: { Cookie: 'starter_account=tok', ...extra } })

  assert.equal(await isOwner(makeReq('http://127.0.0.1:5173/admin'), adminEnv, mockAccounts), true)
  assert.equal(await isOwner(makeReq('http://localhost:5173/admin'), adminEnv, mockAccounts), true)
  assert.equal((await adminRoute(makeReq('http://127.0.0.1:5173/admin'), adminEnv, '', '', mockAccounts)).status, 200)
  assert.equal((await adminRoute(makeReq('http://localhost:5173/admin'), adminEnv, '', '', mockAccounts)).status, 200)
  const bound = await assertBoundEnvironment(makeReq('http://localhost:5173/api/admin/ops'), adminEnv)
  assert.equal(bound.origin, 'http://localhost:5173')

  // Navigation recovery only accepts matching local loopback in test mode (and rejects mismatch in live mode)
  const navHeaders = { Accept: 'text/html', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Site': 'cross-site' }
  const navRecovery = recoverAdminNavigation(new Request('http://localhost:5173/admin', { headers: navHeaders }), adminEnv)
  assert.ok(navRecovery && navRecovery.status === 200)
  const liveRejected = recoverAdminNavigation(
    new Request('http://localhost:5173/admin', { headers: navHeaders }),
    { ...adminEnv, COMMERCE_MODE: 'live' },
  )
  assert.equal(liveRejected, undefined)

  // Cross-site Origin / Sec-Fetch-Site and COMMERCE_LOCAL_PREVIEW stay strictly rejected
  assert.equal(
    (
      await adminRoute(
        makeReq('http://localhost:5173/api/admin/analytics', { Origin: 'http://evil.example', 'Sec-Fetch-Site': 'cross-site' }),
        adminEnv,
        '',
        '',
        mockAccounts,
      )
    ).status,
    403,
  )
  assert.equal(
    (await adminRoute(makeReq('http://localhost:5173/admin'), { ...adminEnv, COMMERCE_LOCAL_PREVIEW: 'true' }, '', '', mockAccounts)).status,
    403,
  )
})
