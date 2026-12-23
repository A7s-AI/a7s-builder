import { useState, type ReactNode } from 'react'
import { installed } from '../features'
import { translations, type Locale } from '../i18n'
import { legalUi } from '../legal/content'
import { publicHref } from '../locale-paths'
import { isCustomizedProduct, productConfig, type ProductConfig } from '../product-config'
import { nextStepsCopy } from './nextStepsCopy'
import { createdAtLeastV170, officialDemo } from './site'
import { Icon } from './ui'

// Commerce ships its own navigation instead of a feature marker.
const hasCommerce = Object.keys(import.meta.glob('../commerce/navigation.tsx')).length > 0
const subtleLink =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[var(--radius-button)] border border-border/80 bg-card/60 px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2'

function buildSingleAgentPrompt(locale: Locale, product: ProductConfig): string {
  const name = product.name.trim()
  // Only include raw `brief` during local DEV preview; production builds never embed `brief`.
  const wish = ((import.meta.env.DEV ? product.brief?.trim() : '') || product.tagline.trim()).slice(0, 140)
  const copy = nextStepsCopy[locale]
  if (!name || name === 'Launch Studio') return createdAtLeastV170 ? copy.manualPrompt : copy.legacyManualPrompt
  if (!createdAtLeastV170) {
    switch (locale) {
      case 'zh':
        return `请把 src/routes/index.tsx 改造成「${name}」的第一个真实核心交互界面（${wish}），并清理法律页里的方括号占位。`
      case 'ja':
        return `src/routes/index.tsx を「${name}」（${wish}）の最初の実用画面に置き換え、法務ページのプレースホルダーを更新してください。`
      case 'ko':
        return `src/routes/index.tsx를 '${name}'(${wish})의 첫 번째 실제 기능 화면으로 교체하고, 법률 페이지 자리표시자를 정리해 줘.`
      case 'de':
        return `Ersetze src/routes/index.tsx durch die erste echte interaktive Oberfläche für „${name}“ (${wish}) und bereinige die Platzhalter auf den Rechtsseiten.`
      case 'fr':
        return `Remplace src/routes/index.tsx par le premier écran interactif réel de « ${name} » (${wish}) et nettoie les champs entre crochets des pages légales.`
      case 'es':
        return `Reemplaza src/routes/index.tsx por la primera pantalla interactiva real de «${name}» (${wish}) y limpia los marcadores de las páginas legales.`
      case 'pt':
        return `Substitui src/routes/index.tsx pelo primeiro ecrã interativo real de «${name}» (${wish}) e limpa os espaços reservados das páginas legais.`
      default:
        return `Replace src/routes/index.tsx with the first real interactive screen for ${name} (${wish}) and replace legal page placeholders.`
    }
  }
  switch (locale) {
    case 'zh':
      return `请把 src/routes/index.tsx 改造成「${name}」的第一个真实核心交互界面（${wish}），清理法律页里的方括号占位，并运行 pnpm run first-draft:check。`
    case 'ja':
      return `src/routes/index.tsx を「${name}」（${wish}）の最初の実用画面に置き換え、法務ページのプレースホルダーを更新して pnpm run first-draft:check を実行してください。`
    case 'ko':
      return `src/routes/index.tsx를 '${name}'(${wish})의 첫 번째 실제 기능 화면으로 교체하고, 법률 페이지 자리표시자를 정리한 뒤 pnpm run first-draft:check를 실행해 줘.`
    case 'de':
      return `Ersetze src/routes/index.tsx durch die erste echte interaktive Oberfläche für „${name}“ (${wish}), bereinige die Platzhalter auf den Rechtsseiten und führe pnpm run first-draft:check aus.`
    case 'fr':
      return `Remplace src/routes/index.tsx par le premier écran interactif réel de « ${name} » (${wish}), nettoie les champs entre crochets des pages légales et lance pnpm run first-draft:check.`
    case 'es':
      return `Reemplaza src/routes/index.tsx por la primera pantalla interactiva real de «${name}» (${wish}), limpia los marcadores de las páginas legales y ejecuta pnpm run first-draft:check.`
    case 'pt':
      return `Substitui src/routes/index.tsx pelo primeiro ecrã interativo real de «${name}» (${wish}), limpa os espaços reservados das páginas legais e executa pnpm run first-draft:check.`
    default:
      return `Replace src/routes/index.tsx with the first real interactive screen for ${name} (${wish}), replace legal page placeholders, and run pnpm run first-draft:check.`
  }
}

export function NextSteps({ locale, marketing, ownerEntry, analyticsPreview, localSetup, interactive }: {
  locale: Locale
  marketing: { landing: string; pricing: string }
  ownerEntry: ReactNode
  analyticsPreview: ReactNode
  localSetup: boolean
  interactive: boolean
}) {
  const [feedback, setFeedback] = useState<'copied' | 'manual' | null>(null)
  const text = translations[locale]
  const copy = nextStepsCopy[locale]
  const customProduct = !officialDemo && isCustomizedProduct(productConfig)
  const isDev = Boolean(import.meta.env.DEV)
  const heading = customProduct ? productConfig.name : text.blankTitle
  // User's raw prompt (`brief`) is strictly restricted to the local DEV "building" screen.
  const wishText = customProduct
    ? ((isDev && productConfig.brief) || productConfig.tagline)
    : text.blankHint
  const promptText = customProduct
    ? buildSingleAgentPrompt(locale, productConfig)
    : (createdAtLeastV170 ? copy.manualPrompt : copy.legacyManualPrompt)

  async function copyManualPrompt() {
    try {
      await navigator.clipboard.writeText(promptText)
      setFeedback('copied')
    } catch {
      setFeedback('manual')
    }
  }

  return (
    <section
      data-starter-building-page="true"
      className="mx-auto flex max-w-xl flex-col items-center py-10 text-center sm:py-16"
    >
      <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-muted-foreground shadow-xs">
        <span className="size-2 rounded-full bg-primary/70" aria-hidden="true" />
        <span>{copy.buildingBadge}</span>
      </div>

      <h1 className="mt-6 font-display text-3xl font-[var(--heading-weight)] tracking-[var(--heading-tracking)] text-foreground break-words [overflow-wrap:anywhere] sm:text-4xl">
        {heading}
      </h1>

      <p className="mt-4 max-w-lg text-base leading-relaxed text-foreground/85 break-words [overflow-wrap:anywhere]">
        {wishText}
      </p>

      <div
        role="note"
        className="mt-8 w-full rounded-[var(--radius-card)] border border-border bg-card/85 px-5 py-4 text-sm leading-relaxed text-muted-foreground shadow-xs"
      >
        {copy.buildingNotice}
      </div>

      {(hasCommerce || installed('marketing') || (installed('a7s') && localSetup) || analyticsPreview || ownerEntry || installed('sandbox') || installed('media')) && (
        <div className="mt-6 flex flex-wrap items-start justify-center gap-2">
          {hasCommerce && (
            <a className={subtleLink} href={`/account?lang=${locale}`}>
              {copy.account}
              <Icon name="open" />
            </a>
          )}
          {installed('marketing') && (
            <>
              <a className={subtleLink} href={publicHref('/landing', locale)}>
                {marketing.landing}
                <Icon name="open" />
              </a>
              <a className={subtleLink} href={publicHref('/pricing', locale)}>
                {marketing.pricing}
                <Icon name="open" />
              </a>
            </>
          )}
          {installed('a7s') && localSetup && (
            <a className={subtleLink} href={`/starter-owner?lang=${locale}`}>
              A7s Analytics
              <Icon name="open" />
            </a>
          )}
          {analyticsPreview}
          {ownerEntry}
          {installed('sandbox') && (
            <details className="text-center">
              <summary className={subtleLink}>
                {copy.sandbox}
                <Icon name="add" />
              </summary>
              <p className="mt-2.5 text-xs text-muted-foreground">
                {copy.open} <code>{locale === 'zh' ? 'sandbox/setup.zh-CN.md' : 'sandbox/setup.md'}</code>
              </p>
              <code className="block py-1.5 text-xs">pnpm run test:sandbox</code>
            </details>
          )}
          {installed('media') && (
            <details className="text-center">
              <summary className={subtleLink}>
                {copy.media}
                <Icon name="add" />
              </summary>
              <p className="mt-2.5 text-xs text-muted-foreground">
                {copy.open} <code>media/setup.md</code>
              </p>
            </details>
          )}
        </div>
      )}

      <details className="mt-10 w-full rounded-[var(--radius-card)] border border-border/70 bg-muted/30 px-4 py-3 text-left">
        <summary className="cursor-pointer select-none text-center text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
          {copy.manualSummary}
        </summary>
        <div className="mt-3 flex items-start gap-3 border-t border-border/60 pt-3">
          <p className="flex-1 select-text text-xs leading-relaxed text-foreground/85 break-words [overflow-wrap:anywhere] sm:text-sm">
            {promptText}
          </p>
          <button
            type="button"
            className="icon-btn min-h-10 min-w-10 shrink-0"
            disabled={!interactive}
            onClick={copyManualPrompt}
            aria-label={text.copyGuide}
            title={text.copyGuide}
          >
            <Icon name={feedback === 'copied' ? 'tick' : 'copy'} />
          </button>
        </div>
        <p role="status" className="mt-2 min-h-4 text-center text-xs text-muted-foreground">
          {feedback === 'copied' ? text.copied : feedback === 'manual' ? copy.manualCopy : ''}
        </p>
      </details>

      <div className="mt-6 flex flex-wrap justify-center gap-x-5 text-xs text-muted-foreground">
        <a className="inline-flex min-h-10 items-center hover:underline" href={publicHref('/privacy', locale)}>
          {legalUi[locale].privacy}
        </a>
        <a className="inline-flex min-h-10 items-center hover:underline" href={publicHref('/terms', locale)}>
          {legalUi[locale].terms}
        </a>
      </div>
    </section>
  )
}
