import { AdminOperationError, type AdminDatabase, type AdminPrincipal } from '../../admin/control-plane/contracts.ts'
import { likeSearchPattern } from '../../lib/sql-like.ts'
import { now, same, sql, type Database, type Statement } from '../db.ts'
import { identifier, normalizeEpochMs, paymentProof, price } from './catalog.ts'
import { applyLosses, freezeCases, grantEligible, linkCases, releaseCases, undecided } from './dispute-settlement.ts'
import { merchantRef } from './settlement.ts'
import type { Order, BillingEnv, DisputePaymentEvent, Mode, Provider } from './types.ts'

export const DISPUTE_REVIEW_REASONS = {
  open: 'dispute_open',
  lost: 'dispute_lost',
  shortfall: 'dispute_shortfall',
  partialLoss: 'dispute_partial_loss_review',
  postReclaimWon: 'dispute_post_reclaim_won_review',
  chargePendingMatch: 'dispute_charge_pending_match',
  caseMismatch: 'dispute_case_mismatch',
  sameSecondConflict: 'dispute_same_second_conflict',
} as const

export interface ApplyDisputeWebhookContext {
  db: Database
  env: BillingEnv
  provider: Provider
  environment: Mode
  eventId: string
  event: DisputePaymentEvent
  waitUntil?: (promise: Promise<unknown>) => void
  claimEvent: (orderId?: string | null, extraDetails?: Record<string, unknown>) => Statement[]
  commitEventBatch: (statements: Statement[]) => Promise<'committed' | 'duplicate'>
  trackReviewStatement: (
    stmt: Statement,
    reason: string,
    orderId?: string | null,
    targetEventRef?: string,
    evidenceDueAt?: number | null,
  ) => Statement
}

function normalizeStage(raw: string | undefined): string {
  return typeof raw === 'string' ? raw.trim().slice(0, 32) : ''
}

function normalizeEvidenceDueSec(raw: number | null | undefined): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return null
  return raw >= 1e11 ? Math.floor(raw / 1000) : Math.floor(raw)
}

function isMissingDisputeTable(error: unknown): boolean {
  return error instanceof Error && /no such table: (?:main\.)?starter_(?:payment_disputes|dispute_freezes)\b/.test(error.message)
}

// Upstream case identity and irreversible charge disposition are separate.
// Only the accepted event can run the side effects below, under the same write lock.
export async function applyDisputeWebhookEvent(ctx: ApplyDisputeWebhookContext): Promise<void> {
  const { db, env, provider, environment, eventId, event, claimEvent, commitEventBatch, trackReviewStatement } = ctx
  const payment = typeof event.payment === 'string' ? event.payment.trim() : ''
  const dispute = typeof event.dispute === 'string' ? event.dispute.trim() : ''
  const status = event.status === 'won' || event.status === 'lost' ? event.status : 'open'
  const stage = normalizeStage(event.stage)
  const amount = price(event.amount) && event.amount > 0 ? event.amount : null
  const currency = event.currency && /^[a-z]{3}$/i.test(event.currency) ? event.currency.toUpperCase() : null
  const at = normalizeEpochMs(event.at) ?? Date.now()
  const due = normalizeEvidenceDueSec(event.evidenceDueAt)
  const reason = event.reason?.trim().slice(0, 200) || null
  const upstream = event.upstreamStatus?.trim().slice(0, 64) ?? ''
  const merchant = merchantRef(env, provider)
  const hint = event.order?.id || event.orderMerchantExternalId
  const buyer = event.buyerIdentity ?? null
  const reviewOnly = () => commitEventBatch([
    ...claimEvent(null, { disputeRef: dispute, payment_ref: payment, disputeStatus: status }),
    trackReviewStatement(sql(db, 'INSERT OR IGNORE INTO starter_billing_reviews VALUES (?, ?, ?, ?, ?, ?)',
      provider, environment, eventId, null, DISPUTE_REVIEW_REASONS.chargePendingMatch, now()),
    DISPUTE_REVIEW_REASONS.chargePendingMatch, null),
  ])
  if (!identifier.test(payment) || !identifier.test(dispute) ||
      (hint && (!identifier.test(hint) || (event.orderMerchantExternalId && event.orderMerchantExternalId !== hint))) ||
      (buyer && !identifier.test(buyer)) ||
      (status === 'lost' && (!amount || (upstream && !currency))) || (event.currency && !currency)) {
    await reviewOnly()
    return
  }
  if (hint) {
    const order = await sql(db, 'SELECT * FROM starter_orders WHERE id = ? AND provider = ? AND environment = ?',
      hint, provider, environment).first<Order>()
    if (!order || (buyer && buyer !== order.account_id) ||
        (event.order?.id && (!event.order.proof || !same(event.order.proof, await paymentProof(env, order))))) {
      await reviewOnly()
      return
    }
  }

  if (buyer && !hint && !await sql(db, 'SELECT 1 FROM starter_accounts WHERE id = ?', buyer).first()) {
    await reviewOnly()
    return
  }

  // This lookup is only for notification metadata. In particular, a null result
  // never selects a less protected write path.
  const charge = await sql(db, `SELECT c.id, c.order_id, c.minor_amount, c.currency, o.account_id, m.merchant_ref
    FROM starter_charges c JOIN starter_orders o ON o.id = c.order_id
    LEFT JOIN starter_order_merchants m ON m.order_id = o.id
    WHERE c.provider = ? AND c.environment = ? AND c.payment_ref = ?`,
  provider, environment, payment).first<{
    id: string; order_id: string; minor_amount: number; currency: string; merchant_ref: string | null; account_id: string
  }>()
  if (charge && ((buyer && charge.account_id !== buyer) || (hint && hint !== charge.order_id) || (currency && charge.currency !== currency) ||
      (amount && amount > charge.minor_amount) || (charge.merchant_ref && charge.merchant_ref !== merchant))) {
    await reviewOnly()
    return
  }

  const orderId = charge?.order_id ?? hint ?? null
  const key = [provider, environment, payment, dispute]
  const current = `d.provider = ? AND d.environment = ? AND d.payment_ref = ? AND d.dispute_ref = ? AND d.source_event_ref = ?`
  const source = [...key, eventId]
  const caseScope = {
    where: `c.provider = ? AND c.environment = ? AND c.payment_ref = ? AND EXISTS (
      SELECT 1 FROM starter_dispute_cases d WHERE ${current} AND ${undecided})`,
    args: [provider, environment, payment, ...source],
  }
  const linked = {
    where: `c.id IN (SELECT d.charge_id FROM starter_dispute_cases d WHERE ${current} AND ${undecided})`,
    args: source,
  }
  const statements = [
    ...claimEvent(orderId, { disputeRef: dispute, disputeStatus: status, disputeStage: stage,
      payment_ref: payment, paymentId: payment, currency, amount, upstreamStatus: upstream, evidenceDueAt: due }),
    // A legacy per-payment upsert could keep case A's ID but point to case B's
    // notice. Compare the actual source before replacing either record. Old
    // payloads without a case ID supply no evidence of a contradiction.
    trackReviewStatement(sql(db, `INSERT OR IGNORE INTO starter_billing_reviews
        SELECT ?, ?, ?, ?, ?, unixepoch() WHERE EXISTS (
          SELECT 1 FROM (
            SELECT dispute_ref, source_event_ref FROM starter_payment_disputes
              WHERE provider=? AND environment=? AND payment_ref=?
            UNION ALL
            SELECT dispute_ref, source_event_ref FROM starter_dispute_cases
              WHERE provider=? AND environment=? AND payment_ref=? AND legacy=1 AND adopted=0
          ) prior JOIN starter_payment_event_details e
            ON e.provider=? AND e.environment=? AND e.event_ref=prior.source_event_ref
          WHERE CASE WHEN json_valid(e.details) THEN
            NULLIF(json_extract(e.details, '$.disputeRef'), '') <> prior.dispute_ref ELSE 0 END)`,
    provider, environment, eventId, orderId, DISPUTE_REVIEW_REASONS.caseMismatch,
    provider, environment, payment, provider, environment, payment, provider, environment),
    DISPUTE_REVIEW_REASONS.caseMismatch, orderId),
    // Keep the original legacy flag. A different event must be demonstrably newer
    // than both the archived case and the last projection from an older writer.
    sql(db, `INSERT INTO starter_dispute_cases
      (provider, environment, payment_ref, dispute_ref, order_id, account_id, merchant_ref, status, stage,
       dispute_amount, currency, source_event_ref, upstream_at_ms, adopted, reclaim_applied)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,1, COALESCE(p.reclaim_applied, 0)
      FROM (SELECT 1) seed
      LEFT JOIN starter_payment_disputes p ON p.provider = ? AND p.environment = ? AND p.dispute_ref = ?
      LEFT JOIN starter_charges c ON c.provider = ? AND c.environment = ? AND c.payment_ref = ?
      LEFT JOIN starter_order_merchants m ON m.order_id = c.order_id
      LEFT JOIN starter_orders origin ON origin.id = c.order_id
      WHERE NOT EXISTS (SELECT 1 FROM starter_billing_reviews blocked
        WHERE blocked.provider=? AND blocked.environment=? AND blocked.event_ref=? AND blocked.reason='dispute_case_mismatch')
        AND (? IS NULL OR c.id IS NULL OR origin.account_id = ?)
        AND (p.payment_ref IS NULL OR (p.payment_ref = ?
          AND (p.upstream_at_ms < ? OR (p.upstream_at_ms = ? AND p.status = 'open' AND ? IN ('won', 'lost')))
          AND (p.order_id IS NULL OR c.id IS NULL OR p.order_id = c.order_id)
          AND (p.charge_id IS NULL OR p.charge_id = c.id)))
        AND (m.merchant_ref IS NULL OR m.merchant_ref = ?)
        AND (c.id IS NULL OR ((? IS NULL OR c.order_id = ?) AND (? IS NULL OR c.currency = ?)
          AND (? IS NULL OR c.minor_amount >= ?)))
      ON CONFLICT(provider, environment, dispute_ref) DO UPDATE SET
        status = excluded.status, stage = excluded.stage, source_event_ref = excluded.source_event_ref,
        upstream_at_ms = excluded.upstream_at_ms, adopted = 1,
        reclaim_applied = MAX(starter_dispute_cases.reclaim_applied, excluded.reclaim_applied),
        merchant_ref = COALESCE(starter_dispute_cases.merchant_ref, excluded.merchant_ref),
        order_id = COALESCE(starter_dispute_cases.order_id, excluded.order_id),
        account_id = COALESCE(starter_dispute_cases.account_id, excluded.account_id),
        dispute_amount = COALESCE(excluded.dispute_amount, starter_dispute_cases.dispute_amount),
        currency = COALESCE(excluded.currency, starter_dispute_cases.currency)
      WHERE starter_dispute_cases.payment_ref = excluded.payment_ref
        AND (starter_dispute_cases.upstream_at_ms < excluded.upstream_at_ms
          OR (starter_dispute_cases.upstream_at_ms = excluded.upstream_at_ms
            AND starter_dispute_cases.status = 'open'
            AND excluded.status IN ('won', 'lost')))
        AND (starter_dispute_cases.merchant_ref IS NULL OR starter_dispute_cases.merchant_ref = excluded.merchant_ref)
        AND (starter_dispute_cases.account_id IS NULL OR excluded.account_id IS NULL OR starter_dispute_cases.account_id = excluded.account_id)
        AND (starter_dispute_cases.order_id IS NULL OR excluded.order_id IS NULL OR starter_dispute_cases.order_id = excluded.order_id)
        AND (starter_dispute_cases.currency IS NULL OR excluded.currency IS NULL OR starter_dispute_cases.currency = excluded.currency)`,
    ...key, hint ?? null, buyer, merchant, status, stage, amount, currency, eventId, at,
    provider, environment, dispute, provider, environment, payment, provider, environment, eventId, buyer, buyer, payment, at, at, status,
    merchant, hint ?? null, hint ?? null, currency, currency, amount, amount),
    ...linkCases(db, caseScope),
    // Maintain the released primary projection for existing readers. An unrelated
    // dispute on the same charge has its own case and cannot overwrite this one.
    sql(db, `INSERT INTO starter_payment_disputes
      (provider, environment, payment_ref, dispute_ref, charge_id, order_id, account_id, status, dispute_amount,
       currency, stage, reason, upstream_status, evidence_due_at, upstream_at_ms, source_event_ref, created_at, updated_at)
      SELECT d.provider,d.environment,d.payment_ref,d.dispute_ref,d.charge_id,d.order_id,d.account_id,d.status,
        d.dispute_amount,d.currency,d.stage,?,?,?,d.upstream_at_ms,d.source_event_ref,unixepoch(),unixepoch()
      FROM starter_dispute_cases d WHERE ${current} AND ${undecided}
      ON CONFLICT(provider,environment,payment_ref) DO UPDATE SET
        status=excluded.status, stage=excluded.stage, dispute_amount=excluded.dispute_amount,
        currency=excluded.currency, reason=COALESCE(excluded.reason,starter_payment_disputes.reason),
        charge_id=excluded.charge_id, order_id=excluded.order_id, account_id=excluded.account_id,
        upstream_status=excluded.upstream_status, evidence_due_at=COALESCE(excluded.evidence_due_at,starter_payment_disputes.evidence_due_at),
        upstream_at_ms=excluded.upstream_at_ms, source_event_ref=excluded.source_event_ref, updated_at=unixepoch()
      WHERE starter_payment_disputes.dispute_ref=excluded.dispute_ref`, reason, upstream, due, ...source),
    // Decided cases are status-only. No insert/upsert, grant or unfreeze.
    sql(db, `UPDATE starter_payment_disputes AS p SET status=d.status, stage=d.stage,
        source_event_ref=d.source_event_ref, upstream_at_ms=d.upstream_at_ms, upstream_status=?, updated_at=unixepoch()
      FROM starter_dispute_cases d WHERE ${current} AND NOT ${undecided}
        AND d.provider=p.provider AND d.environment=p.environment
        AND d.payment_ref=p.payment_ref AND d.dispute_ref=p.dispute_ref`, upstream, ...source),
  ]
  if (status === 'lost') statements.push(...applyLosses(db, linked))
  if (status === 'won' || (status === 'open' && stage === 'warning')) {
    statements.push(...releaseCases(db, linked), grantEligible(db, linked))
  } else {
    statements.push(...freezeCases(db, linked))
  }
  const review = (name: string, predicate: string) => trackReviewStatement(
    sql(db, `INSERT OR IGNORE INTO starter_billing_reviews(provider,environment,event_ref,order_id,reason,created)
      SELECT d.provider,d.environment,d.source_event_ref,d.order_id,?,unixepoch()
      FROM starter_dispute_cases d LEFT JOIN starter_batch_balance b ON b.id = d.charge_id
      WHERE ${current} AND ${undecided} AND (${predicate})`, name, ...source),
    name, orderId, eventId, name === DISPUTE_REVIEW_REASONS.open ? due : undefined,
  )
  statements.push(review(DISPUTE_REVIEW_REASONS.chargePendingMatch, 'd.charge_id IS NULL'))
  if (status === 'open' && stage !== 'warning') {
    statements.push(review(DISPUTE_REVIEW_REASONS.open, 'd.charge_id IS NOT NULL AND d.reclaim_applied = 0'))
  } else if (status === 'won') {
    statements.push(review(DISPUTE_REVIEW_REASONS.postReclaimWon, 'd.reclaim_applied = 1'))
  } else if (status === 'lost') {
    statements.push(
      review(DISPUTE_REVIEW_REASONS.partialLoss, 'd.charge_id IS NOT NULL AND d.reclaim_applied = 0'),
      review(DISPUTE_REVIEW_REASONS.shortfall, 'd.reclaim_applied = 1 AND b.spent > 0'),
      review(DISPUTE_REVIEW_REASONS.lost, 'd.reclaim_applied = 1 AND COALESCE(b.spent,0) = 0'),
    )
  }
  // If a contradictory terminal outcome (won vs lost) arrives in the exact same second as an
  // already-recorded terminal outcome, preserve the first terminal ledger disposition (no flip or
  // double reclaim/mint) AND always route to manual billing review so it is never silently lost.
  if (status === 'won' || status === 'lost') {
    statements.push(
      trackReviewStatement(
        sql(
          db,
          `INSERT OR IGNORE INTO starter_billing_reviews(provider, environment, event_ref, order_id, reason, created)
           SELECT d.provider, d.environment, ?, COALESCE(d.order_id, ?), ?, unixepoch()
             FROM starter_dispute_cases d
            WHERE d.provider = ? AND d.environment = ? AND d.dispute_ref = ?
              AND d.upstream_at_ms = ?
              AND d.status IN ('won', 'lost')
              AND d.status <> ?
              AND d.source_event_ref <> ?`,
          eventId,
          orderId,
          DISPUTE_REVIEW_REASONS.sameSecondConflict,
          provider,
          environment,
          dispute,
          at,
          status,
          eventId,
        ),
        DISPUTE_REVIEW_REASONS.sameSecondConflict,
        orderId,
        eventId,
      ),
    )
  }
  await commitEventBatch(statements)
}

// ── Admin & Account Dispute Read DTOs ────────────────────────────────────────

export interface DisputeDto {
  provider: string
  environment: string
  paymentRef: string
  disputeRef: string
  chargeId: string | null
  orderId: string | null
  accountId: string | null
  userId?: string | null
  status: 'open' | 'won' | 'lost'
  disputeAmount: number | null
  currency: string | null
  stage: string
  reason: string | null
  upstreamStatus: string
  evidenceDueAt: number | null
  reclaimApplied: boolean
  reclaimedCredits: number
  shortfallCredits: number
  upstreamAtMs: number
  sourceEventRef: string
  adminNote: string | null
  createdAt: number
  updatedAt: number
  sku?: string | null
  batchUnits?: number | null
  batchSpent?: number | null
  frozenCredits?: number
  windowStatus?: string | null
  providerDashboardUrl?: string | null
}

const SAFE_DISPUTE_REF_RE = /^[A-Za-z0-9_-]{2,128}$/

export function buildProviderDisputeDashboardUrl(
  provider: string,
  environment: string,
  disputeRef: string,
): string | null {
  const normalized = provider.trim().toLowerCase()
  if (normalized === 'stripe') {
    const prefix = environment === 'test' ? 'test/' : ''
    if (SAFE_DISPUTE_REF_RE.test(disputeRef)) {
      return `https://dashboard.stripe.com/${prefix}disputes/${encodeURIComponent(disputeRef)}`
    }
    return `https://dashboard.stripe.com/${prefix}disputes`
  }
  if (normalized === 'dodo') {
    return 'https://app.dodopayments.com/disputes'
  }
  if (normalized === 'waffo') {
    return 'https://dashboard.waffo.ai/'
  }
  return null
}

export function toDisputeDto(row: Record<string, unknown>): DisputeDto {
  const provider = String(row.provider)
  const environment = String(row.environment)
  const disputeRef = String(row.dispute_ref)
  const status = row.status as 'open' | 'won' | 'lost'
  const stage = String(row.stage ?? '')
  const reclaimApplied = Number(row.reclaim_applied ?? 0) === 1
  const rawFrozen =
    row.frozen_credits !== undefined && row.frozen_credits !== null
      ? Math.max(0, Number(row.frozen_credits))
      : undefined
  const frozenCredits =
    rawFrozen !== undefined
      ? status === 'open' && stage !== 'warning' && !reclaimApplied
        ? rawFrozen
        : 0
      : undefined
  return {
    provider,
    environment,
    paymentRef: String(row.payment_ref),
    disputeRef,
    chargeId: row.charge_id === null ? null : String(row.charge_id),
    orderId: row.order_id === null ? null : String(row.order_id),
    accountId: row.account_id === null ? null : String(row.account_id),
    ...(row.user_id !== undefined ? { userId: row.user_id === null ? null : String(row.user_id) } : {}),
    status,
    disputeAmount: row.dispute_amount === null || row.dispute_amount === undefined ? null : Number(row.dispute_amount),
    currency: row.currency === null || row.currency === undefined ? null : String(row.currency),
    stage,
    reason: row.reason === null || row.reason === undefined ? null : String(row.reason),
    upstreamStatus: String(row.upstream_status ?? ''),
    evidenceDueAt: row.evidence_due_at === null || row.evidence_due_at === undefined ? null : Number(row.evidence_due_at),
    reclaimApplied,
    reclaimedCredits: Number(row.reclaimed_credits ?? 0),
    shortfallCredits: Number(row.shortfall_credits ?? 0),
    upstreamAtMs: Number(row.upstream_at_ms ?? 0),
    sourceEventRef: String(row.source_event_ref ?? ''),
    adminNote: row.admin_note === null || row.admin_note === undefined ? null : String(row.admin_note),
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
    ...(row.sku !== undefined ? { sku: row.sku === null ? null : String(row.sku) } : {}),
    ...(row.batch_units !== undefined ? { batchUnits: row.batch_units === null ? null : Number(row.batch_units) } : {}),
    ...(row.batch_spent !== undefined ? { batchSpent: row.batch_spent === null ? null : Number(row.batch_spent) } : {}),
    ...(frozenCredits !== undefined ? { frozenCredits } : {}),
    ...(row.window_status !== undefined ? { windowStatus: row.window_status === null ? null : String(row.window_status) } : {}),
    providerDashboardUrl: buildProviderDisputeDashboardUrl(provider, environment, disputeRef),
  }
}

const DISPUTE_SELECT_WITH_RELATIONS = `
  SELECT d.*, o.sku AS sku, o.buyer_id AS user_id,
         b.units AS batch_units,
         COALESCE(bb.spent, 0) AS batch_spent,
         COALESCE(bb.units - COALESCE(bb.spent, 0), 0) AS frozen_credits,
         w.status AS window_status
    FROM starter_payment_disputes d
    LEFT JOIN starter_orders o ON o.id = d.order_id
    LEFT JOIN starter_credit_batches b ON b.id = d.charge_id
    LEFT JOIN starter_batch_balance bb ON bb.id = d.charge_id
    LEFT JOIN starter_active_service_windows w ON w.charge_id = d.charge_id`

export async function listAdminDisputes(
  rawDb: AdminDatabase,
  environment: Mode,
  input: {
    status?: 'open' | 'won' | 'lost' | 'all'
    provider?: string
    search?: string
    includeWarning?: boolean
    page?: number
    pageSize?: number
  } = {},
) {
  const db = rawDb as unknown as Database
  const page = Math.max(1, input.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25))
  const conditions = ['d.environment = ?']
  const values: (string | number)[] = [environment]
  const statusFilter = input.status ?? 'all'
  if (statusFilter !== 'all') {
    conditions.push('d.status = ?')
    values.push(statusFilter)
  }
  if (input.provider) {
    conditions.push('d.provider = ?')
    values.push(input.provider)
  }
  if (input.search?.trim()) {
    conditions.push("(d.dispute_ref LIKE ? ESCAPE '\\' OR d.payment_ref LIKE ? ESCAPE '\\' OR o.id LIKE ? ESCAPE '\\')")
    const like = likeSearchPattern(input.search, 100)
    values.push(like, like, like)
  }
  const where = 'WHERE ' + conditions.join(' AND ')

  try {
    const [countRow, rowsRes, countsRow, warningRow] = await Promise.all([
      sql(db, `SELECT COUNT(*) AS total FROM starter_payment_disputes d LEFT JOIN starter_orders o ON o.id = d.order_id ${where}`, ...values)
        .first<{ total: number }>(),
      sql(db, `${DISPUTE_SELECT_WITH_RELATIONS} ${where} ORDER BY d.updated_at DESC, d.dispute_ref DESC LIMIT ? OFFSET ?`,
        ...values, pageSize, (page - 1) * pageSize)
        .all<Record<string, unknown>>(),
      sql(
        db,
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS openCount,
           SUM(CASE WHEN status = 'won' THEN 1 ELSE 0 END) AS wonCount,
           SUM(CASE WHEN status = 'lost' THEN 1 ELSE 0 END) AS lostCount
           FROM starter_payment_disputes WHERE environment = ?`,
        environment,
      ).first<{ total: number; openCount: number | null; wonCount: number | null; lostCount: number | null }>(),
      sql(
        db,
        `SELECT COUNT(*) AS warningCount FROM starter_payment_disputes WHERE environment = ? AND stage = 'warning'`,
        environment,
      ).first<{ warningCount: number }>(),
    ])

    return {
      items: rowsRes.results.map(toDisputeDto),
      total: Number(countRow?.total ?? 0),
      page,
      pageSize,
      disputeCounts: {
        total: Number(countsRow?.total ?? 0),
        open: Number(countsRow?.openCount ?? 0),
        won: Number(countsRow?.wonCount ?? 0),
        lost: Number(countsRow?.lostCount ?? 0),
        warning: Number(warningRow?.warningCount ?? 0),
      },
    }
  } catch (error) {
    if (isMissingDisputeTable(error)) {
      return {
        items: [] as DisputeDto[],
        total: 0,
        page,
        pageSize,
        disputeCounts: { total: 0, open: 0, won: 0, lost: 0, warning: 0 },
      }
    }
    throw error
  }
}

export async function getAdminDispute(
  rawDb: AdminDatabase,
  environment: Mode,
  input: { disputeRef?: string; paymentRef?: string; provider?: string },
): Promise<{ dispute: DisputeDto } & DisputeDto> {
  const db = rawDb as unknown as Database
  const disputeRef = input.disputeRef?.trim() || ''
  const paymentRef = input.paymentRef?.trim() || ''
  if (!disputeRef && !paymentRef) {
    throw new AdminOperationError('invalid_dispute_ref', 'disputeRef or paymentRef is required', 400)
  }
  const providerClause = input.provider ? ' AND d.provider = ?' : ''
  const providerBinds: string[] = input.provider ? [input.provider] : []
  const whereKey = disputeRef ? 'd.dispute_ref = ?' : 'd.payment_ref = ?'
  const keyBind = disputeRef || paymentRef
  const row = await sql(
    db,
    `${DISPUTE_SELECT_WITH_RELATIONS} WHERE d.environment = ? AND ${whereKey}${providerClause}
     ORDER BY d.updated_at DESC LIMIT 1`,
    environment,
    keyBind,
    ...providerBinds,
  ).first<Record<string, unknown>>()
  if (!row) throw new AdminOperationError('dispute_not_found', 'Dispute record not found', 404)
  const dispute = toDisputeDto(row)
  return { ...dispute, dispute }
}

export async function addAdminDisputeNote(
  rawDb: AdminDatabase,
  environment: Mode,
  principal: AdminPrincipal,
  input: { disputeRef?: string; paymentRef?: string; ref?: string; provider?: string; note?: string; adminNote?: string },
  nowEpoch = now(),
): Promise<{ ok: true; dispute: DisputeDto }> {
  const noteRaw = input.note ?? input.adminNote ?? ''
  const note = noteRaw.trim()
  if (!note || note.length > 2000) {
    throw new AdminOperationError('invalid_note', 'note must be 1..2000 characters', 400)
  }
  const key = input.disputeRef ?? input.paymentRef ?? input.ref ?? ''
  if (!key.trim()) throw new AdminOperationError('invalid_dispute_ref', 'disputeRef or paymentRef is required', 400)

  const existing = await getAdminDispute(rawDb, environment, {
    ...(input.disputeRef || input.ref ? { disputeRef: (input.disputeRef ?? input.ref ?? '').trim() } : {}),
    ...(input.paymentRef ? { paymentRef: input.paymentRef } : {}),
    ...(input.provider ? { provider: input.provider } : {}),
  })

  await rawDb.batch([
    rawDb
      .prepare(
        `UPDATE starter_payment_disputes
            SET admin_note = ?, updated_at = ?
          WHERE environment = ? AND provider = ? AND payment_ref = ?`,
      )
      .bind(note, nowEpoch, environment, existing.provider, existing.paymentRef),
    rawDb
      .prepare(
        `INSERT INTO starter_admin_audit(id, actor, action, target_type, target_id, detail, created)
         VALUES (?, ?, 'dispute_note', 'dispute', ?, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        principal.actorId,
        `${existing.provider}:${environment}:${existing.disputeRef}`,
        JSON.stringify({ disputeRef: existing.disputeRef, paymentRef: existing.paymentRef, note }),
        nowEpoch,
      ),
  ])

  const refreshed = await getAdminDispute(rawDb, environment, {
    disputeRef: existing.disputeRef,
    provider: existing.provider,
  })
  return { ok: true, dispute: refreshed.dispute }
}

/**
 * Account-side frozen dispute summary for /api/commerce/dashboard so customers can see transparent
 * frozen-credit badges during an open non-warning chargeback dispute.
 */
export async function getAccountDisputeSummary(
  rawDb: AdminDatabase | Database,
  accountId: string,
  environment: Mode,
): Promise<{
  frozenDisputeCredits: number
  openDisputes: Array<{
    disputeRef: string
    paymentRef: string
    provider: string
    status: string
    stage: string
    disputeAmount: number | null
    currency: string | null
    reason: string | null
    evidenceDueAt: number | null
    frozenCredits: number
    createdAt: number
    sku: string | null
  }>
}> {
  const db = rawDb as unknown as Database
  try {
    const rows = await sql(
      db,
      `WITH active AS (
         SELECT d.dispute_ref,d.payment_ref,d.provider,d.status,d.stage,d.dispute_amount,d.currency,
           p.reason,p.evidence_due_at,COALESCE(p.created_at,d.upstream_at_ms/1000) AS created_at,
           d.charge_id,d.order_id
         FROM starter_dispute_cases d LEFT JOIN starter_payment_disputes p
           ON p.provider=d.provider AND p.environment=d.environment AND p.dispute_ref=d.dispute_ref
         WHERE d.account_id=? AND d.environment=? AND d.adopted=1 AND d.reclaim_applied=0
           AND d.status IN ('open','lost') AND ${undecided}
         UNION ALL
         SELECT d.dispute_ref,d.payment_ref,d.provider,d.status,d.stage,d.dispute_amount,d.currency,
           d.reason,d.evidence_due_at,d.created_at,d.charge_id,d.order_id
         FROM starter_payment_disputes d WHERE d.account_id=? AND d.environment=?
           AND d.status='open' AND d.reclaim_applied=0 AND ${undecided}
           AND NOT EXISTS (SELECT 1 FROM starter_dispute_cases dc WHERE dc.provider=d.provider
             AND dc.environment=d.environment AND dc.dispute_ref=d.dispute_ref)
       )
       SELECT d.*,o.sku,COALESCE(b.units,c.units) - COALESCE(b.spent,0) AS frozen_credits
         FROM active d JOIN starter_orders o ON o.id=d.order_id
         JOIN starter_charges c ON c.id=d.charge_id AND c.order_id=o.id AND c.refunded=0
         LEFT JOIN starter_batch_balance b ON b.id=c.id
        WHERE o.account_id=? AND COALESCE(b.revoked,0)=0
        ORDER BY d.created_at DESC, d.dispute_ref DESC LIMIT 50`,
      accountId, environment, accountId, environment, accountId,
    ).all<Record<string, unknown>>()

    const counted = new Set<unknown>()
    const frozenAmount = (row: Record<string, unknown>) => {
      if (row.stage === 'warning' || counted.has(row.charge_id)) return 0
      counted.add(row.charge_id)
      return Number(row.frozen_credits ?? 0)
    }
    const openDisputes = rows.results.map(row => ({
      disputeRef: String(row.dispute_ref),
      paymentRef: String(row.payment_ref),
      provider: String(row.provider),
      status: String(row.status),
      stage: String(row.stage ?? ''),
      disputeAmount: row.dispute_amount === null ? null : Number(row.dispute_amount),
      currency: row.currency === null ? null : String(row.currency),
      reason: row.reason === null ? null : String(row.reason),
      evidenceDueAt: row.evidence_due_at === null ? null : Number(row.evidence_due_at),
      frozenCredits: frozenAmount(row),
      createdAt: Number(row.created_at ?? 0),
      sku: row.sku === null ? null : String(row.sku),
    }))
    const frozenDisputeCredits = openDisputes
      .filter(d => d.stage !== 'warning')
      .reduce((sum, d) => sum + d.frozenCredits, 0)
    return { frozenDisputeCredits, openDisputes }
  } catch (error) {
    if (isMissingDisputeTable(error)) return { frozenDisputeCredits: 0, openDisputes: [] }
    throw error
  }
}
