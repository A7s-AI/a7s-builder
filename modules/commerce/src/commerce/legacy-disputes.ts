import { AdminOperationError, defineAdminOperation, type AdminExecutionContext } from '../admin/control-plane/contracts.ts'
import { bool, enumOf, int, optional, str, strictObject } from '../admin/control-plane/schema.ts'
import { executeDisputeDecision, merchantRef } from './billing/settlement.ts'
import type { BillingEnv } from './billing/types.ts'
import { AVAILABLE_CREDIT_BATCH_PREDICATES } from './credit-balance.ts'
import { bytes, digest, hex, mac, now, same, sql, type Database } from './db.ts'
import { legacyOwner } from './legacy-owner.ts'

type Owner = Awaited<ReturnType<typeof legacyOwner>>
const fields = {
  provider: enumOf(['stripe', 'waffo', 'dodo'] as const),
  environment: enumOf(['test', 'live'] as const),
  paymentRef: str({ min: 1, max: 160 }),
  disputeRef: str({ min: 1, max: 160 }),
}
const list = strictObject({ page: optional(int({ min: 1, max: 100000 })) })
const preview = strictObject(fields)
const confirm = strictObject({
  ...fields,
  previewToken: str({ min: 1, max: 128 }),
  decision: enumOf(['record_only', 'reclaim'] as const),
  requestId: str({ min: 12, max: 100, pattern: /^[a-zA-Z0-9_-]+$/ }),
  confirm: bool(),
  evidenceRef: str({ min: 3, max: 160 }),
  reason: str({ min: 3, max: 200 }),
})
type Key = ReturnType<typeof preview.parse>
type Confirmation = ReturnType<typeof confirm.parse>
const ids = (input: Key) => [input.provider, input.environment, input.paymentRef, input.disputeRef]
const stale = () => new AdminOperationError('stale_dispute', 'Refresh the case and verify the original payment again.', 409)
const caseFilter = 'd.provider=? AND d.environment=? AND d.payment_ref=? AND d.dispute_ref=?'
const installed = `EXISTS (SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='starter_guard_decided_dispute'
    AND tbl_name='starter_payment_disputes' AND instr(sql, 'dispute_already_decided')>0)
  AND EXISTS (SELECT 1 FROM sqlite_schema WHERE type='table' AND name='starter_dispute_cases' AND instr(sql, 'adopted')>0)
  AND EXISTS (SELECT 1 FROM sqlite_schema WHERE type='index' AND name='starter_dispute_decisions_evidence')
  AND EXISTS (SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='starter_capture_dispute_history')`

async function authorize(ctx: AdminExecutionContext, write: boolean) {
  const access = await legacyOwner(ctx, write)
  // Only the complete migrated schema can protect a decision from older webhook writers.
  const definitions = await sql(access.db, `SELECT sql FROM sqlite_schema WHERE name IN (
    'starter_order_merchants', 'starter_refund_evidence', 'starter_refund_evidence_payment',
    'starter_refund_evidence_alias', 'starter_dispute_cases', 'starter_dispute_cases_charge',
    'starter_dispute_cases_history', 'starter_dispute_decisions', 'starter_dispute_decisions_evidence',
    'starter_capture_dispute_history', 'starter_guard_decided_dispute'
  ) ORDER BY name`).all<{ sql: string }>()
  const ddl = definitions.results.map(row => row.sql.trim().replace(/\s+/g, ' ')).join('\n')
  if (await digest(ddl) !== '9757d54e0d62b87eff493e0b9b156df0a6befedc4a45f9f4144b263ecfac8931') {
    throw new AdminOperationError('settlement_unavailable', 'Check the installed settlement migration.', 503)
  }
  return access
}

// Read and compare the same bounded document inside the decision INSERT. The order revision
// alone does not observe task holds, manual adjustments, reviews or a newer notification.
const cases = `SELECT d.upstream_at_ms AS updated, d.dispute_ref AS ref, d.provider AS channel,
  json_object(
    'provider', d.provider, 'environment', d.environment, 'paymentRef', d.payment_ref, 'disputeRef', d.dispute_ref,
    'adopted', d.adopted, 'status', d.status, 'stage', d.stage, 'upstream', d.upstream_at_ms,
    'event', d.source_event_ref, 'projectionEvent', p.source_event_ref, 'projectionStatus', p.status,
    'disputeAmount', d.dispute_amount, 'currency', d.currency, 'amount', c.minor_amount, 'paidCurrency', c.currency,
    'orderId', o.id, 'accountId', o.account_id, 'accountKind', a.kind, 'chargeId', c.id, 'revision', o.revision,
    'orderStatus', o.status, 'cycle', c.cycle_ref, 'disputeMerchant', d.merchant_ref, 'orderMerchant', m.merchant_ref,
    'consistent', CASE WHEN p.dispute_ref = d.dispute_ref AND p.payment_ref = d.payment_ref
        AND (p.charge_id IS NULL OR p.charge_id = c.id) AND (d.charge_id IS NULL OR d.charge_id = c.id)
        AND (p.order_id IS NULL OR p.order_id = o.id) AND (d.order_id IS NULL OR d.order_id = o.id)
        AND (p.account_id IS NULL OR p.account_id = o.account_id) AND (d.account_id IS NULL OR d.account_id = o.account_id)
        AND NOT EXISTS (SELECT 1 FROM starter_credit_batches bad WHERE bad.id=c.id AND bad.account_id<>o.account_id)
        AND p.status=d.status AND p.source_event_ref=d.source_event_ref
        AND p.upstream_at_ms=d.upstream_at_ms AND p.dispute_amount IS d.dispute_amount AND p.currency IS d.currency
        AND NOT EXISTS (SELECT 1 FROM starter_dispute_cases other WHERE other.provider=d.provider
          AND other.environment=d.environment AND other.payment_ref=d.payment_ref AND other.dispute_ref<>d.dispute_ref)
        AND NOT EXISTS (SELECT 1 FROM starter_payment_event_details ev WHERE ev.provider=d.provider
          AND ev.environment=d.environment AND ev.event_ref=d.source_event_ref
          AND (json_extract(ev.details,'$.disputeRef')<>d.dispute_ref
            OR json_extract(ev.details,'$.payment_ref')<>d.payment_ref))
        THEN 1 ELSE 0 END,
    'refunded', c.refunded, 'recovered', MAX(d.reclaim_applied, COALESCE(p.reclaim_applied,0)),
    'decision', x.action, 'note', p.admin_note,
    'resolved', (SELECT COUNT(*) FROM starter_review_resolutions rr WHERE rr.provider=d.provider
      AND rr.environment=d.environment AND rr.kind='exception' AND rr.ref=d.source_event_ref),
    'refunds', (SELECT COUNT(*) FROM starter_refunds r WHERE r.provider=d.provider
      AND r.environment=d.environment AND r.payment_ref=d.payment_ref),
    'granted', COALESCE(b.units,0), 'spent', COALESCE(b.spent,0), 'held', COALESCE(b.held,0),
    'used', COALESCE((SELECT SUM(units) FROM starter_credit_ledger WHERE batch_id=c.id AND action='spend'),0),
    'available', CASE WHEN ${AVAILABLE_CREDIT_BATCH_PREDICATES} THEN b.available ELSE 0 END,
    'reclaimed', COALESCE((SELECT SUM(units) FROM starter_credit_ledger WHERE batch_id=c.id AND action='reclaim'),0),
    'lastEntry', (SELECT MAX(rowid) FROM starter_credit_ledger WHERE batch_id=c.id),
    'revoked', COALESCE(b.revoked,0), 'window', w.status,
    'adjustments', (SELECT COUNT(*) FROM starter_admin_credit_adjustments j WHERE j.account_id=o.account_id AND j.delta<0),
    'evidence', (SELECT json_group_array(json_object('id', j.id,'delta',j.delta,'created',j.created,'reason',j.reason,
      'fromBatch', COALESCE((SELECT SUM(h.units) FROM starter_holds h WHERE h.task_id=j.ref_id AND h.batch_id=c.id),0)))
      FROM (SELECT id, ref_id, delta, created, reason FROM starter_admin_credit_adjustments
        WHERE account_id=o.account_id AND delta<0 ORDER BY created DESC, rowid DESC LIMIT 5) j)
  ) AS snapshot
  FROM starter_dispute_cases d
  LEFT JOIN starter_payment_disputes p ON p.provider=d.provider AND p.environment=d.environment AND p.payment_ref=d.payment_ref
  LEFT JOIN starter_charges c ON c.provider=d.provider AND c.environment=d.environment AND c.payment_ref=d.payment_ref
  LEFT JOIN starter_orders o ON o.id=c.order_id AND o.provider=c.provider AND o.environment=c.environment
  LEFT JOIN starter_accounts a ON a.id=o.account_id
  LEFT JOIN starter_order_merchants m ON m.order_id=o.id
  LEFT JOIN starter_batch_balance b ON b.id=c.id AND b.account_id=o.account_id
  LEFT JOIN starter_active_service_windows w ON w.charge_id=c.id
  LEFT JOIN starter_dispute_decisions x ON x.provider=d.provider AND x.environment=d.environment
    AND x.payment_ref=d.payment_ref AND x.dispute_ref=d.dispute_ref
 WHERE d.legacy=1`

interface Snapshot extends Key {
  status: string; stage: string; disputeAmount: number | null; currency: string | null
  amount: number | null; paidCurrency: string | null; chargeId: string | null; accountId: string | null
  disputeMerchant: string | null; orderMerchant: string | null; consistent: number
  granted: number; held: number; used: number; spent: number; available: number; reclaimed: number
  decision: string | null; revoked: number; recovered: number; refunded: number; adjustments: number
  resolved: number; note: string | null; refunds: number; evidence: { id: string }[]
}

function describe(snapshot: string, ctx: AdminExecutionContext) {
  const s: Snapshot = JSON.parse(snapshot)
  const merchant = merchantRef(ctx.env as BillingEnv, s.provider)
  const mismatch = (s.provider !== 'stripe' && !merchant) ||
    [s.disputeMerchant, s.orderMerchant].some(ref => ref !== null && ref !== merchant)
  const association = !s.chargeId ? 'missing' : !s.consistent || mismatch || !s.accountId ||
    !s.paidCurrency || s.paidCurrency !== s.currency ? 'conflict' : 'matched'
  const closed = Boolean(s.decision || s.recovered || s.refunded || s.revoked || s.reclaimed)
  const actions: Confirmation['decision'][] = []
  const pending: string[] = []
  if (association === 'matched' && !closed) {
    actions.push('record_only')
    if (s.status === 'lost' && s.stage !== 'warning' && s.amount && s.amount === s.disputeAmount &&
        !s.adjustments && !s.resolved && !s.note && !s.refunds) actions.push('reclaim')
  }
  if (s.adjustments || s.resolved || s.note) pending.push('prior_handling')
  if (s.refunds) pending.push('refund')
  if (!s.disputeMerchant || !s.orderMerchant) pending.push('verify_merchant')
  const affected = closed ? 0 : Math.max(0, s.granted - s.spent)
  const credits = { granted: s.granted, available: s.available, used: s.used, held: s.held,
    adjusted: s.spent - s.used, reclaimed: s.reclaimed, affected }
  return { ...s, merchant, association, actions, pending, credits, closed }
}

const selectCase = cases + ' AND ' + caseFilter
async function readCase(ctx: AdminExecutionContext, access: Owner, input: Key) {
  if (input.environment !== access.environment) throw stale()
  const row = await sql(access.db, selectCase, ...ids(input)).first<{ snapshot: string }>()
  if (!row) throw stale()
  return { snapshot: row.snapshot, item: describe(row.snapshot, ctx) }
}

async function signPreview(access: Owner, snapshot: string, merchant: string | null, expires: number) {
  const message = JSON.stringify(['historical-dispute-v1', access.actor, access.owner.credential, access.owner.scopeVersion,
    access.enabled, snapshot, merchant, expires])
  return expires + '.' + hex(await mac(bytes(access.secret), message))
}

async function previous(db: Database, actor: string, requestId: string, hash: string) {
  const row = await sql(db, `SELECT request_hash, action FROM starter_dispute_decisions
    WHERE actor=? AND request_id=?`, actor, requestId).first<{ request_hash: string; action: string }>()
  if (row && row.request_hash !== hash) throw stale()
  return row ? { ok: true, action: row.action, idempotent: true } : null
}

async function decide(ctx: AdminExecutionContext, input: Confirmation) {
  const access = await authorize(ctx, true)
  const { actor, db, owner } = access
  const { decision, requestId, previewToken, evidenceRef, reason } = input
  if (!input.confirm || !reason.trim() || !evidenceRef.trim() || input.environment !== access.environment) throw stale()
  const requestHash = await digest(JSON.stringify([actor, owner.credential, input]))
  const replay = await previous(db, actor, requestId, requestHash)
  if (replay) return replay
  const { snapshot, item } = await readCase(ctx, access, input)
  const expires = Number(previewToken.split('.')[0])
  if (!Number.isSafeInteger(expires) || expires <= now() || !item.chargeId || !item.actions.includes(decision) ||
      !same(previewToken, await signPreview(access, snapshot, item.merchant, expires))) throw stale()
  const action = decision === 'reclaim' ? 'executed' : 'recorded'
  if (!item.accountId) throw stale()
  const before = item.credits
  const after = action === 'recorded' ? before : { ...before, available: 0, held: 0, affected: 0,
    reclaimed: before.affected, shortfall: before.used }
  const detail = JSON.stringify({ provider: input.provider, environment: input.environment, paymentRef: input.paymentRef,
    disputeRef: input.disputeRef, accountId: item.accountId, chargeId: item.chargeId, decision, reason, requestId,
    before, after, evidence: evidenceRef, preview: await digest(snapshot) })
  // NULL violates NOT NULL, aborting the entire batch on a stale preview, revoked identity
  // or missing transition. No replay can borrow another writer's decision.
  const claim = sql(db, `INSERT INTO starter_dispute_decisions (
      provider, environment, payment_ref, dispute_ref, charge_id, action, actor, request_id, request_hash, evidence_ref, detail, created_at)
    VALUES (?, ?, ?, ?, CASE WHEN ${access.condition} AND unixepoch() < ? AND ${installed}
      AND NOT EXISTS (SELECT 1 FROM starter_admin_credit_adjustments j
        WHERE (j.id=? OR j.ref_id=?) AND (j.account_id<>? OR j.delta>=0))
      AND (? = (SELECT snapshot FROM (${selectCase})))
      THEN ? ELSE NULL END, ?, ?, ?, ?, ?, ?, unixepoch())`,
  ...ids(input), ...access.values, expires, evidenceRef, evidenceRef, item.accountId, snapshot, ...ids(input), item.chargeId, action, actor, requestId, requestHash, evidenceRef, detail)
  const audit = sql(db, `INSERT INTO starter_admin_audit(id,actor,action,target_type,target_id,detail,created)
    VALUES (?, CASE WHEN ?='recorded' OR EXISTS (
      SELECT 1 FROM starter_dispute_cases d
      JOIN starter_payment_disputes p USING (provider, environment, payment_ref, dispute_ref)
      JOIN starter_charges c ON c.id=d.charge_id
      WHERE ${caseFilter} AND c.id=? AND c.refunded=1 AND d.reclaim_applied=1
        AND p.reclaim_applied=1 AND p.charge_id=c.id AND p.reclaimed_credits=? AND p.shortfall_credits=?
    ) THEN ? ELSE NULL END, 'legacy_dispute_decision', 'dispute', ?, ?, unixepoch())`,
  crypto.randomUUID(), action, ...ids(input), item.chargeId, before.affected, before.used + before.adjusted, actor, input.disputeRef, detail)
  try {
    await db.batch([claim, ...(action === 'executed' ? executeDisputeDecision(db, actor, requestId, requestHash) : []), audit])
  } catch (error) {
    const prior = await previous(db, actor, requestId, requestHash)
    if (prior) return prior
    if (error instanceof Error && /constraint failed: starter_(dispute_decisions|admin_audit)/i.test(error.message)) throw stale()
    throw error
  }
  return { ok: true, action, idempotent: false }
}

const metadata = { group: 'reviews', capability: 'admin.reviews.history', risk: 'human_only' } as const
export const legacyDisputeOperations = [
  defineAdminOperation({
    ...metadata, id: 'reviews.history.list', mode: 'read',
    http: { method: 'GET', path: '/api/admin/reviews/disputes/legacy/list' },
    summary: 'List historical disputes', description: 'Inspect unmatched cases captured at migration and subsequent decisions.',
    inputSchema: list.jsonSchema, parseInput: list.parse,
    async execute(input, ctx) {
      const access = await authorize(ctx, false)
      const page = input.page ?? 1
      const rows = await sql(access.db, cases + ' AND d.environment=? ORDER BY updated DESC, channel, ref LIMIT 11 OFFSET ?',
        access.environment, (page - 1) * 10).all<{ snapshot: string }>()
      return { enabled: access.enabled, page, more: rows.results.length > 10,
        items: rows.results.slice(0, 10).map(row => describe(row.snapshot, ctx)) }
    },
  }),
  defineAdminOperation({
    ...metadata, id: 'reviews.history.preview', mode: 'read',
    http: { method: 'GET', path: '/api/admin/reviews/disputes/legacy/preview' },
    summary: 'Preview a historical dispute', description: 'Check one payment and its remaining credits without changing the ledger.',
    inputSchema: preview.jsonSchema, parseInput: preview.parse,
    async execute(input, ctx) {
      const access = await authorize(ctx, false)
      const { snapshot, item } = await readCase(ctx, access, input)
      return { ...item, enabled: access.enabled, previewToken: await signPreview(access, snapshot, item.merchant, now() + 300) }
    },
  }),
  defineAdminOperation({
    ...metadata, id: 'reviews.history.confirm', mode: 'write',
    http: { method: 'POST', path: '/api/admin/reviews/disputes/legacy/confirm' },
    summary: 'Confirm one historical dispute', description: 'Record prior handling or reclaim the verified remaining credits.',
    inputSchema: confirm.jsonSchema, parseInput: confirm.parse, execute: (input, ctx) => decide(ctx, input),
  }),
]
