import { verifyAdminConfirmToken } from '../admin/auth.ts'
import { AdminOperationError, type AdminExecutionContext } from '../admin/control-plane/contracts.ts'
import { emailFingerprint, resolveAccount, reviewAuthorized, scopeGuard } from './accounts.ts'
import { canonicalEmailHash } from './email-normalize.ts'
import { sql, type Database, type SqlValue } from './db.ts'

function denied(): never {
  throw new AdminOperationError('owner_required', 'Sign in with the verified site owner account.', 403)
}

/** Require a named personal owner session even when an RBAC role has a wildcard. */
export async function legacyOwner(ctx: AdminExecutionContext, write: boolean) {
  const { request, env, principal, environment } = ctx
  const email = env.A7S_OWNER_EMAIL
  const secret = env.COMMERCE_AUTH_SECRET
  if (ctx.channel !== 'web' || !request || !ctx.db || !environment || !email || !secret ||
      env.A7S_ADMIN_AUTH !== 'account' || env.DEMO_MODE !== 'false' || env.OFFICIAL_DEMO === 'true' ||
      env.TEST_PROTECTION === 'true' || env.MEDIA_OWNER_MODE === 'true' || env.COMMERCE_LOCAL_PREVIEW === 'true' ||
      principal.kind !== 'human_owner' || !principal.isEnvOwner || principal.authMethod !== 'account_session' ||
      request.headers.has('Authorization') || new URL(request.url).origin !== env.COMMERCE_ORIGIN ||
      ctx.origin !== env.COMMERCE_ORIGIN || environment !== env.COMMERCE_MODE) denied()
  const enabled = env.LEGACY_DISPUTE_CONFIRMATION === 'true'
  if (write && (!enabled || request.method !== 'POST' || request.headers.get('Origin') !== ctx.origin ||
      !await verifyAdminConfirmToken(env, principal.actorId, request.headers.get('X-Owner-Confirm-Token')))) denied()
  const db = ctx.db as unknown as Database
  const identityEnv = { ...env, COMMERCE_DB: db }
  const owner = await resolveAccount(request, identityEnv).catch(() => null)
  if (owner?.role !== 'owner' || owner.userId !== principal.userId || owner.source !== 'session' ||
      principal.actorId !== 'owner:' + owner.userId || !await reviewAuthorized(db, identityEnv, owner, email)) denied()

  const scope = scopeGuard(owner)
  const legacy = await emailFingerprint(identityEnv, email)
  if (!legacy) denied()
  const canonical = await canonicalEmailHash(secret, email)
  const condition = `(${scope.condition} AND EXISTS (
    SELECT 1 FROM starter_users u
    JOIN starter_accounts a ON a.personal_user = u.id
    JOIN starter_members m ON m.account_id = a.id AND m.user_id = u.id
    LEFT JOIN starter_user_status st ON st.user_id = u.id
    WHERE u.id = ? AND a.id = ? AND a.kind = 'personal' AND m.role = 'owner'
      AND u.email_verified = 1 AND st.deleted_at IS NULL
      AND (st.banned_at IS NULL OR st.banned_until <= unixepoch())
      AND (u.login_hash = ? OR EXISTS (SELECT 1 FROM starter_email_aliases al
          WHERE al.user_id = u.id AND al.verified = 1 AND al.email_canon_hash = ?))
    ) AND EXISTS (SELECT 1 FROM starter_environment WHERE slot = 1 AND mode = ? AND origin = ?))`
  const values: SqlValue[] = [...scope.values, owner.userId, owner.accountId, legacy, canonical, environment, ctx.origin]
  if (!await sql(db, 'SELECT 1 WHERE ' + condition, ...values).first()) denied()
  return { db, actor: principal.actorId, owner, secret, environment, enabled, condition, values }
}
