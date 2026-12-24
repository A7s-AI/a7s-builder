import { useEffect, useState } from 'react'
import { SiteFooter } from '../components/site/SiteFooter'
import { SiteHeader, type SiteNavItem } from '../components/site/SiteHeader'
import type { Locale } from '../i18n'
import { usePublicSiteConfig } from '../kernel/public-config-context'
import { publicHref, publicLocale, switchPublicLocale } from '../locale-paths'
import { resolveSiteBrandName } from '../page-titles'
import { initialLocale, supportedLanguage } from '../studio/locale'
import { createdAtLeastV170, createdAtLeastV180, isRefundRouteEnabled, officialDemo, siteLegal } from '../studio/site'
import { invokeLegalDocument } from './config'
import { getLegalDocument, legalUi, type LegalDocumentKind } from './content'
import './legal.css'

const hasCommerce = Object.keys(import.meta.glob('../commerce/navigation.tsx')).length > 0
const showRefund = isRefundRouteEnabled(hasCommerce)

export function LegalPage({ kind }: { kind: LegalDocumentKind }) {
  const [locale, setLocale] = useState<Locale>(initialLocale)
  const site = usePublicSiteConfig()

  useEffect(() => {
    try {
      const requested = publicLocale(new URL(location.href)) ?? supportedLanguage(new URLSearchParams(location.search).get('lang'))
      const preferred = requested ?? supportedLanguage(window.localStorage.getItem('starter.language'))
      if (preferred) setLocale(preferred)
    } catch { /* Optional browser preference. */ }
  }, [])

  const ui = legalUi[locale]
  const resolvedBrandName = officialDemo ? 'A7s Builder' : site.brandName
  const titleBrandName = resolveSiteBrandName()
  const resolvedSupportEmail = officialDemo ? null : (site.supportEmail ?? null)
  const resolvedLegal = officialDemo ? undefined : (site.legal ?? siteLegal)
  const isLocalPreview = createdAtLeastV180 && !officialDemo && Boolean(import.meta.env?.DEV)
  const docVars = {
    brandName: resolvedBrandName,
    supportEmail: resolvedSupportEmail,
    legal: resolvedLegal,
    hasCommerce,
    hasCreditsOrSubscriptions: !officialDemo && site.hasCreditsOrSubscriptions === true,
    isLocalPreview,
    isV180Plus: createdAtLeastV180,
  }
  const doc = invokeLegalDocument(getLegalDocument, locale, kind, docVars)
  const legacyUiBadge = !createdAtLeastV170 ? (ui as { readonly badge?: string }).badge : undefined
  const legacyFooterHint = !createdAtLeastV170 ? (ui as { readonly footerHint?: string }).footerHint : undefined
  const legacyReadyWhiteLabel =
    officialDemo ||
    (Boolean(resolvedBrandName.trim()) && resolvedBrandName.trim() !== 'Launch Studio' && Boolean(site.supportEmail))
  const showLegacyNotice = !createdAtLeastV170 && !legacyReadyWhiteLabel && Boolean(legacyUiBadge || doc.templateNotice)
  const footerTagline =
    !createdAtLeastV170 && !legacyReadyWhiteLabel && legacyFooterHint
      ? legacyFooterHint
      : (site.siteSubtitle || doc.subtitle)

  useEffect(() => {
    document.documentElement.lang = locale
    document.title = `${doc.title} · ${titleBrandName}`
    if (createdAtLeastV170) {
      const descMeta = document.querySelector<HTMLMetaElement>('meta[name="description"]')
      if (descMeta) descMeta.content = doc.subtitle
    }
  }, [locale, doc.title, doc.subtitle, titleBrandName])

  function chooseLocale(next: Locale) {
    if (switchPublicLocale(next)) return
    setLocale(next)
    const url = new URL(location.href)
    url.searchParams.set('lang', next)
    history.replaceState(history.state, '', url)
    try {
      window.localStorage.setItem('starter.language', next)
    } catch { /* Optional browser preference. */ }
  }

  const navItems: readonly SiteNavItem[] = [
    { id: 'home', label: ui.home, href: publicHref('/', locale) },
    { id: 'privacy', label: ui.privacy, href: publicHref('/privacy', locale), active: kind === 'privacy' },
    { id: 'terms', label: ui.terms, href: publicHref('/terms', locale), active: kind === 'terms' },
    ...(showRefund
      ? [{ id: 'refund', label: ui.refund, href: publicHref('/refund', locale), active: kind === 'refund' }]
      : []),
  ]

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <SiteHeader
        locale={locale}
        onLocaleChange={chooseLocale}
        brandHref={publicHref('/', locale)}
        navItems={navItems}
        hasCommerce={createdAtLeastV170 ? hasCommerce : false}
      />

      <main className="mx-auto w-full min-w-0 max-w-3xl flex-1 break-words px-4 py-12 [overflow-wrap:anywhere] sm:px-6 sm:py-16">
        {showLegacyNotice && legacyUiBadge && (
          <span className="inline-flex items-center rounded-[var(--radius-badge)] bg-accent px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
            {legacyUiBadge}
          </span>
        )}
        <h1 className={`${showLegacyNotice && legacyUiBadge ? 'mt-4 ' : ''}break-words font-display text-3xl font-[var(--heading-weight)] tracking-[var(--heading-tracking)] text-foreground sm:text-4xl`}>
          {doc.title}
        </h1>
        <p className="mt-2 break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {doc.subtitle} · {doc.effectiveLabel}
        </p>

        {showLegacyNotice && doc.templateNotice && (
          <aside
            role="note"
            className="mt-6 break-words rounded-[var(--radius-card)] border border-border bg-muted/40 px-4 py-3 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]"
          >
            {doc.templateNotice}
          </aside>
        )}

        <div className="mt-10 min-w-0 space-y-8">
          {doc.sections.map(section => (
            <section key={section.heading} className="min-w-0 space-y-3">
              <h2 className="break-words font-display text-xl font-[var(--heading-weight)] tracking-tight text-foreground">
                {section.heading}
              </h2>
              {section.paragraphs.map(paragraph => (
                <p key={paragraph} className="break-words text-[15px] leading-relaxed text-foreground/85 [overflow-wrap:anywhere]">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>
      </main>

      <SiteFooter
        locale={locale}
        tagline={footerTagline}
        showRefund={showRefund}
        legalLabels={{
          privacy: ui.privacy,
          terms: ui.terms,
          ...(showRefund ? { refund: ui.refund } : {}),
        }}
      />
    </div>
  )
}
