import { createFileRoute } from '@tanstack/react-router'
import { buildPageTitle } from '../page-titles'
import { routeHead } from '../route-head'
import { officialDemo, siteSeo, studioNoIndex, testProtection } from '../studio/site'
import { StudioApp } from '../studio/StudioApp'

const defaultBrand = officialDemo ? 'A7s Builder' : (siteSeo.siteName || siteSeo.title || 'Launch Studio')

export const Route = createFileRoute('/studio')({
  head: ({ match }) =>
    routeHead(
      {
        match,
        title: `Studio · ${defaultBrand}`,
        siteName: defaultBrand,
        description: siteSeo.description,
        siteUrl: siteSeo.siteUrl,
        canonicalPath: '/studio',
        noindex: studioNoIndex,
        ogImage: siteSeo.ogImage,
        twitterCard: siteSeo.twitterCard,
        robots: { officialDemo, testProtection },
      },
      officialDemo
        ? undefined
        : locale => ({
            title: buildPageTitle('studio', locale, defaultBrand),
            description: siteSeo.description ?? '',
          }),
    ),
  component: StudioApp,
  headers: () => ({ 'Cache-Control': 'private, no-store', Vary: 'Accept-Language' }),
})
