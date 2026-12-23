import {
  hashProductSeed,
  productConfig,
  productInitial,
  selectProductMotif,
  type ProductConfig,
} from '../product-config'

/**
 * Apple-inspired, theme-aware dynamic vector hero visual generated live from
 * `product.config.json`. Eliminates stock sample artwork leakage while adapting
 * cleanly to light/dark modes and all curated design presets (zero purple).
 *
 * By default (`showHeaderCopy = false`), avoids repeating the hero headline and
 * tagline already rendered above on the same viewport; hides background geometric
 * accents on small screens so text stays crisp, enforces >= 12px typography, and
 * wraps long words cleanly with zero horizontal overflow at 360px.
 */
export function ProductHeroVisual({
  product = productConfig,
  compact = false,
  showHeaderCopy = false,
}: {
  readonly product?: ProductConfig
  readonly compact?: boolean
  readonly showHeaderCopy?: boolean
}) {
  const motif = selectProductMotif(product)
  const initial = productInitial(product.name)
  const seed = hashProductSeed(`${product.name}:${product.tagline}`)
  const shift = (seed % 28) - 14
  const previewExamples = product.examples.slice(0, 3)

  return (
    <div
      data-visual="product-hero"
      data-motif={String(motif)}
      data-product-name={product.name}
      className={
        compact
          ? 'relative w-full min-w-0 overflow-hidden rounded-[var(--radius-card)] border border-border/80 bg-card text-card-foreground'
          : 'relative flex size-full min-h-[240px] w-full min-w-0 flex-col justify-between overflow-hidden bg-gradient-to-br from-background via-card to-muted/40 p-5 text-foreground sm:min-h-[280px] sm:p-8'
      }
    >
      {/* Subtle architectural SVG backdrop: grid everywhere, decorative shapes desktop-only (hidden on mobile) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 960 540"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full select-none"
      >
        <defs>
          <pattern
            id={`a7s-grid-${seed}`}
            width="48"
            height="48"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 48 0 L 0 0 0 48"
              fill="none"
              stroke="var(--border)"
              strokeOpacity="0.4"
              strokeWidth="0.75"
            />
          </pattern>
        </defs>
        <rect width="960" height="540" fill={`url(#a7s-grid-${seed})`} opacity="0.5" />
        <g className="hidden sm:block">
          {motif === 0 && (
            <g>
              <circle
                cx={780 + shift}
                cy={190}
                r={172}
                fill="var(--primary)"
                fillOpacity="0.06"
                stroke="var(--border)"
                strokeWidth="1"
              />
              <circle
                cx={780 + shift}
                cy={190}
                r={112}
                fill="none"
                stroke="var(--primary)"
                strokeOpacity="0.26"
                strokeWidth="1.25"
              />
              <circle cx={780 + shift} cy={190} r={46} fill="var(--primary)" fillOpacity="0.14" />
              <line
                x1="600"
                y1="190"
                x2="948"
                y2="190"
                stroke="var(--border)"
                strokeDasharray="4 6"
                strokeWidth="1"
              />
            </g>
          )}
          {motif === 1 && (
            <g>
              <rect
                x={632 + shift}
                y={68}
                width="268"
                height="174"
                rx="20"
                fill="var(--card)"
                fillOpacity="0.88"
                stroke="var(--border)"
                strokeWidth="1.2"
              />
              <rect x={658 + shift} y={96} width="102" height="10" rx="5" fill="var(--primary)" fillOpacity="0.8" />
              <rect
                x={658 + shift}
                y={120}
                width="208"
                height="7"
                rx="3.5"
                fill="var(--muted-foreground)"
                fillOpacity="0.24"
              />
              <rect
                x={658 + shift}
                y={138}
                width="164"
                height="7"
                rx="3.5"
                fill="var(--muted-foreground)"
                fillOpacity="0.16"
              />
              <rect
                x={658 + shift}
                y={174}
                width="96"
                height="44"
                rx="12"
                fill="var(--primary)"
                fillOpacity="0.12"
                stroke="var(--primary)"
                strokeOpacity="0.3"
              />
              <rect
                x={768 + shift}
                y={174}
                width="106"
                height="44"
                rx="12"
                fill="var(--muted)"
                stroke="var(--border)"
              />
            </g>
          )}
          {motif === 2 && (
            <g>
              <path
                d={`M580 340 C655 210 735 136 908 ${92 + shift}`}
                fill="none"
                stroke="var(--primary)"
                strokeWidth="2"
                strokeOpacity="0.6"
              />
              <path
                d={`M580 384 C675 268 758 200 920 ${158 + shift}`}
                fill="none"
                stroke="var(--foreground)"
                strokeWidth="1"
                strokeOpacity="0.18"
              />
              <path
                d={`M580 428 C695 322 778 264 932 ${224 + shift}`}
                fill="none"
                stroke="var(--border)"
                strokeWidth="1"
              />
              <circle cx="732" cy={186 + Math.round(shift / 2)} r="8.5" fill="var(--primary)" />
              <circle cx="842" cy={124 + Math.round(shift / 2)} r="5.5" fill="var(--foreground)" fillOpacity="0.42" />
            </g>
          )}
          {motif === 3 && (
            <g>
              <rect
                x={632 + shift}
                y={78}
                width="114"
                height="114"
                rx="20"
                fill="var(--primary)"
                fillOpacity="0.12"
                stroke="var(--primary)"
                strokeOpacity="0.3"
              />
              <rect
                x={760 + shift}
                y={78}
                width="114"
                height="114"
                rx="20"
                fill="var(--card)"
                fillOpacity="0.9"
                stroke="var(--border)"
              />
              <rect
                x={632 + shift}
                y={204}
                width="242"
                height="68"
                rx="16"
                fill="var(--card)"
                fillOpacity="0.9"
                stroke="var(--border)"
              />
              <circle cx={689 + shift} cy={135} r="20" fill="var(--primary)" fillOpacity="0.82" />
              <rect
                x={784 + shift}
                y={122}
                width="64"
                height="9"
                rx="4.5"
                fill="var(--foreground)"
                fillOpacity="0.4"
              />
              <rect
                x={784 + shift}
                y={142}
                width="46"
                height="7"
                rx="3.5"
                fill="var(--muted-foreground)"
                fillOpacity="0.28"
              />
            </g>
          )}
        </g>
      </svg>

      {/* Foreground composition: crisp brand badge, action pill, and scenario cards without duplicating hero title/tagline */}
      <div className={compact ? 'relative z-10 flex min-w-0 flex-col gap-3 p-5' : 'relative z-10 flex min-w-0 flex-1 flex-col justify-between gap-6'}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-primary text-sm font-semibold text-primary-foreground shadow-xs"
            >
              {initial}
            </span>
            <span className="inline-flex min-w-0 max-w-full items-center rounded-[var(--radius-pill)] border border-border/80 bg-background/90 px-3 py-1 text-[12px] leading-4 font-medium text-muted-foreground break-words [overflow-wrap:anywhere] backdrop-blur-xs">
              {product.audience}
            </span>
          </div>
          <span className="inline-flex max-w-full items-center rounded-[var(--radius-pill)] border border-border/75 bg-background/90 px-3 py-1 font-mono text-[12px] leading-4 text-muted-foreground break-words [overflow-wrap:anywhere]">
            {product.primaryAction}
          </span>
        </div>

        {showHeaderCopy && (
          <div className="max-w-lg min-w-0 space-y-2">
            <p className="font-display text-2xl font-[var(--heading-weight)] tracking-[var(--heading-tracking)] text-foreground break-words [overflow-wrap:anywhere] sm:text-3xl">
              {product.name}
            </p>
            <p className="text-sm leading-relaxed text-muted-foreground break-words [overflow-wrap:anywhere] sm:text-base">
              {product.tagline}
            </p>
          </div>
        )}

        {!compact && previewExamples.length > 0 && (
          <div className="grid min-w-0 gap-3 sm:grid-cols-3">
            {previewExamples.map(item => (
              <div
                key={item.title}
                className="min-w-0 rounded-[var(--radius-card)] border border-border/80 bg-background/92 px-4 py-3.5 shadow-xs backdrop-blur-xs"
              >
                <span className="block font-mono text-[12px] leading-4 uppercase tracking-wider text-muted-foreground break-words [overflow-wrap:anywhere]">
                  {item.tag}
                </span>
                <span className="mt-1.5 block text-sm font-medium leading-snug text-foreground break-words [overflow-wrap:anywhere]">
                  {item.title}
                </span>
                {item.prompt && item.prompt !== item.title && (
                  <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground break-words [overflow-wrap:anywhere]">
                    {item.prompt}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
