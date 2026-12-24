import { createFileRoute, notFound } from '@tanstack/react-router'
import { readHydratedPublicSiteConfig } from '../kernel/public-config'
import { LegalPage } from '../legal/LegalPage'
import { invokeLegalDocument } from '../legal/config'
import { getLegalDocument } from '../legal/content'
import { resolveSiteBrandName } from '../page-titles'
import { routeHead } from '../route-head'
import { createdAtLeastV170, createdAtLeastV180, isRefundRouteEnabled, officialDemo, siteLegal, siteSeo, testProtection } from '../studio/site'

const hasCommerce = Object.keys(import.meta.glob('../commerce/navigation.tsx')).length > 0
const refundEnabled = isRefundRouteEnabled(hasCommerce)

export const Route = createFileRoute('/refund')({
  beforeLoad: () => {
    if (!refundEnabled) throw notFound()
  },
  head: ({ match }) => {
    if (!refundEnabled) {
      return { meta: [{ name: 'robots', content: 'noindex, nofollow' }] }
    }
    const site = readHydratedPublicSiteConfig()
    const brand = resolveSiteBrandName()
    const hasCreditsOrSubscriptions = !officialDemo && site.hasCreditsOrSubscriptions === true
    return routeHead({
      match,
      title: `Refund Policy · ${brand}`,
      description: 'Refund and cancellation policy for services, orders, and deliverables.',
      siteName: siteSeo.siteName || brand,
      siteUrl: siteSeo.siteUrl,
      canonicalPath: '/refund',
      ogImage: siteSeo.ogImage,
      twitterCard: siteSeo.twitterCard,
      robots: { officialDemo, testProtection },
    }, locale => {
      const doc = createdAtLeastV170
        ? invokeLegalDocument(getLegalDocument, locale, 'refund', {
            brandName: officialDemo ? 'A7s Builder' : (site.brandName || brand),
            supportEmail: officialDemo ? null : (site.supportEmail ?? null),
            legal: officialDemo ? undefined : (site.legal ?? siteLegal),
            hasCommerce,
            hasCreditsOrSubscriptions,
            isLocalPreview: createdAtLeastV180 && !officialDemo && Boolean(import.meta.env?.DEV),
            isV180Plus: createdAtLeastV180,
          })
        : invokeLegalDocument(getLegalDocument, locale, 'refund')
      return { title: `${doc.title} · ${brand}`, description: doc.subtitle }
    })
  },
  headers: () => ({ Vary: 'Accept-Language' }),
  component: () => <LegalPage kind="refund" />,
})
