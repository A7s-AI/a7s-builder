import assert from 'node:assert/strict'
import test from 'node:test'
import { issueAdminConfirmToken } from '../../src/admin/auth.ts'
import { buildExecutionContext } from '../../src/admin/control-plane/http-adapter.ts'
import { emailFingerprint } from '../../src/commerce/accounts.ts'
import { legacyOwner } from '../../src/commerce/legacy-owner.ts'
import { fixture, origin, seedIdentity } from './fixture.ts'

test('historical decisions require a verified personal owner session and a fresh database guard', async () => {
  const { env, sqlite } = fixture()
  const who = await seedIdentity(sqlite, 'verified')
  const email = 'owner@example.test'
  const owner = { ...env, A7S_OWNER_EMAIL: email, A7S_ADMIN_AUTH: 'account', LEGACY_DISPUTE_CONFIRMATION: 'true' }
  const actorId = 'owner:' + who.context.userId
  sqlite.prepare('UPDATE starter_users SET login_hash=? WHERE id=?').run((await emailFingerprint(env, email))!, who.context.userId)
  const headers = { Cookie: who.cookie, Origin: origin, 'X-Owner-Confirm-Token': await issueAdminConfirmToken(owner, actorId) }
  const ctx = buildExecutionContext({
    env: owner, channel: 'web', origin,
    request: new Request(origin + '/api/admin/reviews', { method: 'POST', headers }),
    principal: { kind: 'human_owner', userId: who.context.userId, actorId,
      authMethod: 'account_session', isEnvOwner: true, roles: ['super_admin'], capabilities: new Set(['*']) },
  })
  const grant = await legacyOwner(ctx, true)
  await assert.rejects(legacyOwner({ ...ctx, channel: 'approval' }, true), /verified site owner/)
  await assert.rejects(legacyOwner({ ...ctx, channel: 'mcp' }, true), /verified site owner/)
  await assert.rejects(legacyOwner({ ...ctx, env: { ...owner, LEGACY_DISPUTE_CONFIRMATION: 'false' } }, true), /verified site owner/)
  sqlite.prepare('DELETE FROM starter_sessions WHERE token_hash=?').run(who.context.credential)
  assert.equal(sqlite.prepare('SELECT 1 WHERE ' + grant.condition).get(...grant.values), undefined)
  await assert.rejects(legacyOwner(ctx, true), /verified site owner/)
})
