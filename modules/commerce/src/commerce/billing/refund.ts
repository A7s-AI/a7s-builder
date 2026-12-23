import { sql, type Database, type Statement } from '../db.ts'
import { checkedRef, positive } from './catalog.ts'
import { merchantRef, settleRefunds } from './settlement.ts'
import { fireLifecycleHook } from './hooks.ts'
import {
  isOrderRevisionConflictError,
  MAX_CAS_RETRIES,
} from './period-reconciler.ts'
import type { BillingEnv, Mode, Order, PaymentEvent, Provider } from './types.ts'

export type RefundPaymentEvent = Extract<PaymentEvent, { type: 'refund' }>

export interface ApplyRefundWebhookContext {
  db: Database
  env: BillingEnv
  provider: Provider
  environment: Mode
  eventId: string
  event: RefundPaymentEvent
  waitUntil?: (promise: Promise<unknown>) => void
  claimEvent: (orderId?: string | null, extraDetails?: Record<string, unknown>) => Statement[]
  casOrder: (targetOrder: { id: string; revision?: number }) => Statement
  commitEventBatch: (statements: Statement[]) => Promise<'committed' | 'duplicate'>
  changesOfStatement: (statement: Statement) => number
  findOrder: (id: string) => Promise<Order | null>
}

/** A duplicate delivery may contradict, but can never replace, a verified installment. */
export async function markRefundConflict(
  db: Database, env: BillingEnv, provider: Provider, environment: Mode, eventId: string, event: RefundPaymentEvent,
): Promise<void> {
  const { evidence, amount, currency, payment, refund } = event
  if (!evidence || !positive(amount) || !/^[A-Z]{3}$/.test(currency)) return
  const merchant = merchantRef(env, provider)
  if (provider !== 'stripe' && !merchant) return
  const scope = `provider=? AND environment=? AND refund_ref=? AND payment_ref=? AND merchant_ref IS ?
    AND source_event_ref=? AND conflicted=0`
  const key = [provider, environment, refund, payment, merchant, eventId]
  const prior = await sql(db, `SELECT amount, currency, original_amount, alias_ref,
      (SELECT full_confirmed FROM starter_refunds r WHERE r.provider=e.provider AND r.environment=e.environment
        AND r.payment_ref=e.payment_ref AND r.refund_ref=e.refund_ref) AS full
    FROM starter_refund_evidence e WHERE ${scope}`, ...key)
    .first<{ amount: number; currency: string; original_amount: number | null; alias_ref: string | null; full: number | null }>()
  if (prior && (prior.amount !== amount || prior.currency !== currency ||
      (provider === 'dodo' && prior.full !== null && prior.full !== Number(event.full)) ||
      prior.original_amount !== (evidence.originalAmount ?? null) || prior.alias_ref !== (evidence.alias ?? null))) {
    await sql(db, `UPDATE starter_refund_evidence SET conflicted=1 WHERE ${scope}
      AND amount=? AND currency=? AND original_amount IS ? AND alias_ref IS ?`,
    ...key, prior.amount, prior.currency, prior.original_amount, prior.alias_ref).run()
  }
}

/** Keep the provider's original facts. Never promote a generic review to a successful installment. */
function evidenceStatements(ctx: ApplyRefundWebhookContext): Statement[] {
  const { db, env, event, eventId, provider, environment } = ctx
  const { evidence, refund, payment, amount, currency } = event
  if (!evidence || !positive(amount) || !/^[A-Z]{3}$/.test(currency)) return []
  const merchant = merchantRef(env, provider)
  if ((provider === 'dodo' || provider === 'waffo') && !merchant) return []
  const alias = evidence.alias ?? null
  const original = evidence.originalAmount ?? null
  const statements = [
    sql(db, `INSERT INTO starter_refund_evidence (
      provider, environment, refund_ref, payment_ref, amount, currency, source_event_ref,
      original_amount, merchant_ref, alias_ref, created_at, conflicted
    )
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch(),
      CASE WHEN r.payment_ref = ? AND r.currency = ? AND r.amount = ?
        AND (r.provider <> 'dodo' OR r.full_confirmed = ?) THEN 0 ELSE 1 END
      FROM starter_refunds r WHERE r.provider = ? AND r.environment = ? AND r.refund_ref = ?
    ON CONFLICT(provider, environment, refund_ref) DO UPDATE SET conflicted = 1
     WHERE starter_refund_evidence.payment_ref = excluded.payment_ref
       AND starter_refund_evidence.merchant_ref IS excluded.merchant_ref
       AND starter_refund_evidence.conflicted = 0
       AND (excluded.conflicted = 1
         OR starter_refund_evidence.amount <> excluded.amount
         OR starter_refund_evidence.currency <> excluded.currency
         OR starter_refund_evidence.original_amount IS NOT excluded.original_amount
         OR starter_refund_evidence.alias_ref IS NOT excluded.alias_ref)`,
    provider, environment, refund, payment, amount, currency, eventId, original, merchant, alias,
    payment, currency, amount, Number(event.full), provider, environment, refund),
  ]
  if (alias) {
    statements.push(sql(db, `UPDATE starter_refund_evidence SET conflicted = 1
      WHERE provider = ? AND environment = ? AND payment_ref = ? AND merchant_ref IS ? AND alias_ref = ? AND conflicted = 0
        AND EXISTS (SELECT 1 FROM starter_refund_evidence e
          WHERE e.provider = ? AND e.environment = ? AND e.alias_ref = ?
            AND e.merchant_ref IS starter_refund_evidence.merchant_ref AND e.refund_ref <> starter_refund_evidence.refund_ref)`,
    provider, environment, payment, merchant, alias, provider, environment, alias))
  }
  // The expanded charge total is a consistency check, never another installment.
  if (!event.full && evidence.refundedTotal !== undefined && evidence.refundedTotal !== original) {
    statements.push(sql(db, `UPDATE starter_refund_evidence SET conflicted = 1
       WHERE provider = ? AND environment = ? AND refund_ref = ? AND source_event_ref = ?
         AND NOT EXISTS (SELECT 1 FROM starter_refunds r WHERE r.provider=? AND r.environment=?
           AND r.payment_ref=? AND r.full_confirmed=1 AND r.status='applied')
         AND (SELECT TOTAL(amount) FROM starter_refund_evidence
               WHERE provider = ? AND environment = ? AND payment_ref = ?) > ?`,
    provider, environment, refund, eventId, provider, environment, payment, provider, environment, payment, evidence.refundedTotal))
  }
  return statements
}

export async function applyRefundWebhookEvent(ctx: ApplyRefundWebhookContext): Promise<void> {
  const { db, env, provider, environment, eventId, event, waitUntil, claimEvent, casOrder, commitEventBatch, findOrder } = ctx
  const paymentRef = checkedRef(event.payment)
  const refundRef = checkedRef(event.refund)
  const key = [provider, environment, paymentRef]
  if (event.failed) {
    await commitEventBatch([
      ...claimEvent(null),
      sql(db, `UPDATE starter_refund_evidence SET conflicted = 1
        WHERE provider = ? AND environment = ? AND payment_ref = ? AND refund_ref = ?
          AND merchant_ref IS ? AND applied_event_ref IS NULL`, ...key, refundRef, merchantRef(env, provider)),
    ])
    return
  }
  const amount = positive(event.amount) ? event.amount : null
  const full = event.full && amount !== null && /^[A-Z]{3}$/.test(event.currency)
  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
    const target = await sql(db, `SELECT order_id FROM starter_charges
        WHERE provider = ? AND environment = ? AND payment_ref = ?
      UNION ALL SELECT order_id FROM starter_pending_renewals
        WHERE provider = ? AND environment = ? AND payment_ref = ? AND status = 'pending' LIMIT 1`,
    ...key, ...key).first<{ order_id: string }>()
    const orderId = target?.order_id ?? null
    const order = orderId ? await findOrder(orderId) : null
    // Only a repeated whole-payment refund is redundant. Keep separate installment IDs,
    // including ones whose expanded Charge already reports a fully refunded payment.
    const whole = full && (!event.evidence?.originalAmount || amount === event.evidence.originalAmount)
    const record = sql(db, `INSERT INTO starter_refunds(
        provider, environment, refund_ref, payment_ref, amount, currency, full_confirmed, status, created)
      SELECT ?, ?, ?, ?, ?, ?, ?, 'review', unixepoch()
       WHERE ? = 0 OR NOT EXISTS (
         SELECT 1 FROM starter_refunds WHERE provider = ? AND environment = ? AND payment_ref = ?
           AND full_confirmed = 1 AND status = 'applied' AND amount = ? AND currency = ?
           AND refund_ref <> ?
       )
      ON CONFLICT(provider, environment, refund_ref) DO UPDATE SET full_confirmed = 1,
        amount = excluded.amount, currency = excluded.currency
      WHERE excluded.full_confirmed = 1 AND starter_refunds.status = 'review'
        AND starter_refunds.full_confirmed = 0 AND starter_refunds.payment_ref = excluded.payment_ref
        AND (starter_refunds.amount IS NULL OR starter_refunds.amount = excluded.amount)
        AND (starter_refunds.currency IS NULL OR starter_refunds.currency = excluded.currency)
        AND NOT EXISTS (SELECT 1 FROM starter_refund_evidence prior
          WHERE prior.provider=excluded.provider AND prior.environment=excluded.environment
            AND prior.refund_ref=excluded.refund_ref AND (prior.provider <> 'stripe'
              OR prior.amount <> excluded.amount OR prior.currency <> excluded.currency
              OR prior.payment_ref <> excluded.payment_ref OR prior.original_amount IS NOT ? OR prior.conflicted=1))`,
    provider, environment, refundRef, paymentRef, amount, event.currency, Number(full), Number(whole), ...key,
    amount, event.currency, refundRef, event.evidence?.originalAmount ?? null)
    const settlement = settleRefunds(db, provider, environment, paymentRef, eventId)
    const batch = [
      ...claimEvent(orderId), ...(order ? [casOrder(order)] : []), record, ...evidenceStatements(ctx),
    ]
    if (!orderId && whole) {
      batch.push(sql(db, `INSERT INTO starter_early_refunds(
          provider, environment, payment_ref, refund_ref, order_id, amount_minor, currency, event_ref, matched_at, recorded_at)
        SELECT provider, environment, payment_ref, refund_ref, NULL, amount, currency, ?, NULL, unixepoch()
          FROM starter_refunds r
         WHERE r.provider = ? AND r.environment = ? AND r.payment_ref = ? AND r.refund_ref = ?
           AND r.full_confirmed = 1 AND r.amount = ? AND r.currency = ?
           AND NOT EXISTS (SELECT 1 FROM starter_charges WHERE provider = ? AND environment = ? AND payment_ref = ?)
           AND NOT EXISTS (SELECT 1 FROM starter_refund_evidence e
             WHERE e.provider = r.provider AND e.environment = r.environment AND e.payment_ref = r.payment_ref
               AND e.refund_ref = r.refund_ref AND e.conflicted = 1)
        ON CONFLICT(provider, environment, payment_ref) DO NOTHING`,
      eventId, ...key, refundRef, amount, event.currency, ...key))
    }
    try {
      if (await commitEventBatch([...batch, ...settlement]) === 'duplicate') {
        await markRefundConflict(db, env, provider, environment, eventId, event)
        return
      }
    } catch (error) {
      if (attempt + 1 < MAX_CAS_RETRIES && (isOrderRevisionConflictError(error) ||
          (error instanceof Error && error.message.includes('pending_renewal_arrived')))) continue
      throw error
    }
    const [chargeChanged, pendingChanged, marked] = [0, 1, 3].map(i => ctx.changesOfStatement(settlement[i]!))
    if (chargeChanged || pendingChanged) {
      await fireLifecycleHook('onChargeRefunded', {
        env, provider, environment, orderId, paymentRef, refundRef, amountMinor: amount,
        currency: event.currency, full: true,
      }, waitUntil)
    } else if (!marked && ctx.changesOfStatement(record)) {
      await fireLifecycleHook('onReviewCreated', {
        env, provider, environment, orderId, eventRef: eventId, reason: 'refund_requires_review',
      }, waitUntil)
    }
    return
  }
}
