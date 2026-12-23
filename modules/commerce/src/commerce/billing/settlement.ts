import { sql, type Database, type Statement } from '../db.ts'
import type { BillingEnv } from './types.ts'

export function adoptedCaseSql(alias: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias)) throw new Error('invalid_settlement_alias')
  return `${alias}.adopted = 1`
}

// Public identifiers only. A direct Stripe endpoint carries no stable merchant ID.
export function merchantRef(env: BillingEnv, provider: string): string | null {
  if (provider === 'dodo' && env.DODO_BUSINESS_ID) return JSON.stringify([provider, env.DODO_BUSINESS_ID])
  if (provider === 'waffo' && env.WAFFO_MERCHANT_ID && env.WAFFO_STORE_ID) {
    return JSON.stringify([provider, env.WAFFO_MERCHANT_ID, env.WAFFO_STORE_ID])
  }
  return null
}

// All amounts are positive safe integers. TOTAL cannot overflow a SQLite integer;
// a value exceeding the safe integer range cannot equal a valid payment amount.
export function refundCoverageSql(alias: string, amountColumn: 'minor_amount' | 'amount_minor' = 'minor_amount'): string {
  return coverage(alias, amountColumn, false)
}

function coverage(alias: string, amountColumn: 'minor_amount' | 'amount_minor', selectingMember: boolean): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias) || !['minor_amount', 'amount_minor'].includes(amountColumn)) {
    throw new Error('invalid_settlement_column')
  }
  const amount = `${alias}.${amountColumn}`
  // A verified provider total overrides a sum of installments. In particular a
  // Stripe charge may confirm full reimbursement on a smaller final refund.
  // Preserve each original receipt, and mark just the supporting evidence.
  const confirmed = `receipt.full_confirmed = 1 AND receipt.amount = re.amount AND receipt.currency = re.currency
    AND re.conflicted = 0 AND re.currency = ${alias}.currency AND re.amount <= ${amount}
    AND (rm.merchant_ref IS NULL OR rm.merchant_ref = re.merchant_ref)
    AND CASE re.provider
      WHEN 'stripe' THEN re.original_amount = ${amount}
      WHEN 'dodo' THEN re.merchant_ref IS NOT NULL AND re.amount = ${amount}
        AND (re.original_amount IS NULL OR re.original_amount = ${amount})
      WHEN 'waffo' THEN re.merchant_ref IS NOT NULL AND re.original_amount = ${amount} AND re.amount = ${amount}
      ELSE 0 END`
  const authority = `MIN(CASE WHEN ${confirmed} THEN re.refund_ref END)`
  return `(${amount} BETWEEN 1 AND 9007199254740991 AND EXISTS (
    SELECT 1 FROM starter_refund_evidence re
    LEFT JOIN starter_order_merchants rm ON rm.order_id = ${alias}.order_id
    LEFT JOIN starter_refunds receipt ON receipt.provider = re.provider AND receipt.environment = re.environment
      AND receipt.refund_ref = re.refund_ref AND receipt.payment_ref = re.payment_ref
    WHERE re.provider = ${alias}.provider AND re.environment = ${alias}.environment
      AND re.payment_ref = ${alias}.payment_ref
    GROUP BY re.provider, re.environment, re.payment_ref
    HAVING ${authority} ${selectingMember ? '= e.refund_ref' : 'IS NOT NULL'}
      OR (COUNT(*) > 1 AND TOTAL(re.amount) = ${amount}
      AND MIN(CASE WHEN receipt.amount = re.amount AND receipt.currency = re.currency
        AND receipt.full_confirmed = 0 AND re.amount < ${amount} THEN 1 ELSE 0 END) = 1
      AND MAX(re.conflicted) = 0
      AND MIN(re.currency = ${alias}.currency) = 1
      AND MIN(re.original_amount IS NULL OR re.original_amount = ${amount}) = 1
      AND MIN(rm.merchant_ref IS NULL OR re.merchant_ref IS rm.merchant_ref) = 1
      AND COUNT(DISTINCT re.merchant_ref) <= 1
      AND COUNT(re.alias_ref) = COUNT(DISTINCT re.alias_ref))
  ))`
}

// Keep the released single-refund contract for older writers. A refund with
// explicit evidence must pass the evidence checks, including merchant binding.
export function fullRefundSql(alias: string, amountColumn: 'minor_amount' | 'amount_minor' = 'minor_amount') {
  const covered = refundCoverageSql(alias, amountColumn)
  return `(${covered} OR EXISTS (
    SELECT 1 FROM starter_refunds rf
     WHERE rf.provider = ${alias}.provider AND rf.environment = ${alias}.environment
       AND rf.payment_ref = ${alias}.payment_ref AND rf.currency = ${alias}.currency
       AND rf.amount = ${alias}.${amountColumn} AND rf.amount > 0 AND rf.full_confirmed = 1
       AND NOT EXISTS (SELECT 1 FROM starter_refund_evidence proof
         WHERE proof.provider = rf.provider AND proof.environment = rf.environment
           AND (proof.payment_ref = rf.payment_ref OR proof.refund_ref = rf.refund_ref OR proof.alias_ref = rf.refund_ref))
  ))`
}

export function settleRefunds(db: Database, provider: string, environment: string, paymentRef: string, eventRef: string): Statement[] {
  const key = [provider, environment, paymentRef]
  const match = (alias: string) => `${alias}.provider = ? AND ${alias}.environment = ? AND ${alias}.payment_ref = ?`
  const proof = `EXISTS (SELECT 1 FROM starter_charges c WHERE ${match('c')} AND ${coverage('c','minor_amount',true)})
    OR EXISTS (SELECT 1 FROM starter_pending_renewals p WHERE ${match('p')} AND p.status = 'resolved'
      AND ${coverage('p','amount_minor',true)})`
  return [
    sql(db, `UPDATE starter_charges AS c SET refunded = 1
      WHERE ${match('c')} AND c.refunded = 0 AND ${fullRefundSql('c')}`, ...key),
    sql(db, `UPDATE starter_pending_renewals AS p SET status = 'resolved', resolved_at = unixepoch()
      WHERE ${match('p')} AND p.status = 'pending' AND ${fullRefundSql('p', 'amount_minor')}`, ...key),
    sql(db, `DELETE FROM starter_billing_reviews
       WHERE reason = 'pending_renewal_confirmation' AND provider = ? AND environment = ?
         AND EXISTS (SELECT 1 FROM starter_pending_renewals p WHERE ${match('p')}
           AND p.event_ref = starter_billing_reviews.event_ref AND p.order_id = starter_billing_reviews.order_id
           AND p.status = 'resolved' AND ${fullRefundSql('p', 'amount_minor')})
         AND NOT EXISTS (SELECT 1 FROM starter_review_resolutions rr
           WHERE rr.kind = 'exception' AND rr.provider = starter_billing_reviews.provider
             AND rr.environment = starter_billing_reviews.environment AND rr.ref = starter_billing_reviews.event_ref)`,
    provider, environment, ...key),
    sql(db, `UPDATE starter_refund_evidence AS e SET applied_event_ref = ?
      WHERE ${match('e')} AND e.applied_event_ref IS NULL AND (${proof})`, eventRef, ...key, ...key, ...key),
    sql(db, `UPDATE starter_refunds AS r SET status = 'applied'
      WHERE ${match('r')} AND r.status = 'review' AND (
        EXISTS (SELECT 1 FROM starter_refund_evidence e WHERE e.provider = r.provider AND e.environment = r.environment
          AND e.payment_ref = r.payment_ref AND (e.refund_ref = r.refund_ref OR e.alias_ref = r.refund_ref)
          AND e.applied_event_ref IS NOT NULL AND e.currency = r.currency AND e.amount = r.amount)
        OR (r.full_confirmed = 1 AND NOT EXISTS (
          SELECT 1 FROM starter_refund_evidence e WHERE e.provider = r.provider AND e.environment = r.environment
            AND e.payment_ref = r.payment_ref) AND (
          EXISTS (SELECT 1 FROM starter_charges c WHERE ${match('c')} AND c.refunded = 1
            AND r.amount = c.minor_amount AND r.currency = c.currency AND ${fullRefundSql('c')})
          OR EXISTS (SELECT 1 FROM starter_pending_renewals p WHERE ${match('p')} AND p.status = 'resolved'
            AND r.amount = p.amount_minor AND r.currency = p.currency AND ${fullRefundSql('p', 'amount_minor')}))))`,
    ...key, ...key, ...key),
    sql(db, `UPDATE starter_orders SET status = 'refunded' WHERE kind <> 'subscription'
      AND id IN (SELECT c.order_id FROM starter_charges c
        WHERE ${match('c')} AND c.refunded = 1 AND ${fullRefundSql('c')})`, ...key),
    sql(db, `DELETE FROM starter_dispute_freezes WHERE charge_id IN (
      SELECT c.id FROM starter_charges c WHERE ${match('c')} AND c.refunded = 1)`, ...key),
    sql(db, `UPDATE starter_early_refunds AS er SET matched_at = unixepoch(),
        order_id = (SELECT c.order_id FROM starter_charges c WHERE ${match('c')})
      WHERE ${match('er')} AND er.matched_at IS NULL
        AND EXISTS (SELECT 1 FROM starter_charges c WHERE ${match('c')}
          AND c.refunded = 1 AND c.minor_amount = er.amount_minor AND c.currency = er.currency
          AND ${fullRefundSql('c')})`, ...key, ...key, ...key),
  ]
}

// An authorized caller inserts the immutable decision conditionally in the
// same batch. No account-wide debit, and a stale preview cannot select a new charge.
export function executeDisputeDecision(db: Database, actor: string, requestId: string, requestHash: string): Statement[] {
  const args = [actor, requestId, requestHash]
  const target = `SELECT c.id FROM starter_dispute_decisions x
    JOIN starter_dispute_cases d USING (provider, environment, payment_ref, dispute_ref)
    JOIN starter_charges c ON c.id = x.charge_id AND c.provider = x.provider
      AND c.environment = x.environment AND c.payment_ref = x.payment_ref
    JOIN starter_orders o ON o.id = c.order_id AND o.provider = c.provider AND o.environment = c.environment
    LEFT JOIN starter_order_merchants m ON m.order_id = c.order_id
    WHERE x.actor = ? AND x.request_id = ? AND x.request_hash = ? AND x.action = 'executed'
      AND d.status = 'lost' AND d.dispute_amount = c.minor_amount AND c.minor_amount > 0 AND d.currency = c.currency
      AND (d.order_id IS NULL OR d.order_id = c.order_id) AND (d.account_id IS NULL OR d.account_id = o.account_id)
      AND (d.charge_id IS NULL OR d.charge_id = c.id)
      AND (d.merchant_ref IS NULL OR m.merchant_ref IS NULL OR d.merchant_ref = m.merchant_ref)`
  // changes() refers to the immediately preceding statement in this batch.
  // A no-op transition must not claim a prior refund or another case's recovery.
  const decision = `x.actor = ? AND x.request_id = ? AND x.request_hash = ? AND x.action = 'executed'`
  return [
    sql(db, `UPDATE starter_charges SET refunded = 1 WHERE refunded = 0 AND id IN (${target})`, ...args),
    sql(db, `UPDATE starter_dispute_cases AS d SET charge_id = c.id, order_id = c.order_id,
        account_id = o.account_id, reclaim_applied = 1
      FROM starter_dispute_decisions x JOIN starter_charges c ON c.id = x.charge_id
      JOIN starter_orders o ON o.id = c.order_id
      WHERE changes() = 1 AND ${decision} AND c.refunded = 1
        AND x.provider = d.provider AND x.environment = d.environment
        AND x.payment_ref = d.payment_ref AND x.dispute_ref = d.dispute_ref`, ...args),
    sql(db, `UPDATE starter_payment_disputes AS p SET charge_id = d.charge_id, order_id = d.order_id,
        account_id = d.account_id, reclaim_applied = 1, updated_at = unixepoch(),
        reclaimed_credits = COALESCE((SELECT SUM(l.units) FROM starter_credit_ledger l
          WHERE l.batch_id = d.charge_id AND l.action = 'reclaim'), 0),
        shortfall_credits = COALESCE((SELECT spent FROM starter_batch_balance WHERE id = d.charge_id), 0)
      FROM starter_dispute_decisions x JOIN starter_dispute_cases d USING (provider, environment, payment_ref, dispute_ref)
      WHERE changes() = 1 AND ${decision} AND d.reclaim_applied = 1 AND d.charge_id = x.charge_id
        AND x.provider = p.provider AND x.environment = p.environment
        AND x.payment_ref = p.payment_ref AND x.dispute_ref = p.dispute_ref`, ...args),
    sql(db, `DELETE FROM starter_dispute_freezes WHERE charge_id IN (
      ${target} AND c.refunded = 1 AND d.reclaim_applied = 1)`, ...args),
  ]
}
