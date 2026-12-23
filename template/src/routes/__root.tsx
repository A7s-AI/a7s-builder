import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { BrandMark } from '../components/site/BrandMark'
import { SupportChatWidget } from '../components/site/SupportChatWidget'
import { ViewAsBannerProvider } from '../components/site/ViewAsBanner'
import { Toaster } from '../components/ui/sonner'

const LazyThemePreviewDock = lazy(() =>
  import('../components/ThemePreviewDock').then(mod => ({ default: mod.ThemePreviewDock })),
)
import { PublicSiteConfigProvider, usePublicSiteConfig } from '../kernel/public-config-context'
import { ModuleRootProviders, ModuleRootSlots } from '../kernel/root-slots'
import { initialLocale, supportedLanguage } from '../studio/locale'
import type { Locale } from '../i18n'
import { createdAtLeastV170, hasFaviconSvg, officialDemo, siteSeo, siteTheme } from '../studio/site'
import styles from '../style.css?url'
import { buildThemeBootstrapScript, resolveInitialTheme } from '../theme'

const defaultTitle = officialDemo ? 'A7s Builder' : (siteSeo.title || siteSeo.siteName || 'Launch Studio')
const initialTheme = resolveInitialTheme(siteTheme, officialDemo)
const themeScript = buildThemeBootstrapScript(initialTheme.preset, initialTheme.mode, officialDemo)

const NOT_FOUND_COPY: Record<Locale, { title: string; description: string; backHome: string }> = {
  en: {
    title: 'Page not found',
    description: 'The page you are looking for does not exist or may have moved.',
    backHome: 'Back to home',
  },
  zh: {
    title: '页面未找到',
    description: '你访问的页面不存在，或已被移动。',
    backHome: '返回首页',
  },
  ja: {
    title: 'ページが見つかりません',
    description: 'お探しのページは存在しないか、移動した可能性があります。',
    backHome: 'ホームに戻る',
  },
  ko: {
    title: '페이지를 찾을 수 없습니다',
    description: '요청하신 페이지가 존재하지 않거나 이동되었습니다.',
    backHome: '홈으로 돌아가기',
  },
  de: {
    title: 'Seite nicht gefunden',
    description: 'Die gesuchte Seite existiert nicht oder wurde verschoben.',
    backHome: 'Zur Startseite',
  },
  fr: {
    title: 'Page introuvable',
    description: 'La page recherchée n’existe pas ou a été déplacée.',
    backHome: 'Retour à l’accueil',
  },
  es: {
    title: 'Página no encontrada',
    description: 'La página que buscas no existe o se ha movido.',
    backHome: 'Volver al inicio',
  },
  pt: {
    title: 'Página não encontrada',
    description: 'A página que procura não existe ou foi movida.',
    backHome: 'Voltar ao início',
  },
}

function resolveNotFoundLocale(): Locale {
  if (typeof window !== 'undefined') {
    const queryLang = supportedLanguage(new URLSearchParams(window.location.search).get('lang'))
    if (queryLang) return queryLang
    const pathMatch = /^\/(en|zh|ja|ko|de|fr|es|pt)(?:\/|$)/.exec(window.location.pathname)
    if (pathMatch?.[1]) return pathMatch[1] as Locale
    const docLang = supportedLanguage(document.documentElement.lang)
    if (docLang) return docLang
  }
  return initialLocale()
}

function NotFoundView() {
  const site = usePublicSiteConfig()
  if (!createdAtLeastV170) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="font-display text-3xl font-[var(--heading-weight)] tracking-[var(--heading-tracking)]">
          Page not found
        </h1>
        <a className="text-sm font-medium text-primary-ink underline underline-offset-4" href="/">
          {defaultTitle}
        </a>
      </main>
    )
  }
  const locale = resolveNotFoundLocale()
  const copy = NOT_FOUND_COPY[locale] ?? NOT_FOUND_COPY.en
  const brand = officialDemo ? 'A7s Builder' : (site.brandName || defaultTitle)
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
      <a href={locale === 'en' ? '/' : `/?lang=${locale}`} className="mb-1 inline-flex items-center">
        <BrandMark name={brand} logoUrl={officialDemo ? null : site.brandLogoUrl} official={officialDemo} size="md" />
      </a>
      <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">404</p>
      <h1 className="font-display text-3xl font-[var(--heading-weight)] tracking-[var(--heading-tracking)] text-foreground">
        {copy.title}
      </h1>
      <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
      <a
        className="mt-2 inline-flex min-h-11 items-center rounded-[var(--radius-button)] border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent"
        href={locale === 'en' ? '/' : `/?lang=${locale}`}
      >
        {copy.backHome} · {brand}
      </a>
    </main>
  )
}

function hasThemeDockQueryParam(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const params = new URLSearchParams(window.location.search)
    for (const key of ['theme-dock', 'themeDock']) {
      const value = params.get(key)?.trim().toLowerCase()
      if (value === '1' || value === 'true' || value === 'on') return true
    }
  } catch {
    return false
  }
  return false
}

export function isThemeDockShortcutEvent(event: Pick<KeyboardEvent, 'altKey' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'isComposing' | 'code' | 'key'>): boolean {
  if (event.metaKey || event.ctrlKey || event.isComposing) return false
  if (!event.altKey || !event.shiftKey) return false
  return event.code === 'KeyT' || event.key?.toLowerCase() === 't'
}

function ThemeRuntimeEffects() {
  const site = usePublicSiteConfig()
  const [loadDock, setLoadDock] = useState(false)
  const [openedByShortcut, setOpenedByShortcut] = useState(false)

  useEffect(() => {
    if (officialDemo || !site.brandLogoUrl) return
    const existing = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (existing) {
      if (existing.getAttribute('href') !== site.brandLogoUrl) {
        existing.setAttribute('href', site.brandLogoUrl)
        if (!site.brandLogoUrl.toLowerCase().endsWith('.svg')) existing.removeAttribute('type')
      }
      return
    }
    const created = document.createElement('link')
    created.rel = 'icon'
    if (site.brandLogoUrl.toLowerCase().endsWith('.svg')) created.type = 'image/svg+xml'
    created.href = site.brandLogoUrl
    document.head.appendChild(created)
  }, [site.brandLogoUrl])

  // Lazy-load the theme dock chunk ONLY when explicitly requested via site config,
  // URL query (`?theme-dock=1` / `?themeDock=1`), or `Alt+Shift+T` shortcut.
  useEffect(() => {
    if (officialDemo) return
    if (siteTheme.previewDock === true || hasThemeDockQueryParam()) {
      setLoadDock(true)
      return
    }
    if (!import.meta.env.DEV) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (isThemeDockShortcutEvent(event)) {
        event.preventDefault()
        setOpenedByShortcut(true)
        setLoadDock(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  if (!loadDock) return null
  return (
    <Suspense fallback={null}>
      <LazyThemePreviewDock initialOpen={openedByShortcut} />
    </Suspense>
  )
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: defaultTitle },
    ],
    links: [
      ...(hasFaviconSvg ? [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }] : []),
      { rel: 'stylesheet', href: styles },
    ],
    scripts: [
      { children: themeScript },
    ],
  }),
  shellComponent: Document,
  notFoundComponent: NotFoundView,
})

function Document({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  )

  return (
    <html
      lang={initialLocale()}
      data-preset={initialTheme.preset}
      data-theme={initialTheme.htmlTheme ?? initialTheme.defaultPolarity}
      suppressHydrationWarning
    >
      <head>
        <HeadContent />
      </head>
      <body>
        <QueryClientProvider client={queryClient}>
          <PublicSiteConfigProvider
            fallback={{
              brandName: defaultTitle,
              siteTitle: defaultTitle,
              siteSubtitle: siteSeo.description,
            }}
          >
            <ViewAsBannerProvider>
              <ModuleRootProviders>
                <ModuleRootSlots slot="nav" />
                {children}
                <ModuleRootSlots slot="footer" />
              </ModuleRootProviders>
              <ThemeRuntimeEffects />
              <SupportChatWidget />
            </ViewAsBannerProvider>
          </PublicSiteConfigProvider>
          <Toaster />
        </QueryClientProvider>
        <Scripts />
      </body>
    </html>
  )
}
