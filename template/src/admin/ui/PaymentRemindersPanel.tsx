import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, ExternalLink, Info, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { CopyButton } from '../../components/patterns/CopyButton'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { adminFetch, formatMoney, hasAdminCapability } from './api'
import { useAdminSession } from './context'
import { useAdminLocale } from './i18n'
import {
  getPaymentReminderCopy,
  resolvePaymentReminderLocale,
  type PaymentReminderLocale,
} from './payment-reminders-copy'

interface ChannelWebhookHealthDto {
  readonly provider: 'waffo' | 'dodo' | 'stripe'
  readonly environment: 'test' | 'live'
  readonly merchantScope: string
  readonly status: 'healthy' | 'check_config' | 'insufficient_signal' | 'no_events_yet'
  readonly lastValidEventAt: number | null
  readonly daysSinceLastEvent?: number | null
  readonly recentOrderCount: number
  readonly distinctBuyers: number
  readonly recentValidEventCount: number
  readonly earliestOrderAt: number | null
  readonly dedupeKey: string | null
  readonly configHintOnly: true
}

interface OrderReturnReminderDto {
  readonly orderId: string
  readonly provider: 'waffo' | 'dodo' | 'stripe'
  readonly environment: 'test' | 'live'
  readonly merchantScope: string
  readonly accountId: string
  readonly buyerId: string
  readonly sku: string
  readonly kind: string
  readonly minorAmount: number
  readonly currency: string
  readonly orderCreatedAt: number
  readonly firstReturnAt: number
  readonly elapsedSeconds: number
  readonly returnKind: string
  readonly dedupeKey: string
}

interface OrderRemindersMetaDto {
  readonly totalCount: number
  readonly shownCount: number
  readonly limit: number
  readonly lookbackDays: number
  readonly hasMore: boolean
}

interface PaymentRemindersResponse {
  readonly environment: 'test' | 'live'
  readonly evaluatedAt: number
  readonly channels: readonly ChannelWebhookHealthDto[]
  readonly orderReminders: readonly OrderReturnReminderDto[]
  readonly orderRemindersMeta?: OrderRemindersMetaDto
}

function interpolateCounts(template: string, values: Record<string, number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in values ? String(values[key]) : `{${key}}`,
  )
}

function resolveDisplayLocale(adminLocale: 'en' | 'zh'): PaymentReminderLocale {
  if (typeof window !== 'undefined') {
    const queryLang = new URLSearchParams(window.location.search).get('lang')
    if (queryLang) return resolvePaymentReminderLocale(queryLang, adminLocale)
  }
  return adminLocale
}

function formatEpoch(sec: number | null, locale: PaymentReminderLocale, neverLabel: string): string {
  if (!sec) return neverLabel
  const tag = locale === 'zh' ? 'zh-CN' : locale
  try {
    return new Intl.DateTimeFormat(tag, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(sec * 1000))
  } catch {
    return new Date(sec * 1000).toISOString().slice(0, 16).replace('T', ' ')
  }
}

function providerLabel(provider: 'waffo' | 'dodo' | 'stripe'): string {
  if (provider === 'waffo') return 'Waffo Pancake'
  if (provider === 'dodo') return 'Dodo Payments'
  return 'Stripe'
}

export function PaymentRemindersPanel({
  onOpenOrder,
}: {
  readonly onOpenOrder?: (orderId: string) => void
}) {
  const { session } = useAdminSession()
  const { locale: adminLocale } = useAdminLocale()
  const canReadOrders = hasAdminCapability(session, 'admin.orders.read')
  const lang = resolveDisplayLocale(adminLocale)
  const copy = getPaymentReminderCopy(lang)
  const [guideOpen, setGuideOpen] = useState(false)

  const remindersQuery = useQuery({
    queryKey: ['admin-payment-reminders', session.principal.actorId, session.environment],
    enabled: canReadOrders && session.canPersist,
    staleTime: 30_000,
    retry: false,
    queryFn: () => adminFetch<PaymentRemindersResponse>('/api/admin/orders/payment-reminders'),
  })

  if (!canReadOrders || !session.canPersist) return null
  if (remindersQuery.isError) return null

  const data = remindersQuery.data
  const channels = data?.channels ?? []
  const orderReminders = data?.orderReminders ?? []
  const lookbackDays = data?.orderRemindersMeta?.lookbackDays ?? 14
  const orderLimit = data?.orderRemindersMeta?.limit ?? 50
  const totalOrderReminders = data?.orderRemindersMeta?.totalCount ?? orderReminders.length
  const shownOrderReminders = data?.orderRemindersMeta?.shownCount ?? orderReminders.length
  const hasMoreOrderReminders =
    data?.orderRemindersMeta?.hasMore ?? totalOrderReminders > shownOrderReminders
  const flaggedChannels = channels.filter(c => c.status === 'check_config').length
  const totalAttention = flaggedChannels + totalOrderReminders
  const scopeHintText = interpolateCounts(copy.orderScopeHint, {
    days: lookbackDays,
    limit: orderLimit,
  })
  const truncatedCountText = interpolateCounts(copy.orderCountTruncated, {
    shown: shownOrderReminders,
    total: totalOrderReminders,
  })

  return (
    <section
      aria-label={copy.title}
      className="rounded-[var(--radius-card)] border border-border/80 bg-card p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-sm font-semibold tracking-tight text-foreground">
              {copy.title}
            </h2>
            {data?.environment ? (
              <Badge variant="outline" className="font-mono text-[10px] uppercase">
                {data.environment}
              </Badge>
            ) : null}
            {totalAttention > 0 ? (
              <Badge variant="warning" className="gap-1 text-[10px] tabular-nums">
                <AlertTriangle className="size-3" aria-hidden="true" />
                {totalAttention}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">{copy.subtitle}</p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 text-xs shrink-0"
          disabled={remindersQuery.isFetching}
          onClick={() => void remindersQuery.refetch()}
        >
          <RefreshCw
            className={`size-3.5 ${remindersQuery.isFetching ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{copy.refresh}</span>
        </Button>
      </div>

      {/* Module 1: Channel Webhook Health */}
      <div className="space-y-2">
        <h3 className="text-xs font-medium text-muted-foreground">{copy.channelHealthTitle}</h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {channels.map(ch => {
            const isWarn = ch.status === 'check_config'
            const isHealthy = ch.status === 'healthy'
            const isInsufficient = ch.status === 'insufficient_signal'
            const silentDays =
              ch.daysSinceLastEvent ??
              (ch.lastValidEventAt != null && data?.evaluatedAt != null
                ? Math.max(0, Math.floor((data.evaluatedAt - ch.lastValidEventAt) / 86400))
                : null)
            return (
              <div
                key={`${ch.provider}:${ch.environment}:${ch.merchantScope}`}
                className={`rounded-lg border p-3.5 space-y-2 transition-colors ${
                  isWarn
                    ? 'border-warning/50 bg-warning/5'
                    : isInsufficient
                      ? 'border-border/70 bg-muted/20'
                      : 'border-border/70 bg-background/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground truncate">
                      {providerLabel(ch.provider)}
                    </div>
                    {ch.merchantScope && ch.merchantScope !== 'default' ? (
                      <div className="text-[11px] font-mono text-muted-foreground truncate">
                        {copy.merchantScope}: {ch.merchantScope}
                      </div>
                    ) : null}
                  </div>
                  {isWarn ? (
                    <Badge variant="warning" className="gap-1 shrink-0 text-[10px]">
                      <AlertTriangle className="size-3" aria-hidden="true" />
                      {copy.statusCheckConfig}
                    </Badge>
                  ) : isHealthy ? (
                    <Badge variant="success" className="gap-1 shrink-0 text-[10px]">
                      <CheckCircle2 className="size-3" aria-hidden="true" />
                      {copy.statusHealthy}
                    </Badge>
                  ) : isInsufficient ? (
                    <Badge variant="secondary" className="gap-1 shrink-0 text-[10px] text-muted-foreground">
                      <Clock className="size-3" aria-hidden="true" />
                      {copy.statusInsufficientSignal}
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="shrink-0 text-[10px]">
                      {copy.statusNoEventsYet}
                    </Badge>
                  )}
                </div>

                <dl className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                  <div>
                    <dt className="text-muted-foreground">{copy.lastValidNotice}</dt>
                    <dd className="font-mono text-foreground tabular-nums">
                      {formatEpoch(ch.lastValidEventAt, lang, copy.neverReceived)}
                    </dd>
                  </div>
                  <div className="text-right">
                    <dt className="text-muted-foreground">{copy.recentOrders}</dt>
                    <dd className="font-mono text-foreground tabular-nums">{ch.recentOrderCount}</dd>
                  </div>
                </dl>

                {isWarn ? (
                  <p className="rounded-md bg-warning/10 px-2.5 py-2 text-[11px] leading-relaxed text-warning-ink">
                    {copy.configHintNote}
                  </p>
                ) : isInsufficient && silentDays !== null ? (
                  <p className="rounded-md bg-muted/50 px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
                    {interpolateCounts(copy.insufficientSignalNote, { days: silentDays })}
                  </p>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>

      {/* Module 2: Per-Order 10+ Minute Return Reminders */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <h3 className="text-xs font-medium text-muted-foreground">{copy.orderRemindersTitle}</h3>
            <p className="text-[11px] text-muted-foreground/90">{scopeHintText}</p>
          </div>
          {totalOrderReminders > 0 ? (
            <Badge variant="warning" className="text-[10px] tabular-nums shrink-0">
              {hasMoreOrderReminders ? truncatedCountText : totalOrderReminders}
            </Badge>
          ) : null}
        </div>

        {orderReminders.length === 0 ? (
          <p className="text-xs text-muted-foreground">{copy.orderRemindersEmpty}</p>
        ) : (
          <div className="space-y-2.5">
            {orderReminders.map(item => {
              const minutes = Math.floor(item.elapsedSeconds / 60)
              return (
                <div
                  key={item.dedupeKey}
                  className="rounded-lg border border-warning/45 bg-warning/5 p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <Badge variant="outline" className="text-[10px]">
                        {providerLabel(item.provider)}
                      </Badge>
                      <span className="font-mono text-xs font-medium text-foreground break-all">
                        {item.orderId}
                      </span>
                      <CopyButton value={item.orderId} />
                      <span className="text-xs text-muted-foreground">
                        {item.sku} · {formatMoney(item.minorAmount, item.currency, adminLocale)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                        <Clock className="size-3" aria-hidden="true" />
                        {copy.returnedAt}: {formatEpoch(item.firstReturnAt, lang, '—')} ({copy.elapsedMinutes} {minutes}m)
                      </span>
                      {onOpenOrder ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => onOpenOrder(item.orderId)}
                        >
                          {copy.inspectOrder}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-foreground/90">
                    {copy.orderNeutralNotice}
                  </p>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Waffo Blind-Spot Disclosure + 3-Provider Manual Redelivery Guide */}
      <div className="rounded-lg border border-border/70 bg-muted/30 p-3.5 space-y-3">
        <div className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <Info className="size-4 shrink-0 mt-0.5 text-foreground/70" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="font-medium text-foreground">{copy.waffoBlindSpotTitle}</div>
            <p>{copy.waffoBlindSpotBody}</p>
          </div>
        </div>

        <div className="border-t border-border/60 pt-2.5">
          <button
            type="button"
            aria-expanded={guideOpen}
            onClick={() => setGuideOpen(prev => !prev)}
            className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-foreground hover:text-primary-ink"
          >
            <span>{copy.manualGuideTitle}</span>
            <ChevronDown
              className={`size-4 shrink-0 transition-transform ${guideOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>

          {guideOpen ? (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
              {(['stripe', 'dodo', 'waffo'] as const).map(key => {
                const guide = copy.providers[key]
                return (
                  <div
                    key={key}
                    className="rounded-md border border-border/70 bg-card p-3 space-y-1.5"
                  >
                    <div className="text-xs font-semibold text-foreground">{guide.name}</div>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">{guide.steps}</p>
                    <a
                      href={guide.docsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 pt-0.5 text-[11px] font-medium text-primary-ink hover:underline"
                    >
                      <span>{guide.docsLabel}</span>
                      <ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                  </div>
                )
              })}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}
