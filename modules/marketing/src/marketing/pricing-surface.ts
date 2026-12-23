import type { Locale } from '../i18n'

interface PricingSurfaceLocale {
  readonly freePricingBadge: string
  readonly freePricingTitle: string
  readonly freePricingBody: string
  readonly freePricingCta: string
  readonly pendingPricingBadge: string
  readonly pendingPricingTitle: string
  readonly pendingPricingBody: string
  readonly pendingPricingCta: string
}

const PRICING_SURFACE_COPY: Record<Locale, PricingSurfaceLocale> = {
  en: {
    freePricingBadge: 'Free Access',
    freePricingTitle: 'Free to use',
    freePricingBody: 'No paid plans are required for this site right now. Jump straight in or join the waitlist for future updates.',
    freePricingCta: 'Get started',
    pendingPricingBadge: 'Plans Coming Soon',
    pendingPricingTitle: 'Pricing details are being finalized',
    pendingPricingBody: 'Online checkout is not turned on yet. Join the waitlist and we will notify you as soon as plans open.',
    pendingPricingCta: 'Join Waitlist',
  },
  zh: {
    freePricingBadge: '免费开放',
    freePricingTitle: '当前免费使用',
    freePricingBody: '本站目前无需付费即可直接使用。你可以立刻开始体验，或加入候补名单关注后续动态。',
    freePricingCta: '立即体验',
    pendingPricingBadge: '方案筹备中',
    pendingPricingTitle: '正式方案即将公布',
    pendingPricingBody: '在线收款尚未开启。欢迎先加入候补名单，方案上线后我们将第一时间通知你。',
    pendingPricingCta: '加入候补名单',
  },
  ja: {
    freePricingBadge: '無料利用',
    freePricingTitle: '現在無料でご利用いただけます',
    freePricingBody: '現在、有料プランなしでそのまま利用できます。すぐに試すか、今後の更新通知にご登録ください。',
    freePricingCta: 'はじめる',
    pendingPricingBadge: '準備中',
    pendingPricingTitle: '料金プランを準備中です',
    pendingPricingBody: 'オンライン決済はまだ開始されていません。ウェイトリスト登録で公開時にお知らせします。',
    pendingPricingCta: 'ウェイトリストに登録',
  },
  ko: {
    freePricingBadge: '무료 이용',
    freePricingTitle: '현재 무료로 이용 가능합니다',
    freePricingBody: '지금은 별도의 유료 요금제 없이 바로 사용할 수 있습니다.',
    freePricingCta: '시작하기',
    pendingPricingBadge: '요금제 준비 중',
    pendingPricingTitle: '요금제를 준비하고 있습니다',
    pendingPricingBody: '온라인 결제가 아직 열리지 않았습니다. 대기 명단에 등록하시면 오픈 시 알려드립니다.',
    pendingPricingCta: '대기 명단 등록',
  },
  de: {
    freePricingBadge: 'Kostenlos',
    freePricingTitle: 'Derzeit kostenlos nutzbar',
    freePricingBody: 'Für diese Website sind aktuell keine kostenpflichtigen Tarife erforderlich.',
    freePricingCta: 'Jetzt starten',
    pendingPricingBadge: 'Tarife in Vorbereitung',
    pendingPricingTitle: 'Preise werden noch festgelegt',
    pendingPricingBody: 'Der Online-Checkout ist noch nicht aktiv. Trag dich auf die Warteliste ein, um beim Start informiert zu werden.',
    pendingPricingCta: 'Zur Warteliste',
  },
  fr: {
    freePricingBadge: 'Accès gratuit',
    freePricingTitle: 'Gratuit à utiliser',
    freePricingBody: 'Aucun forfait payant n’est requis actuellement sur ce site.',
    freePricingCta: 'Commencer',
    pendingPricingBadge: 'Offres bientôt disponibles',
    pendingPricingTitle: 'Tarifs en cours de finalisation',
    pendingPricingBody: 'Le paiement en ligne n’est pas encore ouvert. Rejoignez la liste d’attente pour être prévenu.',
    pendingPricingCta: 'Rejoindre la liste d’attente',
  },
  es: {
    freePricingBadge: 'Acceso gratuito',
    freePricingTitle: 'Uso gratuito',
    freePricingBody: 'Este sitio no requiere planes de pago en este momento.',
    freePricingCta: 'Comenzar',
    pendingPricingBadge: 'Planes próximamente',
    pendingPricingTitle: 'Estamos preparando los planes',
    pendingPricingBody: 'El pago en línea aún no está activo. Únete a la lista de espera para recibir aviso cuando abra.',
    pendingPricingCta: 'Unirme a la lista de espera',
  },
  pt: {
    freePricingBadge: 'Acesso gratuito',
    freePricingTitle: 'Gratuito para usar',
    freePricingBody: 'Nenhum plano pago é necessário neste site no momento.',
    freePricingCta: 'Começar',
    pendingPricingBadge: 'Planos em breve',
    pendingPricingTitle: 'Planos em preparação',
    pendingPricingBody: 'O pagamento online ainda não está ativo. Entre na lista de espera para ser avisado na abertura.',
    pendingPricingCta: 'Entrar na lista de espera',
  },
}

/**
 * Determines whether `/pricing` should render price cards (either live configured
 * offers or stock starter demo preview cards) versus a clean free/coming-soon view.
 */
export function shouldRenderPricingOfferCards({
  hasCommerce,
  catalogConfigured,
  isCustomized,
  isOfficialDemo = false,
  isLegacySite = false,
}: {
  readonly hasCommerce: boolean
  readonly catalogConfigured: boolean
  readonly isCustomized: boolean
  readonly isOfficialDemo?: boolean
  readonly isLegacySite?: boolean
}): boolean {
  if (catalogConfigured) return true
  if (isOfficialDemo) return true
  if (isLegacySite) return true
  if (!hasCommerce) return false
  if (isCustomized) return false
  return true
}

export function getNeutralPricingState(locale: Locale, { hasCommerce }: { hasCommerce: boolean }) {
  const copy = PRICING_SURFACE_COPY[locale] ?? PRICING_SURFACE_COPY.en
  if (!hasCommerce) {
    return {
      badge: copy.freePricingBadge,
      title: copy.freePricingTitle,
      body: copy.freePricingBody,
      cta: copy.freePricingCta,
      hrefKind: 'home' as const,
    }
  }
  return {
    badge: copy.pendingPricingBadge,
    title: copy.pendingPricingTitle,
    body: copy.pendingPricingBody,
    cta: copy.pendingPricingCta,
    hrefKind: 'waitlist' as const,
  }
}
