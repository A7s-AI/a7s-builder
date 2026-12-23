import { createFileRoute } from '@tanstack/react-router'
import { PricingBlock } from '../blocks/pricing'
import { marketingCopy } from '../marketing/i18n'
import { getNeutralPricingState, shouldRenderPricingOfferCards } from '../marketing/landing-copy'
import { getLivePricingConfig } from '../marketing/live-pricing.functions'
import { hasCommerceModule, MarketingLayout, useMarketingLocale } from '../marketing/MarketingLayout'
import {
  derivePricingMetaDescription,
  derivePricingView,
  publicPricingConfig,
  type PublicPricingConfig,
} from '../marketing/pricing-config'
import { resolveSiteBrandName } from '../page-titles'
import { isCustomizedProduct, productConfig } from '../product-config'
import { routeHead } from '../route-head'
import { createdAtLeastV170, officialDemo, siteSeo, testProtection } from '../studio/site'

const FREE_SITE_PRICING_CONFIG: PublicPricingConfig = {
  catalogConfigured: false,
  capabilities: { teams: false, agentApi: false },
  offers: {},
}

const useFreePricingFallback = !hasCommerceModule && createdAtLeastV170
const defaultPricingFallback = useFreePricingFallback ? FREE_SITE_PRICING_CONFIG : publicPricingConfig

export const Route = createFileRoute('/pricing')({
  loader: () => (hasCommerceModule ? getLivePricingConfig() : Promise.resolve(defaultPricingFallback)),
  head: ({ match, loaderData }) => {
    const pricing = loaderData ?? defaultPricingFallback
    const brand = resolveSiteBrandName()
    const showOffers = shouldRenderPricingOfferCards({
      hasCommerce: hasCommerceModule,
      catalogConfigured: pricing.catalogConfigured,
      isCustomized: isCustomizedProduct(productConfig),
      isOfficialDemo: officialDemo,
      isLegacySite: !createdAtLeastV170,
    })
    return routeHead({
      match,
      title: `Pricing · ${brand}`,
      description: showOffers
        ? derivePricingMetaDescription(pricing)
        : getNeutralPricingState('en', { hasCommerce: hasCommerceModule }).body,
      siteName: siteSeo.siteName || brand,
      siteUrl: siteSeo.siteUrl,
      canonicalPath: '/pricing',
      ogImage: siteSeo.ogImage,
      twitterCard: siteSeo.twitterCard,
      robots: { officialDemo, testProtection },
    }, locale => {
      const copy = marketingCopy(locale)
      return {
        title: `${copy.nav.pricing} · ${brand}`,
        description: showOffers
          ? derivePricingView(pricing, copy.pricing, locale).subtitle
          : getNeutralPricingState(locale, { hasCommerce: hasCommerceModule }).body,
      }
    })
  },
  component: PricingPage,
})

function PricingPage() {
  const pricingConfig = Route.useLoaderData() ?? defaultPricingFallback
  const { locale, chooseLocale, copy } = useMarketingLocale()

  return (
    <MarketingLayout active="pricing" locale={locale} chooseLocale={chooseLocale} copy={copy}>
      <PricingBlock
        config={pricingConfig}
        copy={copy.pricing}
        locale={locale}
        hasCommerce={hasCommerceModule}
        headingAs="h1"
      />
    </MarketingLayout>
  )
}
