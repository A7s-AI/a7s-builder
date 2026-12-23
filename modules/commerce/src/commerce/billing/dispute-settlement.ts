import { sql, type Database, type Statement } from '../db.ts'
import { adoptedCaseSql, fullRefundSql } from './settlement.ts'

// A case can change its upstream status after a human decision, but can no
// longer drive financial writes. Never infer a decision from a note or review.
export const undecided = `NOT EXISTS (
  SELECT 1 FROM starter_dispute_decisions x WHERE x.provider = d.provider AND x.environment = d.environment
   AND x.payment_ref = d.payment_ref AND x.dispute_ref = d.dispute_ref)`

const boundCase = `d.charge_id = c.id AND ${adoptedCaseSql('d')} AND d.reclaim_applied = 0 AND ${undecided}`
const pendingRisk = `((d.status = 'open' AND d.stage <> 'warning') OR d.status = 'lost')`
export const disputedCharge = `EXISTS (
  SELECT 1 FROM starter_dispute_cases d WHERE ${boundCase} AND ${pendingRisk}
  UNION ALL
  SELECT 1 FROM starter_payment_disputes d WHERE d.charge_id = c.id AND ${pendingRisk}
    AND d.reclaim_applied = 0 AND ${undecided}
    AND NOT EXISTS (SELECT 1 FROM starter_dispute_cases dc WHERE dc.adopted = 1 AND dc.provider = d.provider
      AND dc.environment = d.environment AND dc.dispute_ref = d.dispute_ref)
)`

export type ChargeScope = { where: string; args: string[] }
export const forOrder = (orderId: string): ChargeScope => ({ where: 'c.order_id = ?', args: [orderId] })

// Re-read both sides under the write lock. An order hint narrows a match;
// it must never redirect a provider payment to another account.
export function linkCases(db: Database, scope: ChargeScope): Statement[] {
  return [
    sql(db, `UPDATE starter_dispute_cases AS d SET charge_id = c.id, order_id = c.order_id,
        account_id = o.account_id, currency = COALESCE(d.currency, c.currency)
      FROM starter_charges c JOIN starter_orders o ON o.id = c.order_id
      LEFT JOIN starter_order_merchants m ON m.order_id = o.id
      WHERE ${scope.where} AND ${adoptedCaseSql('d')} AND d.charge_id IS NULL AND ${undecided}
        AND d.provider = c.provider AND d.environment = c.environment AND d.payment_ref = c.payment_ref
        AND o.provider = c.provider AND o.environment = c.environment
        AND (d.order_id IS NULL OR d.order_id = o.id) AND (d.account_id IS NULL OR d.account_id = o.account_id)
        AND (m.merchant_ref IS NULL OR m.merchant_ref = d.merchant_ref)
        AND (d.currency IS NULL OR d.currency = c.currency)
        AND (d.dispute_amount IS NULL OR d.dispute_amount <= c.minor_amount)`, ...scope.args),
    sql(db, `UPDATE starter_payment_disputes AS p SET charge_id = d.charge_id,
        order_id = d.order_id, account_id = d.account_id, currency = d.currency
      FROM starter_dispute_cases d JOIN starter_charges c ON c.id = d.charge_id
      WHERE ${scope.where} AND ${undecided} AND p.charge_id IS NULL
        AND p.provider = d.provider AND p.environment = d.environment
        AND p.payment_ref = d.payment_ref AND p.dispute_ref = d.dispute_ref`, ...scope.args),
  ]
}

export function applyLosses(db: Database, scope: ChargeScope): Statement[] {
  const fullLoss = `d.status = 'lost' AND d.dispute_amount = c.minor_amount
    AND c.minor_amount > 0 AND d.currency = c.currency`
  return [
    // Only this transition invokes the original batch-reclaim trigger.
    sql(db, `UPDATE starter_charges AS c SET refunded = 1 WHERE ${scope.where} AND c.refunded = 0
      AND EXISTS (SELECT 1 FROM starter_dispute_cases d WHERE ${boundCase} AND ${fullLoss})`, ...scope.args),
    sql(db, `UPDATE starter_dispute_cases AS d SET reclaim_applied = 1
      FROM starter_charges c WHERE ${scope.where} AND c.refunded = 1 AND ${boundCase} AND ${fullLoss}`, ...scope.args),
    // A nominal charge with no issued batch cannot create a shortfall.
    sql(db, `UPDATE starter_payment_disputes AS p SET reclaim_applied = 1,
        reclaimed_credits = COALESCE((SELECT SUM(l.units) FROM starter_credit_ledger l
          WHERE l.batch_id = c.id AND l.action = 'reclaim'), 0),
        shortfall_credits = COALESCE((SELECT spent FROM starter_batch_balance WHERE id = c.id), 0)
      FROM starter_dispute_cases d JOIN starter_charges c ON c.id = d.charge_id
      WHERE ${scope.where} AND d.reclaim_applied = 1 AND p.reclaim_applied = 0
        AND p.provider = d.provider AND p.environment = d.environment
        AND p.payment_ref = d.payment_ref AND p.dispute_ref = d.dispute_ref AND ${undecided}`, ...scope.args),
    sql(db, `DELETE FROM starter_active_service_windows WHERE cycle_ref = 'dispf:' || charge_id
      AND charge_id IN (SELECT c.id FROM starter_charges c WHERE ${scope.where} AND c.refunded = 1)`, ...scope.args),
    sql(db, `DELETE FROM starter_dispute_freezes WHERE charge_id IN (
      SELECT c.id FROM starter_charges c WHERE ${scope.where} AND c.refunded = 1)`, ...scope.args),
  ]
}

// Always run after a window write, even if the credit INSERT was a no-op.
// Period conflicts have separate ownership and must not be released by a win.
export function freezeCases(db: Database, scope: ChargeScope): Statement[] {
  const ids = `SELECT c.id FROM starter_charges c WHERE ${scope.where} AND c.refunded = 0 AND ${disputedCharge}`
  return [
    sql(db, `INSERT INTO starter_dispute_freezes(charge_id, dispute_provider, dispute_environment,
        dispute_payment_ref, window_id, created_window, previous_window_status, created_at)
      SELECT c.id, c.provider, c.environment, c.payment_ref, w.id, w.id IS NULL, w.status, unixepoch()
      FROM starter_charges c JOIN starter_credit_batches b ON b.id = c.id
      LEFT JOIN starter_active_service_windows w ON w.charge_id = c.id
      WHERE ${scope.where} AND c.refunded = 0 AND b.revoked = 0 AND (w.id IS NULL OR w.status = 'active')
        AND ${disputedCharge} ON CONFLICT(charge_id) DO NOTHING`, ...scope.args),
    sql(db, `UPDATE starter_active_service_windows SET status = 'disputed'
      WHERE status = 'active' AND charge_id IN (${ids})
        AND charge_id IN (SELECT f.charge_id FROM starter_dispute_freezes f WHERE f.created_window = 0)`, ...scope.args),
    sql(db, `INSERT OR IGNORE INTO starter_active_service_windows
        (id, order_id, charge_id, cycle_ref, starts_at, expires_at, status, created_at)
      SELECT 'dfw:' || c.id, c.order_id, c.id, 'dispf:' || c.id, b.starts,
        CASE WHEN b.expires > b.starts THEN b.expires ELSE b.starts + 315360000 END, 'disputed', unixepoch()
      FROM starter_charges c JOIN starter_credit_batches b ON b.id = c.id
      JOIN starter_dispute_freezes f ON f.charge_id = c.id AND f.created_window = 1
      WHERE ${scope.where} AND c.refunded = 0 AND ${disputedCharge}`, ...scope.args),
  ]
}

export function releaseCases(db: Database, scope: ChargeScope): Statement[] {
  const ids = `SELECT c.id FROM starter_charges c JOIN starter_dispute_freezes f ON f.charge_id = c.id
    JOIN starter_credit_batches b ON b.id = c.id
    WHERE ${scope.where} AND c.refunded = 0 AND b.revoked = 0 AND NOT ${disputedCharge}
      AND NOT EXISTS (SELECT 1 FROM starter_subscription_periods p WHERE p.order_id = c.order_id
        AND p.subscription_ref = c.subscription_ref AND p.cycle_ref = c.cycle_ref AND p.conflict_event_ref IS NOT NULL)`
  return [
    sql(db, `UPDATE starter_active_service_windows AS w SET status = 'active'
      WHERE w.status = 'disputed' AND w.charge_id IN (${ids} AND f.created_window = 0 AND f.window_id = w.id)
        AND NOT EXISTS (SELECT 1 FROM starter_active_service_windows other
          WHERE other.order_id = w.order_id AND other.id <> w.id AND other.status = 'active'
            AND other.starts_at < w.expires_at AND w.starts_at < other.expires_at)`, ...scope.args),
    sql(db, `DELETE FROM starter_active_service_windows WHERE cycle_ref = 'dispf:' || charge_id
      AND status = 'disputed' AND charge_id IN (${ids} AND f.created_window = 1)`, ...scope.args),
    sql(db, `DELETE FROM starter_dispute_freezes WHERE charge_id IN (${ids})
      AND NOT EXISTS (SELECT 1 FROM starter_active_service_windows w
        WHERE w.charge_id = starter_dispute_freezes.charge_id AND w.status = 'disputed')`, ...scope.args),
  ]
}

export function grantEligible(db: Database, scope: ChargeScope): Statement {
  return sql(db, `INSERT INTO starter_credit_batches(id, account_id, units, starts, expires)
    SELECT c.id, o.account_id, c.units,
      CASE WHEN o.kind = 'subscription' THEN w.starts_at ELSE COALESCE(c.period_start, o.created) END,
      CASE WHEN o.kind = 'subscription' THEN w.expires_at ELSE c.period_end END
    FROM starter_charges c JOIN starter_orders o ON o.id = c.order_id
    LEFT JOIN starter_active_service_windows w ON w.charge_id = c.id AND w.status = 'active'
    WHERE ${scope.where} AND c.units > 0 AND c.refunded = 0
      AND NOT ${disputedCharge} AND NOT ${fullRefundSql('c')}
      AND (o.kind <> 'subscription' OR (w.id IS NOT NULL AND c.subscription_ref = o.subscription_ref
        AND COALESCE(o.subscription_status, 'active') NOT IN ('paused','ended')
        AND NOT EXISTS (SELECT 1 FROM starter_subscription_periods p
          WHERE p.order_id = c.order_id AND p.subscription_ref = c.subscription_ref
            AND p.cycle_ref = c.cycle_ref AND p.conflict_event_ref IS NOT NULL)))
    ON CONFLICT(id) DO NOTHING`, ...scope.args)
}
