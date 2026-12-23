import { ArrowRight, Check, Film, Image as ImageIcon, Package, Play } from 'lucide-react'
import { useRef, useState } from 'react'
import { ProductHeroVisual } from '../components/ProductHeroVisual'
import { installed } from '../features'
import type { Locale } from '../i18n'
import { cn } from '../lib/cn'
import { Link, marketingLinkProps } from '../marketing/links'
import type { MarketingCopy } from '../marketing/types'
import { isCustomizedProduct, productConfig } from '../product-config'
import { officialDemo } from '../studio/site'

const STAGE_LABELS: Record<Locale, { poster: string; film: string; kit: string; kitTitle: string; kitItems: readonly string[] }> = {
  en: {
    poster: 'Poster',
    film: '15s Film',
    kit: 'Launch Kit',
    kitTitle: 'Ready-to-publish launch bundle',
    kitItems: ['Product poster (JPEG)', 'Narrated 15s film (MP4)', 'Voiceover (MP3) and captions (VTT)', 'Launch copy (TXT)'],
  },
  zh: {
    poster: '海报预览',
    film: '15 秒短片',
    kit: '发布素材包',
    kitTitle: '一键导出的完整发布资产包',
    kitItems: ['产品海报 (JPEG)', '15 秒配音短片 (MP4)', '配音 (MP3) 和字幕 (VTT)', '发布文案 (TXT)'],
  },
  ja: {
    poster: 'ポスター',
    film: '15秒動画',
    kit: '素材キット',
    kitTitle: 'すぐに公開できるローンチ素材一式',
    kitItems: ['製品ポスター (JPEG)', 'ナレーション付き15秒動画 (MP4)', '音声 (MP3) と字幕 (VTT)', '紹介文 (TXT)'],
  },
  ko: {
    poster: '포스터',
    film: '15초 영상',
    kit: '출시 키트',
    kitTitle: '바로 게시할 수 있는 출시 에셋 패키지',
    kitItems: ['제품 포스터 (JPEG)', '내레이션 포함 15초 영상 (MP4)', '음성 (MP3) 및 자막 (VTT)', '출시 소개문 (TXT)'],
  },
  de: {
    poster: 'Poster',
    film: '15s-Film',
    kit: 'Launch-Paket',
    kitTitle: 'Veröffentlichungsbereites Launch-Paket',
    kitItems: ['Produktposter (JPEG)', 'Vertonter 15-Sekunden-Film (MP4)', 'Tonspur (MP3) und Untertitel (VTT)', 'Ankündigung (TXT)'],
  },
  fr: {
    poster: 'Affiche',
    film: 'Film 15 s',
    kit: 'Kit de lancement',
    kitTitle: 'Pack de lancement prêt à publier',
    kitItems: ['Affiche du produit (JPEG)', 'Film de 15 s avec voix off (MP4)', 'Voix off (MP3) et sous-titres (VTT)', 'Texte de lancement (TXT)'],
  },
  es: {
    poster: 'Cartel',
    film: 'Vídeo 15 s',
    kit: 'Kit de lanzamiento',
    kitTitle: 'Paquete listo para publicar',
    kitItems: ['Cartel del producto (JPEG)', 'Vídeo narrado de 15 s (MP4)', 'Locución (MP3) y subtítulos (VTT)', 'Anuncio de lanzamiento (TXT)'],
  },
  pt: {
    poster: 'Cartaz',
    film: 'Vídeo 15 s',
    kit: 'Kit de lançamento',
    kitTitle: 'Pacote de lançamento pronto para publicar',
    kitItems: ['Cartaz do produto (JPEG)', 'Vídeo narrado de 15 s (MP4)', 'Locução (MP3) e legendas (VTT)', 'Texto de lançamento (TXT)'],
  },
}

function nonBreakingHyphens(text: string): string {
  // Keep compound adjectives (e.g. production-ready) intact across line wraps with U+2011.
  return text.replace(/(?<=[A-Za-z0-9])-(?=[A-Za-z0-9])/g, '\u2011')
}

export function HeroBlock({
  copy,
  locale,
  studioHref,
}: {
  readonly copy: MarketingCopy['hero']
  readonly locale: Locale
  readonly studioHref: string
}) {
  const stage = STAGE_LABELS[locale] ?? STAGE_LABELS.en
  const customProduct = !officialDemo && isCustomizedProduct(productConfig)
  const formalProduct =
    customProduct &&
    !productConfig.briefDerived &&
    (!productConfig.brief || productConfig.tagline.trim() !== productConfig.brief.trim())
  const launch = installed('launch-assistant')
  const previews = ([
    { id: 'poster', label: stage.poster, icon: ImageIcon, available: launch || installed('image') },
    { id: 'film', label: stage.film, icon: Film, available: launch || installed('video') },
    { id: 'kit', label: stage.kit, icon: Package, available: launch },
  ] as const).filter(item => item.available)
  const tabbed = !formalProduct && previews.length > 1
  const [stageTab, setStageTab] = useState<'poster' | 'film' | 'kit'>('poster')
  const singleFilm = !formalProduct && !tabbed && previews[0]?.id === 'film'
  const focusFilmOnMount = useRef(false)
  const panel = tabbed ? {
    role: 'tabpanel',
    id: 'hero-stage-panel',
    'aria-labelledby': `hero-stage-tab-${stageTab}`,
  } : {}

  return (
    <section
      className="relative overflow-hidden border-b border-border/60 py-16 sm:py-24"
      style={{
        backgroundImage: 'var(--hero-accent-bg)',
        backgroundSize: 'var(--hero-accent-size)',
      }}
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-border bg-card/80 px-3.5 py-1 text-xs font-medium tracking-wide text-muted-foreground shadow-xs backdrop-blur-xs">
            <span>{formalProduct ? productConfig.audience : copy.eyebrow}</span>
          </div>

          <h1 className="hyphens-none font-display text-4xl font-[var(--heading-weight)] tracking-[var(--heading-tracking)] leading-[var(--heading-line-height)] text-foreground break-words [overflow-wrap:anywhere] sm:text-5xl lg:text-6xl">
            {customProduct ? nonBreakingHyphens(productConfig.name) : nonBreakingHyphens(copy.title)}
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            {formalProduct ? nonBreakingHyphens(productConfig.tagline) : nonBreakingHyphens(copy.subtitle)}
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <a
              href={studioHref}
              data-marketing-cta="primary"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[var(--radius-button)] bg-primary px-6 text-sm font-medium text-primary-foreground shadow-[var(--button-primary-shadow)] transition-opacity hover:opacity-90"
            >
              <span>{formalProduct ? productConfig.primaryAction : copy.primaryCta}</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </a>
            <Link
              to="/pricing"
              {...marketingLinkProps(locale)}
              className="inline-flex h-11 items-center justify-center rounded-[var(--radius-button)] border border-border bg-card px-6 text-sm font-medium text-foreground transition-colors hover:bg-accent"
            >
              {copy.secondaryCta}
            </Link>
          </div>
        </div>

        {/* Hero Product Stage: custom products render a live theme-aware vector canvas instead of stock sample artwork */}
        <div className="mx-auto mt-12 max-w-4xl sm:mt-16">
          <div
            className="overflow-hidden bg-card text-card-foreground"
            style={{
              borderRadius: 'var(--radius-lg-surface)',
              borderWidth: 'var(--card-border-width)',
              borderStyle: 'solid',
              borderColor: 'var(--card-border-color)',
              boxShadow: 'var(--card-shadow)',
            }}
          >
            {tabbed && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-muted/40 px-2 py-2.5 sm:px-4">
              <div className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
                <span className="size-2.5 rounded-full bg-border-strong/70" />
                <span className="size-2.5 rounded-full bg-border-strong/50" />
                <span className="size-2.5 rounded-full bg-border-strong/35" />
              </div>

              <div
                role="tablist"
                aria-label={copy.eyebrow}
                className="inline-flex w-full items-stretch rounded-[var(--radius-button)] border border-border/80 bg-background/80 p-0.5 sm:w-auto"
              >
                {previews.map((item, idx, list) => {
                  const Icon = item.icon
                  const active = stageTab === item.id
                  return (
                    <button
                      key={item.id}
                      id={`hero-stage-tab-${item.id}`}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls="hero-stage-panel"
                      tabIndex={active ? 0 : -1}
                      onClick={() => setStageTab(item.id)}
                      onKeyDown={event => {
                        let nextIdx: number | null = null
                        if (event.key === 'ArrowRight') nextIdx = (idx + 1) % list.length
                        else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + list.length) % list.length
                        else if (event.key === 'Home') nextIdx = 0
                        else if (event.key === 'End') nextIdx = list.length - 1
                        if (nextIdx === null) return
                        event.preventDefault()
                        const nextTab = list[nextIdx]!
                        setStageTab(nextTab.id)
                        document.getElementById(`hero-stage-tab-${nextTab.id}`)?.focus()
                      }}
                      className={cn(
                        'inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[max(0px,calc(var(--radius-button)-2px))] px-1 py-1 text-xs font-medium transition-colors sm:min-h-8 sm:flex-auto sm:px-3',
                        active
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Icon className="hidden size-3.5 sm:block" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  )
                })}
              </div>

              <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">16:9 · HD</span>
            </div>}

            <div
              {...panel}
              className={cn('relative w-full bg-muted/20', stageTab !== 'kit' && !customProduct && 'aspect-video')}
            >
              {customProduct ? (
                <ProductHeroVisual product={productConfig} />
              ) : stageTab === 'poster' && (
                <img
                  src="/sample/poster-960.webp"
                  srcSet="/sample/poster-640.webp 640w, /sample/poster-960.webp 960w, /sample/poster-1280.webp 1280w"
                  sizes="(min-width: 944px) 896px, (min-width: 640px) calc(100vw - 48px), calc(100vw - 32px)"
                  width={1280}
                  height={720}
                  fetchPriority="high"
                  alt={stage.poster}
                  loading="eager"
                  decoding="async"
                  className="size-full object-cover"
                />
              )}
              {stageTab === 'film' && (
                <video
                  ref={video => {
                    if (video && focusFilmOnMount.current) {
                      focusFilmOnMount.current = false
                      video.focus()
                    }
                  }}
                  src="/sample/launch-film.mp4"
                  poster={singleFilm ? undefined : '/sample/poster.jpg'}
                  autoPlay={singleFilm}
                  aria-label={stage.film}
                  controls
                  playsInline
                  preload="none"
                  className="size-full bg-black object-contain focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
                >
                  <track kind="captions" src="/sample/captions.vtt" srcLang="en" label={locale === 'zh' ? '字幕' : 'Captions'} />
                </video>
              )}

              {stageTab === 'kit' && (
                <div className="flex w-full flex-col justify-center bg-gradient-to-br from-card via-background to-muted/40 p-6 sm:aspect-video sm:p-10">
                  <div className="mx-auto w-full max-w-xl space-y-5">
                    <div className="space-y-1.5">
                      <span className="inline-flex items-center rounded-[var(--radius-badge)] bg-accent px-2.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                        launch-kit.zip
                      </span>
                      <h2 className="font-display text-xl font-[var(--heading-weight)] tracking-tight text-foreground sm:text-2xl">
                        {stage.kitTitle}
                      </h2>
                    </div>
                    <ul className="grid gap-2.5 sm:grid-cols-2">
                      {stage.kitItems.map(line => (
                        <li
                          key={line}
                          className="flex items-center gap-2.5 rounded-[var(--radius-card)] border border-border/80 bg-card/90 px-3.5 py-3 text-xs font-medium text-foreground shadow-xs sm:text-sm"
                        >
                          <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-ink">
                            <Check className="size-3" aria-hidden="true" />
                          </span>
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
            {singleFilm && stageTab === 'poster' && (
              <button
                type="button"
                onClick={event => {
                  // Keyboard and assistive clicks have no pointer click count.
                  focusFilmOnMount.current = event.detail === 0
                  setStageTab('film')
                }}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 bg-primary px-5 text-sm font-medium text-primary-foreground focus-visible:-outline-offset-4 focus-visible:outline-current"
              >
                <Play aria-hidden="true" className="size-4" />{stage.film}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
