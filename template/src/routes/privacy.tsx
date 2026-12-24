import { createFileRoute } from '@tanstack/react-router'
import { readHydratedPublicSiteConfig } from '../kernel/public-config'
import { LegalPage } from '../legal/LegalPage'
import { invokeLegalDocument } from '../legal/config'
import { getLegalDocument } from '../legal/content'
import { resolveSiteBrandName } from '../page-titles'
import { routeHead } from '../route-head'
import { createdAtLeastV170, createdAtLeastV180, officialDemo, siteLegal, siteSeo, testProtection } from '../studio/site'

const hasCommerce = Object.keys(import.meta.glob('../commerce/navigation.tsx')).length > 0

export const Route = createFileRoute('/privacy')({
  head: ({ match }) => {
    const site = readHydratedPublicSiteConfig()
    const brand = resolveSiteBrandName()
    return routeHead({
      match,
      title: `Privacy Policy · ${brand}`,
      description: 'Privacy Policy and data handling practices.',
      siteName: siteSeo.siteName || brand,
      siteUrl: siteSeo.siteUrl,
      canonicalPath: '/privacy',
      ogImage: siteSeo.ogImage,
      twitterCard: siteSeo.twitterCard,
      robots: { officialDemo, testProtection },
    }, locale => {
      const doc = createdAtLeastV170
        ? invokeLegalDocument(getLegalDocument, locale, 'privacy', {
            brandName: officialDemo ? 'A7s Builder' : (site.brandName || brand),
            supportEmail: officialDemo ? null : (site.supportEmail ?? null),
            legal: officialDemo ? undefined : (site.legal ?? siteLegal),
            hasCommerce,
            isLocalPreview: createdAtLeastV180 && !officialDemo && Boolean(import.meta.env?.DEV),
            isV180Plus: createdAtLeastV180,
          })
        : invokeLegalDocument(getLegalDocument, locale, 'privacy')
      return { title: `${doc.title} · ${brand}`, description: doc.subtitle }
    })
  },
  headers: () => ({ Vary: 'Accept-Language' }),
  component: () => <LegalPage kind="privacy" />,
})
