import type { locale } from '../messages.ts'

export type SurfaceLocale = ReturnType<typeof locale>

export interface BillingSurfaceInput {
  readonly products?: readonly { kind?: string; units?: number }[]
  readonly orders?: readonly { kind?: string }[]
  readonly units?: number
  readonly subscriptions?: readonly string[]
  readonly frozenDisputeCredits?: number
  readonly hasCreditHistory?: boolean
}

export interface AccountBillingSurface {
  readonly showCredits: boolean
  readonly showSubscriptions: boolean
}

/**
 * Determines whether credit-balance and subscription UI sections should be displayed
 * based on the configured commerce catalog and the account's actual activity.
 * Products that only use deposits, bookings, or one-time purchases stay clean without
 * showing irrelevant "Available credits: 0" or "Active subscriptions: 0" cards,
 * while accounts with historical credit batches keep their credits ledger visible even at 0 balance.
 */
export function resolveAccountBillingSurface(input: BillingSurfaceInput): AccountBillingSurface {
  const products = input.products ?? []
  const orders = input.orders ?? []
  const hasCreditProducts = products.some(
    product => product.kind === 'pack' || (typeof product.units === 'number' && product.units > 0),
  )
  const hasCreditActivity =
    (typeof input.units === 'number' && input.units > 0) ||
    (typeof input.frozenDisputeCredits === 'number' && input.frozenDisputeCredits > 0) ||
    input.hasCreditHistory === true
  const showCredits = hasCreditProducts || hasCreditActivity

  const hasSubscriptionProducts = products.some(product => product.kind === 'subscription')
  const hasSubscriptionActivity =
    (input.subscriptions?.length ?? 0) > 0 || orders.some(order => order.kind === 'subscription')
  const showSubscriptions = hasSubscriptionProducts || hasSubscriptionActivity

  return { showCredits, showSubscriptions }
}

/**
 * Route-level guard for `/account/credits`: only accessible when credit packs or active
 * credit balances exist on this site. Prevents direct URL navigation from exposing credits UI
 * on sites that do not sell or use credits.
 */
export function canAccessCreditsRoute(surface: AccountBillingSurface): boolean {
  return surface.showCredits
}

/**
 * Route-level guard for `/account/redeem`: depends strictly on whether redeem codes
 * are enabled (`canRedeem`), regardless of whether paid credit packs or subscriptions
 * exist in the catalog (gift-only / promo-code sites must still let customers redeem).
 */
export function canAccessRedeemRoute({
  canRedeem,
}: {
  readonly canRedeem: boolean
  readonly surface?: AccountBillingSurface
}): boolean {
  return Boolean(canRedeem)
}

export interface NeutralAccountCopy {
  readonly navGroupOrders: string
  readonly navOrders: string
  readonly overviewSubtitle: string
  readonly billingSubtitle: string
  readonly quickOrders: string
  readonly availableOptions: string
  readonly accountNav: string
  readonly backToHome: string
  readonly ordersMetric: string
  readonly ordersHint: string
}

const NEUTRAL_COPY: Record<SurfaceLocale, NeutralAccountCopy> = {
  en: {
    navGroupOrders: 'Orders',
    navOrders: 'Orders',
    overviewSubtitle: 'View your orders, sign-in security, and profile settings.',
    billingSubtitle: 'Review your orders, payment history, and official receipts.',
    quickOrders: 'View orders & receipts',
    availableOptions: 'Available options',
    accountNav: 'Account',
    backToHome: 'Home',
    ordersMetric: 'Orders',
    ordersHint: 'Recent orders and payment records',
  },
  zh: {
    navGroupOrders: '订单记录',
    navOrders: '订单记录',
    overviewSubtitle: '查看订单与付款记录、个人资料与账号安全设置。',
    billingSubtitle: '查看你的订单详情、付款记录与正式收据。',
    quickOrders: '查看订单与付款记录',
    availableOptions: '可选服务与项目',
    accountNav: '我的账户',
    backToHome: '返回首页',
    ordersMetric: '订单记录',
    ordersHint: '最近的订单与付款记录',
  },
  ja: {
    navGroupOrders: '注文履歴',
    navOrders: '注文履歴',
    overviewSubtitle: '注文履歴、セキュリティ、プロフィール設定を確認できます。',
    billingSubtitle: '注文詳細、支払い履歴、領収書を確認できます。',
    quickOrders: '注文と領収書を確認',
    availableOptions: '利用可能なオプション',
    accountNav: 'アカウント',
    backToHome: 'ホームに戻る',
    ordersMetric: '注文数',
    ordersHint: '最近の注文と支払い記録',
  },
  ko: {
    navGroupOrders: '주문 내역',
    navOrders: '주문 내역',
    overviewSubtitle: '주문 내역, 로그인 보안 및 프로필 설정을 확인하세요.',
    billingSubtitle: '주문 상세 정보, 결제 내역 및 공식 영수증을 확인하세요.',
    quickOrders: '주문 및 영수증 보기',
    availableOptions: '이용 가능한 옵션',
    accountNav: '내 계정',
    backToHome: '홈으로',
    ordersMetric: '주문 내역',
    ordersHint: '최근 주문 및 결제 기록',
  },
  de: {
    navGroupOrders: 'Bestellungen',
    navOrders: 'Bestellungen',
    overviewSubtitle: 'Bestellungen, Anmeldesicherheit und Profileinstellungen im Überblick.',
    billingSubtitle: 'Bestellungen, Zahlungsverlauf und offizielle Belege einsehen.',
    quickOrders: 'Bestellungen & Belege ansehen',
    availableOptions: 'Verfügbare Optionen',
    accountNav: 'Konto',
    backToHome: 'Startseite',
    ordersMetric: 'Bestellungen',
    ordersHint: 'Aktuelle Bestellungen und Zahlungen',
  },
  fr: {
    navGroupOrders: 'Commandes',
    navOrders: 'Commandes',
    overviewSubtitle: 'Consultez vos commandes, votre sécurité et vos paramètres de profil.',
    billingSubtitle: 'Consultez vos commandes, votre historique de paiements et vos reçus.',
    quickOrders: 'Voir commandes et reçus',
    availableOptions: 'Options disponibles',
    accountNav: 'Mon compte',
    backToHome: 'Accueil',
    ordersMetric: 'Commandes',
    ordersHint: 'Commandes et paiements récents',
  },
  es: {
    navGroupOrders: 'Pedidos',
    navOrders: 'Pedidos',
    overviewSubtitle: 'Consulta tus pedidos, la seguridad de acceso y tu perfil.',
    billingSubtitle: 'Revisa tus pedidos, el historial de pagos y los recibos oficiales.',
    quickOrders: 'Ver pedidos y recibos',
    availableOptions: 'Opciones disponibles',
    accountNav: 'Mi cuenta',
    backToHome: 'Inicio',
    ordersMetric: 'Pedidos',
    ordersHint: 'Pedidos y pagos recientes',
  },
  pt: {
    navGroupOrders: 'Pedidos',
    navOrders: 'Pedidos',
    overviewSubtitle: 'Veja seus pedidos, segurança de acesso e configurações de perfil.',
    billingSubtitle: 'Consulte seus pedidos, histórico de pagamentos e recibos oficiais.',
    quickOrders: 'Ver pedidos e recibos',
    availableOptions: 'Opções disponíveis',
    accountNav: 'Minha conta',
    backToHome: 'Início',
    ordersMetric: 'Pedidos',
    ordersHint: 'Pedidos e pagamentos recentes',
  },
}

export function getNeutralAccountCopy(lang: SurfaceLocale): NeutralAccountCopy {
  return NEUTRAL_COPY[lang] ?? NEUTRAL_COPY.en
}
