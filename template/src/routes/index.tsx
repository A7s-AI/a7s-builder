import { createFileRoute } from '@tanstack/react-router'
import { routeHead } from '../route-head'
import { officialDemo, siteSeo, testProtection } from '../studio/site'
import { StudioApp } from '../studio/StudioApp'

const defaultTitle = officialDemo ? 'A7s Builder' : (siteSeo.title || 'Launch Studio')

export const Route = createFileRoute('/')({
  head: ({ match }) => routeHead({
    match,
    title: defaultTitle,
    siteName: officialDemo ? 'A7s Builder' : (siteSeo.siteName || defaultTitle),
    description: siteSeo.description,
    siteUrl: siteSeo.siteUrl,
    canonicalPath: '/',
    ogImage: siteSeo.ogImage,
    twitterCard: siteSeo.twitterCard,
    robots: { officialDemo, testProtection },
  }),
  component: StudioApp,
  headers: () => ({ 'Cache-Control': 'private, no-store', Vary: 'Accept-Language' }),
})
