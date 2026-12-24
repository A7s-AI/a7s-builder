import type { ThemeMode, ThemePresetId } from './theme'

export interface ProductExample {
  readonly tag: string
  readonly title: string
  readonly prompt: string
}

export interface ProductThemeConfig {
  readonly preset?: ThemePresetId | string
  readonly colorMode?: ThemeMode | string
}

export type ProductLayoutKind = 'studio' | 'tool' | 'showcase' | 'workspace' | string

export interface ProductConfig {
  readonly name: string
  readonly tagline: string
  readonly brief?: string
  readonly briefDerived?: boolean
  readonly audience: string
  readonly primaryAction: string
  readonly layout: ProductLayoutKind
  readonly examples: readonly ProductExample[]
  readonly theme?: ProductThemeConfig
  readonly creditUnit?: string | Readonly<Partial<Record<string, string>>>
}

export const DEFAULT_PRODUCT_CONFIG: ProductConfig = {
  name: 'Launch Studio',
  tagline: 'Turn a short product description into a poster, narrated 15-second film, and shareable launch kit.',
  audience: 'Indie makers and product teams',
  primaryAction: 'Preview sample',
  layout: 'studio',
  examples: [
    {
      tag: 'Focus App',
      title: 'Focal Arc Timer',
      prompt: 'Focal Arc is a quiet focus timer that helps you make space for deep work.',
    },
    {
      tag: 'Hardware',
      title: 'Luma Desk Lamp',
      prompt: 'Luma is a minimal desk lamp that gently mirrors natural daylight throughout your workday.',
    },
    {
      tag: 'SaaS Tool',
      title: 'Pulse Weekly Digest',
      prompt: 'Pulse turns scattered commits and meeting notes into a crisp two-minute weekly team brief.',
    },
  ],
  theme: {
    preset: 'vercel',
    colorMode: 'system',
  },
}

declare const __PRODUCT_CONFIG__: Partial<ProductConfig> | undefined

function cleanString(value: unknown, fallback: string, maxLength = 240): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, maxLength)
  return trimmed || fallback
}

function normalizeExamples(raw: unknown): readonly ProductExample[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_PRODUCT_CONFIG.examples
  const normalized: ProductExample[] = []
  for (const item of raw.slice(0, 6)) {
    if (typeof item === 'string' && item.trim()) {
      const text = item.trim().slice(0, 240)
      normalized.push({ tag: 'Example', title: text.slice(0, 48), prompt: text })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const title = cleanString(rec.title, '', 80)
    const prompt = cleanString(rec.prompt ?? rec.description, title, 320)
    if (!title && !prompt) continue
    normalized.push({
      tag: cleanString(rec.tag ?? rec.category, 'Example', 36),
      title: title || prompt.slice(0, 48),
      prompt: prompt || title,
    })
  }
  return normalized.length > 0 ? normalized : DEFAULT_PRODUCT_CONFIG.examples
}

export function normalizeProductConfig(raw?: Partial<ProductConfig> | null): ProductConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_PRODUCT_CONFIG
  const rawTheme = raw.theme && typeof raw.theme === 'object' ? raw.theme : undefined
  const colorModeRaw =
    rawTheme && typeof rawTheme.colorMode === 'string'
      ? rawTheme.colorMode
      : typeof (raw as { colorMode?: unknown }).colorMode === 'string'
        ? String((raw as { colorMode?: unknown }).colorMode)
        : undefined
  const presetRaw = rawTheme && typeof rawTheme.preset === 'string' ? rawTheme.preset : undefined

  const brief = cleanString(raw.brief, '', 240)
  const briefDerived = raw.briefDerived === true
  const rawCreditUnit = raw.creditUnit
  let creditUnit: string | Record<string, string> | undefined
  if (typeof rawCreditUnit === 'string') {
    const cleaned = cleanString(rawCreditUnit, '', 24)
    if (cleaned) creditUnit = cleaned
  } else if (rawCreditUnit && typeof rawCreditUnit === 'object' && !Array.isArray(rawCreditUnit)) {
    const map: Record<string, string> = {}
    for (const [k, v] of Object.entries(rawCreditUnit)) {
      const cleaned = cleanString(v, '', 24)
      if (cleaned) map[k] = cleaned
    }
    if (Object.keys(map).length > 0) creditUnit = map
  }
  return {
    name: cleanString(raw.name, DEFAULT_PRODUCT_CONFIG.name, 80),
    tagline: cleanString(raw.tagline, DEFAULT_PRODUCT_CONFIG.tagline, 240),
    ...(brief ? { brief } : {}),
    ...(briefDerived ? { briefDerived: true } : {}),
    audience: cleanString(raw.audience, DEFAULT_PRODUCT_CONFIG.audience, 120),
    primaryAction: cleanString(raw.primaryAction, DEFAULT_PRODUCT_CONFIG.primaryAction, 48),
    layout: cleanString(raw.layout, DEFAULT_PRODUCT_CONFIG.layout, 32),
    examples: briefDerived && (!Array.isArray(raw.examples) || raw.examples.length === 0) ? [] : normalizeExamples(raw.examples),
    theme: {
      preset: presetRaw || DEFAULT_PRODUCT_CONFIG.theme?.preset || 'vercel',
      colorMode:
        colorModeRaw === 'dark' || colorModeRaw === 'light' || colorModeRaw === 'system'
          ? colorModeRaw
          : DEFAULT_PRODUCT_CONFIG.theme?.colorMode || 'system',
    },
    ...(creditUnit ? { creditUnit } : {}),
  }
}

export const productConfig: ProductConfig = normalizeProductConfig(
  typeof __PRODUCT_CONFIG__ !== 'undefined' ? __PRODUCT_CONFIG__ : undefined,
)

export function isCustomizedProduct(config: ProductConfig = productConfig): boolean {
  if (config.brief?.trim()) return true
  if (config.name.trim() !== DEFAULT_PRODUCT_CONFIG.name) return true
  if (config.tagline.trim() !== DEFAULT_PRODUCT_CONFIG.tagline) return true
  if (config.audience.trim() !== DEFAULT_PRODUCT_CONFIG.audience) return true
  if (config.primaryAction.trim() !== DEFAULT_PRODUCT_CONFIG.primaryAction) return true
  const firstDefault = DEFAULT_PRODUCT_CONFIG.examples[0]?.title
  const firstCurrent = config.examples[0]?.title
  return Boolean(firstCurrent && firstCurrent !== firstDefault)
}

/**
 * Keeps runtime/SSR site SEO metadata synchronized with `product.config.json` as the single
 * source of truth whenever a non-official-demo product customizes its name or tagline.
 */
export function resolveSyncedSiteSeo(
  rawSeo: Record<string, unknown>,
  rawProduct: Record<string, unknown>,
  officialDemo = false,
): Record<string, unknown> {
  if (officialDemo) return rawSeo
  const productName =
    typeof rawProduct.name === 'string' && rawProduct.name.trim() ? rawProduct.name.trim() : undefined
  const rawBrief = typeof rawProduct.brief === 'string' ? rawProduct.brief.trim() : ''
  const rawTagline =
    typeof rawProduct.tagline === 'string' && rawProduct.tagline.trim() ? rawProduct.tagline.trim() : undefined
  // Never copy raw user prompt instructions (`brief`) into public SEO description.
  const productTagline =
    rawTagline && (!rawBrief || rawTagline !== rawBrief) ? rawTagline : undefined
  const isCustomName = Boolean(productName && productName !== DEFAULT_PRODUCT_CONFIG.name)
  const isCustomTagline = Boolean(productTagline && productTagline !== DEFAULT_PRODUCT_CONFIG.tagline)
  const allowSiteOverride = rawSeo.overrideProduct === true

  return {
    ...rawSeo,
    ...(isCustomName && !allowSiteOverride
      ? { siteName: productName, title: productName }
      : {}),
    ...(isCustomTagline && !allowSiteOverride ? { description: productTagline } : {}),
  }
}

/**
 * Keeps site theme preset/mode synchronized with `product.config.json` when customized.
 */
export function resolveSyncedSiteTheme(
  rawTheme: Record<string, unknown>,
  rawProduct: Record<string, unknown>,
  officialDemo = false,
): Record<string, unknown> {
  if (officialDemo) {
    return { preset: 'editorial-paper', mode: 'system', previewDock: false }
  }
  const productTheme =
    rawProduct.theme && typeof rawProduct.theme === 'object'
      ? (rawProduct.theme as Record<string, unknown>)
      : {}
  const productPreset =
    typeof productTheme.preset === 'string' && productTheme.preset.trim()
      ? productTheme.preset.trim()
      : undefined
  const productColorMode =
    typeof productTheme.colorMode === 'string' && ['light', 'dark', 'system'].includes(productTheme.colorMode)
      ? productTheme.colorMode
      : typeof rawProduct.colorMode === 'string' && ['light', 'dark', 'system'].includes(rawProduct.colorMode)
        ? rawProduct.colorMode
        : undefined
  const rawDesignSlug =
    'designSlug' in rawTheme &&
    typeof rawTheme.designSlug === 'string' &&
    /^[a-z0-9][a-z0-9.-]{0,63}$/.test(rawTheme.designSlug)
      ? rawTheme.designSlug
      : undefined
  const rawPreset = 'preset' in rawTheme && typeof rawTheme.preset === 'string' ? rawTheme.preset : 'vercel'
  const rawMode = 'mode' in rawTheme && typeof rawTheme.mode === 'string' ? rawTheme.mode : 'system'
  const effectivePreset = productPreset && productPreset !== 'vercel' ? productPreset : rawPreset
  const effectiveMode = productColorMode && productColorMode !== 'system' ? productColorMode : rawMode
  return {
    preset: effectivePreset,
    ...(rawDesignSlug ? { designSlug: rawDesignSlug } : {}),
    mode: effectiveMode,
    ...('previewDock' in rawTheme && rawTheme.previewDock === true ? { previewDock: true } : {}),
  }
}

export function productInitial(name: string): string {
  const first = Array.from(name.trim())[0]
  if (!first) return 'A'
  return /[a-z]/i.test(first) ? first.toUpperCase() : first
}

export function hashProductSeed(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/**
 * Deterministic architectural motif index (0..3) derived from the product identity.
 * Ensures distinct products receive distinct geometric compositions with zero purple hues.
 */
export function selectProductMotif(config: ProductConfig): 0 | 1 | 2 | 3 {
  const seed = hashProductSeed(`${config.name}|${config.tagline}|${config.layout}`)
  return (seed % 4) as 0 | 1 | 2 | 3
}

/**
 * Pure SVG string renderer for SSR, static checks, and fallback previews.
 * Uses only semantic CSS theme variables so light/dark and all curated presets adapt cleanly.
 */
export function renderProductVisualSvg(config: ProductConfig = productConfig): string {
  const motif = selectProductMotif(config)
  const initial = escapeXml(productInitial(config.name))
  const name = escapeXml(config.name.slice(0, 40))
  const tagline = escapeXml(config.tagline.slice(0, 88))
  const audience = escapeXml(config.audience.slice(0, 44))
  const seed = hashProductSeed(config.name)
  const offset = (seed % 36) - 18

  const motifSvg =
    motif === 0
      ? `<g opacity="0.9">
          <circle cx="${740 + offset}" cy="240" r="168" fill="var(--primary)" fill-opacity="0.08" stroke="var(--border)" stroke-width="1" />
          <circle cx="${740 + offset}" cy="240" r="118" fill="none" stroke="var(--primary)" stroke-opacity="0.28" stroke-width="1.25" />
          <circle cx="${740 + offset}" cy="240" r="64" fill="var(--primary)" fill-opacity="0.16" />
          <line x1="560" y1="240" x2="920" y2="240" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 6" />
        </g>`
      : motif === 1
        ? `<g opacity="0.92">
            <rect x="${580 + offset}" y="88" width="290" height="196" rx="22" fill="var(--card)" stroke="var(--border)" stroke-width="1.2" />
            <rect x="${612 + offset}" y="120" width="120" height="12" rx="6" fill="var(--primary)" fill-opacity="0.82" />
            <rect x="${612 + offset}" y="148" width="218" height="8" rx="4" fill="var(--muted-foreground)" fill-opacity="0.25" />
            <rect x="${612 + offset}" y="168" width="184" height="8" rx="4" fill="var(--muted-foreground)" fill-opacity="0.18" />
            <rect x="${612 + offset}" y="206" width="96" height="44" rx="12" fill="var(--primary)" fill-opacity="0.12" stroke="var(--primary)" stroke-opacity="0.32" />
            <rect x="${722 + offset}" y="206" width="112" height="44" rx="12" fill="var(--muted)" stroke="var(--border)" />
          </g>`
        : motif === 2
          ? `<g opacity="0.92">
              <path d="M560 350 C630 220 720 150 880 ${112 + offset}" fill="none" stroke="var(--primary)" stroke-width="2" stroke-opacity="0.7" />
              <path d="M560 390 C650 280 740 215 900 ${178 + offset}" fill="none" stroke="var(--foreground)" stroke-width="1" stroke-opacity="0.22" />
              <path d="M560 430 C670 335 765 280 920 ${244 + offset}" fill="none" stroke="var(--border)" stroke-width="1" />
              <circle cx="718" cy="${202 + Math.round(offset / 2)}" r="10" fill="var(--primary)" />
              <circle cx="826" cy="${142 + Math.round(offset / 2)}" r="6" fill="var(--foreground)" fill-opacity="0.55" />
            </g>`
          : `<g opacity="0.92">
              <rect x="${588 + offset}" y="96" width="124" height="124" rx="24" fill="var(--primary)" fill-opacity="0.14" stroke="var(--primary)" stroke-opacity="0.35" />
              <rect x="${728 + offset}" y="96" width="124" height="124" rx="24" fill="var(--card)" stroke="var(--border)" />
              <rect x="${588 + offset}" y="236" width="264" height="92" rx="20" fill="var(--card)" stroke="var(--border)" />
              <circle cx="${650 + offset}" cy="158" r="26" fill="var(--primary)" fill-opacity="0.85" />
              <rect x="${756 + offset}" y="142" width="68" height="10" rx="5" fill="var(--foreground)" fill-opacity="0.45" />
              <rect x="${756 + offset}" y="164" width="46" height="8" rx="4" fill="var(--muted-foreground)" fill-opacity="0.3" />
            </g>`

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" role="img" aria-label="${name}" data-motif="${motif}">`,
    `<title>${name} — ${tagline}</title>`,
    `<rect width="960" height="540" fill="var(--background)" />`,
    motifSvg,
    `<rect x="64" y="72" width="44" height="44" rx="12" fill="var(--primary)" />`,
    `<text x="86" y="101" text-anchor="middle" font-size="20" font-weight="600" fill="var(--primary-foreground)">${initial}</text>`,
    `<text x="124" y="100" font-size="14" font-weight="500" fill="var(--muted-foreground)">${audience}</text>`,
    `<text x="64" y="218" font-size="44" font-weight="600" fill="var(--foreground)">${name}</text>`,
    `<text x="64" y="266" font-size="18" fill="var(--muted-foreground)">${tagline}</text>`,
    `</svg>`,
  ].join('')
}
