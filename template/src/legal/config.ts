/**
 * Shared legal configuration types and helpers decoupled from `src/legal/content.ts`.
 * Keeping new v1.7.0+ exports here ensures legacy sites that retain their owner-edited
 * `src/legal/content.ts` upgrade and build with zero missing-export errors.
 */

export type LocalizedTextInput = string | Readonly<Partial<Record<string, string>>>

export type LegalProductType = 'digital' | 'physical' | 'booking' | 'credits' | 'general'

const ALLOWED_PRODUCT_TYPES: ReadonlySet<LegalProductType> = new Set([
  'digital',
  'physical',
  'booking',
  'credits',
  'general',
])

export function sanitizeLegalProductType(raw: unknown): LegalProductType | null {
  if (typeof raw !== 'string') return null
  const normalized = raw.trim().toLowerCase() as LegalProductType
  return ALLOWED_PRODUCT_TYPES.has(normalized) ? normalized : null
}

export interface PublicLegalConfig {
  readonly legalEntity?: string | null
  readonly effectiveDate?: string | null
  readonly jurisdiction?: LocalizedTextInput | null
  readonly governingJurisdiction?: LocalizedTextInput | null
  readonly refundDays?: number | null
  readonly refundProcessingDays?: number | null
  readonly refundWindow?: string | null
  readonly refundProcessingWindow?: string | null
  readonly productType?: LegalProductType | null
}

export interface LegalDocumentCallVars {
  readonly brandName?: string | null
  readonly supportEmail?: string | null
  readonly legal?: PublicLegalConfig | null
  readonly hasCommerce?: boolean
  readonly hasCreditsOrSubscriptions?: boolean
  readonly isLocalPreview?: boolean
  readonly isV180Plus?: boolean
}

/**
 * Resolves the refund policy template category:
 * 1. Explicit valid `legal.productType` always takes precedence.
 * 2. Subscriptions or credit packs use `'credits'`.
 * 3. Legacy sites (`!isV180Plus`) keep `'general'` for strict zero-drift upgrades.
 * 4. New v1.8.0+ non-credit sites default to `'digital'` (no appointment/reschedule wording).
 */
export function resolveRefundPolicyType(vars?: LegalDocumentCallVars | null): LegalProductType {
  const explicit = sanitizeLegalProductType(vars?.legal?.productType)
  if (explicit) return explicit
  if (vars?.hasCreditsOrSubscriptions === true) return 'credits'
  return vars?.isV180Plus === true ? 'digital' : 'general'
}

/**
 * Calls `getLegalDocument` safely across both modern (3-argument) and legacy v1.1.x
 * (2-argument) owner-retained `src/legal/content.ts` files without TypeScript arity errors.
 */
export function invokeLegalDocument<L extends string, K extends string, R>(
  fn: (locale: L, kind: K, ...rest: never[]) => R,
  locale: L,
  kind: K,
  vars?: LegalDocumentCallVars,
): R {
  const callable = fn as (locale: L, kind: K, vars?: LegalDocumentCallVars) => R
  return vars === undefined ? callable(locale, kind) : callable(locale, kind, vars)
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const ALLOWED_JURISDICTION_LOCALES = new Set(['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt'])

function cleanSingleLine(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw.replace(/[\r\n]+/g, ' ').replace(/[\x00-\x1f\x7f]/g, '').trim()
  if (!cleaned || cleaned.includes('[') || cleaned.includes(']')) return null
  return Array.from(cleaned).slice(0, maxLen).join('')
}

/**
 * Validates a strict `YYYY-MM-DD` calendar date string (e.g. `"2026-12-28"`).
 */
export function isValidIsoDateString(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  const match = ISO_DATE_RE.exec(trimmed)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const dt = new Date(Date.UTC(year, month - 1, day))
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day
}

/**
 * Parses a positive whole number of days (`1..365`) for refund eligibility or processing windows.
 */
export function sanitizePositiveDays(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 365) return null
  return raw
}

/**
 * Sanitizes a jurisdiction field accepting either a single string or a per-locale object
 * (e.g. `{ en: "California, USA", zh: "美国加利福尼亚州" }`).
 */
export function sanitizeJurisdiction(raw: unknown, maxLen = 120): LocalizedTextInput | null {
  if (typeof raw === 'string') {
    return cleanSingleLine(raw, maxLen)
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim().toLowerCase()
    if (!ALLOWED_JURISDICTION_LOCALES.has(key)) continue
    const val = cleanSingleLine(v, maxLen)
    if (val) out[key] = val
  }
  return Object.keys(out).length > 0 ? out : null
}

/**
 * Resolves a single string or per-locale jurisdiction map for the requested locale,
 * falling back to `en` and then the first available entry.
 */
export function resolveLocalizedJurisdiction(
  input: LocalizedTextInput | null | undefined,
  locale: string,
  maxLen = 120,
): string | null {
  if (typeof input === 'string') {
    return cleanSingleLine(input, maxLen)
  }
  if (!input || typeof input !== 'object') return null
  const normalized = locale.trim().toLowerCase()
  const direct = cleanSingleLine(input[normalized], maxLen)
  if (direct) return direct
  const english = cleanSingleLine(input.en, maxLen)
  if (english) return english
  for (const val of Object.values(input)) {
    const cleaned = cleanSingleLine(val, maxLen)
    if (cleaned) return cleaned
  }
  return null
}

/**
 * Formats a numeric refund eligibility window (`refundDays`) with the proper unit in all 8 locales.
 */
export function formatRefundDays(locale: string, days: number): string {
  const n = Math.max(1, Math.trunc(days))
  switch (locale.trim().toLowerCase()) {
    case 'zh':
      return `${n} 天`
    case 'ja':
      return `${n} 日`
    case 'ko':
      return `${n}일`
    case 'de':
      return n === 1 ? '1 Tag' : `${n} Tage`
    case 'fr':
      return n === 1 ? '1 jour' : `${n} jours`
    case 'es':
      return n === 1 ? '1 día' : `${n} días`
    case 'pt':
      return n === 1 ? '1 dia' : `${n} dias`
    default:
      return n === 1 ? '1 day' : `${n} days`
  }
}

/**
 * Formats a numeric refund processing window (`refundProcessingDays`) with the proper unit in all 8 locales.
 */
export function formatRefundProcessingDays(locale: string, days: number): string {
  const n = Math.max(1, Math.trunc(days))
  switch (locale.trim().toLowerCase()) {
    case 'zh':
      return `${n} 个工作日`
    case 'ja':
      return `${n} 営業日`
    case 'ko':
      return `${n}영업일`
    case 'de':
      return n === 1 ? '1 Werktag' : `${n} Werktage`
    case 'fr':
      return n === 1 ? '1 jour ouvré' : `${n} jours ouvrés`
    case 'es':
      return n === 1 ? '1 día hábil' : `${n} días hábiles`
    case 'pt':
      return n === 1 ? '1 dia útil' : `${n} dias úteis`
    default:
      return n === 1 ? '1 business day' : `${n} business days`
  }
}

/**
 * Sanitizes a raw `site.config.json` `legal` object for safe public serialization and hydration.
 * Supports both the canonical v1.7.0 schema (`jurisdiction`, `refundDays`, `refundProcessingDays`,
 * `effectiveDate` in `YYYY-MM-DD`) and backward-compatible string aliases.
 */
export function sanitizePublicLegalConfig(raw: unknown): PublicLegalConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const rec = raw as Record<string, unknown>
  const legalEntity = cleanSingleLine(rec.legalEntity, 120)
  const rawEffectiveDate = typeof rec.effectiveDate === 'string' ? rec.effectiveDate.trim() : ''
  const effectiveDate = isValidIsoDateString(rawEffectiveDate) ? rawEffectiveDate : null
  const jurisdiction = sanitizeJurisdiction(rec.jurisdiction, 120)
  const governingJurisdiction = sanitizeJurisdiction(rec.governingJurisdiction, 120)
  const refundDays = sanitizePositiveDays(rec.refundDays)
  const refundProcessingDays = sanitizePositiveDays(rec.refundProcessingDays)
  const refundWindow = cleanSingleLine(rec.refundWindow, 64)
  const refundProcessingWindow = cleanSingleLine(rec.refundProcessingWindow, 64)
  const productType = sanitizeLegalProductType(rec.productType)
  if (
    !legalEntity &&
    !effectiveDate &&
    !jurisdiction &&
    !governingJurisdiction &&
    refundDays === null &&
    refundProcessingDays === null &&
    !refundWindow &&
    !refundProcessingWindow &&
    !productType
  ) {
    return undefined
  }
  return {
    ...(legalEntity ? { legalEntity } : {}),
    ...(effectiveDate ? { effectiveDate } : {}),
    ...(jurisdiction ? { jurisdiction } : {}),
    ...(governingJurisdiction ? { governingJurisdiction } : {}),
    ...(refundDays !== null ? { refundDays } : {}),
    ...(refundProcessingDays !== null ? { refundProcessingDays } : {}),
    ...(refundWindow ? { refundWindow } : {}),
    ...(refundProcessingWindow ? { refundProcessingWindow } : {}),
    ...(productType ? { productType } : {}),
  }
}

interface CatalogProductLike {
  readonly kind?: unknown
  readonly units?: unknown
}

/**
 * Determines whether a configured commerce catalog sells recurring subscriptions
 * or credit packs (any product with `kind === 'subscription'`, `kind === 'pack'`,
 * or positive credit `units > 0`). One-time-only catalogs and empty catalogs return `false`.
 */
export function catalogHasCreditsOrSubscriptions(catalog: unknown): boolean {
  let parsed = catalog
  if (typeof parsed === 'string') {
    const trimmed = parsed.trim()
    if (!trimmed) return false
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return false
    }
  }
  const products: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { products?: unknown }).products)
      ? ((parsed as { products: unknown[] }).products)
      : []
  return products.some(entry => {
    if (!entry || typeof entry !== 'object') return false
    const product = entry as CatalogProductLike
    const kind = typeof product.kind === 'string' ? product.kind.trim().toLowerCase() : ''
    if (kind === 'subscription' || kind === 'pack') return true
    const units = typeof product.units === 'number' ? product.units : Number(product.units)
    return Number.isFinite(units) && units > 0
  })
}
