import { AdminOperationError, type AdminDatabase, type AdminPrincipal } from '../admin/control-plane/contracts.ts'
import {
  applyEvent,
  type Adapters,
  type BillingEnv,
  type Mode,
  type Order,
} from './billing.ts'
import type { Database } from './db.ts'
import { ensureCommerceRuntimeHooks } from './lifecycle-hooks.ts'

export const REFUND_CLAIM_TIMEOUT_SECONDS = 300

export interface ProactiveRefundInput {
  readonly orderId: string
  readonly chargeId?: string
  readonly reason: string
  readonly cancelSubscription?: boolean
}

export interface ProactiveRefundResult {
  readonly ok: true
  readonly orderId: string
  readonly chargeId: string
  readonly provider: string
  readonly paymentRef: string
  readonly refundRef: string
  readonly status: 'succeeded' | 'pending'
  readonly idempotent: boolean
  readonly reclaimedUnits: number
  readonly spentUnits: number
  readonly partialReclaimWarning: string | null
  readonly subscriptionCanceled: boolean
  readonly auditId: string
}

interface ChargeRow {
  readonly id: string
  readonly order_id: string
  readonly provider: string
  readonly environment: string
  readonly payment_ref: string
  readonly minor_amount: number
  readonly currency: string
  readonly units: number
  readonly refunded: number
}

interface ClaimRow {
  readonly charge_id: string
  readonly status: string
  readonly idempotency_key: string
  readonly refund_ref: string | null
  readonly updated_at: number
}

/**
 * Initiates a full upstream refund on Waffo, Dodo, or Stripe with:
 * - Atomic `starter_order_refund_claims` lease lock (reclaimable after 5-minute timeout on crash/network error)
 * - Deterministic provider `idempotencyKey = 'starter-refund-' + charge.id`
 * - Strict reuse of `applyEvent(..., { type: 'refund', full: true })` so DB triggers (`starter_reclaim_batch`)
 *   perform exact single-batch credit reclamation and partial-spend detection (`spent > 0 -> partialReclaimWarning`).
 */
export async function executeProactiveRefund(
  db: AdminDatabase,
  env: BillingEnv,
  environment: Mode,
  channels: Adapters,
  principal: AdminPrincipal,
  input: ProactiveRefundInput,
  nowEpoch = Math.floor(Date.now() / 1000),
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<ProactiveRefundResult> {
  ensureCommerceRuntimeHooks()
  const reason = input.reason.trim()
  if (reason.length < 2 || reason.length > 200 || /[\x00-\x1f\x7f]/.test(reason)) {
    throw new AdminOperationError('invalid_reason', 'reason must be 2..200 printable characters', 400)
  }

  const order = await db
    .prepare('SELECT * FROM starter_orders WHERE id = ? AND environment = ?')
    .bind(input.orderId, environment)
    .first<Order>()
  if (!order) {
    throw new AdminOperationError('order_not_found', 'Order not found', 404)
  }
  if (order.provider === 'admin' || order.provider === 'redeem') {
    throw new AdminOperationError(
      'non_refundable_provider',
      'Direct-granted or redeemed orders cannot be refunded through a payment gateway',
      409,
    )
  }

  const charge = input.chargeId
    ? await db
        .prepare(
          `SELECT id, order_id, provider, environment, payment_ref, minor_amount, currency, units, refunded
             FROM starter_charges
            WHERE id = ? AND order_id = ? AND environment = ?`,
        )
        .bind(input.chargeId, order.id, environment)
        .first<ChargeRow>()
    : await db
        .prepare(
          `SELECT id, order_id, provider, environment, payment_ref, minor_amount, currency, units, refunded
             FROM starter_charges
            WHERE order_id = ? AND environment = ? AND minor_amount > 0
            ORDER BY refunded ASC, rowid DESC LIMIT 1`,
        )
        .bind(order.id, environment)
        .first<ChargeRow>()

  if (!charge) {
    throw new AdminOperationError('refundable_charge_not_found', 'No unrefunded paid charge found for this order', 404)
  }
  if (charge.minor_amount <= 0) {
    throw new AdminOperationError('zero_amount_charge', 'Zero-amount charges cannot be refunded upstream', 409)
  }

  const idempotencyKey = `starter-refund-${charge.id}`

  // Check if already refunded or claimed.
  const existingClaim = await db
    .prepare(
      `SELECT charge_id, status, idempotency_key, refund_ref, updated_at
         FROM starter_order_refund_claims
        WHERE charge_id = ?`,
    )
    .bind(charge.id)
    .first<ClaimRow>()

  if (charge.refunded === 1 || existingClaim?.status === 'succeeded') {
    const balance = await db
      .prepare(
        `SELECT COALESCE(b.spent, 0) AS spent, COALESCE(l.units, 0) AS reclaimed
           FROM starter_batch_balance b
           LEFT JOIN starter_credit_ledger l ON l.batch_id = b.id AND l.action = 'reclaim'
          WHERE b.id = ?`,
      )
      .bind(charge.id)
      .first<{ spent: number; reclaimed: number }>()
    const spentUnits = Number(balance?.spent ?? 0)
    return {
      ok: true,
      orderId: order.id,
      chargeId: charge.id,
      provider: order.provider,
      paymentRef: charge.payment_ref,
      refundRef: existingClaim?.refund_ref ?? 'already_refunded',
      status: 'succeeded',
      idempotent: true,
      reclaimedUnits: Number(balance?.reclaimed ?? 0),
      spentUnits,
      partialReclaimWarning:
        spentUnits > 0
          ? `${spentUnits} credits from this batch were already spent before refund; please review manual settlement.`
          : null,
      subscriptionCanceled: false,
      auditId: '',
    }
  }

  if (
    existingClaim?.status === 'in_progress' &&
    existingClaim.updated_at > nowEpoch - REFUND_CLAIM_TIMEOUT_SECONDS
  ) {
    throw new AdminOperationError(
      'refund_in_progress',
      'A refund for this charge is currently in progress. Retry after 5 minutes if it did not complete.',
      409,
    )
  }

  const adapter = channels[order.provider]
  if (!adapter || typeof adapter.refund !== 'function') {
    throw new AdminOperationError(
      'provider_refund_unavailable',
      `Payment provider '${order.provider}' is not configured for proactive refunds`,
      503,
    )
  }

  // Acquire or reclaim atomic lease lock inside starter_order_refund_claims.
  const claimResult = await db
    .prepare(
      `INSERT INTO starter_order_refund_claims(
         charge_id, order_id, provider, environment, idempotency_key,
         status, actor, reason, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, ?)
       ON CONFLICT(charge_id) DO UPDATE SET
         status = 'in_progress',
         actor = excluded.actor,
         reason = excluded.reason,
         error_code = NULL,
         updated_at = excluded.updated_at
       WHERE starter_order_refund_claims.status IN ('failed', 'pending')
          OR (starter_order_refund_claims.status = 'in_progress'
              AND starter_order_refund_claims.updated_at <= ?)`,
    )
    .bind(
      charge.id,
      order.id,
      order.provider,
      environment,
      idempotencyKey,
      principal.actorId,
      reason,
      nowEpoch,
      nowEpoch,
      nowEpoch - REFUND_CLAIM_TIMEOUT_SECONDS,
    )
    .run()

  if (!claimResult.meta?.changes) {
    throw new AdminOperationError('refund_in_progress', 'Refund claim is held by another concurrent request', 409)
  }

  let providerResult: { refundRef: string; status: 'succeeded' | 'pending' }
  try {
    providerResult = await adapter.refund({
      order,
      paymentRef: charge.payment_ref,
      minorAmount: charge.minor_amount,
      currency: charge.currency,
      idempotencyKey,
      reason,
    })
  } catch (error) {
    const errCode =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code: unknown }).code)
        : 'provider_refund_failed'
    await db
      .prepare(
        `UPDATE starter_order_refund_claims
            SET status = 'failed', error_code = ?, updated_at = ?
          WHERE charge_id = ?`,
      )
      .bind(errCode.slice(0, 80), nowEpoch, charge.id)
      .run()
    throw new AdminOperationError('provider_refund_failed', `Upstream refund call failed (${errCode})`, 502)
  }

  if (providerResult.status === 'succeeded') {
    // Strictly reuse billing.ts applyEvent so DB triggers perform exact single-batch credit reclamation.
    await applyEvent(
      db as unknown as Database,
      env,
      order.provider,
      environment,
      `admin-refund:${providerResult.refundRef}`,
      {
        type: 'refund',
        refund: providerResult.refundRef,
        payment: charge.payment_ref,
        currency: charge.currency,
        amount: charge.minor_amount,
        full: true,
      },
      adapter,
      waitUntil,
    )
  }

  let subscriptionCanceled = false
  if (
    input.cancelSubscription === true &&
    order.kind === 'subscription' &&
    order.subscription_ref &&
    typeof adapter.cancelSubscription === 'function'
  ) {
    try {
      await adapter.cancelSubscription(order, `${idempotencyKey}-cancel`)
      subscriptionCanceled = true
    } catch {
      // Refund succeeded; surface cancel status cleanly without hiding the refund outcome.
      subscriptionCanceled = false
    }
  }

  const balance = await db
    .prepare(
      `SELECT COALESCE(b.spent, 0) AS spent, COALESCE(l.units, 0) AS reclaimed
         FROM starter_batch_balance b
         LEFT JOIN starter_credit_ledger l ON l.batch_id = b.id AND l.action = 'reclaim'
        WHERE b.id = ?`,
    )
    .bind(charge.id)
    .first<{ spent: number; reclaimed: number }>()

  const spentUnits = Number(balance?.spent ?? 0)
  const reclaimedUnits = Number(balance?.reclaimed ?? 0)
  const partialReclaimWarning =
    providerResult.status === 'succeeded' && spentUnits > 0
      ? `${spentUnits} credits from this batch were already spent before refund; manual billing review is recommended.`
      : null

  const auditId = crypto.randomUUID()
  await db.batch([
    db
      .prepare(
        `UPDATE starter_order_refund_claims
            SET status = ?, refund_ref = ?, updated_at = ?
          WHERE charge_id = ?`,
      )
      .bind(providerResult.status, providerResult.refundRef, nowEpoch, charge.id),
    db
      .prepare(
        `INSERT INTO starter_admin_audit(id, actor, action, target_type, target_id, detail, created)
         VALUES (?, ?, 'proactive_refund', 'order', ?, ?, ?)`,
      )
      .bind(
        auditId,
        principal.actorId,
        order.id,
        JSON.stringify({
          chargeId: charge.id,
          provider: order.provider,
          paymentRef: charge.payment_ref,
          refundRef: providerResult.refundRef,
          status: providerResult.status,
          reclaimedUnits,
          spentUnits,
          subscriptionCanceled,
          reason,
        }),
        nowEpoch,
      ),
  ])

  return {
    ok: true,
    orderId: order.id,
    chargeId: charge.id,
    provider: order.provider,
    paymentRef: charge.payment_ref,
    refundRef: providerResult.refundRef,
    status: providerResult.status,
    idempotent: false,
    reclaimedUnits,
    spentUnits,
    partialReclaimWarning,
    subscriptionCanceled,
    auditId,
  }
}
