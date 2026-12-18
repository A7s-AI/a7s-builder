import type { RuntimeConfigStore } from '../kernel/runtime-config.ts'
import type {
  ApprovalPendingNotice,
  BillingReviewNotice,
  ChargeRefundedNotice,
  ChargeSettledNotice,
  OpsNotifyChannel,
  OpsNotifyDispatcher,
  OpsNotifyTestResult,
  TicketCreatedNotice,
  WaitlistMilestoneNotice,
} from './control-plane/notify-port.ts'

const PRIVATE_HOST_PATTERNS: readonly RegExp[] = [
  /^localhost$/i,
  /^\[?::1\]?$/i,
  /^\[?::ffff:127\./i,
  /^\[?fe80:/i,
  /^\[?fc[0-9a-f]{2}:/i,
  /^\[?fd[0-9a-f]{2}:/i,
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(?:1[6-9]|2\d|3[01])\./,
  /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /\.local$/i,
  /\.internal$/i,
  /\.localhost$/i,
]

/**
 * SSRF guard for outbound admin webhooks and test endpoints:
 * strictly enforces HTTPS, forbids embedded credentials, and rejects loopback/private/link-local/metadata hosts.
 */
export function assertSafeOutboundUrl(raw: string, label = 'URL'): URL {
  let parsed: URL
  try {
    parsed = new URL(raw.trim())
  } catch {
    throw new Error(`Invalid ${label}.`)
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} must use https://.`)
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label} must not contain embedded credentials.`)
  }
  const host = parsed.hostname.toLowerCase()
  if (!host?.includes('.') || PRIVATE_HOST_PATTERNS.some(pattern => pattern.test(host))) {
    throw new Error(`${label} targets a restricted or private host.`)
  }
  return parsed
}

const encoder = new TextEncoder()

async function hmacSha256Base64(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
  let binary = ''
  for (let i = 0; i < sig.length; i += 1) binary += String.fromCharCode(sig[i]!)
  return btoa(binary)
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
  return Array.from(sig, b => b.toString(16).padStart(2, '0')).join('')
}

function escapeTelegramHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function formatMoney(amountMinor: number | null, currency: string): string {
  if (amountMinor === null || !Number.isFinite(amountMinor)) return currency
  return `${(amountMinor / 100).toFixed(2)} ${currency.toUpperCase()}`
}

interface ResolvedNotifyValues {
  enabled: boolean
  onPayment: boolean
  onRefund: boolean
  onReview: boolean
  onTicket: boolean
  onApproval: boolean
  onWaitlist: boolean
  telegramToken: string
  telegramChatId: string
  feishuUrl: string
  feishuSecret: string
  wecomUrl: string
  discordUrl: string
  webhookUrl: string
  webhookSecret: string
}

function readNotifyValues(values: Record<string, string | undefined>): ResolvedNotifyValues {
  const flag = (key: string, defaultOn: boolean) => {
    const raw = values[key]?.trim().toLowerCase()
    if (raw === 'true' || raw === '1') return true
    if (raw === 'false' || raw === '0') return false
    return defaultOn
  }
  return {
    enabled: flag('OPS_NOTIFY_ENABLED', false),
    onPayment: flag('OPS_NOTIFY_ON_PAYMENT', true),
    onRefund: flag('OPS_NOTIFY_ON_REFUND', true),
    onReview: flag('OPS_NOTIFY_ON_REVIEW', true),
    onTicket: flag('OPS_NOTIFY_ON_TICKET', true),
    onApproval: flag('OPS_NOTIFY_ON_APPROVAL', true),
    onWaitlist: flag('OPS_NOTIFY_ON_WAITLIST', false),
    telegramToken: values.OPS_NOTIFY_TELEGRAM_BOT_TOKEN?.trim() ?? '',
    telegramChatId: values.OPS_NOTIFY_TELEGRAM_CHAT_ID?.trim() ?? '',
    feishuUrl: values.OPS_NOTIFY_FEISHU_WEBHOOK_URL?.trim() ?? '',
    feishuSecret: values.OPS_NOTIFY_FEISHU_SECRET?.trim() ?? '',
    wecomUrl: values.OPS_NOTIFY_WECOM_WEBHOOK_URL?.trim() ?? '',
    discordUrl: values.OPS_NOTIFY_DISCORD_WEBHOOK_URL?.trim() ?? '',
    webhookUrl: values.OPS_NOTIFY_WEBHOOK_URL?.trim() ?? '',
    webhookSecret: values.OPS_NOTIFY_WEBHOOK_SECRET?.trim() ?? '',
  }
}

async function sendTelegram(
  token: string,
  chatId: string,
  title: string,
  lines: readonly string[],
  fetcher: typeof fetch,
): Promise<{ ok: boolean; status: number }> {
  if (!/^\d{5,20}:[A-Za-z0-9_-]{20,80}$/.test(token)) {
    throw new Error('Telegram Bot Token format is invalid.')
  }
  if (!/^-?\d{4,24}$/.test(chatId)) {
    throw new Error('Telegram Chat ID must be a numeric identifier.')
  }
  const text = `<b>${escapeTelegramHtml(title)}</b>\n${lines.map(escapeTelegramHtml).join('\n')}`
  const res = await fetcher(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  })
  return { ok: res.ok, status: res.status }
}

function nonZeroBusinessCode(value: unknown): boolean {
  if (value === undefined || value === null || value === '' || typeof value === 'boolean') return false
  const num = Number(value)
  return Number.isFinite(num) ? num !== 0 : false
}

async function readBotWebhookOutcome(
  res: Response,
  kind: 'feishu' | 'wecom',
): Promise<{ ok: boolean; status: number }> {
  const text = await res.text().catch(() => '')
  let parsed: Record<string, unknown> | null = null
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null
  } catch {
    parsed = null
  }
  let upstreamCode: string | undefined
  if (kind === 'feishu') {
    if (nonZeroBusinessCode(parsed?.code)) upstreamCode = String(Number(parsed?.code))
    else if (nonZeroBusinessCode(parsed?.StatusCode)) upstreamCode = String(Number(parsed?.StatusCode))
  } else if (nonZeroBusinessCode(parsed?.errcode)) {
    upstreamCode = String(Number(parsed?.errcode))
  }
  const ok = res.ok && upstreamCode === undefined
  if (!ok) {
    // Redacted log: HTTP status and numeric upstream error code only (no URL, secret, or content).
    console.warn(JSON.stringify({
      event: 'ops_notify_webhook_rejected',
      channel: kind,
      status: res.status,
      ...(upstreamCode ? { upstreamCode } : {}),
    }))
  }
  return { ok, status: res.status }
}

async function sendFeishu(
  urlRaw: string,
  secret: string,
  title: string,
  lines: readonly string[],
  fetcher: typeof fetch,
): Promise<{ ok: boolean; status: number }> {
  const url = assertSafeOutboundUrl(urlRaw, 'Feishu webhook URL')
  const timestamp = String(Math.floor(Date.now() / 1000))
  const body: Record<string, unknown> = {
    msg_type: 'text',
    content: { text: `${title}\n${lines.join('\n')}` },
  }
  if (secret) {
    // Feishu custom bot signing uses HMAC-SHA256 with key = `${timestamp}\n${secret}` and empty data.
    body.timestamp = timestamp
    body.sign = await hmacSha256Base64(`${timestamp}\n${secret}`, '')
  }
  const res = await fetcher(url.href, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return readBotWebhookOutcome(res, 'feishu')
}

async function sendWecom(
  urlRaw: string,
  title: string,
  lines: readonly string[],
  fetcher: typeof fetch,
): Promise<{ ok: boolean; status: number }> {
  const url = assertSafeOutboundUrl(urlRaw, 'WeCom webhook URL')
  const res = await fetcher(url.href, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      msgtype: 'markdown',
      markdown: { content: `**${title}**\n${lines.join('\n')}` },
    }),
  })
  return readBotWebhookOutcome(res, 'wecom')
}

const DISCORD_WEBHOOK_HOSTS = new Set(['discord.com', 'www.discord.com', 'discordapp.com'])

async function sendDiscord(
  urlRaw: string,
  title: string,
  lines: readonly string[],
  fetcher: typeof fetch,
): Promise<{ ok: boolean; status: number }> {
  const url = assertSafeOutboundUrl(urlRaw, 'Discord webhook URL')
  if (!DISCORD_WEBHOOK_HOSTS.has(url.hostname.toLowerCase()) || !url.pathname.startsWith('/api/webhooks/')) {
    throw new Error('Discord webhook URL must be an official discord.com/api/webhooks/ endpoint.')
  }
  const res = await fetcher(url.href, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'A7s Builder',
      embeds: [
        {
          title: title.slice(0, 256),
          description: lines.join('\n').slice(0, 4096),
          color: 0x8f2429,
          footer: { text: 'A7s Builder Ops Notify' },
        },
      ],
    }),
  })
  return { ok: res.ok, status: res.status }
}

async function sendGenericWebhook(
  urlRaw: string,
  secret: string,
  eventType: string,
  payload: Record<string, unknown>,
  fetcher: typeof fetch,
): Promise<{ ok: boolean; status: number }> {
  const url = assertSafeOutboundUrl(urlRaw, 'Ops webhook URL')
  const timestamp = String(Math.floor(Date.now() / 1000))
  const serialized = JSON.stringify({ event: eventType, timestamp: Number(timestamp), data: payload })
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-A7s-Event': eventType,
    'X-A7s-Timestamp': timestamp,
  }
  if (secret) {
    headers['X-A7s-Signature'] = `sha256=${await hmacSha256Hex(secret, `${timestamp}.${serialized}`)}`
  }
  const res = await fetcher(url.href, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers,
    body: serialized,
  })
  return { ok: res.ok, status: res.status }
}

async function broadcastToConfiguredChannels(
  cfg: ResolvedNotifyValues,
  eventType: string,
  title: string,
  lines: readonly string[],
  payload: Record<string, unknown>,
  fetcher: typeof fetch,
): Promise<void> {
  if (!cfg.enabled) return
  const tasks: Promise<unknown>[] = []
  const track = (channel: string, run: () => Promise<{ ok: boolean; status: number }>) => {
    const logFailure = (status?: number) => {
      console.warn(JSON.stringify({
        event: 'ops_notify_broadcast_failed',
        channel,
        eventType,
        ...(status !== undefined ? { status } : {}),
      }))
    }
    tasks.push(
      run()
        .then(outcome => {
          if (!outcome.ok) logFailure(outcome.status)
        })
        .catch(() => logFailure()),
    )
  }
  if (cfg.telegramToken && cfg.telegramChatId) {
    track('telegram', () => sendTelegram(cfg.telegramToken, cfg.telegramChatId, title, lines, fetcher))
  }
  if (cfg.feishuUrl) {
    track('feishu', () => sendFeishu(cfg.feishuUrl, cfg.feishuSecret, title, lines, fetcher))
  }
  if (cfg.wecomUrl) {
    track('wecom', () => sendWecom(cfg.wecomUrl, title, lines, fetcher))
  }
  if (cfg.discordUrl) {
    track('discord', () => sendDiscord(cfg.discordUrl, title, lines, fetcher))
  }
  if (cfg.webhookUrl) {
    track('webhook', () => sendGenericWebhook(cfg.webhookUrl, cfg.webhookSecret, eventType, payload, fetcher))
  }
  if (tasks.length > 0) {
    await Promise.allSettled(tasks)
  }
}

export function createOpsNotifyDispatcher(
  store: RuntimeConfigStore,
  fetcher: typeof fetch = fetch,
): OpsNotifyDispatcher {
  async function loadConfig(overrides?: Record<string, string | null | undefined>) {
    const merged = await store.withOverrides(overrides ?? {})
    return readNotifyValues(merged)
  }

  return {
    async notifyChargeSettled(payload: ChargeSettledNotice) {
      try {
        const cfg = await loadConfig()
        if (!cfg.enabled || !cfg.onPayment) return
        const lines = [
          `Amount: ${formatMoney(payload.amountMinor, payload.currency)}`,
          `Provider: ${payload.provider} · SKU: ${payload.sku}`,
          `Order: ${payload.orderId}`,
          ...(payload.origin ? [`Link: ${payload.origin}/admin/orders?search=${encodeURIComponent(payload.orderId)}`] : []),
        ]
        await broadcastToConfiguredChannels(cfg, 'charge.settled', 'New payment received', lines, { ...payload }, fetcher)
      } catch {
        // Non-blocking ops notifications must never disrupt payment webhooks.
      }
    },

    async notifyChargeRefunded(payload: ChargeRefundedNotice) {
      try {
        const cfg = await loadConfig()
        if (!cfg.enabled || !cfg.onRefund) return
        const lines = [
          `Amount: ${formatMoney(payload.amountMinor, payload.currency)}`,
          `Provider: ${payload.provider} · Refund: ${payload.refundRef}`,
          `Order: ${payload.orderId}`,
          ...(payload.origin ? [`Link: ${payload.origin}/admin/orders?search=${encodeURIComponent(payload.orderId)}`] : []),
        ]
        await broadcastToConfiguredChannels(cfg, 'charge.refunded', 'Order refunded', lines, { ...payload }, fetcher)
      } catch {
        // Silent failure isolation.
      }
    },

    async notifyBillingReview(payload: BillingReviewNotice) {
      try {
        const cfg = await loadConfig()
        if (!cfg.enabled || !cfg.onReview) return
        const lines = [
          `Kind: ${payload.kind} · Provider: ${payload.provider}`,
          `Reason: ${payload.reason}`,
          `Ref: ${payload.ref}`,
          ...(payload.origin ? [`Link: ${payload.origin}/admin/reviews`] : []),
        ]
        await broadcastToConfiguredChannels(cfg, 'billing.review', 'Billing review requires attention', lines, { ...payload }, fetcher)
      } catch {
        // Silent failure isolation.
      }
    },

    async notifyTicketCreated(payload: TicketCreatedNotice) {
      try {
        const cfg = await loadConfig()
        if (!cfg.enabled || !cfg.onTicket) return
        const lines = [
          `Subject: ${payload.subject}`,
          `Category: ${payload.category} · Priority: ${payload.priority}`,
          ...(payload.origin ? [`Link: ${payload.origin}/admin/tickets?id=${encodeURIComponent(payload.ticketId)}`] : []),
        ]
        await broadcastToConfiguredChannels(cfg, 'ticket.created', 'New support ticket', lines, { ...payload }, fetcher)
      } catch {
        // Silent failure isolation.
      }
    },

    async notifyApprovalPending(payload: ApprovalPendingNotice) {
      try {
        const cfg = await loadConfig()
        if (!cfg.enabled || !cfg.onApproval) return
        const lines = [
          `Agent: ${payload.agentName} · Risk: ${payload.risk}`,
          `Operation: ${payload.operationId}`,
          `Reason: ${payload.reason}`,
          `Review: ${payload.reviewUrl}`,
        ]
        await broadcastToConfiguredChannels(cfg, 'agent.approval_pending', 'Admin Agent approval required', lines, { ...payload }, fetcher)
      } catch {
        // Silent failure isolation.
      }
    },

    async notifyWaitlistMilestone(payload: WaitlistMilestoneNotice) {
      try {
        const cfg = await loadConfig()
        if (!cfg.enabled || !cfg.onWaitlist) return
        const lines = [
          `Total leads: ${payload.totalCount}`,
          `Latest source: ${payload.source}`,
          ...(payload.origin ? [`Link: ${payload.origin}/admin/waitlist`] : []),
        ]
        await broadcastToConfiguredChannels(cfg, 'waitlist.milestone', 'Waitlist milestone reached', lines, { ...payload }, fetcher)
      } catch {
        // Silent failure isolation.
      }
    },

    async sendTest(
      channel: OpsNotifyChannel,
      overrides?: Record<string, string | null | undefined>,
      customMessage?: string,
    ): Promise<OpsNotifyTestResult> {
      const started = Date.now()
      // Always route overrides through RuntimeConfigStore.withOverrides() so SSRF endpoint-secret guards run.
      const cfg = await loadConfig(overrides)
      const message = (customMessage?.trim() || 'A7s Builder operational notification test').slice(0, 240)
      const lines = [message, `Channel: ${channel}`, `Timestamp: ${new Date().toISOString()}`]

      try {
        let outcome: { ok: boolean; status: number }
        if (channel === 'telegram') {
          if (!cfg.telegramToken || !cfg.telegramChatId) {
            return {
              ok: false,
              channel,
              latencyMs: Date.now() - started,
              summary: 'Configure both Telegram Bot Token and Chat ID before testing.',
            }
          }
          outcome = await sendTelegram(cfg.telegramToken, cfg.telegramChatId, '[Test] A7s Builder Ops Notify', lines, fetcher)
        } else if (channel === 'feishu') {
          if (!cfg.feishuUrl) {
            return {
              ok: false,
              channel,
              latencyMs: Date.now() - started,
              summary: 'Configure Feishu Webhook URL before testing.',
            }
          }
          outcome = await sendFeishu(cfg.feishuUrl, cfg.feishuSecret, '[Test] A7s Builder Ops Notify', lines, fetcher)
        } else if (channel === 'wecom') {
          if (!cfg.wecomUrl) {
            return {
              ok: false,
              channel,
              latencyMs: Date.now() - started,
              summary: 'Configure WeCom Webhook URL before testing.',
            }
          }
          outcome = await sendWecom(cfg.wecomUrl, '[Test] A7s Builder Ops Notify', lines, fetcher)
        } else if (channel === 'discord') {
          if (!cfg.discordUrl) {
            return {
              ok: false,
              channel,
              latencyMs: Date.now() - started,
              summary: 'Configure Discord Webhook URL before testing.',
            }
          }
          outcome = await sendDiscord(cfg.discordUrl, '[Test] A7s Builder Ops Notify', lines, fetcher)
        } else {
          if (!cfg.webhookUrl) {
            return {
              ok: false,
              channel,
              latencyMs: Date.now() - started,
              summary: 'Configure Generic Webhook URL before testing.',
            }
          }
          outcome = await sendGenericWebhook(
            cfg.webhookUrl,
            cfg.webhookSecret,
            'ops.test',
            { message, channel },
            fetcher,
          )
        }
        return {
          ok: outcome.ok,
          channel,
          status: outcome.status,
          latencyMs: Date.now() - started,
          summary: outcome.ok
            ? `Delivered test notification via ${channel} (HTTP ${outcome.status}).`
            : `Upstream ${channel} endpoint rejected request (HTTP ${outcome.status} or non-zero business code).`,
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : ''
        const safeStaticMessage =
          /^(?:Configure .+ before testing\.|Telegram Bot Token format is invalid\.|Telegram Chat ID must be a numeric identifier\.|Discord webhook URL must be an official discord\.com\/api\/webhooks\/ endpoint\.|Invalid (?:Feishu webhook |WeCom webhook |Discord webhook |Ops webhook )?URL\.|(?:Feishu webhook |WeCom webhook |Discord webhook |Ops webhook )?URL (?:must use https:\/\/|must not contain embedded credentials|targets a restricted or private host)\.)$/.test(
            message,
          )
            ? message
            : 'Outbound notification request failed (network, TLS, or timeout).'
        return {
          ok: false,
          channel,
          latencyMs: Date.now() - started,
          summary: safeStaticMessage,
        }
      }
    },
  }
}
