import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  getPaymentReminderCopy,
  PAYMENT_REMINDER_LOCALES,
  PROVIDER_GUIDE_URLS,
  resolvePaymentReminderLocale,
} from '../template/src/admin/ui/payment-reminders-copy.ts'
import { formatReviewReason, REVIEW_REASON_COPY } from '../template/src/admin/ui/review-reasons.ts'

test('payment reminder copy covers all 8 locales completely with exact neutral Chinese wording and Waffo blind-spot disclosure', () => {
  assert.deepEqual([...PAYMENT_REMINDER_LOCALES], ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt'])

  for (const locale of PAYMENT_REMINDER_LOCALES) {
    const copy = getPaymentReminderCopy(locale)
    assert.ok(copy.title.length > 4, `${locale}.title`)
    assert.ok(copy.subtitle.length > 10, `${locale}.subtitle`)
    assert.ok(copy.channelHealthTitle.length > 3, `${locale}.channelHealthTitle`)
    assert.ok(copy.statusHealthy.length > 2, `${locale}.statusHealthy`)
    assert.ok(copy.statusCheckConfig.length > 3, `${locale}.statusCheckConfig`)
    assert.ok(copy.statusInsufficientSignal.length > 2, `${locale}.statusInsufficientSignal`)
    assert.ok(copy.neverReceived.length > 2, `${locale}.neverReceived`)
    assert.ok(copy.configHintNote.length > 15, `${locale}.configHintNote`)
    assert.doesNotMatch(copy.configHintNote, /\b7\b|7\s*[天日일]/, `${locale}.configHintNote must not hardcode a 7-day window`)
    assert.ok(copy.insufficientSignalNote.includes('{days}'), `${locale}.insufficientSignalNote must include {days}`)
    assert.ok(copy.insufficientSignalNote.length > 25, `${locale}.insufficientSignalNote`)
    assert.ok(copy.orderScopeHint.includes('{days}') && copy.orderScopeHint.includes('{limit}'), `${locale}.orderScopeHint`)
    assert.ok(copy.orderCountTruncated.includes('{shown}') && copy.orderCountTruncated.includes('{total}'), `${locale}.orderCountTruncated`)
    assert.ok(copy.orderNeutralNotice.length > 30, `${locale}.orderNeutralNotice`)
    assert.ok(copy.waffoBlindSpotBody.length > 25, `${locale}.waffoBlindSpotBody`)

    for (const provider of ['stripe', 'dodo', 'waffo']) {
      const guide = copy.providers[provider]
      assert.ok(guide.name.length > 2, `${locale}.${provider}.name`)
      assert.ok(guide.steps.length > 15, `${locale}.${provider}.steps`)
      assert.ok(guide.docsLabel.length > 3, `${locale}.${provider}.docsLabel`)
      assert.equal(guide.docsUrl, PROVIDER_GUIDE_URLS[provider])
      assert.match(guide.docsUrl, /^https:\/\//)
    }
  }

  const zh = getPaymentReminderCopy('zh')
  assert.equal(
    zh.orderNeutralNotice,
    '买家从付款完成页返回已满 10 分钟，本站仍未确认到账。付款方式可能需要更长处理时间，也可能是支付通知尚未送达。请先到支付平台核对付款状态和通知投递记录。',
  )
  assert.equal(
    zh.waffoBlindSpotBody,
    'Waffo 买家需在付款完成页点击 Done 才会返回。没点 Done 时，本站无法为这笔订单单独提醒，只能检查该渠道整体的通知情况。',
  )
  assert.equal(zh.neverReceived, '尚未收到')
  assert.equal(
    zh.configHintNote,
    '最近有新订单，但没有收到对应的支付通知。可能是通知没送到，也可能只是没有人付款，建议到支付平台看一眼发送记录。',
  )
  assert.equal(
    zh.insufficientSignalNote,
    '最近 {days} 天没有收到通知，新订单不多，暂时无法判断。可以到支付平台查看发送记录',
  )
  assert.match(zh.providers.stripe.steps, /Workbench.*Event deliveries.*Resend/)
  assert.match(zh.providers.dodo.steps, /Webhooks.*Logs.*Replay/)
  assert.match(zh.providers.waffo.steps, /Dashboard.*Resend/)

  assert.equal(resolvePaymentReminderLocale('ja-JP', 'en'), 'ja')
  assert.equal(resolvePaymentReminderLocale('pt-BR', 'en'), 'pt')
  assert.equal(resolvePaymentReminderLocale('zh-Hans', 'en'), 'zh')
  assert.equal(resolvePaymentReminderLocale('unknown', 'zh'), 'zh')
})

test('payment reminder implementation keeps zero outbound gateway calls and excludes any Stripe auto-reissue code', () => {
  const reminderSrc = readFileSync('modules/commerce/src/commerce/billing/payment-reminders.ts', 'utf8')
  const panelSrc = readFileSync('template/src/admin/ui/PaymentRemindersPanel.tsx', 'utf8')
  assert.doesNotMatch(reminderSrc, /\bfetch\s*\(/)
  assert.doesNotMatch(reminderSrc, /api\.stripe\.com|dodopayments\.com|waffo\.ai/i)
  assert.doesNotMatch(reminderSrc, /INSERT\s+INTO\s+starter_(?:charges|credit_batches|credit_ledger|orders|payment_events)/i)
  assert.doesNotMatch(reminderSrc, /UPDATE\s+starter_(?:charges|credit_batches|credit_ledger|orders|payment_events)/i)
  assert.doesNotMatch(reminderSrc, /UNION\s+ALL/i, 'payment-reminders.ts must not use compound UNION ALL queries that can hit Cloudflare D1 5-term limits')
  assert.match(panelSrc, /admin\.orders\.read/)
  assert.match(panelSrc, /\/api\/admin\/orders\/payment-reminders/)
  assert.match(panelSrc, /orderRemindersMeta/)
  assert.match(panelSrc, /orderScopeHint/)
  assert.match(panelSrc, /orderCountTruncated/)
  assert.match(panelSrc, /insufficient_signal/)
  assert.match(panelSrc, /insufficientSignalNote/)
  assert.match(panelSrc, /daysSinceLastEvent/)
  // Neutral state must NOT count toward warning badge and must use zero purple styling.
  assert.match(panelSrc, /channels\.filter\(c => c\.status === 'check_config'\)\.length/)
  assert.doesNotMatch(panelSrc, /\b(?:purple|violet|fuchsia|indigo)\b/i)
  // Order reminder metadata + inspect action row must wrap cleanly on narrow mobile viewports.
  assert.match(panelSrc, /<div className="flex flex-wrap items-center gap-2">\s*<span className="inline-flex items-center gap-1 text-\[11px\]/)
  assert.doesNotMatch(panelSrc, /<div className="flex items-center gap-2 shrink-0">/)
})

test('admin exception review reasons cover all 28+ codes including provider-specific codes and every starter_billing_reviews code emitted in modules/commerce', () => {
  const requiredReasons = [
    'dispute_same_second_conflict',
    'dispute_case_mismatch',
    'dispute_charge_pending_match',
    'dispute_open',
    'dispute_lost',
    'dispute_shortfall',
    'dispute_partial_loss_review',
    'dispute_post_reclaim_won_review',
    'deleted_account_payment',
    'overlapping_period_review',
    'period_revision_review',
    'proration_requires_review',
    'payment_details_mismatch',
    'payment_or_cycle_conflict',
    'order_binding_mismatch',
    'subscription_binding_mismatch',
    'refund_requires_review',
    'pending_renewal_confirmation',
    // R3 Item 3: remaining 10 provider/refund review reason codes
    'refund_details_mismatch',
    'stripe_line_items_mismatch',
    'stripe_payment_evidence_missing',
    'stripe_plan_change_or_multiple_lines',
    'dodo_mixed_payment',
    'dodo_payment_lines_or_period',
    'dodo_customer_mismatch',
    'waffo_order_or_period_missing',
    'waffo_discount_mismatch',
    'waffo_replacement_sku_missing',
  ]
  for (const code of requiredReasons) {
    assert.ok(REVIEW_REASON_COPY[code], `Missing copy entry for ${code}`)
    const zhText = formatReviewReason(code, null, true)
    const enText = formatReviewReason(code, null, false)
    assert.ok(zhText.length >= 6 && zhText !== code, `Expected readable Chinese label for ${code}, got ${zhText}`)
    assert.ok(enText.length >= 10 && enText !== code, `Expected readable English label for ${code}, got ${enText}`)
  }
  assert.match(formatReviewReason('dispute_same_second_conflict', null, true), /同一秒/)
  assert.match(formatReviewReason('dispute_same_second_conflict', null, false), /same second/i)
  assert.equal(formatReviewReason('custom_unknown_code', null, true), 'custom_unknown_code')
  assert.equal(formatReviewReason(null, 'open', false), 'open')
  assert.equal(formatReviewReason(null, null, true), '—')

  // Source-level anti-omission scan across all modules/commerce/src/commerce/**/*.ts:
  // every reason code written into starter_billing_reviews, DISPUTE_REVIEW_REASONS,
  // `{ type: 'review', ..., reason: '...' }`, or `review(..., '...')` MUST exist in REVIEW_REASON_COPY.
  const walkTs = dir => {
    const out = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) out.push(...walkTs(full))
      else if (entry.name.endsWith('.ts')) out.push(full)
    }
    return out
  }
  const discovered = new Set()
  for (const file of walkTs('modules/commerce/src/commerce')) {
    const src = readFileSync(file, 'utf8')
    // 1. DISPUTE_REVIEW_REASONS = { ... } block
    const disputeBlock = src.match(/DISPUTE_REVIEW_REASONS\s*=\s*\{([\s\S]*?)\}\s*as\s+const/)
    if (disputeBlock) {
      for (const m of disputeBlock[1].matchAll(/:\s*'([a-z][a-z0-9_]+)'/g)) {
        discovered.add(m[1])
      }
    }
    // 2. Provider/billing review event objects: { type: 'review', ..., reason: '<code>' }
    for (const m of src.matchAll(/type:\s*'review'[^}\n]{0,160}?reason:\s*'([a-z][a-z0-9_]+)'/g)) {
      discovered.add(m[1])
    }
    // 3. Direct helper calls: review(orderId, '<code>') or recordReview(..., reason: '<code>')
    for (const m of src.matchAll(/\breview\([^;\n]{0,120}?'([a-z][a-z0-9_]+)'/g)) {
      discovered.add(m[1])
    }
    // 4. Refund / billing review object literals with eventRef + reason
    for (const m of src.matchAll(/eventRef:[^}\n]{0,120}?reason:\s*'([a-z][a-z0-9_]+)'/g)) {
      discovered.add(m[1])
    }
    // 5. SQL literals targeting starter_billing_reviews
    for (const m of src.matchAll(/starter_billing_reviews[\s\S]{0,220}?reason\s*=\s*'([a-z][a-z0-9_]+)'/g)) {
      discovered.add(m[1])
    }
  }

  assert.ok(discovered.size >= 25, `Expected source scan to discover >=25 billing review reason codes, found ${discovered.size}: ${[...discovered].sort().join(', ')}`)
  const missing = [...discovered].filter(code => !REVIEW_REASON_COPY[code] || !REVIEW_REASON_COPY[code].zh || !REVIEW_REASON_COPY[code].en)
  assert.deepEqual(missing, [], `Every billing review reason code in modules/commerce must have Chinese & English copy in template/src/admin/ui/review-reasons.ts; missing: ${missing.join(', ')}`)

  const reviewsRoute = readFileSync('template/src/routes/admin/reviews.tsx', 'utf8')
  assert.match(reviewsRoute, /formatReviewReason/)
})
