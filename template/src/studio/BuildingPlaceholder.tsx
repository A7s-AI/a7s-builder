import { useEffect, useState } from 'react'
import type { Locale } from '../i18n'
import { publicLocale, switchPublicLocale } from '../locale-paths'
import { initialLocale, supportedLanguage } from './locale'
import { NextSteps } from './NextSteps'
import { officialDemo } from './site'
import { Brand, Language } from './ui'

const PLACEHOLDER_NAV_LABELS: Record<Locale, { landing: string; pricing: string }> = {
  en: { landing: 'Overview', pricing: 'Pricing' },
  zh: { landing: '产品概览', pricing: '定价方案' },
  ja: { landing: '概要', pricing: '料金' },
  ko: { landing: '개요', pricing: '가격' },
  de: { landing: 'Übersicht', pricing: 'Preise' },
  fr: { landing: 'Présentation', pricing: 'Tarifs' },
  es: { landing: 'Resumen', pricing: 'Precios' },
  pt: { landing: 'Visão geral', pricing: 'Preços' },
}

/**
 * Standalone starter placeholder homepage referenced only by newly generated
 * `src/routes/index.tsx` files. Decoupled from `StudioApp` so legacy sites that
 * upgrade `StudioApp.tsx` while keeping their existing homepage never regress
 * into a placeholder screen.
 */
export function BuildingPlaceholder() {
  const [interactive, setInteractive] = useState(false)
  const [locale, setLocale] = useState<Locale>(initialLocale)

  useEffect(() => {
    setInteractive(true)
    const url = new URL(window.location.href)
    const explicit = supportedLanguage(url.searchParams.get('lang')) ?? publicLocale(url)
    if (explicit) {
      setLocale(explicit)
      return
    }
    try {
      const saved = supportedLanguage(localStorage.getItem('starter.language'))
      if (saved) setLocale(saved)
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  function changeLocale(next: Locale) {
    setLocale(next)
    if (switchPublicLocale(next)) return
    try {
      localStorage.setItem('starter.language', next)
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
    const url = new URL(window.location.href)
    url.searchParams.set('lang', next)
    history.replaceState(null, '', url.pathname + url.search + url.hash)
  }

  return (
    <div className="studio compact" data-starter-studio-shell="true">
      <div className="desk">
        <header className="topbar">
          <Brand locale={locale} official={officialDemo} />
          <div id="account-tools" />
          <Language locale={locale} change={changeLocale} />
        </header>
        <main className="main-content">
          <NextSteps
            key={locale}
            locale={locale}
            interactive={interactive}
            marketing={PLACEHOLDER_NAV_LABELS[locale]}
            ownerEntry={null}
            analyticsPreview={null}
            localSetup={false}
          />
        </main>
      </div>
    </div>
  )
}
