import { useEffect, useState } from 'react'
import { languageNames, type Locale } from '../i18n'
import { publicHref, publicLocale, switchPublicLocale } from '../locale-paths'
import { initialLocale, supportedLanguage } from '../studio/locale'
import { getLegalDocument, legalUi, type LegalDocumentKind } from './content'
import './legal.css'

export function LegalPage({ kind }: { kind: LegalDocumentKind }) {
  const [locale, setLocale] = useState<Locale>(initialLocale)

  useEffect(() => {
    try {
      const requested = publicLocale(new URL(location.href)) ?? supportedLanguage(new URLSearchParams(location.search).get('lang'))
      const preferred = requested ?? supportedLanguage(window.localStorage.getItem('starter.language'))
      if (preferred) setLocale(preferred)
    } catch { /* Optional browser preference. */ }
  }, [])

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  function chooseLocale(next: Locale) {
    if (switchPublicLocale(next)) return
    setLocale(next)
    const url = new URL(location.href)
    url.searchParams.set('lang', next)
    history.replaceState(history.state, '', url)
    try {
      window.localStorage.setItem('starter.language', next)
    } catch { /* Optional browser preference. */ }
  }

  const ui = legalUi[locale]
  const doc = getLegalDocument(locale, kind)

  return (
    <div className="legal-shell">
      <header className="legal-header">
        <nav className="legal-nav" aria-label="Legal navigation">
          <a href={publicHref('/', locale)}>{ui.home}</a>
          <a href={publicHref('/privacy', locale)} aria-current={kind === 'privacy' ? 'page' : undefined}>{ui.privacy}</a>
          <a href={publicHref('/terms', locale)} aria-current={kind === 'terms' ? 'page' : undefined}>{ui.terms}</a>
          <a href={publicHref('/refund', locale)} aria-current={kind === 'refund' ? 'page' : undefined}>{ui.refund}</a>
        </nav>
        <label>
          <span className="sr-only">Language</span>
          <select aria-label="Language" value={locale} onChange={event => chooseLocale(event.target.value as Locale)}>
            {Object.entries(languageNames).map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </label>
      </header>

      <main className="legal-article">
        <span className="legal-badge">{ui.badge}</span>
        <h1>{doc.title}</h1>
        <p className="legal-meta">{doc.subtitle} · {doc.effectiveLabel}</p>
        <aside className="legal-notice" role="note">{doc.templateNotice}</aside>
        {doc.sections.map(section => (
          <section className="legal-section" key={section.heading}>
            <h2>{section.heading}</h2>
            {section.paragraphs.map(paragraph => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </section>
        ))}
      </main>

      <footer className="legal-footer">
        <span>{ui.footerHint}</span>
        <nav className="legal-nav" aria-label="Footer legal links">
          <a href={publicHref('/privacy', locale)}>{ui.privacy}</a>
          <a href={publicHref('/terms', locale)}>{ui.terms}</a>
          <a href={publicHref('/refund', locale)}>{ui.refund}</a>
        </nav>
      </footer>
    </div>
  )
}
