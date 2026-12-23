import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const DEFAULT_PRODUCT = Object.freeze({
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
})

function cleanText(value, fallback, maxLen = 240) {
  if (typeof value !== 'string') return fallback
  const trimmed = value.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, maxLen)
  return trimmed || fallback
}

function isMostlyCjk(text) {
  const cjk = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) ?? []).length
  return cjk >= 2
}

function toNaturalEnglishTitle(phrase) {
  const minor = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with'])
  const words = phrase.split(/\s+/).filter(Boolean)
  return words
    .map((word, index) => {
      if (/[A-Z]{2,}|[a-z][A-Z]/.test(word)) return word
      const lower = word.toLowerCase()
      if (index > 0 && minor.has(lower)) return lower
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(' ')
}

const TRAILING_DANGLING_WORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'her', 'his', 'in',
  'its', 'my', 'of', 'on', 'or', 'our', 'that', 'the', 'their', 'to',
  'which', 'with', 'your',
])

function stripWishLeadIn(clause) {
  let text = String(clause ?? '').trim()
  const zhPrefixRe =
    /^(?:请(?:帮我)?|帮(?:我|我们|店里|房东|朋友)?|给(?:我|我们|我的|我们的)?|我(?:们)?(?:想要|想|要|打算|准备|需要|希望)?|想(?:要)?|打算|准备)?(?:帮忙)?(?:开发|搭建|打造|设计|制作|建立|创建|编写|写|建|做|搞|弄|来)(?:一(?:个|款|套|份|张|家|座))?(?:个|款|套|份)?\s*/u
  const zhWantPrefixRe =
    /^(?:请(?:帮我)?|帮(?:我|我们)?|我(?:们)?)(?:想要|想|要|需要|希望)(?:一(?:个|款|套|份|张|家|座))?(?:个|款|套|份)?\s*/u
  const enPrefixRe =
    /^(?:(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:help\s+(?:me|us)\s+)?)?(?:(?:i|we)(?:'d|\s+would)?\s+(?:want|like|need)\s+to\s+|(?:i|we)\s+want\s+to\s+)?(?:build|create|make|launch|design|set\s+up|develop)\s+(?:me\s+|us\s+)?(?:a|an|the|my|our)?\s*/i

  for (let pass = 0; pass < 3; pass += 1) {
    const next = text
      .replace(zhPrefixRe, '')
      .replace(zhWantPrefixRe, '')
      .replace(enPrefixRe, '')
      .replace(/^(?:一个|一款|一套|一份|个|款|a|an|the)\s+/i, '')
      .replace(/^(?:给|为)(?:我|我们|我的|我们的)(?:的)?/u, '')
      .trim()
    if (next === text || !next) break
    text = next
  }
  return text
}

/**
 * Extracts a clean product name, original wish text, and neutral starter defaults
 * from a raw `--brief` file when `--product-config` was not supplied explicitly.
 */
export function deriveProductFromBrief(brief) {
  if (typeof brief !== 'string') return null
  const lines = brief
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
  if (lines.length === 0) return null

  const headingMatch = lines[0].match(/^#{1,6}\s+(.+)$/)
  const flattened = lines
    .map(line => line.replace(/^#{1,6}\s+/, '').replace(/^[-*•]\s+/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!flattened) return null

  const briefText = cleanText(flattened, '', 240)
  const zh = isMostlyCjk(briefText)

  let derivedName = ''
  if (headingMatch?.[1]) {
    const candidate = cleanText(headingMatch[1], '', 40)
    if (candidate && candidate.toLowerCase() !== 'launch studio') derivedName = candidate
  }
  if (!derivedName) {
    const quoted = briefText.match(/[「《“"]([^」》”"]{2,28})[」》”"]/)
    if (quoted?.[1] && quoted[1].toLowerCase() !== 'launch studio') {
      derivedName = quoted[1].trim()
    }
  }
  if (!derivedName) {
    const rawFirstClause = briefText.split(/[。！？!?\n；;，,—–:：]/)[0]
    const firstClause = stripWishLeadIn(rawFirstClause)
      .replace(/(?:不(?:需要|要|用|想)|无(?:需|须)|免|不要|别做).*$/u, '')
      .replace(/\b(?:no|without|don['’]t\s+need|skip)\s+(?:login|sign[ -]?up|payment|ai|video).*$/i, '')
      .trim()
    if (zh) {
      derivedName = firstClause.slice(0, 14).replace(/[的与和及、:：]+$/, '').trim()
    } else {
      const tokens = firstClause.split(/\s+/).filter(Boolean).slice(0, 4)
      while (tokens.length > 1) {
        const last = tokens[tokens.length - 1].toLowerCase().replace(/[,:;.-]+$/, '')
        if (!TRAILING_DANGLING_WORDS.has(last)) break
        tokens.pop()
      }
      const trimmedWords = tokens.join(' ').slice(0, 36).replace(/[,:;.-]+$/, '').trim()
      derivedName = trimmedWords ? toNaturalEnglishTitle(trimmedWords) : ''
    }
  }
  if (!derivedName || derivedName.toLowerCase() === 'launch studio') {
    derivedName = zh ? '我的产品' : 'My Product'
  }

  // Keep raw user wish strictly in `brief` (dev-only building page); NEVER copy raw
  // prompt instructions ("我想做一个...不要登录") or placeholder cards ("目标用户"/"上线准备")
  // into public SEO tagline or marketing cards.
  const publicTagline = zh
    ? `围绕「${derivedName}」打造的轻量 Web 产品。`
    : `A focused web product built for ${derivedName}.`

  return {
    name: derivedName,
    tagline: publicTagline,
    brief: briefText,
    briefDerived: true,
    audience: zh ? '核心访客' : 'Everyday users',
    primaryAction: zh ? '开始体验' : 'Get started',
    layout: 'tool',
    examples: [],
  }
}

function normalizeExamples(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_PRODUCT.examples.map(item => ({ ...item }))
  const out = []
  for (const item of raw.slice(0, 6)) {
    if (typeof item === 'string' && item.trim()) {
      const text = item.trim().slice(0, 240)
      out.push({ tag: 'Example', title: text.slice(0, 48), prompt: text })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const title = cleanText(item.title, '', 80)
    const prompt = cleanText(item.prompt ?? item.description, title, 320)
    if (!title && !prompt) continue
    out.push({
      tag: cleanText(item.tag ?? item.category, 'Example', 36),
      title: title || prompt.slice(0, 48),
      prompt: prompt || title,
    })
  }
  return out.length > 0 ? out : DEFAULT_PRODUCT.examples.map(item => ({ ...item }))
}

/**
 * Parses `--product-config <json-string | file-path>` into a raw config object.
 */
export function loadProductConfigArg(rawArg) {
  if (!rawArg || typeof rawArg !== 'string') return null
  const trimmed = rawArg.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('{')) {
    return JSON.parse(trimmed)
  }
  const filePath = resolve(trimmed)
  if (!existsSync(filePath)) {
    throw new Error(`Product config file not found: ${rawArg}`)
  }
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

/**
 * Builds the normalized `product.config.json` document from optional user config,
 * brief-inferred color mode, and optional design preset override.
 */
export function buildProductConfig({
  input = null,
  briefText = null,
  briefColorMode = null,
  designPreset = null,
  designMode = null,
} = {}) {
  const derived = briefText ? deriveProductFromBrief(briefText) : null
  const raw = input && typeof input === 'object' ? input : {}
  const rawTheme = raw.theme && typeof raw.theme === 'object' ? raw.theme : {}
  const explicitColorMode =
    rawTheme.colorMode ?? rawTheme.mode ?? raw.colorMode ?? null
  const colorMode = ['light', 'dark', 'system'].includes(explicitColorMode)
    ? explicitColorMode
    : ['light', 'dark', 'system'].includes(briefColorMode)
      ? briefColorMode
      : ['light', 'dark', 'system'].includes(designMode)
        ? designMode
        : DEFAULT_PRODUCT.theme.colorMode

  const preset = cleanText(
    designPreset || rawTheme.preset || (typeof raw.theme === 'string' ? raw.theme : ''),
    DEFAULT_PRODUCT.theme.preset,
    64,
  )

  const brief = cleanText(raw.brief ?? derived?.brief, '', 240)
  const fallbackName = derived?.name ?? DEFAULT_PRODUCT.name
  const fallbackTagline = derived?.tagline ?? DEFAULT_PRODUCT.tagline
  const fallbackAudience = derived?.audience ?? DEFAULT_PRODUCT.audience
  const fallbackPrimaryAction = derived?.primaryAction ?? DEFAULT_PRODUCT.primaryAction
  const fallbackLayout = derived?.layout ?? DEFAULT_PRODUCT.layout
  const hasExplicitExamples = Array.isArray(raw.examples) && raw.examples.length > 0
  const briefDerived = Boolean(!input && derived?.briefDerived)
  const rawExamples = hasExplicitExamples ? raw.examples : derived?.examples

  return {
    name: cleanText(raw.name, fallbackName, 80),
    tagline: cleanText(raw.tagline, fallbackTagline, 240),
    ...(brief ? { brief } : {}),
    ...(briefDerived ? { briefDerived: true } : {}),
    audience: cleanText(raw.audience, fallbackAudience, 120),
    primaryAction: cleanText(raw.primaryAction, fallbackPrimaryAction, 48),
    layout: cleanText(raw.layout, fallbackLayout, 32),
    examples: briefDerived && !hasExplicitExamples ? [] : normalizeExamples(rawExamples),
    theme: {
      preset,
      colorMode,
    },
  }
}

export function isCustomProductConfig(config) {
  if (!config || typeof config !== 'object') return false
  if (typeof config.brief === 'string' && config.brief.trim()) return true
  if (config.name !== DEFAULT_PRODUCT.name) return true
  if (config.tagline !== DEFAULT_PRODUCT.tagline) return true
  if (config.audience !== DEFAULT_PRODUCT.audience) return true
  if (config.primaryAction !== DEFAULT_PRODUCT.primaryAction) return true
  if (config.theme?.colorMode && config.theme.colorMode !== DEFAULT_PRODUCT.theme.colorMode) return true
  if (config.theme?.preset && config.theme.preset !== DEFAULT_PRODUCT.theme.preset) return true
  const first = config.examples?.[0]?.title
  return Boolean(first && first !== DEFAULT_PRODUCT.examples[0].title)
}
