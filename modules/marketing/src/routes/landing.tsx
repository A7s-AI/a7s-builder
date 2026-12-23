import { createFileRoute } from '@tanstack/react-router'
import { LandingView } from '../marketing/LandingView'
import { marketingCopy } from '../marketing/i18n'
import { resolveSiteBrandName } from '../page-titles'
import { isCustomizedProduct, productConfig } from '../product-config'
import { routeHead } from '../route-head'
import { officialDemo, siteSeo, testProtection } from '../studio/site'

export const Route = createFileRoute('/landing')({
  head: ({ match }) => {
    const brand = resolveSiteBrandName()
    const customProduct = !officialDemo && isCustomizedProduct(productConfig)
    const publicTagline =
      customProduct &&
      !productConfig.briefDerived &&
      (!productConfig.brief || productConfig.tagline.trim() !== productConfig.brief.trim())
        ? productConfig.tagline
        : ''
    const fallbackDescription = publicTagline || siteSeo.description || 'Edge-native web product storefront.'
    return routeHead({
      match,
      title: `Overview · ${brand}`,
      description: fallbackDescription,
      siteName: siteSeo.siteName || brand,
      siteUrl: siteSeo.siteUrl,
      canonicalPath: '/landing',
      ogImage: siteSeo.ogImage,
      twitterCard: siteSeo.twitterCard,
      robots: { officialDemo, testProtection },
    }, locale => {
      const copy = marketingCopy(locale)
      return {
        title: `${copy.nav.landing} · ${brand}`,
        description: publicTagline || copy.hero.subtitle,
      }
    })
  },
  component: LandingView,
})
