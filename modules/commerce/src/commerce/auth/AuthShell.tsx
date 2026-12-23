import { ArrowLeft, ChevronDown, Globe } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { BrandMark } from '../../components/site/BrandMark'
import { languageNames, type Locale } from '../../i18n'
import { usePublicSiteConfig } from '../../kernel/public-config-context'
import { officialDemo } from '../../studio/site'
import { locale, locales, messages } from '../messages.ts'

export function resolveInitialAuthLocale(): ReturnType<typeof locale> {
  if (typeof window === 'undefined') return 'en'
  const query = new URLSearchParams(window.location.search).get('lang')
  if (query && (locales as readonly string[]).includes(query)) return locale(query)
  try {
    const saved = window.localStorage.getItem('starter.language')
    if (saved && (locales as readonly string[]).includes(saved)) return locale(saved)
  } catch {
    // Optional storage.
  }
  return locale(document.documentElement.lang || window.navigator?.language)
}

export function persistAuthLocale(next: ReturnType<typeof locale>): void {
  document.documentElement.lang = next
  const url = new URL(window.location.href)
  url.searchParams.set('lang', next)
  window.history.replaceState(window.history.state, '', url)
  try {
    window.localStorage.setItem('starter.language', next)
  } catch {
    // Optional storage.
  }
}

const BACK_LABELS: Record<Locale, string> = {
  en: 'Home',
  zh: '返回首页',
  ja: 'ホーム',
  ko: '홈으로',
  de: 'Startseite',
  fr: 'Accueil',
  es: 'Inicio',
  pt: 'Início',
}

export function AuthShell({
  language,
  onLanguageChange,
  title,
  subtitle,
  children,
  footer,
}: {
  readonly language: ReturnType<typeof locale>
  readonly onLanguageChange: (next: ReturnType<typeof locale>) => void
  readonly title: string
  readonly subtitle?: string
  readonly children: ReactNode
  readonly footer?: ReactNode
}) {
  const site = usePublicSiteConfig()
  const brandName = officialDemo ? 'A7s Builder' : site.brandName

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
        <a
          href={`/?lang=${language}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>{BACK_LABELS[language] ?? BACK_LABELS.en}</span>
        </a>

        <label className="relative inline-flex h-8 items-center rounded-[var(--radius-button)] border border-border bg-card px-2 text-xs text-muted-foreground">
          <Globe className="mr-1.5 size-3.5 shrink-0" aria-hidden="true" />
          <span className="sr-only">{messages[language].language}</span>
          <select
            aria-label={messages[language].language}
            value={language}
            onChange={event => onLanguageChange(locale(event.target.value))}
            className="cursor-pointer appearance-none bg-transparent pr-5 text-xs font-medium text-foreground outline-none"
          >
            {Object.entries(languageNames).map(([code, label]) => (
              <option key={code} value={code} className="bg-popover text-popover-foreground">
                {label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 size-3.5 text-muted-foreground" aria-hidden="true" />
        </label>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-16 pt-4 sm:px-6">
        <div className="mb-6 flex flex-col items-center text-center">
          <a href={`/?lang=${language}`} className="mb-5 inline-flex items-center gap-2.5">
            <BrandMark
              name={brandName}
              logoUrl={officialDemo ? null : site.brandLogoUrl}
              official={officialDemo}
              size="lg"
              labelClassName="font-display text-base font-[var(--heading-weight)] tracking-tight text-foreground"
            />
          </a>

          <h1 className="font-display text-2xl font-[var(--heading-weight)] tracking-[var(--heading-tracking)] text-foreground sm:text-3xl">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
          )}
        </div>

        <div
          className="bg-card p-6 text-card-foreground sm:p-7"
          style={{
            borderRadius: 'var(--radius-lg-surface)',
            borderWidth: 'var(--card-border-width)',
            borderStyle: 'solid',
            borderColor: 'var(--card-border-color)',
            boxShadow: 'var(--card-shadow)',
          }}
        >
          {children}
        </div>

        {footer && (
          <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div>
        )}
      </main>
    </div>
  )
}
