import type { Locale } from '../i18n'
import {
  catalogHasCreditsOrSubscriptions,
  formatRefundDays,
  formatRefundProcessingDays,
  isValidIsoDateString,
  resolveLocalizedJurisdiction,
  resolveRefundPolicyType,
  sanitizePositiveDays,
  type LegalProductType,
  type PublicLegalConfig,
} from './config.ts'
import { buildGermanDoc } from './locales/de.ts'
import { buildEnglishDoc } from './locales/en.ts'
import { buildSpanishDoc } from './locales/es.ts'
import { buildFrenchDoc } from './locales/fr.ts'
import { buildJapaneseDoc } from './locales/ja.ts'
import { buildKoreanDoc } from './locales/ko.ts'
import { buildPortugueseDoc } from './locales/pt.ts'
import type {
  LegalDocumentCopy,
  LegalDocumentKind,
  LegalLocaleBuilder,
  LegalSection,
  ResolvedLegalFields,
} from './locales/types.ts'
import { buildChineseDoc } from './locales/zh.ts'

export {
  catalogHasCreditsOrSubscriptions,
  resolveRefundPolicyType,
  type LegalDocumentCopy,
  type LegalDocumentKind,
  type LegalProductType,
  type LegalSection,
  type PublicLegalConfig,
}

export interface LegalUiCopy {
  home: string
  privacy: string
  terms: string
  refund: string
}

export interface LegalBrandVars {
  readonly brandName?: string | null
  readonly supportEmail?: string | null
  readonly hasCommerce?: boolean
  readonly hasCreditsOrSubscriptions?: boolean
  readonly legal?: PublicLegalConfig | null
  readonly isLocalPreview?: boolean
  readonly isV180Plus?: boolean
}

export const legalUi: Record<Locale, LegalUiCopy> = {
  en: {
    home: 'Back to home',
    privacy: 'Privacy Policy',
    terms: 'Terms of Service',
    refund: 'Refund Policy',
  },
  zh: {
    home: '返回首页',
    privacy: '隐私政策',
    terms: '服务条款',
    refund: '退款政策',
  },
  ja: {
    home: 'ホームに戻る',
    privacy: 'プライバシーポリシー',
    terms: '利用規約',
    refund: '返金ポリシー',
  },
  ko: {
    home: '홈으로 돌아가기',
    privacy: '개인정보 처리방침',
    terms: '서비스 이용약관',
    refund: '환불 정책',
  },
  de: {
    home: 'Zur Startseite',
    privacy: 'Datenschutzerklärung',
    terms: 'Nutzungsbedingungen',
    refund: 'Rückerstattungsrichtlinie',
  },
  fr: {
    home: 'Retour à l’accueil',
    privacy: 'Politique de confidentialité',
    terms: 'Conditions d’utilisation',
    refund: 'Politique de remboursement',
  },
  es: {
    home: 'Volver al inicio',
    privacy: 'Política de privacidad',
    terms: 'Términos del servicio',
    refund: 'Política de reembolsos',
  },
  pt: {
    home: 'Voltar ao início',
    privacy: 'Política de Privacidade',
    terms: 'Termos de Serviço',
    refund: 'Política de Reembolso',
  },
}

const DEFAULT_PRODUCT_NAME: Record<Locale, string> = {
  en: 'this service',
  zh: '本服务',
  ja: '本サービス',
  ko: '본 서비스',
  de: 'dieser Dienst',
  fr: 'ce service',
  es: 'este servicio',
  pt: 'este serviço',
}

const LEGAL_BUILDERS: Record<Locale, LegalLocaleBuilder> = {
  en: buildEnglishDoc,
  zh: buildChineseDoc,
  ja: buildJapaneseDoc,
  ko: buildKoreanDoc,
  de: buildGermanDoc,
  fr: buildFrenchDoc,
  es: buildSpanishDoc,
  pt: buildPortugueseDoc,
}

function cleanField(raw: unknown, maxLen = 120): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw.replace(/[\r\n]+/g, ' ').replace(/[\x00-\x1f\x7f]/g, '').trim()
  if (!cleaned || cleaned.includes('[') || cleaned.includes(']')) return null
  return Array.from(cleaned).slice(0, maxLen).join('')
}

function resolveFields(locale: Locale, vars?: LegalBrandVars): ResolvedLegalFields {
  const defaultProduct = DEFAULT_PRODUCT_NAME[locale] ?? DEFAULT_PRODUCT_NAME.en
  const product = cleanField(vars?.brandName, 80) ?? defaultProduct
  const entity = cleanField(vars?.legal?.legalEntity, 120) ?? product
  const email = cleanField(vars?.supportEmail, 254)
  const rawEffectiveDate = vars?.legal?.effectiveDate
  const effectiveDate = isValidIsoDateString(rawEffectiveDate) ? rawEffectiveDate.trim() : null
  const jurisdiction =
    resolveLocalizedJurisdiction(vars?.legal?.jurisdiction, locale, 120) ??
    resolveLocalizedJurisdiction(vars?.legal?.governingJurisdiction, locale, 120)
  const refundDays = sanitizePositiveDays(vars?.legal?.refundDays)
  const refundProcessingDays = sanitizePositiveDays(vars?.legal?.refundProcessingDays)
  const refundWindow =
    refundDays !== null
      ? formatRefundDays(locale, refundDays)
      : cleanField(vars?.legal?.refundWindow, 64)
  const refundProcessingWindow =
    refundProcessingDays !== null
      ? formatRefundProcessingDays(locale, refundProcessingDays)
      : cleanField(vars?.legal?.refundProcessingWindow, 64)
  return {
    product,
    entity,
    email,
    effectiveDate,
    jurisdiction,
    refundWindow,
    refundProcessingWindow,
    hasCommerce: vars?.hasCommerce === true,
    hasCreditsOrSubscriptions: vars?.hasCreditsOrSubscriptions === true,
    productType: resolveRefundPolicyType(vars),
    isLocalPreview: vars?.isLocalPreview === true,
  }
}

export function getLegalDocument(locale: Locale, kind: LegalDocumentKind, vars?: LegalBrandVars): LegalDocumentCopy {
  const builder = LEGAL_BUILDERS[locale] ?? buildEnglishDoc
  const effectiveLocale: Locale = locale in LEGAL_BUILDERS ? locale : 'en'
  const fields = resolveFields(effectiveLocale, vars)
  return builder(kind, fields)
}
