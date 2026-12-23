import { CtaBlock, FaqBlock, FeaturesBlock, HeroBlock, WorkflowBlock } from '../blocks'
import { installed } from '../features'
import { productConfig } from '../product-config'
import { createdAtLeastV170, officialDemo } from '../studio/site'
import { resolveLandingCopy } from './landing-copy'
import {
  defaultStudioPath,
  hasCommerceModule,
  MarketingLayout,
  normalizeStudioPath,
  useMarketingLocale,
} from './MarketingLayout'

/**
 * Reusable localized landing page view composed from replaceable blocks (`src/blocks/*`).
 * Mounted at `/landing` by default so an existing studio homepage at `/` stays untouched.
 * To make this your homepage, render `<LandingView />` from `src/routes/index.tsx`;
 * the interactive studio remains reachable at `/studio` (or your custom `studioPath`).
 */
export function LandingView({ studioPath = defaultStudioPath }: { studioPath?: string } = {}) {
  const { locale, chooseLocale, copy: rawCopy } = useMarketingLocale()
  const hasMedia =
    installed('launch-assistant') ||
    installed('image') ||
    installed('video') ||
    installed('tts') ||
    installed('media')
  const copy = resolveLandingCopy({
    copy: rawCopy,
    locale,
    product: productConfig,
    hasMedia,
    hasCommerce: hasCommerceModule,
    isOfficialDemo: officialDemo,
    isLegacySite: !createdAtLeastV170,
  })
  const suffix = `?lang=${locale}`
  const studioHref = normalizeStudioPath(studioPath) + suffix

  return (
    <MarketingLayout
      active="landing"
      locale={locale}
      chooseLocale={chooseLocale}
      copy={copy}
      studioPath={studioPath}
    >
      <HeroBlock copy={copy.hero} locale={locale} studioHref={studioHref} />

      <FeaturesBlock
        title={copy.featuresTitle}
        subtitle={copy.featuresSubtitle}
        items={copy.features}
      />

      <WorkflowBlock
        title={copy.workflowTitle}
        subtitle={copy.workflowSubtitle}
        steps={copy.workflow}
      />

      <FaqBlock title={copy.faqTitle} items={copy.faq} />

      <CtaBlock copy={copy.ctaBanner} locale={locale} studioHref={studioHref} />
    </MarketingLayout>
  )
}
