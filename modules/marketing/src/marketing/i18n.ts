import type { Locale } from '../i18n'
import { de } from './locales/de.ts'
import { en } from './locales/en.ts'
import { es } from './locales/es.ts'
import { fr } from './locales/fr.ts'
import { ja } from './locales/ja.ts'
import { ko } from './locales/ko.ts'
import { pt } from './locales/pt.ts'
import { zh } from './locales/zh.ts'
import type { MarketingCopy } from './types.ts'

export type {
  MarketingCopy,
  MarketingFaqItem,
  MarketingFeatureItem,
  MarketingStepItem,
} from './types.ts'

const marketingLocales: Record<Locale, MarketingCopy> = {
  en,
  zh,
  ja,
  ko,
  de,
  fr,
  es,
  pt,
}

const MARKETING_FIELD_DEFAULTS: Record<
  Locale,
  {
    readonly perWeek: string
    readonly perQuarter: string
    readonly perYear: string
    readonly blogEmptyNotice: string
    readonly changelogDefaultHeading: string
    readonly changelogDefaultItems: readonly string[]
  }
> = {
  en: {
    perWeek: '/ wk',
    perQuarter: '/ qtr',
    perYear: '/ yr',
    blogEmptyNotice: 'No articles have been published yet.',
    changelogDefaultHeading: '2026-12-12 · Initial Release',
    changelogDefaultItems: [
      'Launched the core product experience with multi-language support and adaptive light and dark themes.',
      'Added transparent pricing, product updates, and waitlist sign-up for early updates.',
    ],
  },
  zh: {
    perWeek: '/ 周',
    perQuarter: '/ 季',
    perYear: '/ 年',
    blogEmptyNotice: '暂无已发布的文章。',
    changelogDefaultHeading: '2026-12-12 · 首个公开版本',
    changelogDefaultItems: [
      '上线核心产品体验，支持多语言切换以及浅色与深色主题自适应。',
      '开放清晰透明的方案说明、产品更新日志与候补名单订阅。',
    ],
  },
  ja: {
    perWeek: '/ 週',
    perQuarter: '/ 四半期',
    perYear: '/ 年',
    blogEmptyNotice: '公開済みの記事はまだありません。',
    changelogDefaultHeading: '2026-12-12 · 初回公開リリース',
    changelogDefaultItems: [
      '多言語表示とライト／ダークテーマに対応したコア体験を公開しました。',
      '分かりやすい料金案内、更新履歴、ウェイトリスト登録を追加しました。',
    ],
  },
  ko: {
    perWeek: '/ 주',
    perQuarter: '/ 분기',
    perYear: '/ 년',
    blogEmptyNotice: '아직 공개된 게시글이 없습니다.',
    changelogDefaultHeading: '2026-12-12 · 첫 공개 출시',
    changelogDefaultItems: [
      '다국어 지원과 라이트/다크 테마를 갖춘 핵심 제품 경험을 공개했습니다.',
      '투명한 요금 안내, 업데이트 기록, 대기자 명단 등록 기능을 추가했습니다.',
    ],
  },
  de: {
    perWeek: '/ Wo.',
    perQuarter: '/ Quartal',
    perYear: '/ Jahr',
    blogEmptyNotice: 'Derzeit sind noch keine Artikel veröffentlicht.',
    changelogDefaultHeading: '2026-12-12 · Erste Veröffentlichung',
    changelogDefaultItems: [
      'Das Kernprodukt wurde mit Mehrsprachigkeit sowie hellem und dunklem Modus gestartet.',
      'Übersichtliche Preise, Produkt-Updates und die Anmeldung zur Warteliste wurden ergänzt.',
    ],
  },
  fr: {
    perWeek: '/ sem.',
    perQuarter: '/ trim.',
    perYear: '/ an',
    blogEmptyNotice: 'Aucun article n’a encore été publié.',
    changelogDefaultHeading: '2026-12-12 · Première version',
    changelogDefaultItems: [
      'Lancement de l’expérience principale avec prise en charge multilingue et thèmes clair et sombre.',
      'Ajout des tarifs transparents, des nouveautés produit et de l’inscription sur liste d’attente.',
    ],
  },
  es: {
    perWeek: '/ sem.',
    perQuarter: '/ trim.',
    perYear: '/ año',
    blogEmptyNotice: 'Todavía no hay artículos publicados.',
    changelogDefaultHeading: '2026-12-12 · Lanzamiento inicial',
    changelogDefaultItems: [
      'Se lanzó la experiencia principal con soporte multilingüe y temas claro y oscuro.',
      'Se añadieron precios claros, novedades del producto y registro en la lista de espera.',
    ],
  },
  pt: {
    perWeek: '/ sem.',
    perQuarter: '/ trim.',
    perYear: '/ ano',
    blogEmptyNotice: 'Nenhum artigo foi publicado ainda.',
    changelogDefaultHeading: '2026-12-12 · Lançamento inicial',
    changelogDefaultItems: [
      'Lançamos a experiência principal com suporte a vários idiomas e temas claro e escuro.',
      'Adicionamos preços transparentes, novidades do produto e inscrição na lista de espera.',
    ],
  },
}

export function applyMarketingCopyFallbacks(locale: Locale, raw: MarketingCopy): MarketingCopy {
  const defaults = MARKETING_FIELD_DEFAULTS[locale] ?? MARKETING_FIELD_DEFAULTS.en
  const perWeek =
    typeof raw.pricing?.perWeek === 'string' && raw.pricing.perWeek.trim()
      ? raw.pricing.perWeek
      : defaults.perWeek
  const perQuarter =
    typeof raw.pricing?.perQuarter === 'string' && raw.pricing.perQuarter.trim()
      ? raw.pricing.perQuarter
      : defaults.perQuarter
  const perYear =
    typeof raw.pricing?.perYear === 'string' && raw.pricing.perYear.trim()
      ? raw.pricing.perYear
      : defaults.perYear
  const blogEmptyNotice =
    typeof raw.blog?.emptyNotice === 'string' && raw.blog.emptyNotice.trim()
      ? raw.blog.emptyNotice
      : defaults.blogEmptyNotice
  const defaultEntryHeading =
    typeof raw.changelog?.defaultEntryHeading === 'string' && raw.changelog.defaultEntryHeading.trim()
      ? raw.changelog.defaultEntryHeading
      : defaults.changelogDefaultHeading
  const defaultEntryItems =
    Array.isArray(raw.changelog?.defaultEntryItems) && raw.changelog.defaultEntryItems.length > 0
      ? raw.changelog.defaultEntryItems
      : [...defaults.changelogDefaultItems]
  return {
    ...raw,
    pricing: {
      ...raw.pricing,
      perWeek,
      perQuarter,
      perYear,
    },
    blog: {
      ...raw.blog,
      emptyNotice: blogEmptyNotice,
    },
    changelog: {
      ...raw.changelog,
      defaultEntryHeading,
      defaultEntryItems,
    },
  }
}

export function marketingCopy(locale: Locale): MarketingCopy {
  return applyMarketingCopyFallbacks(locale, marketingLocales[locale] ?? en)
}
