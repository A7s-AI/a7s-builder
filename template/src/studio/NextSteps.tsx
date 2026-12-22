import { useState, type ReactNode } from 'react'
import { installed } from '../features'
import { translations, type Locale } from '../i18n'
import { legalUi } from '../legal/content'
import { publicHref } from '../locale-paths'
import { nextStepsCopy } from './nextStepsCopy'
import { Icon } from './ui'

// Commerce ships its own navigation instead of a feature marker.
const hasCommerce = Object.keys(import.meta.glob('../commerce/navigation.tsx')).length > 0
const control = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-button)] border border-border bg-card px-4 text-sm font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2'

export function NextSteps({ locale, marketing, ownerEntry, analyticsPreview, localSetup, interactive }: {
  locale: Locale
  marketing: { landing: string; pricing: string }
  ownerEntry: ReactNode
  analyticsPreview: ReactNode
  localSetup: boolean
  interactive: boolean
}) {
  const [feedback, setFeedback] = useState<{ prompt: string; copied: boolean }>()
  const text = translations[locale]
  const copy = nextStepsCopy[locale]

  async function copyPrompt(prompt: string) {
    try {
      await navigator.clipboard.writeText(prompt)
      setFeedback({ prompt, copied: true })
    } catch {
      setFeedback({ prompt, copied: false })
    }
  }

  return <section className="mx-auto max-w-2xl">
    <div className="hero">
      <h1>{text.blankTitle}</h1>
      <p>{text.blankHint}</p>
    </div>
    <div className="mb-7 flex flex-wrap items-start justify-center gap-2">
      {hasCommerce && <a className={control} href={`/account?lang=${locale}`}>{copy.account}<Icon name="open" /></a>}
      {installed('marketing') && <>
        <a className={control} href={publicHref('/landing', locale)}>{marketing.landing}<Icon name="open" /></a>
        <a className={control} href={publicHref('/pricing', locale)}>{marketing.pricing}<Icon name="open" /></a>
      </>}
      {installed('a7s') && localSetup && <a className={control} href={`/starter-owner?lang=${locale}`}>A7s Analytics<Icon name="open" /></a>}
      {analyticsPreview}
      {ownerEntry}
      {installed('sandbox') && <details className="text-center">
        <summary className={control}>{copy.sandbox}<Icon name="add" /></summary>
        <p className="mt-3 text-sm text-muted-foreground">{copy.open} <code>{locale === 'zh' ? 'sandbox/setup.zh-CN.md' : 'sandbox/setup.md'}</code></p>
        <code className="block py-2 text-sm">pnpm run test:sandbox</code>
      </details>}
      {installed('media') && <details className="text-center">
        <summary className={control}>{copy.media}<Icon name="add" /></summary>
        <p className="mt-3 text-sm text-muted-foreground">{copy.open} <code>media/setup.md</code></p>
      </details>}
    </div>
    <ol className="divide-y divide-border rounded-[var(--radius-card)] border border-border bg-card text-card-foreground shadow-xs">
      {copy.prompts.map((prompt, index) => {
        const result = feedback?.prompt === prompt ? feedback : undefined
        return <li key={prompt} className="flex items-center gap-3 px-4 py-4 sm:gap-5 sm:px-6 sm:py-5">
          <span className="font-mono text-xs text-muted-foreground" aria-hidden="true">0{index + 1}</span>
          <p className="flex-1 select-text text-sm leading-relaxed sm:text-base">{prompt}</p>
          <button type="button" className="icon-btn min-h-11 min-w-11" disabled={!interactive} onClick={() => copyPrompt(prompt)}
            aria-label={`${text.copyGuide} ${index + 1}`} title={text.copyGuide}>
            <Icon name={result?.copied ? 'tick' : 'copy'} />
          </button>
        </li>
      })}
    </ol>
    <p role="status" className="mt-3 min-h-5 text-center text-sm text-muted-foreground">
      {feedback && (feedback.copied ? text.copied : copy.manualCopy)}
    </p>
    <div className="mt-4 flex flex-wrap justify-center gap-x-5 text-sm text-muted-foreground">
      <a className="inline-flex min-h-11 items-center hover:underline" href={publicHref('/privacy', locale)}>{legalUi[locale].privacy}</a>
      <a className="inline-flex min-h-11 items-center hover:underline" href={publicHref('/terms', locale)}>{legalUi[locale].terms}</a>
    </div>
  </section>
}
