import { owner, scopeGuard, type AccountContext } from '../accounts.ts'
import { now, sql, type Database } from '../db.ts'
import { mode } from './catalog.ts'
import { merchantRef as resolveEnvMerchantRef } from './settlement.ts'
import type { BillingEnv, Mode, Order, Provider } from './types.ts'

export const PAYMENT_RETURN_EVENT_NAME = 'payment_return_observed'
export const PAYMENT_REMINDER_PROVIDERS = ['waffo', 'dodo', 'stripe'] as const
export type ReminderProvider = (typeof PAYMENT_REMINDER_PROVIDERS)[number]

/** Buyers must wait a full 10 minutes (600s) after their first eligible return before a reminder fires. */
export const RETURN_REMINDER_DELAY_SECONDS = 600

/** Bound per-order return reminder scans to recent returns (14 days) so large histories stay indexed and fast. */
export const MAX_RETURN_LOOKBACK_DAYS = 14
export const MAX_RETURN_LOOKBACK_SECONDS = MAX_RETURN_LOOKBACK_DAYS * 86400

/** Default page size for per-order return reminders shown in the Admin Console. */
export const DEFAULT_ORDER_REMINDER_LIMIT = 50

/** Channels that received a valid notice within 7 days never raise yellow config warnings from small abandoned checkouts alone. */
export const RECENT_HEALTHY_NOTICE_WINDOW_SECONDS = 7 * 86400

/**
 * Rolling baseline window (30 days) for adaptive webhook silence thresholds and inactive-channel cutoff.
 * Any post-notice silence check ONLY counts checkout orders created within the last 30 days
 * (`created > max(lastValidEventAt, now - 30d)`), so retired/inactive providers stay silent.
 *
 * Verified checkout-expiration webhook coverage (official docs + local provider handlers):
 * - Stripe (`stripe.ts`): explicitly receives and handles `checkout.session.expired` (plus payment failures),
 *   recording it into `starter_payment_events` after signature verification.
 * - Waffo Pancake (`waffo.ts`): official event is `checkout.expired` (Waffo Pancake webhook docs); `waffo.ts` does not
 *   yet map it to order failure, though if enabled on the merchant webhook it passes signature verification
 *   and is recorded via `claimEvent(null)` in `starter_payment_events` without mutating orders/ledger.
 * - Dodo Payments (`dodo.ts`): explicitly handles `payment.failed` / `payment.cancelled`; Dodo has no
 *   standalone `checkout.expired` webhook (abandoned checkouts use opt-in `abandoned_checkout.detected`).
 */
export const ADAPTIVE_BASELINE_WINDOW_DAYS = 30
export const ADAPTIVE_BASELINE_WINDOW_SECONDS = ADAPTIVE_BASELINE_WINDOW_DAYS * 86400

/** Adaptive post-notice silence threshold parameters for channels that previously received valid notices. */
export const ADAPTIVE_MIN_BASELINE_EVENTS = 5
export const ADAPTIVE_EVENT_MULTIPLIER = 7
export const ADAPTIVE_MIN_ORDERS_THRESHOLD = 10
export const ADAPTIVE_LOW_SAMPLE_ORDERS_THRESHOLD = 30

export const POST_NOTICE_SILENCE_MIN_ORDERS = ADAPTIVE_MIN_ORDERS_THRESHOLD
export const POST_NOTICE_SILENCE_MIN_BUYERS = 5
export const POST_NOTICE_SILENCE_MIN_AGE_SECONDS = 3600
/** Cap each distinct buyer's contribution during post-notice outage detection to prevent single-buyer refresh spam. */
export const POST_NOTICE_MAX_ORDERS_PER_BUYER = 2

export interface ChannelHealthPolicy {
  /** Lookback window for recent checkout orders & valid notifications (seconds). */
  readonly windowSeconds: number
  /** Minimum age of the earliest recent order in the window before hinting a webhook config issue. */
  readonly minWindowSpanSeconds: number
  /** Minimum number of recent checkout orders required so sparse traffic never triggers false alerts. */
  readonly minOrderCount: number
  /** Minimum distinct buyers required so one user repeatedly abandoning checkout does not trigger alerts. */
  readonly minDistinctBuyers: number
  /** Window within which a prior valid notice suppresses small unpaid-checkout config warnings. */
  readonly recentHealthyNoticeWindowSeconds: number
  /** Rolling baseline window (seconds) for adaptive threshold computation and inactive-channel cutoff. */
  readonly adaptiveBaselineWindowSeconds: number
  /** Minimum 30-day valid webhook count required before applying the adaptive orders-per-event multiplier. */
  readonly adaptiveMinBaselineEvents: number
  /** Multiplier applied to `recentOrders30d / recentValidEvents30d` when baseline sample is sufficient. */
  readonly adaptiveMultiplier: number
  /** Floor on the adaptive post-notice order threshold. */
  readonly adaptiveMinOrdersThreshold: number
  /** Fixed post-notice order threshold used when 30-day valid webhook count is < `adaptiveMinBaselineEvents`. */
  readonly adaptiveLowSampleOrdersThreshold: number
  /** Minimum distinct buyers after the last valid notice to detect a broken webhook on an established channel. */
  readonly postNoticeMinDistinctBuyers: number
  /** Minimum age (seconds) of the earliest post-notice order before warning on an established channel. */
  readonly postNoticeMinSpanSeconds: number
  /** Maximum checkout pages counted per distinct buyer in post-notice outage detection. */
  readonly postNoticeMaxOrdersPerBuyer: number
}

export const DEFAULT_CHANNEL_HEALTH_POLICY: ChannelHealthPolicy = {
  windowSeconds: 6 * 3600,
  minWindowSpanSeconds: 30 * 60,
  minOrderCount: 5,
  minDistinctBuyers: 2,
  recentHealthyNoticeWindowSeconds: RECENT_HEALTHY_NOTICE_WINDOW_SECONDS,
  adaptiveBaselineWindowSeconds: ADAPTIVE_BASELINE_WINDOW_SECONDS,
  adaptiveMinBaselineEvents: ADAPTIVE_MIN_BASELINE_EVENTS,
  adaptiveMultiplier: ADAPTIVE_EVENT_MULTIPLIER,
  adaptiveMinOrdersThreshold: ADAPTIVE_MIN_ORDERS_THRESHOLD,
  adaptiveLowSampleOrdersThreshold: ADAPTIVE_LOW_SAMPLE_ORDERS_THRESHOLD,
  postNoticeMinDistinctBuyers: POST_NOTICE_SILENCE_MIN_BUYERS,
  postNoticeMinSpanSeconds: POST_NOTICE_SILENCE_MIN_AGE_SECONDS,
  postNoticeMaxOrdersPerBuyer: POST_NOTICE_MAX_ORDERS_PER_BUYER,
}

/**
 * Computes the adaptive post-notice silence order threshold for a channel/environment/merchant scope
 * using ONLY the pre-outage 30-day baseline `[lastValidEventAt - 30d, lastValidEventAt]`:
 * - When the baseline has >= 5 valid notices: `max(10, ceil((baselineOrders30d / baselineValidEvents30d) * 7))`.
 * - When the baseline has < 5 valid notices (low sample): fixed `30`.
 * Orders created strictly after `lastValidEventAt` NEVER participate in this baseline calculation.
 */
export function computeAdaptiveSilenceThreshold(
  baselineOrders30d: number,
  baselineValidEvents30d: number,
  policy: Pick<
    ChannelHealthPolicy,
    | 'adaptiveMinBaselineEvents'
    | 'adaptiveMultiplier'
    | 'adaptiveMinOrdersThreshold'
    | 'adaptiveLowSampleOrdersThreshold'
  > = DEFAULT_CHANNEL_HEALTH_POLICY,
): number {
  if (baselineValidEvents30d < policy.adaptiveMinBaselineEvents) {
    return policy.adaptiveLowSampleOrdersThreshold
  }
  const ordersPerEvent = Math.max(0, baselineOrders30d) / baselineValidEvents30d
  return Math.max(
    policy.adaptiveMinOrdersThreshold,
    Math.ceil(ordersPerEvent * policy.adaptiveMultiplier),
  )
}

export type ChannelHealthStatus = 'healthy' | 'check_config' | 'insufficient_signal' | 'no_events_yet'

/**
 * Pure priority resolver for channel webhook health status:
 * 1. Alert threshold met (`needsCheck`) => `'check_config'` (highest priority, even within 7 days).
 * 2. Never received a valid notice (`lastValidEventAt === null`) => `'no_events_yet'`.
 * 3. Received a valid notice within 7 days (`nowSec - lastValidEventAt <= recentHealthyNoticeWindowSeconds`) => `'healthy'`.
 * 4. Otherwise (`nowSec - lastValidEventAt > 7 days`, threshold not met) => `'insufficient_signal'` (neutral, non-alerting).
 */
export function resolveChannelHealthStatus(params: {
  readonly needsCheck: boolean
  readonly lastValidEventAt: number | null
  readonly nowSec: number
  readonly recentHealthyNoticeWindowSeconds: number
}): { readonly status: ChannelHealthStatus; readonly daysSinceLastEvent: number | null } {
  const daysSinceLastEvent =
    params.lastValidEventAt === null
      ? null
      : Math.max(0, Math.floor((params.nowSec - params.lastValidEventAt) / 86400))

  if (params.needsCheck) {
    return { status: 'check_config', daysSinceLastEvent }
  }
  if (params.lastValidEventAt === null) {
    return { status: 'no_events_yet', daysSinceLastEvent: null }
  }
  if (params.nowSec - params.lastValidEventAt <= params.recentHealthyNoticeWindowSeconds) {
    return { status: 'healthy', daysSinceLastEvent }
  }
  return { status: 'insufficient_signal', daysSinceLastEvent }
}

export type CheckoutReturnKind = 'success' | 'dodo_succeeded' | 'dodo_processing'

export interface CheckoutReturnInput {
  readonly orderId: unknown
  readonly provider?: unknown
  readonly outcome: unknown
  readonly status?: unknown
}

export interface RecordCheckoutReturnResult {
  readonly recorded: boolean
  readonly duplicate?: boolean
  readonly firstReturnAt?: number
}

export interface ChannelWebhookHealth {
  readonly provider: ReminderProvider
  readonly environment: Mode
  readonly merchantScope: string
  readonly status: ChannelHealthStatus
  readonly lastValidEventAt: number | null
  readonly daysSinceLastEvent: number | null
  readonly recentOrderCount: number
  readonly distinctBuyers: number
  readonly recentValidEventCount: number
  readonly earliestOrderAt: number | null
  readonly adaptiveThreshold?: number
  readonly baselineOrders30d?: number
  readonly baselineValidEvents30d?: number
  readonly recentOrders30d?: number
  readonly recentValidEvents30d?: number
  readonly dedupeKey: string | null
  readonly configHintOnly: true
}

export interface OrderReturnReminder {
  readonly orderId: string
  readonly provider: ReminderProvider
  readonly environment: Mode
  readonly merchantScope: string
  readonly accountId: string
  readonly buyerId: string
  readonly sku: string
  readonly kind: Order['kind']
  readonly minorAmount: number
  readonly currency: string
  readonly orderCreatedAt: number
  readonly firstReturnAt: number
  readonly elapsedSeconds: number
  readonly returnKind: CheckoutReturnKind
  readonly dedupeKey: string
}

export interface OrderRemindersMeta {
  readonly totalCount: number
  readonly shownCount: number
  readonly limit: number
  readonly lookbackDays: number
  readonly hasMore: boolean
}

export interface OrderReturnRemindersPage extends OrderRemindersMeta {
  readonly items: readonly OrderReturnReminder[]
}

export interface PaymentRemindersReport {
  readonly environment: Mode
  readonly origin: string
  readonly evaluatedAt: number
  readonly channels: readonly ChannelWebhookHealth[]
  readonly orderReminders: readonly OrderReturnReminder[]
  readonly orderRemindersMeta: OrderRemindersMeta
  readonly thresholds: {
    readonly delaySeconds: number
    readonly windowSeconds: number
    readonly minWindowSpanSeconds: number
    readonly minOrderCount: number
    readonly minDistinctBuyers: number
    readonly recentHealthyNoticeWindowSeconds: number
    readonly lookbackDays: number
    readonly orderLimit: number
  }
}

const REMINDER_PROVIDER_SET = new Set<string>(PAYMENT_REMINDER_PROVIDERS)
const ORDER_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/

export function isReminderProvider(value: unknown): value is ReminderProvider {
  return typeof value === 'string' && REMINDER_PROVIDER_SET.has(value)
}

/**
 * Builds the checkout return URL with minimal non-sensitive correlation hints.
 * Never embeds payment facts, secrets, or arbitrary client state.
 */
export function buildCheckoutReturnUrl(
  origin: string | undefined,
  language: string,
  provider: Provider,
  orderId: string,
): string {
  const url = new URL('/account', origin)
  url.searchParams.set('lang', language)
  if (isReminderProvider(provider)) {
    url.searchParams.set('checkout', provider === 'dodo' ? 'return' : 'success')
    url.searchParams.set('provider', provider)
    url.searchParams.set('order', orderId)
  }
  return url.href
}

/**
 * Derives a distinct cancellation return URL from a checkout return URL so
 * Stripe and Dodo cancellations are cleanly separated from success returns.
 */
export function deriveCancelReturnUrl(returnUrl: string): string {
  const url = new URL(returnUrl)
  if (url.searchParams.has('checkout')) {
    url.searchParams.set('checkout', 'cancel')
  }
  return url.href
}

export interface ParsedReturnCandidate {
  readonly orderId: string
  readonly providerHint: ReminderProvider | null
  readonly outcome: 'success' | 'return'
  readonly dodoStatus: 'succeeded' | 'processing' | null
}

/**
 * Validates and normalizes client return hints strictly without persisting raw query strings.
 * Rejects cancel, failed, malformed, or unsupported statuses before touching D1.
 */
export function parseCheckoutReturnCandidate(input: CheckoutReturnInput): ParsedReturnCandidate | null {
  const orderId = typeof input.orderId === 'string' ? input.orderId.trim() : ''
  if (!ORDER_ID_RE.test(orderId)) return null

  const rawProvider = typeof input.provider === 'string' ? input.provider.trim().toLowerCase() : ''
  if (rawProvider && !isReminderProvider(rawProvider)) return null
  const providerHint = rawProvider ? (rawProvider as ReminderProvider) : null

  const rawOutcome = typeof input.outcome === 'string' ? input.outcome.trim().toLowerCase() : ''
  if (rawOutcome !== 'success' && rawOutcome !== 'return') return null

  const rawStatus = typeof input.status === 'string' ? input.status.trim().toLowerCase() : ''
  if (rawStatus === 'failed' || rawStatus === 'cancel' || rawStatus === 'cancelled' || rawStatus === 'canceled') {
    return null
  }

  let dodoStatus: 'succeeded' | 'processing' | null = null
  if (rawStatus) {
    if (rawStatus === 'succeeded' || rawStatus === 'processing') {
      dodoStatus = rawStatus
    } else {
      return null
    }
  }

  return { orderId, providerHint, outcome: rawOutcome, dodoStatus }
}

function resolveReturnKindForProvider(
  provider: ReminderProvider,
  candidate: ParsedReturnCandidate,
): CheckoutReturnKind | null {
  if (provider === 'dodo') {
    // Dodo separates cancel_url from return_url and explicitly indicates succeeded / processing / failed.
    if (candidate.dodoStatus === 'succeeded') return 'dodo_succeeded'
    if (candidate.dodoStatus === 'processing') return 'dodo_processing'
    return null
  }
  // Stripe and Waffo only qualify when arriving via the explicit success return path.
  if (candidate.outcome !== 'success') return null
  return 'success'
}

export function returnEventId(environment: Mode, orderId: string): string {
  return `pay_return:${environment}:${orderId}`
}

async function hasTable(db: Database, tableName: string): Promise<boolean> {
  const row = await sql(
    db,
    "SELECT 1 AS ok FROM sqlite_schema WHERE type = 'table' AND name = ?",
    tableName,
  ).first<{ ok: number }>()
  return Boolean(row?.ok)
}

/**
 * Records the FIRST eligible buyer return from a checkout success path in the non-ledger
 * `starter_user_events` table.
 *
 * Hard invariants:
 * - Zero outbound requests to any payment provider.
 * - Zero writes to `starter_orders`, `starter_charges`, credit batches, or ledger tables.
 * - Rejects unauthenticated, View-As, agent, non-owner, cross-account, wrong-environment,
 *   cancel/failed, uncreated-checkout, already-settled, or ambiguously bound returns without
 *   leaking whether any foreign order exists.
 * - Idempotent via deterministic primary key + `INSERT OR IGNORE`: repeated returns NEVER
 *   delay the original first-return clock.
 */
export async function recordCheckoutReturn(
  db: Database,
  env: BillingEnv,
  context: AccountContext,
  input: CheckoutReturnInput,
  nowSec = now(),
): Promise<RecordCheckoutReturnResult> {
  if (context.source !== 'session') return { recorded: false }
  try {
    owner(context)
  } catch {
    return { recorded: false }
  }

  const environment = mode(env)
  if (!environment) return { recorded: false }

  const candidate = parseCheckoutReturnCandidate(input)
  if (!candidate) return { recorded: false }

  if (!(await hasTable(db, 'starter_user_events'))) {
    return { recorded: false }
  }

  const guard = scopeGuard(context)
  const order = await sql(
    db,
    `SELECT o.id, o.account_id, o.buyer_id, o.provider, o.environment, o.status, o.checkout_ref
       FROM starter_orders o
      WHERE o.id = ?
        AND o.account_id = ?
        AND o.buyer_id = ?
        AND o.environment = ?
        AND ${guard.condition}`,
    candidate.orderId,
    context.accountId,
    context.userId,
    environment,
    ...guard.values,
  ).first<Pick<Order, 'id' | 'account_id' | 'buyer_id' | 'provider' | 'environment' | 'status' | 'checkout_ref'>>()

  if (!order || !isReminderProvider(order.provider)) return { recorded: false }
  if (candidate.providerHint && candidate.providerHint !== order.provider) return { recorded: false }
  if (!order.checkout_ref?.trim()) return { recorded: false }
  if (order.status !== 'open') return { recorded: false }

  const returnKind = resolveReturnKindForProvider(order.provider, candidate)
  if (!returnKind) return { recorded: false }

  // Guard against ambiguous bindings (e.g., duplicate checkout_ref sharing across orders).
  const dupCheckout = await sql(
    db,
    `SELECT COUNT(*) AS cnt FROM starter_orders
      WHERE provider = ? AND environment = ? AND checkout_ref = ?`,
    order.provider,
    environment,
    order.checkout_ref,
  ).first<{ cnt: number }>()
  if (Number(dupCheckout?.cnt ?? 0) !== 1) return { recorded: false }

  // Read-only check: if the order is already settled, refunded, disputed, or has an UNRESOLVED billing review,
  // never record a pending return. Uses independent EXISTS clauses (zero compound SELECTs) so Cloudflare D1's
  // 5-term SQLITE_MAX_COMPOUND_SELECT limit is never hit and every check hits a single targeted index.
  const hasDisputeCases = await hasTable(db, 'starter_dispute_cases')
  const hasReviewResolutions = await hasTable(db, 'starter_review_resolutions')
  const unresolvedReviewExists = hasReviewResolutions
    ? `EXISTS (
         SELECT 1 FROM starter_billing_reviews br
         LEFT JOIN starter_review_resolutions rr
           ON rr.kind = 'exception'
          AND rr.provider = br.provider
          AND rr.environment = br.environment
          AND rr.ref = br.event_ref
        WHERE br.provider = ? AND br.environment = ? AND br.order_id = ?
          AND rr.resolved_at IS NULL
       )`
    : `EXISTS (
         SELECT 1 FROM starter_billing_reviews br
        WHERE br.provider = ? AND br.environment = ? AND br.order_id = ?
       )`
  const settledOrHandled = await sql(
    db,
    `SELECT 1 AS done
      WHERE EXISTS (SELECT 1 FROM starter_charges WHERE order_id = ? AND environment = ?)
         OR EXISTS (SELECT 1 FROM starter_active_service_windows WHERE order_id = ? AND status = 'active')
         OR EXISTS (SELECT 1 FROM starter_early_refunds WHERE provider = ? AND environment = ? AND payment_ref IN (?, ?))
         OR EXISTS (SELECT 1 FROM starter_early_refunds WHERE provider = ? AND environment = ? AND order_id = ?)
         OR ${unresolvedReviewExists}
         OR EXISTS (SELECT 1 FROM starter_payment_disputes WHERE provider = ? AND environment = ? AND order_id = ?)
         OR EXISTS (SELECT 1 FROM starter_payment_disputes WHERE provider = ? AND environment = ? AND payment_ref IN (?, ?))
         ${
           hasDisputeCases
             ? `OR EXISTS (SELECT 1 FROM starter_dispute_cases WHERE provider = ? AND environment = ? AND order_id = ?)
         OR EXISTS (SELECT 1 FROM starter_dispute_cases WHERE provider = ? AND environment = ? AND payment_ref IN (?, ?))`
             : ''
         }`,
    order.id,
    environment,
    order.id,
    order.provider,
    environment,
    order.checkout_ref,
    order.id,
    order.provider,
    environment,
    order.id,
    order.provider,
    environment,
    order.id,
    order.provider,
    environment,
    order.id,
    order.provider,
    environment,
    order.checkout_ref,
    order.id,
    ...(hasDisputeCases
      ? [
          order.provider,
          environment,
          order.id,
          order.provider,
          environment,
          order.checkout_ref,
          order.id,
        ]
      : []),
  ).first<{ done: number }>()
  if (settledOrHandled?.done) return { recorded: false }

  let merchantScope: string | null = null
  if (await hasTable(db, 'starter_order_merchants')) {
    const mRow = await sql(
      db,
      'SELECT merchant_ref FROM starter_order_merchants WHERE order_id = ?',
      order.id,
    ).first<{ merchant_ref: string }>()
    merchantScope = mRow?.merchant_ref ?? null
  }
  if (!merchantScope) {
    merchantScope = resolveEnvMerchantRef(env, order.provider)
  }

  const eventId = returnEventId(environment, order.id)
  const detail: Record<string, string> = {
    orderId: order.id,
    provider: order.provider,
    environment,
    returnKind,
    ...(merchantScope ? { merchantRef: merchantScope } : {}),
  }

  const insertRes = await sql(
    db,
    `INSERT OR IGNORE INTO starter_user_events(id, user_id, account_id, event_name, source, detail_json, created_at)
     VALUES (?, ?, ?, ?, 'server', ?, ?)`,
    eventId,
    order.buyer_id,
    order.account_id,
    PAYMENT_RETURN_EVENT_NAME,
    JSON.stringify(detail),
    nowSec,
  ).run()

  if (Number(insertRes.meta.changes ?? 0) > 0) {
    return { recorded: true, duplicate: false, firstReturnAt: nowSec }
  }

  const existing = await sql(
    db,
    'SELECT created_at FROM starter_user_events WHERE id = ?',
    eventId,
  ).first<{ created_at: number }>()
  return {
    recorded: false,
    duplicate: true,
    ...(existing ? { firstReturnAt: Number(existing.created_at) } : {}),
  }
}

/**
 * Module 1: Per-channel webhook health using ONLY existing `starter_orders`,
 * `starter_order_merchants`, and `starter_payment_events.received` (zero schema changes,
 * zero outbound requests, zero ledger writes).
 */
export async function evaluateChannelWebhookHealth(
  db: Database,
  env: BillingEnv,
  environment: Mode,
  options: {
    readonly nowSec?: number
    readonly policy?: Partial<ChannelHealthPolicy>
    /** Optional `${provider}:${merchantScope}` keys that currently have an active 10m+ return reminder. */
    readonly pendingOrderScopes?: ReadonlySet<string>
  } = {},
): Promise<readonly ChannelWebhookHealth[]> {
  const nowSec = options.nowSec ?? now()
  const policy: ChannelHealthPolicy = { ...DEFAULT_CHANNEL_HEALTH_POLICY, ...options.policy }
  const windowStart = nowSec - policy.windowSeconds
  const baselineStart = nowSec - policy.adaptiveBaselineWindowSeconds
  const orderScanStart = Math.min(windowStart, baselineStart)
  const hasOrderMerchants = await hasTable(db, 'starter_order_merchants')

  // Aggregate recent checkout orders (6h window + rolling 30d baseline) by (provider, merchantScope).
  // Unary `+` on environment/provider keeps SQLite on `starter_orders_recent(created DESC, id DESC)`
  // instead of scanning historical rows older than 30 days or full-scanning `(provider, environment, checkout_ref)`.
  const orderRows = hasOrderMerchants
    ? await sql(
        db,
        `SELECT o.provider AS provider,
                COALESCE(m.merchant_ref, '') AS merchantScope,
                SUM(CASE WHEN o.created >= ? THEN 1 ELSE 0 END) AS orderCount,
                COUNT(DISTINCT CASE WHEN o.created >= ? THEN o.buyer_id END) AS distinctBuyers,
                MIN(CASE WHEN o.created >= ? THEN o.created END) AS earliestOrderAt,
                SUM(CASE WHEN o.created >= ? THEN 1 ELSE 0 END) AS orderCount30d
           FROM starter_orders o
           LEFT JOIN starter_order_merchants m ON m.order_id = o.id
          WHERE o.created >= ?
            AND o.created <= ?
            AND +o.environment = ?
            AND +o.provider IN ('waffo', 'dodo', 'stripe')
            AND o.checkout_ref IS NOT NULL
          GROUP BY o.provider, COALESCE(m.merchant_ref, '')`,
        windowStart,
        windowStart,
        windowStart,
        baselineStart,
        orderScanStart,
        nowSec,
        environment,
      ).all<{
        provider: ReminderProvider
        merchantScope: string
        orderCount: number | null
        distinctBuyers: number | null
        earliestOrderAt: number | null
        orderCount30d: number | null
      }>()
    : await sql(
        db,
        `SELECT o.provider AS provider,
                '' AS merchantScope,
                SUM(CASE WHEN o.created >= ? THEN 1 ELSE 0 END) AS orderCount,
                COUNT(DISTINCT CASE WHEN o.created >= ? THEN o.buyer_id END) AS distinctBuyers,
                MIN(CASE WHEN o.created >= ? THEN o.created END) AS earliestOrderAt,
                SUM(CASE WHEN o.created >= ? THEN 1 ELSE 0 END) AS orderCount30d
           FROM starter_orders o
          WHERE o.created >= ?
            AND o.created <= ?
            AND +o.environment = ?
            AND +o.provider IN ('waffo', 'dodo', 'stripe')
            AND o.checkout_ref IS NOT NULL
          GROUP BY o.provider`,
        windowStart,
        windowStart,
        windowStart,
        baselineStart,
        orderScanStart,
        nowSec,
        environment,
      ).all<{
        provider: ReminderProvider
        merchantScope: string
        orderCount: number | null
        distinctBuyers: number | null
        earliestOrderAt: number | null
        orderCount30d: number | null
      }>()

  // Read last valid signature-verified webhook timestamp, 6h window count, and 30d baseline count
  // per (environment, provider). Uses O(1) ORDER BY received DESC LIMIT 1 + bounded range scan on
  // the covering index `starter_payment_events_env_provider_received(environment, provider, received)`.
  const eventScanStart = Math.min(windowStart, baselineStart)
  const providerEventRows = await Promise.all(
    PAYMENT_REMINDER_PROVIDERS.map(async provider => {
      const [latestRow, countRow] = await Promise.all([
        sql(
          db,
          `SELECT received AS lastValidEventAt
             FROM starter_payment_events
            WHERE environment = ?
              AND provider = ?
            ORDER BY received DESC
            LIMIT 1`,
          environment,
          provider,
        ).first<{ lastValidEventAt: number | null }>(),
        sql(
          db,
          `SELECT SUM(CASE WHEN received >= ? THEN 1 ELSE 0 END) AS windowCount,
                  SUM(CASE WHEN received >= ? THEN 1 ELSE 0 END) AS count30d
             FROM starter_payment_events
            WHERE environment = ?
              AND provider = ?
              AND received >= ?
              AND received <= ?`,
          windowStart,
          baselineStart,
          environment,
          provider,
          eventScanStart,
          nowSec,
        ).first<{ windowCount: number | null; count30d: number | null }>(),
      ])
      return {
        provider,
        lastValidEventAt:
          latestRow?.lastValidEventAt == null ? null : Number(latestRow.lastValidEventAt),
        windowCount: Number(countRow?.windowCount ?? 0),
        count30d: Number(countRow?.count30d ?? 0),
      }
    }),
  )

  // Only execute merchant-scoped event attribution JOIN when at least one provider actually has
  // multiple distinct merchant scopes in the recent window (keeps single-merchant sites at zero extra JOINs).
  const distinctMerchantsByProvider = new Map<ReminderProvider, Set<string>>()
  for (const row of orderRows.results) {
    const scope = row.merchantScope || resolveEnvMerchantRef(env, row.provider) || 'default'
    const set = distinctMerchantsByProvider.get(row.provider) ?? new Set<string>()
    set.add(scope)
    distinctMerchantsByProvider.set(row.provider, set)
  }
  const multiMerchantProviders = [...distinctMerchantsByProvider.entries()]
    .filter(([, set]) => set.size > 1)
    .map(([provider]) => provider)

  const merchantEventMap = new Map<
    string,
    { lastValidEventAt: number | null; windowCount: number; count30d: number }
  >()
  if (
    multiMerchantProviders.length > 0 &&
    hasOrderMerchants &&
    (await hasTable(db, 'starter_payment_event_details'))
  ) {
    for (const provider of multiMerchantProviders) {
      const scopedEvents = await sql(
        db,
        `SELECT m.merchant_ref AS merchantScope,
                MAX(pe.received) AS lastValidEventAt,
                SUM(CASE WHEN pe.received >= ? AND pe.received <= ? THEN 1 ELSE 0 END) AS windowCount,
                SUM(CASE WHEN pe.received >= ? AND pe.received <= ? THEN 1 ELSE 0 END) AS count30d
           FROM starter_payment_events pe
           JOIN starter_payment_event_details ped
             ON ped.provider = pe.provider AND ped.environment = pe.environment AND ped.event_ref = pe.event_ref
           JOIN starter_order_merchants m
             ON m.order_id = json_extract(ped.details, '$.orderId')
          WHERE pe.environment = ?
            AND pe.provider = ?
          GROUP BY m.merchant_ref`,
        windowStart,
        nowSec,
        baselineStart,
        nowSec,
        environment,
        provider,
      ).all<{
        merchantScope: string
        lastValidEventAt: number | null
        windowCount: number | null
        count30d: number | null
      }>()
      for (const row of scopedEvents.results) {
        if (!row.merchantScope) continue
        merchantEventMap.set(`${provider}:${row.merchantScope}`, {
          lastValidEventAt: row.lastValidEventAt === null ? null : Number(row.lastValidEventAt),
          windowCount: Number(row.windowCount ?? 0),
          count30d: Number(row.count30d ?? 0),
        })
      }
    }
  }

  const providerEventMap = new Map<
    ReminderProvider,
    { lastValidEventAt: number | null; windowCount: number; count30d: number }
  >()
  for (const row of providerEventRows) {
    providerEventMap.set(row.provider, {
      lastValidEventAt: row.lastValidEventAt,
      windowCount: row.windowCount,
      count30d: row.count30d,
    })
  }

  // Group recent order rows per provider, ensuring all 3 channels always appear in deterministic order.
  const groupedOrders = new Map<
    ReminderProvider,
    Array<{
      merchantScope: string
      orderCount: number
      distinctBuyers: number
      earliestOrderAt: number | null
      orderCount30d: number
    }>
  >()
  for (const row of orderRows.results) {
    const bucket = groupedOrders.get(row.provider) ?? []
    bucket.push({
      merchantScope: row.merchantScope || resolveEnvMerchantRef(env, row.provider) || 'default',
      orderCount: Number(row.orderCount ?? 0),
      distinctBuyers: Number(row.distinctBuyers ?? 0),
      earliestOrderAt: row.earliestOrderAt === null ? null : Number(row.earliestOrderAt),
      orderCount30d: Number(row.orderCount30d ?? 0),
    })
    groupedOrders.set(row.provider, bucket)
  }

  const results: ChannelWebhookHealth[] = []
  for (const provider of PAYMENT_REMINDER_PROVIDERS) {
    const envMerchant = resolveEnvMerchantRef(env, provider) || 'default'
    const rawBuckets = groupedOrders.get(provider)
    const buckets = rawBuckets && rawBuckets.length > 0
      ? rawBuckets
      : [{ merchantScope: envMerchant, orderCount: 0, distinctBuyers: 0, earliestOrderAt: null, orderCount30d: 0 }]

    // Merge buckets that resolved to the same merchantScope (e.g., '' mapped to envMerchant).
    const merged = new Map<
      string,
      { orderCount: number; distinctBuyers: number; earliestOrderAt: number | null; orderCount30d: number }
    >()
    for (const b of buckets) {
      const prev = merged.get(b.merchantScope)
      if (!prev) {
        merged.set(b.merchantScope, {
          orderCount: b.orderCount,
          distinctBuyers: b.distinctBuyers,
          earliestOrderAt: b.earliestOrderAt,
          orderCount30d: b.orderCount30d,
        })
      } else {
        merged.set(b.merchantScope, {
          orderCount: prev.orderCount + b.orderCount,
          distinctBuyers: Math.max(prev.distinctBuyers, b.distinctBuyers),
          earliestOrderAt:
            prev.earliestOrderAt === null
              ? b.earliestOrderAt
              : b.earliestOrderAt === null
                ? prev.earliestOrderAt
                : Math.min(prev.earliestOrderAt, b.earliestOrderAt),
          orderCount30d: prev.orderCount30d + b.orderCount30d,
        })
      }
    }

    const hasMultipleMerchants = merged.size > 1
    const providerEvents = providerEventMap.get(provider) ?? {
      lastValidEventAt: null,
      windowCount: 0,
      count30d: 0,
    }

    for (const [merchantScope, stats] of merged.entries()) {
      const scopedEvents = hasMultipleMerchants
        ? merchantEventMap.get(`${provider}:${merchantScope}`) ?? {
            lastValidEventAt: null,
            windowCount: 0,
            count30d: 0,
          }
        : merchantEventMap.get(`${provider}:${merchantScope}`) ?? providerEvents

      const lastValidEventAt = scopedEvents.lastValidEventAt
      const recentValidEventCount = scopedEvents.windowCount
      const recentValidEvents30d = scopedEvents.count30d
      const recentOrders30d = stats.orderCount30d

      // Baseline window for adaptive threshold is anchored to `[lastValidEventAt - 30d, lastValidEventAt]`
      // (inclusive of `lastValidEventAt` and orders at/before it) so post-outage orders created strictly
      // after `lastValidEventAt` NEVER inflate the threshold.
      let baselineOrders30d = 0
      let baselineValidEvents30d = 0
      if (lastValidEventAt !== null) {
        const anchoredStart = lastValidEventAt - policy.adaptiveBaselineWindowSeconds
        const anchoredEnd = lastValidEventAt
        const [baselineOrderRow, baselineEventRow] = await Promise.all([
          hasMultipleMerchants && hasOrderMerchants
            ? sql(
                db,
                `SELECT COUNT(*) AS cnt
                   FROM starter_orders o
                   LEFT JOIN starter_order_merchants m ON m.order_id = o.id
                  WHERE o.created >= ?
                    AND o.created <= ?
                    AND +o.environment = ?
                    AND +o.provider = ?
                    AND o.checkout_ref IS NOT NULL
                    AND COALESCE(m.merchant_ref, ?) = ?`,
                anchoredStart,
                anchoredEnd,
                environment,
                provider,
                envMerchant,
                merchantScope,
              ).first<{ cnt: number | null }>()
            : sql(
                db,
                `SELECT COUNT(*) AS cnt
                   FROM starter_orders o
                  WHERE o.created >= ?
                    AND o.created <= ?
                    AND +o.environment = ?
                    AND +o.provider = ?
                    AND o.checkout_ref IS NOT NULL`,
                anchoredStart,
                anchoredEnd,
                environment,
                provider,
              ).first<{ cnt: number | null }>(),
          hasMultipleMerchants && hasOrderMerchants
            ? sql(
                db,
                `SELECT COUNT(*) AS cnt
                   FROM starter_payment_events pe
                   JOIN starter_payment_event_details ped
                     ON ped.provider = pe.provider
                    AND ped.environment = pe.environment
                    AND ped.event_ref = pe.event_ref
                   JOIN starter_order_merchants m
                     ON m.order_id = json_extract(ped.details, '$.orderId')
                  WHERE pe.environment = ?
                    AND pe.provider = ?
                    AND pe.received >= ?
                    AND pe.received <= ?
                    AND m.merchant_ref = ?`,
                environment,
                provider,
                anchoredStart,
                anchoredEnd,
                merchantScope,
              ).first<{ cnt: number | null }>()
            : sql(
                db,
                `SELECT COUNT(*) AS cnt
                   FROM starter_payment_events
                  WHERE environment = ?
                    AND provider = ?
                    AND received >= ?
                    AND received <= ?`,
                environment,
                provider,
                anchoredStart,
                anchoredEnd,
              ).first<{ cnt: number | null }>(),
        ])
        baselineOrders30d = Number(baselineOrderRow?.cnt ?? 0)
        baselineValidEvents30d = Number(baselineEventRow?.cnt ?? 0)
      }

      const adaptiveThreshold = computeAdaptiveSilenceThreshold(
        baselineOrders30d,
        baselineValidEvents30d,
        policy,
      )

      const spanOk =
        stats.earliestOrderAt !== null &&
        nowSec - stats.earliestOrderAt >= policy.minWindowSpanSeconds
      const volumeOk =
        stats.orderCount >= policy.minOrderCount &&
        stats.distinctBuyers >= policy.minDistinctBuyers
      const recoveredSinceEarliest =
        lastValidEventAt !== null &&
        stats.earliestOrderAt !== null &&
        lastValidEventAt >= stats.earliestOrderAt
      const hasNeverReceived = lastValidEventAt === null
      const hasRecentHealthyNotice =
        lastValidEventAt !== null &&
        nowSec - lastValidEventAt <= policy.recentHealthyNoticeWindowSeconds
      const hasPendingReturnOrder =
        options.pendingOrderScopes?.has(`${provider}:${merchantScope}`) ?? false

      // For channels that HAVE previously received valid notices:
      // 1. Cutoff at `sinceTs = max(lastValidEventAt, now - 30d)` so retired/inactive providers
      //    (e.g. last notice 400d ago with 0 orders in the last 30d) NEVER alert or scan old rows.
      // 2. Short-circuit immediately if total recent 30-day checkout orders are below `adaptiveThreshold`.
      // 3. While the channel still has a recent healthy notice (`nowSec - lastValidEventAt <= 7d`),
      //    cap each distinct buyer at `postNoticeMaxOrdersPerBuyer` (default 2) checkout pages so
      //    one buyer or a burst of retries cannot fabricate an outage alert.
      //    Once silence exceeds 7 days (`nowSec - lastValidEventAt > 7d`), lift the per-buyer cap so
      //    small repeat-customer sites experiencing a real webhook outage still trigger promptly.
      //    (The anchored `[lastValidEventAt - 30d, lastValidEventAt]` baseline is never capped.)
      // 4. Trigger `check_config` whenever effective post-notice orders reach `>= adaptiveThreshold`,
      //    from `>= 5` distinct buyers, with the earliest such order `>= 1h` old.
      let postNoticeBroken = false
      let postNoticeEarliestAt: number | null = null
      if (
        !hasNeverReceived &&
        nowSec - lastValidEventAt >= policy.postNoticeMinSpanSeconds &&
        recentOrders30d >= adaptiveThreshold
      ) {
        const sinceTs = Math.max(lastValidEventAt, baselineStart)
        const applyPerBuyerCap = hasRecentHealthyNotice
        const maxPerBuyer = Math.max(1, Math.floor(policy.postNoticeMaxOrdersPerBuyer))
        const orderCountExpr = applyPerBuyerCap
          ? 'COALESCE(SUM(MIN(buyer_cnt, ?)), 0)'
          : 'COALESCE(SUM(buyer_cnt), 0)'
        const capArgs = applyPerBuyerCap ? [maxPerBuyer] : []
        const postNoticeRow =
          hasMultipleMerchants && hasOrderMerchants
            ? await sql(
                db,
                `SELECT ${orderCountExpr} AS effectiveOrderCount,
                        COUNT(*) AS distinctBuyers,
                        MIN(first_created) AS earliestOrderAt
                   FROM (
                     SELECT o.buyer_id AS buyer_id,
                            COUNT(*) AS buyer_cnt,
                            MIN(o.created) AS first_created
                       FROM starter_orders o
                       LEFT JOIN starter_order_merchants m ON m.order_id = o.id
                      WHERE o.created > ?
                        AND o.created <= ?
                        AND +o.environment = ?
                        AND +o.provider = ?
                        AND o.checkout_ref IS NOT NULL
                        AND COALESCE(m.merchant_ref, ?) = ?
                      GROUP BY o.buyer_id
                   )`,
                ...capArgs,
                sinceTs,
                nowSec,
                environment,
                provider,
                envMerchant,
                merchantScope,
              ).first<{
                effectiveOrderCount: number | null
                distinctBuyers: number | null
                earliestOrderAt: number | null
              }>()
            : await sql(
                db,
                `SELECT ${orderCountExpr} AS effectiveOrderCount,
                        COUNT(*) AS distinctBuyers,
                        MIN(first_created) AS earliestOrderAt
                   FROM (
                     SELECT o.buyer_id AS buyer_id,
                            COUNT(*) AS buyer_cnt,
                            MIN(o.created) AS first_created
                       FROM starter_orders o
                      WHERE o.created > ?
                        AND o.created <= ?
                        AND +o.environment = ?
                        AND +o.provider = ?
                        AND o.checkout_ref IS NOT NULL
                      GROUP BY o.buyer_id
                   )`,
                ...capArgs,
                sinceTs,
                nowSec,
                environment,
                provider,
              ).first<{
                effectiveOrderCount: number | null
                distinctBuyers: number | null
                earliestOrderAt: number | null
              }>()
        const effectivePostOrders = Number(postNoticeRow?.effectiveOrderCount ?? 0)
        const postBuyers = Number(postNoticeRow?.distinctBuyers ?? 0)
        const postEarliest =
          postNoticeRow?.earliestOrderAt == null ? null : Number(postNoticeRow.earliestOrderAt)
        if (
          effectivePostOrders >= adaptiveThreshold &&
          postBuyers >= policy.postNoticeMinDistinctBuyers &&
          postEarliest !== null &&
          nowSec - postEarliest >= policy.postNoticeMinSpanSeconds
        ) {
          postNoticeBroken = true
          postNoticeEarliestAt = postEarliest
        }
      }

      // Trigger yellow `check_config` when:
      //   (a) this scope previously received valid notices, and within the last 30 days strictly after
      //       `lastValidEventAt` it reached `>= adaptiveThreshold` new orders from `>= 5` distinct buyers
      //       with earliest `>= 1h` old and zero newer valid notices, OR
      //   (b) this scope has NEVER received any valid notice yet and meets recent checkout volume + span, OR
      //   (c) there is an active 10m+ buyer return reminder for this scope and no recent healthy notice.
      const needsCheck =
        postNoticeBroken ||
        (recentValidEventCount === 0 &&
          !recoveredSinceEarliest &&
          ((hasNeverReceived && volumeOk && spanOk) ||
            (!hasRecentHealthyNotice && hasPendingReturnOrder)))

      const { status, daysSinceLastEvent } = resolveChannelHealthStatus({
        needsCheck,
        lastValidEventAt,
        nowSec,
        recentHealthyNoticeWindowSeconds: policy.recentHealthyNoticeWindowSeconds,
      })

      results.push({
        provider,
        environment,
        merchantScope,
        status,
        lastValidEventAt,
        daysSinceLastEvent,
        recentOrderCount: stats.orderCount,
        distinctBuyers: stats.distinctBuyers,
        recentValidEventCount,
        earliestOrderAt: stats.earliestOrderAt,
        adaptiveThreshold,
        baselineOrders30d,
        baselineValidEvents30d,
        recentOrders30d,
        recentValidEvents30d,
        dedupeKey: needsCheck
          ? `channel:${environment}:${provider}:${merchantScope}:${postNoticeEarliestAt ?? stats.earliestOrderAt ?? 'return'}`
          : null,
        configHintOnly: true,
      })
    }
  }

  return results
}

/**
 * Module 2: Per-order return reminders with explicit scope & exact total count (read-only).
 *
 * Fires ONLY when:
 * 1. The server recorded an eligible checkout success/return event for this exact order,
 *    account, buyer, environment, and provider (`starter_user_events`) within the lookback window.
 * 2. At least 10 full minutes (600s) have elapsed since the FIRST eligible return (599s never fires).
 * 3. Read-only check confirms the order is still `open` and the original account has neither
 *    confirmed charges/entitlements, refunds, disputes, nor an UNRESOLVED billing review.
 *    (Once a billing review is resolved in `starter_review_resolutions`, an order that is still
 *    unsettled reappears here so it never falls into a silent gap.)
 *
 * Plain `open` orders older than 30 minutes WITHOUT an eligible return NEVER trigger a reminder.
 */
export async function evaluatePendingReturnRemindersPage(
  db: Database,
  environment: Mode,
  options: {
    readonly nowSec?: number
    readonly delaySeconds?: number
    readonly maxLookbackSeconds?: number
    readonly limit?: number
  } = {},
): Promise<OrderReturnRemindersPage> {
  const delaySeconds = options.delaySeconds ?? RETURN_REMINDER_DELAY_SECONDS
  const maxLookbackSeconds = Math.max(delaySeconds, options.maxLookbackSeconds ?? MAX_RETURN_LOOKBACK_SECONDS)
  const lookbackDays = Math.max(1, Math.round(maxLookbackSeconds / 86400))
  const limit = Math.max(1, Math.min(200, Math.floor(options.limit ?? DEFAULT_ORDER_REMINDER_LIMIT)))

  if (!(await hasTable(db, 'starter_user_events'))) {
    return { items: [], totalCount: 0, shownCount: 0, limit, lookbackDays, hasMore: false }
  }

  const nowSec = options.nowSec ?? now()
  const cutoffSec = nowSec - delaySeconds
  const lookbackFloorSec = nowSec - maxLookbackSeconds

  const hasOrderMerchants = await hasTable(db, 'starter_order_merchants')
  const hasRefundEvidence = await hasTable(db, 'starter_refund_evidence')
  const hasDisputeCases = await hasTable(db, 'starter_dispute_cases')
  const hasReviewResolutions = await hasTable(db, 'starter_review_resolutions')

  const merchantSelect = hasOrderMerchants ? "COALESCE(m.merchant_ref, 'default')" : "'default'"
  const merchantJoin = hasOrderMerchants
    ? 'LEFT JOIN starter_order_merchants m ON m.order_id = o.id'
    : ''
  const unresolvedReviewGuard = hasReviewResolutions
    ? `AND NOT EXISTS (
          SELECT 1 FROM starter_billing_reviews br
          LEFT JOIN starter_review_resolutions rr
            ON rr.kind = 'exception'
           AND rr.provider = br.provider
           AND rr.environment = br.environment
           AND rr.ref = br.event_ref
           WHERE br.provider = o.provider
             AND br.environment = o.environment
             AND br.order_id = o.id
             AND rr.resolved_at IS NULL
        )`
    : `AND NOT EXISTS (
          SELECT 1 FROM starter_billing_reviews br
           WHERE br.provider = o.provider
             AND br.environment = o.environment
             AND br.order_id = o.id
        )`
  const refundEvidenceGuard = hasRefundEvidence
    ? `AND NOT EXISTS (
         SELECT 1 FROM starter_refund_evidence re
          WHERE re.provider = o.provider
            AND re.environment = o.environment
            AND re.payment_ref IN (o.checkout_ref, o.id)
       )`
    : ''
  const disputeCasesGuard = hasDisputeCases
    ? `AND NOT EXISTS (
         SELECT 1 FROM starter_dispute_cases dc
          WHERE dc.provider = o.provider
            AND dc.environment = o.environment
            AND dc.order_id = o.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM starter_dispute_cases dc
          WHERE dc.provider = o.provider
            AND dc.environment = o.environment
            AND dc.payment_ref IN (o.checkout_ref, o.id)
       )`
    : ''

  const fromAndWhereClause = `
       FROM starter_user_events e
       JOIN starter_orders o
         ON o.id = json_extract(e.detail_json, '$.orderId')
        AND o.account_id = e.account_id
        AND o.buyer_id = e.user_id
        AND o.environment = ?
      WHERE e.event_name = ?
        AND e.source = 'server'
        AND e.created_at >= ?
        AND e.created_at <= ?
        AND o.status = 'open'
        AND o.provider IN ('waffo', 'dodo', 'stripe')
        AND o.checkout_ref IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM starter_charges c
           WHERE c.order_id = o.id
             AND c.environment = o.environment
        )
        AND NOT EXISTS (
          SELECT 1 FROM starter_active_service_windows w
           WHERE w.order_id = o.id
             AND w.status = 'active'
        )
        AND NOT EXISTS (
          SELECT 1 FROM starter_refunds r
          JOIN starter_charges c
            ON c.provider = r.provider
           AND c.environment = r.environment
           AND c.payment_ref = r.payment_ref
           WHERE c.order_id = o.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM starter_early_refunds er
           WHERE er.provider = o.provider
             AND er.environment = o.environment
             AND er.payment_ref IN (o.checkout_ref, o.id)
        )
        AND NOT EXISTS (
          SELECT 1 FROM starter_early_refunds er
           WHERE er.provider = o.provider
             AND er.environment = o.environment
             AND er.order_id = o.id
        )
        ${unresolvedReviewGuard}
        AND NOT EXISTS (
          SELECT 1 FROM starter_payment_disputes d
           WHERE d.provider = o.provider
             AND d.environment = o.environment
             AND d.order_id = o.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM starter_payment_disputes d
           WHERE d.provider = o.provider
             AND d.environment = o.environment
             AND d.payment_ref IN (o.checkout_ref, o.id)
        )
        ${refundEvidenceGuard}
        ${disputeCasesGuard}`

  const rows = await sql(
    db,
    `SELECT o.id AS orderId,
            o.provider AS provider,
            o.environment AS environment,
            ${merchantSelect} AS merchantScope,
            o.account_id AS accountId,
            o.buyer_id AS buyerId,
            o.sku AS sku,
            o.kind AS kind,
            o.minor_amount AS minorAmount,
            o.currency AS currency,
            o.created AS orderCreatedAt,
            e.created_at AS firstReturnAt,
            e.detail_json AS detailJson
       FROM starter_user_events e
       JOIN starter_orders o
         ON o.id = json_extract(e.detail_json, '$.orderId')
        AND o.account_id = e.account_id
        AND o.buyer_id = e.user_id
        AND o.environment = ?
       ${merchantJoin}
      WHERE e.event_name = ?
        AND e.source = 'server'
        AND e.created_at >= ?
        AND e.created_at <= ?
        AND o.status = 'open'
        AND o.provider IN ('waffo', 'dodo', 'stripe')
        AND o.checkout_ref IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM starter_charges c
           WHERE c.order_id = o.id
             AND c.environment = o.environment
        )
        AND NOT EXISTS (
          SELECT 1 FROM starter_active_service_windows w
           WHERE w.order_id = o.id
             AND w.status = 'active'
        )
        AND NOT EXISTS (
          SELECT 1 FROM starter_refunds r
          JOIN starter_charges c
            ON c.provider = r.provider
           AND c.environment = r.environment
           AND c.payment_ref = r.payment_ref
           WHERE c.order_id = o.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM starter_early_refunds er
           WHERE er.provider = o.provider
             AND er.environment = o.environment
             AND er.payment_ref IN (o.checkout_ref, o.id)
        )
        AND NOT EXISTS (
          SELECT 1 FROM starter_early_refunds er
           WHERE er.provider = o.provider
             AND er.environment = o.environment
             AND er.order_id = o.id
        )
        ${unresolvedReviewGuard}
        AND NOT EXISTS (
          SELECT 1 FROM starter_payment_disputes d
           WHERE d.provider = o.provider
             AND d.environment = o.environment
             AND d.order_id = o.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM starter_payment_disputes d
           WHERE d.provider = o.provider
             AND d.environment = o.environment
             AND d.payment_ref IN (o.checkout_ref, o.id)
        )
        ${refundEvidenceGuard}
        ${disputeCasesGuard}
      ORDER BY e.created_at DESC
      LIMIT ?`,
    environment,
    PAYMENT_RETURN_EVENT_NAME,
    lookbackFloorSec,
    cutoffSec,
    limit,
  ).all<{
    orderId: string
    provider: ReminderProvider
    environment: Mode
    merchantScope: string
    accountId: string
    buyerId: string
    sku: string
    kind: Order['kind']
    minorAmount: number
    currency: string
    orderCreatedAt: number
    firstReturnAt: number
    detailJson: string
  }>()

  const seen = new Set<string>()
  const reminders: OrderReturnReminder[] = []
  for (const row of rows.results) {
    const dedupeKey = `order:${row.environment}:${row.orderId}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)

    let returnKind: CheckoutReturnKind = 'success'
    let storedProvider: string | null = null
    let storedEnv: string | null = null
    try {
      const parsed = JSON.parse(row.detailJson) as Record<string, unknown>
      if (
        parsed.returnKind === 'success' ||
        parsed.returnKind === 'dodo_succeeded' ||
        parsed.returnKind === 'dodo_processing'
      ) {
        returnKind = parsed.returnKind
      }
      if (typeof parsed.provider === 'string') storedProvider = parsed.provider
      if (typeof parsed.environment === 'string') storedEnv = parsed.environment
    } catch {
      // Keep default returnKind if detail JSON cannot be parsed.
    }
    if (storedProvider && storedProvider !== row.provider) continue
    if (storedEnv && storedEnv !== row.environment) continue

    const firstReturnAt = Number(row.firstReturnAt)
    const elapsedSeconds = nowSec - firstReturnAt
    if (elapsedSeconds < delaySeconds) continue

    reminders.push({
      orderId: row.orderId,
      provider: row.provider,
      environment: row.environment,
      merchantScope: row.merchantScope || 'default',
      accountId: row.accountId,
      buyerId: row.buyerId,
      sku: row.sku,
      kind: row.kind,
      minorAmount: Number(row.minorAmount ?? 0),
      currency: row.currency,
      orderCreatedAt: Number(row.orderCreatedAt ?? 0),
      firstReturnAt,
      elapsedSeconds,
      returnKind,
      dedupeKey,
    })
  }

  reminders.sort((a, b) => a.firstReturnAt - b.firstReturnAt || a.orderId.localeCompare(b.orderId))

  let totalCount = reminders.length
  if (rows.results.length >= limit) {
    const countRow = await sql(
      db,
      `SELECT COUNT(DISTINCT o.id) AS total ${fromAndWhereClause}`,
      environment,
      PAYMENT_RETURN_EVENT_NAME,
      lookbackFloorSec,
      cutoffSec,
    ).first<{ total: number | null }>()
    totalCount = Math.max(reminders.length, Number(countRow?.total ?? reminders.length))
  }

  return {
    items: reminders,
    totalCount,
    shownCount: reminders.length,
    limit,
    lookbackDays,
    hasMore: totalCount > reminders.length,
  }
}

export async function evaluatePendingReturnReminders(
  db: Database,
  environment: Mode,
  options: {
    readonly nowSec?: number
    readonly delaySeconds?: number
    readonly maxLookbackSeconds?: number
    readonly limit?: number
  } = {},
): Promise<readonly OrderReturnReminder[]> {
  const page = await evaluatePendingReturnRemindersPage(db, environment, options)
  return page.items
}

/**
 * Combined read-only payment notification reminder snapshot for the Admin Console.
 * Strictly local D1 reads only: zero outbound calls, zero ledger or order mutations.
 */
export async function getPaymentRemindersReport(
  db: Database,
  env: BillingEnv,
  environment: Mode,
  options: {
    readonly nowSec?: number
    readonly delaySeconds?: number
    readonly maxLookbackSeconds?: number
    readonly limit?: number
    readonly policy?: Partial<ChannelHealthPolicy>
  } = {},
): Promise<PaymentRemindersReport> {
  const nowSec = options.nowSec ?? now()
  const delaySeconds = options.delaySeconds ?? RETURN_REMINDER_DELAY_SECONDS
  const policy: ChannelHealthPolicy = { ...DEFAULT_CHANNEL_HEALTH_POLICY, ...options.policy }

  const orderPage = await evaluatePendingReturnRemindersPage(db, environment, {
    nowSec,
    delaySeconds,
    maxLookbackSeconds: options.maxLookbackSeconds,
    limit: options.limit,
  })
  const pendingOrderScopes = new Set(orderPage.items.map(item => `${item.provider}:${item.merchantScope}`))
  const channels = await evaluateChannelWebhookHealth(db, env, environment, {
    nowSec,
    policy,
    pendingOrderScopes,
  })

  return {
    environment,
    origin: env.COMMERCE_ORIGIN ?? '',
    evaluatedAt: nowSec,
    channels,
    orderReminders: orderPage.items,
    orderRemindersMeta: {
      totalCount: orderPage.totalCount,
      shownCount: orderPage.shownCount,
      limit: orderPage.limit,
      lookbackDays: orderPage.lookbackDays,
      hasMore: orderPage.hasMore,
    },
    thresholds: {
      delaySeconds,
      windowSeconds: policy.windowSeconds,
      minWindowSpanSeconds: policy.minWindowSpanSeconds,
      minOrderCount: policy.minOrderCount,
      minDistinctBuyers: policy.minDistinctBuyers,
      recentHealthyNoticeWindowSeconds: policy.recentHealthyNoticeWindowSeconds,
      lookbackDays: orderPage.lookbackDays,
      orderLimit: orderPage.limit,
    },
  }
}
