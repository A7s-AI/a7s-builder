import { Globe, Menu, Moon, Sun, User } from 'lucide-react'
import { useEffect, useState } from 'react'
import { languageNames, type Locale } from '../../i18n'
import { usePublicSiteConfig } from '../../kernel/public-config-context'
import { cn } from '../../lib/cn'
import { officialDemo } from '../../studio/site'
import { applyThemeMode, resolveEffectiveColorScheme } from '../../theme'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../ui/sheet'
import { type RenderSiteLink, SiteLink } from './SiteLink'

export interface SiteNavItem {
  readonly id: string
  readonly label: string
  readonly href: string
  readonly renderLink?: RenderSiteLink
  readonly active?: boolean
}

export interface SiteHeaderProps {
  readonly locale: Locale
  readonly onLocaleChange: (next: Locale) => void
  readonly brandHref: string
  readonly renderBrandLink?: RenderSiteLink
  readonly navItems: readonly SiteNavItem[]
  readonly primaryCta?: { readonly label: string; readonly href: string }
  readonly hasCommerce?: boolean
  readonly accountLabel?: string
  readonly signInLabel?: string
  readonly navAriaLabel?: string
}

const SIGN_IN_LABELS: Record<Locale, string> = {
  en: 'Sign in',
  zh: '登录',
  ja: 'ログイン',
  ko: '로그인',
  de: 'Anmelden',
  fr: 'Se connecter',
  es: 'Iniciar sesión',
  pt: 'Entrar',
}

const HEADER_A11Y: Record<Locale, { light: string; dark: string; language: string; openMenu: string; nav: string }> = {
  en: { light: 'Switch to light mode', dark: 'Switch to dark mode', language: 'Language', openMenu: 'Open navigation menu', nav: 'Site navigation' },
  zh: { light: '切换到浅色模式', dark: '切换到深色模式', language: '语言', openMenu: '打开导航菜单', nav: '网站导航' },
  ja: { light: 'ライトモードに切替', dark: 'ダークモードに切替', language: '言語', openMenu: 'ナビゲーションを開く', nav: 'サイトナビゲーション' },
  ko: { light: '라이트 모드로 전환', dark: '다크 모드로 전환', language: '언어', openMenu: '메뉴 열기', nav: '사이트 탐색' },
  de: { light: 'Zum hellen Modus wechseln', dark: 'Zum dunklen Modus wechseln', language: 'Sprache', openMenu: 'Navigationsmenü öffnen', nav: 'Website-Navigation' },
  fr: { light: 'Passer en mode clair', dark: 'Passer en mode sombre', language: 'Langue', openMenu: 'Ouvrir le menu', nav: 'Navigation du site' },
  es: { light: 'Cambiar a modo claro', dark: 'Cambiar a modo oscuro', language: 'Idioma', openMenu: 'Abrir menú de navegación', nav: 'Navegación del sitio' },
  pt: { light: 'Mudar para modo claro', dark: 'Mudar para modo escuro', language: 'Idioma', openMenu: 'Abrir menu de navegação', nav: 'Navegação do site' },
}

function BrandMark({ name, logoUrl, official = false }: { readonly name: string; readonly logoUrl: string | null; readonly official?: boolean }) {
  if (logoUrl) {
    return (
      <span className="inline-flex items-center gap-2.5">
        <img src={logoUrl} alt="" className="h-6 w-auto max-w-28 object-contain" />
        <span className="font-display text-[15px] font-[var(--heading-weight)] tracking-tight text-foreground">
          {name}
        </span>
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden="true"
        className="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] bg-primary text-xs font-semibold text-primary-foreground shadow-xs"
      >
        {official ? (
          <svg aria-hidden="true" viewBox="0 0 20 20" width="13" height="13" fill="currentColor">
            <path d="M10 2.5 18 9.2l-2.6 2.1L10 6.8 4.6 11.3 2 9.2 10 2.5Zm0 6.2 8 6.7-2.6 2.1L10 13l-5.4 4.5L2 15.4l8-6.7Z" />
          </svg>
        ) : (
          <span>{Array.from(name.trim())[0]?.toUpperCase() || 'A'}</span>
        )}
      </span>
      <span className="font-display text-[15px] font-[var(--heading-weight)] tracking-tight text-foreground">
        {name}
      </span>
    </span>
  )
}

export function SiteHeader({
  locale,
  onLocaleChange,
  brandHref,
  renderBrandLink,
  navItems,
  primaryCta,
  hasCommerce = false,
  accountLabel = 'Account',
  signInLabel,
  navAriaLabel,
}: SiteHeaderProps) {
  const site = usePublicSiteConfig()
  const a11y = HEADER_A11Y[locale] ?? HEADER_A11Y.en
  const resolvedNavAria = navAriaLabel ?? a11y.nav
  const [mobileOpen, setMobileOpen] = useState(false)
  const [dark, setDark] = useState(false)
  const [authState, setAuthState] = useState<'unknown' | 'signed_in' | 'signed_out'>('unknown')

  useEffect(() => {
    const syncScheme = () => setDark(resolveEffectiveColorScheme() === 'dark')
    syncScheme()
    window.addEventListener('a7s:theme-changed', syncScheme)
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    mq?.addEventListener?.('change', syncScheme)
    return () => {
      window.removeEventListener('a7s:theme-changed', syncScheme)
      mq?.removeEventListener?.('change', syncScheme)
    }
  }, [])

  useEffect(() => {
    if (!hasCommerce || officialDemo) return
    const controller = new AbortController()
    void fetch('/api/commerce/status?session=1', {
      signal: controller.signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then(res => (res.ok ? (res.json() as Promise<{ signedIn?: boolean }>) : null))
      .then(data => {
        if (!controller.signal.aborted) {
          setAuthState(data?.signedIn === true ? 'signed_in' : 'signed_out')
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setAuthState('signed_out')
      })
    return () => controller.abort()
  }, [hasCommerce])

  function toggleTheme() {
    if (officialDemo) return
    const next = dark ? 'light' : 'dark'
    applyThemeMode(next)
    setDark(!dark)
  }

  const brandName = officialDemo ? 'A7s Builder' : site.brandName
  const authHref = authState === 'signed_in' ? `/account?lang=${locale}` : `/sign-in?lang=${locale}`
  const resolvedAuthLabel =
    authState === 'signed_in' ? accountLabel : (signInLabel ?? SIGN_IN_LABELS[locale] ?? 'Sign in')

  return (
    <header className="sticky top-0 z-40 border-b border-border/75 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
        <SiteLink
          href={brandHref}
          renderLink={renderBrandLink}
          className="inline-flex shrink-0 items-center rounded-[var(--radius-sm)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandMark name={brandName} logoUrl={officialDemo ? null : site.brandLogoUrl} official={officialDemo} />
        </SiteLink>

        <nav className="hidden items-center gap-1 md:flex" aria-label={resolvedNavAria}>
          {navItems.map(item => (
            <SiteLink
              key={item.id}
              href={item.href}
              renderLink={item.renderLink}
              aria-current={item.active ? 'page' : undefined}
              className={cn(
                'inline-flex h-8 items-center rounded-[var(--radius-button)] px-3 text-[13.5px] font-medium transition-colors',
                item.active
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              )}
            >
              {item.label}
            </SiteLink>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          {!officialDemo && (
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? a11y.light : a11y.dark}
              className="inline-flex size-8 items-center justify-center rounded-[var(--radius-button)] border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {dark ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
            </button>
          )}

          <label className="relative inline-flex h-8 items-center rounded-[var(--radius-button)] border border-border/80 bg-card/60 px-2 text-xs text-muted-foreground transition-colors hover:border-border hover:text-foreground">
            <Globe className="mr-1.5 size-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only">{a11y.language}</span>
            <select
              aria-label={a11y.language}
              value={locale}
              onChange={event => onLocaleChange(event.target.value as Locale)}
              className="cursor-pointer appearance-none bg-transparent pr-1 text-xs font-medium text-foreground outline-none"
            >
              {Object.entries(languageNames).map(([code, label]) => (
                <option key={code} value={code} className="bg-popover text-popover-foreground">
                  {label}
                </option>
              ))}
            </select>
          </label>

          {hasCommerce && (
            <a
              href={authHref}
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-button)] border border-border bg-card px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-accent"
            >
              {authState === 'signed_in' && <User className="size-3.5 text-muted-foreground" aria-hidden="true" />}
              <span>{resolvedAuthLabel}</span>
            </a>
          )}

          {primaryCta && (
            <a
              href={primaryCta.href}
              className="inline-flex h-8 items-center justify-center rounded-[var(--radius-button)] bg-primary px-3.5 text-[13px] font-medium text-primary-foreground shadow-[var(--button-primary-shadow)] transition-opacity hover:opacity-90"
            >
              <span>{primaryCta.label}</span>
            </a>
          )}
        </div>

        <div className="flex items-center gap-1.5 md:hidden">
          {!officialDemo && (
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? a11y.light : a11y.dark}
              className="inline-flex size-11 items-center justify-center rounded-[var(--radius-button)] text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              {dark ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
            </button>
          )}
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger
              aria-label={a11y.openMenu}
              className="inline-flex size-11 items-center justify-center rounded-[var(--radius-button)] border border-border/80 bg-card text-foreground hover:bg-accent"
            >
              <Menu className="size-4" aria-hidden="true" />
            </SheetTrigger>
            <SheetContent side="right">
              <SheetHeader>
                <SheetTitle>{brandName}</SheetTitle>
              </SheetHeader>
              <nav className="flex flex-col gap-1" aria-label={resolvedNavAria}>
                {navItems.map(item => (
                  <SiteLink
                    key={item.id}
                    href={item.href}
                    renderLink={item.renderLink}
                    aria-current={item.active ? 'page' : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      'flex min-h-11 items-center rounded-[var(--radius-button)] px-3 text-sm font-medium transition-colors',
                      item.active
                        ? 'bg-accent text-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                    )}
                  >
                    {item.label}
                  </SiteLink>
                ))}
              </nav>

              <div className="mt-2 border-t border-border pt-4">
                <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <Globe className="size-3.5" aria-hidden="true" />
                    {a11y.language}
                  </span>
                  <select
                    aria-label={a11y.language}
                    value={locale}
                    onChange={event => {
                      onLocaleChange(event.target.value as Locale)
                      setMobileOpen(false)
                    }}
                    className="min-h-11 rounded-[var(--radius-input)] border border-border bg-background px-2 text-xs font-medium text-foreground"
                  >
                    {Object.entries(languageNames).map(([code, label]) => (
                      <option key={code} value={code}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="mt-auto flex flex-col gap-2 pt-4">
                {hasCommerce && (
                  <a
                    href={authHref}
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-button)] border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-accent"
                  >
                    {resolvedAuthLabel}
                  </a>
                )}
                {primaryCta && (
                  <a
                    href={primaryCta.href}
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-button)] bg-primary px-4 text-sm font-medium text-primary-foreground shadow-[var(--button-primary-shadow)]"
                  >
                    {primaryCta.label}
                  </a>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}
