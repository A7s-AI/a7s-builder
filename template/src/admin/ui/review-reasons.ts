export interface ReviewReasonEntry {
  readonly zh: string
  readonly en: string
}

/**
 * Human-readable bilingual explanations for every `starter_billing_reviews.reason`
 * and upstream dispute reason code surfaced in `/admin/reviews`.
 */
export const REVIEW_REASON_COPY: Readonly<Record<string, ReviewReasonEntry>> = {
  // Refund & credit ledger review reasons
  spent_before_refund: { zh: '退款前已消费部分积分', en: 'Credits spent before refund' },
  partial_reclaim_shortfall: { zh: '积分回收存在缺口', en: 'Credit reclaim shortfall' },
  refund_requires_review: { zh: '退款需人工复核', en: 'Refund requires manual review' },
  refund_details_mismatch: {
    zh: '退款通知金额或凭据与原收款不一致',
    en: 'Refund details do not match original charge',
  },
  refund_pending_timeout: { zh: '退款结算超时', en: 'Refund settlement timeout' },

  // Provider-specific webhook validation review reasons
  stripe_line_items_mismatch: {
    zh: 'Stripe 账单明细行与商品目录不一致',
    en: 'Stripe line items do not match catalog',
  },
  stripe_payment_evidence_missing: {
    zh: 'Stripe 支付通知缺少可核验的收款凭据',
    en: 'Stripe payment notice missing verifiable evidence',
  },
  stripe_plan_change_or_multiple_lines: {
    zh: 'Stripe 账单包含方案变更或多条订阅明细，需人工复核',
    en: 'Stripe invoice includes plan change or multiple lines',
  },
  dodo_mixed_payment: {
    zh: 'Dodo 支付包含混合订阅或按量计费项目，需人工复核',
    en: 'Dodo payment combines multiple subscriptions or usage items',
  },
  dodo_payment_lines_or_period: {
    zh: 'Dodo 支付明细或订阅周期信息不完整',
    en: 'Dodo payment lines or service period incomplete',
  },
  dodo_customer_mismatch: {
    zh: 'Dodo 付款客户与原订单归属不一致',
    en: 'Dodo payment customer does not match order',
  },
  waffo_order_or_period_missing: {
    zh: 'Waffo 通知缺少订单关联或订阅期次信息',
    en: 'Waffo notice missing order binding or billing period',
  },
  waffo_discount_mismatch: {
    zh: 'Waffo 折扣、税额或实付金额明细校验不一致',
    en: 'Waffo discount, tax, or total breakdown mismatch',
  },
  waffo_replacement_sku_missing: {
    zh: 'Waffo 订阅变更通知缺少目标商品 SKU',
    en: 'Waffo plan-change notice missing target SKU',
  },

  // Payment, order & subscription webhook review reasons
  pending_renewal_confirmation: {
    zh: '等待续费扣款确认（系统托管）',
    en: 'Pending renewal confirmation (auto-managed)',
  },
  amount_mismatch: { zh: '金额与订单目录不一致', en: 'Amount mismatch with catalog' },
  currency_mismatch: { zh: '币种不一致', en: 'Currency mismatch' },
  webhook_amount_mismatch: { zh: '支付通知金额不一致', en: 'Webhook amount mismatch' },
  payment_details_mismatch: {
    zh: '支付通知金额、商品或归属与订单不一致',
    en: 'Payment details do not match order',
  },
  payment_or_cycle_conflict: {
    zh: '付款记录或计费周期冲突',
    en: 'Payment or billing cycle conflict',
  },
  duplicate_cycle: { zh: '重复扣费周期', en: 'Duplicate billing cycle' },
  period_cas_conflict: { zh: '订阅周期并发冲突', en: 'Subscription period concurrency conflict' },
  period_revision_review: {
    zh: '订阅周期时间变更，需人工确认',
    en: 'Subscription period revision requires review',
  },
  overlapping_period_review: {
    zh: '订阅周期与现有服务窗口重叠',
    en: 'Overlapping subscription service period',
  },
  proration_requires_review: {
    zh: '期中升降级折算账单，需人工复核',
    en: 'Mid-cycle proration invoice requires review',
  },
  deleted_account_payment: {
    zh: '账户已注销后收到付款通知',
    en: 'Payment received for deleted account',
  },
  order_binding_mismatch: {
    zh: '通知绑定的订单与渠道或账户不匹配',
    en: 'Order binding mismatch',
  },
  subscription_binding_mismatch: {
    zh: '订阅绑定与原订单不匹配',
    en: 'Subscription binding mismatch',
  },

  // Dispute & chargeback review reasons
  dispute_open: {
    zh: '收到正式拒付争议，已冻结对应积分',
    en: 'Formal dispute opened; credits frozen',
  },
  dispute_lost: {
    zh: '拒付争议败诉，已回收对应积分',
    en: 'Dispute lost; credits reclaimed',
  },
  dispute_shortfall: {
    zh: '拒付争议败诉且部分积分已消费（存在缺口）',
    en: 'Dispute lost with spent-credit shortfall',
  },
  dispute_partial_loss_review: {
    zh: '部分金额拒付败诉，需人工核对积分处置',
    en: 'Partial dispute loss requires manual review',
  },
  dispute_post_reclaim_won_review: {
    zh: '已回收积分后争议胜诉，需人工确认是否补回',
    en: 'Dispute won after reclaim; review before restoring credits',
  },
  dispute_charge_pending_match: {
    zh: '争议尚未匹配到本站已入账收款记录',
    en: 'Dispute waiting to match local settled charge',
  },
  dispute_case_mismatch: {
    zh: '同一收款的争议编号与历史记录冲突',
    en: 'Dispute case ID conflicts with prior record',
  },
  dispute_same_second_conflict: {
    zh: '同一秒内同时收到胜诉与败诉冲突通知，需人工核对',
    en: 'Conflicting won/lost dispute notices arrived in the same second',
  },

  // Common upstream card-network dispute reason codes
  fraudulent: { zh: '欺诈交易拒付', en: 'Fraudulent transaction' },
  product_not_received: { zh: '未收到商品或服务', en: 'Product or service not received' },
  product_unacceptable: { zh: '商品或服务不符预期', en: 'Product unacceptable' },
  subscription_canceled: { zh: '订阅取消后扣款争议', en: 'Subscription canceled' },
  duplicate: { zh: '重复扣款', en: 'Duplicate charge' },
  unrecognized: { zh: '持卡人未识别交易', en: 'Unrecognized charge' },
  credit_not_processed: { zh: '未处理退款', en: 'Credit not processed' },
  bank_cannot_process: { zh: '发卡行无法处理', en: 'Bank cannot process' },
  insufficient_funds: { zh: '余额不足', en: 'Insufficient funds' },
  debit_not_authorized: { zh: '扣款未获授权', en: 'Debit not authorized' },
  general: { zh: '一般拒付争议', en: 'General dispute' },
}

export function formatReviewReason(reason: string | null | undefined, status: string | null | undefined, zh: boolean): string {
  const key = reason?.trim()
  if (key && REVIEW_REASON_COPY[key]) {
    return zh ? REVIEW_REASON_COPY[key].zh : REVIEW_REASON_COPY[key].en
  }
  return key || status || '—'
}
