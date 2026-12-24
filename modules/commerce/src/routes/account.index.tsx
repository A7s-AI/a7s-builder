import { privateRouteHead } from '../page-titles'
import { createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Coins,
  CreditCard,
  Shield,
  Sparkles,
  Ticket,
  Users,
} from 'lucide-react'
import { useAccountWorkspace } from '../commerce/account-context.tsx'
import { accountCustomization } from '../commerce/account-custom.tsx'
import { resolveAccountChromePolicy } from '../commerce/account-surface-policy.ts'
import { getAuthCopy } from '../commerce/auth/auth-copy.ts'
import { resolveCreditUnitCopy } from '../commerce/billing/credit-unit.ts'
import { getNeutralAccountCopy, resolveAccountBillingSurface } from '../commerce/billing/surface-mode.ts'
import { messages, statusLabel } from '../commerce/messages.ts'
import { formatMoney } from '../commerce/order-card.tsx'
import { settingsCopy } from '../commerce/settings-copy.ts'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card'
import { productConfig } from '../product-config'
import { createdAtLeastV180, siteCreditUnit } from '../studio/site'

export const Route = createFileRoute('/account/')({ head: ({ match }) => privateRouteHead('account.overview', match), component: AccountOverviewPage })

function AccountOverviewPage() {
  const workspace = useAccountWorkspace()
  const { language, service, dashboard, navigateTo, productName } = workspace
  const copy = messages[language]
  const words = settingsCopy[language]
  const ui = getAuthCopy(language)
  const neutral = getNeutralAccountCopy(language)
  const { space, access, billing } = dashboard
  const settings = space.settings
  const fmt = new Intl.NumberFormat(language)
  const surface = resolveAccountBillingSurface({
    products: billing.products,
    orders: billing.orders,
    units: access.units,
    subscriptions: access.subscriptions,
    frozenDisputeCredits: access.frozenDisputeCredits,
    hasCreditHistory: access.hasCreditHistory,
  })
  const hasPlansOrCredits = surface.showCredits || surface.showSubscriptions
  const creditCopy = resolveCreditUnitCopy(language, productConfig.creditUnit ?? siteCreditUnit, { copy, words, ui })
  const chromePolicy = resolveAccountChromePolicy({
    teamsEnabled: Boolean(space.teams),
    accountKind: space.kind,
    accountCount: space.accounts.length,
    canAvatar: Boolean(space.canAvatar),
    hasAvatarUrl: Boolean(settings?.avatarUrl),
    hasPlansOrCredits,
    showCredits: surface.showCredits,
    hasRedeem: Boolean(service.canRedeem || space.canRedeem),
    supportOpenCount: 0,
    hasSupportTickets: false,
    hasOpenDispute: Math.max(0, Number(access.frozenDisputeCredits ?? 0)) > 0,
    isV180Plus: createdAtLeastV180,
  })

  const lowBalanceAlert = Boolean(surface.showCredits && settings?.profile.lowBalance && access.units < 10)
  const frozenDisputeCredits = Math.max(0, Number(access.frozenDisputeCredits ?? 0))
  const recentOrders = billing.orders.slice(0, 3)
  const kpiColumnsClass =
    surface.showCredits && surface.showSubscriptions ? 'grid gap-4 sm:grid-cols-3' : 'grid gap-4 sm:grid-cols-2'

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-[var(--heading-weight)] tracking-[var(--heading-tracking)] text-foreground">
          {ui.navOverview}
        </h1>
        <p className="text-sm text-muted-foreground">
          {hasPlansOrCredits ? ui.overviewSubtitle : neutral.overviewSubtitle}
        </p>
      </div>

      {/* KPI Strip */}
      <div className={kpiColumnsClass}>
        {surface.showCredits && (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5 text-xs">
                <Coins className="size-3.5 text-primary-ink" aria-hidden="true" />
                <span>{creditCopy.availableLabel}</span>
              </CardDescription>
              <CardTitle className="text-3xl font-semibold tabular-nums">
                {fmt.format(access.units)}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 pt-0">
              <p className="text-xs text-muted-foreground">{creditCopy.balanceHint}</p>
              {frozenDisputeCredits > 0 && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[var(--radius-sm)] border border-warning/35 bg-warning/12 px-2.5 py-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">
                    {creditCopy.frozenDisputeText(fmt.format(frozenDisputeCredits))}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigateTo('/account/support')}
                    className="font-medium underline underline-offset-2 hover:opacity-85"
                  >
                    {words.frozenCreditsAction}
                  </button>
                </div>
              )}
              {lowBalanceAlert && (
                <div className="flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-warning/15 px-2.5 py-1.5 text-xs text-foreground">
                  <AlertTriangle className="size-3.5 shrink-0 text-warning-ink" aria-hidden="true" />
                  <span>{creditCopy.lowBalanceNotice}</span>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {surface.showSubscriptions && (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5 text-xs">
                <Sparkles className="size-3.5 text-primary-ink" aria-hidden="true" />
                <span>{copy.subscriptions}</span>
              </CardDescription>
              <CardTitle className="text-3xl font-semibold tabular-nums">
                {fmt.format(access.subscriptions.length)}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {access.features.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {access.features.map(feat => (
                    <Badge key={feat} variant="secondary">
                      {feat === 'no-watermark' || feat === 'watermark_free'
                        ? copy.featureName
                        : feat.replace(/[-_]+/g, ' ')}
                    </Badge>
                  ))}
                </div>
              ) : chromePolicy.showRoleBadge ? (
                <p className="text-xs text-muted-foreground">
                  {copy[space.kind]} · {words[space.role]}
                </p>
              ) : access.subscriptions.length > 0 ? (
                <p className="text-xs text-muted-foreground">{ui.statusActive}</p>
              ) : null}
            </CardContent>
          </Card>
        )}

        {!surface.showCredits && !surface.showSubscriptions && (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5 text-xs">
                <CreditCard className="size-3.5 text-primary-ink" aria-hidden="true" />
                <span>{neutral.ordersMetric}</span>
              </CardDescription>
              <CardTitle className="text-3xl font-semibold tabular-nums">
                {fmt.format(billing.orders.length)}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-xs text-muted-foreground">{neutral.ordersHint}</p>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <Shield className="size-3.5 text-primary-ink" aria-hidden="true" />
              <span>{words.method}</span>
            </CardDescription>
            <CardTitle className="text-lg">
              {settings ? (settings.method === 'google' ? 'Google' : copy[settings.method]) : copy[space.kind]}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2 pt-0">
            {settings && (
              settings.emailVerified ? (
                <Badge variant="success">
                  <CheckCircle2 className="size-3" aria-hidden="true" />
                  <span>{ui.emailVerifiedBadge}</span>
                </Badge>
              ) : (
                <a
                  href={`/verify-email?lang=${language}`}
                  className="inline-flex rounded-[var(--radius-badge)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Badge variant="warning" className="cursor-pointer transition-opacity hover:opacity-85">
                    <AlertTriangle className="size-3" aria-hidden="true" />
                    <span>{ui.emailUnverifiedBadge}</span>
                  </Badge>
                </a>
              )
            )}
            {settings?.linkedGoogle && <Badge variant="secondary">{words.googleLinked}</Badge>}
          </CardContent>
        </Card>
      </div>

      {/* Quick Actions */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => navigateTo('/account/billing')}
          className="group flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border bg-card p-4 text-left transition-colors hover:bg-accent/50"
        >
          <div className="space-y-1">
            <CreditCard className="size-4 text-primary-ink" aria-hidden="true" />
            <div className="text-sm font-medium text-foreground">
              {hasPlansOrCredits ? ui.navBilling : neutral.navOrders}
            </div>
            <div className="text-xs text-muted-foreground">
              {hasPlansOrCredits ? creditCopy.quickTopUp : neutral.quickOrders}
            </div>
          </div>
          <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </button>

        {(service.canRedeem || space.canRedeem) && (
          <button
            type="button"
            onClick={() => navigateTo('/account/redeem')}
            className="group flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border bg-card p-4 text-left transition-colors hover:bg-accent/50"
          >
            <div className="space-y-1">
              <Ticket className="size-4 text-primary-ink" aria-hidden="true" />
              <div className="text-sm font-medium text-foreground">{ui.navRedeem}</div>
              <div className="text-xs text-muted-foreground">{ui.quickRedeem}</div>
            </div>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={() => navigateTo('/account/security')}
          className="group flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border bg-card p-4 text-left transition-colors hover:bg-accent/50"
        >
          <div className="space-y-1">
            <Shield className="size-4 text-primary-ink" aria-hidden="true" />
            <div className="text-sm font-medium text-foreground">{ui.navSecurity}</div>
            <div className="text-xs text-muted-foreground">{ui.quickSecurity}</div>
          </div>
          <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </button>

        {space.teams && (
          <button
            type="button"
            onClick={() => navigateTo('/account/team')}
            className="group flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border bg-card p-4 text-left transition-colors hover:bg-accent/50"
          >
            <div className="space-y-1">
              <Users className="size-4 text-primary-ink" aria-hidden="true" />
              <div className="text-sm font-medium text-foreground">{ui.navTeam}</div>
              <div className="text-xs text-muted-foreground">{ui.quickTeam}</div>
            </div>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {accountCustomization.overviewSections?.(workspace)}

      {/* Recent Orders */}
      {space.role === 'owner' && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>{copy.orders}</CardTitle>
              <CardDescription>{hasPlansOrCredits ? ui.billingSubtitle : neutral.billingSubtitle}</CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigateTo('/account/billing')}
            >
              {hasPlansOrCredits ? ui.navBilling : neutral.navOrders} →
            </Button>
          </CardHeader>
          <CardContent>
            {recentOrders.length === 0 ? (
              <p className="text-sm text-muted-foreground">{copy.emptyOrders}</p>
            ) : (
              <div className="divide-y divide-border/70">
                {recentOrders.map(order => (
                  <div key={order.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div className="space-y-0.5">
                      <div className="font-medium text-foreground">{productName(order.sku)}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {new Date(order.created * 1000).toLocaleDateString(language)} ·{' '}
                        <code className="font-mono text-[11px]" title={order.id}>
                          {order.id.length > 18 ? `${order.id.slice(0, 16)}…` : order.id}
                        </code>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 tabular-nums">
                      <span className="font-medium text-foreground">
                        {formatMoney(language, order.currency, order.amount)}
                      </span>
                      <Badge variant={order.status === 'paid' ? 'success' : 'secondary'}>
                        {statusLabel(language, order.status)}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
