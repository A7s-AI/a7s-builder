import type { Locale } from '../i18n'
import { getNeutralPricingState, shouldRenderPricingOfferCards } from './pricing-surface.ts'
import type { MarketingCopy } from './types'

export { getNeutralPricingState, shouldRenderPricingOfferCards }

export interface LandingProductInput {
  readonly name: string
  readonly tagline: string
  readonly brief?: string
  readonly briefDerived?: boolean
  readonly audience: string
  readonly primaryAction: string
  readonly examples: readonly { readonly tag: string; readonly title: string; readonly prompt: string }[]
}

const BRIEF_PLACEHOLDER_CARD_RE = /^(?:核心场景|用户视角|上线准备|目标用户|Core flow|Customer view|Launch ready|Your target users)$/i

function isSafePublicExample(
  item: { readonly tag: string; readonly title: string; readonly prompt: string },
  rawBrief?: string,
): boolean {
  if (!item?.title?.trim() || !item?.prompt?.trim()) return false
  if (BRIEF_PLACEHOLDER_CARD_RE.test(item.tag?.trim() ?? '')) return false
  if (BRIEF_PLACEHOLDER_CARD_RE.test(item.title.trim())) return false
  const brief = rawBrief?.trim()
  if (brief && item.prompt.trim() === brief) return false
  return true
}

function isSafePublicTagline(tagline: string, rawBrief?: string): boolean {
  const cleaned = tagline.trim()
  if (!cleaned) return false
  if (cleaned === 'Turn a short product description into a poster, narrated 15-second film, and shareable launch kit.') {
    return false
  }
  const brief = rawBrief?.trim()
  if (brief && cleaned === brief) return false
  if (/^(?:帮我|我想|我要|请帮我|build me|help me)\b/i.test(cleaned)) return false
  return true
}

function isCustomizedProductInput(product: LandingProductInput): boolean {
  const name = typeof product?.name === 'string' ? product.name.trim() : ''
  const tagline = typeof product?.tagline === 'string' ? product.tagline.trim() : ''
  return Boolean(
    (name && name !== 'Launch Studio') ||
    (tagline &&
      tagline !== 'Turn a short product description into a poster, narrated 15-second film, and shareable launch kit.'),
  )
}

interface NeutralLandingLocale {
  featuresTitle: string
  featuresSubtitle: string
  featureGlobalTitle: string
  featureGlobalDesc: string
  featureFocusedTitle: string
  featureFocusedDesc: string
  featurePrivacyTitle: string
  featurePrivacyDesc: string
  featureAccountTitle: string
  featureAccountDesc: string
  featureFastTitle: string
  featureFastDesc: string
  workflowTitle: string
  workflowSubtitle: string
  steps: readonly [
    { step: string; title: string; description: string },
    { step: string; title: string; description: string },
    { step: string; title: string; description: string },
  ]
  faq: readonly { q: string; a: string }[]
  ctaTitle: string
  ctaSubtitle: string
}

const NEUTRAL_COPY: Record<Locale, NeutralLandingLocale> = {
  en: {
    featuresTitle: 'Designed for clarity and everyday reliability',
    featuresSubtitle: 'Focused workflows built around what your visitors actually come here to do.',
    featureGlobalTitle: 'Built for 8 Languages',
    featureGlobalDesc: 'Switch smoothly across eight languages with adaptive light and dark themes.',
    featureFocusedTitle: 'Clear Core Experience',
    featureFocusedDesc: 'Direct, uncluttered screens tailored to your main workflow without extra distractions.',
    featurePrivacyTitle: 'Private by Design',
    featurePrivacyDesc: 'Your requests and preferences stay scoped cleanly with transparent policies.',
    featureAccountTitle: 'Straightforward Orders & Accounts',
    featureAccountDesc: 'Sign in cleanly to manage your profile, orders, and access in one place.',
    featureFastTitle: 'Instant Edge Delivery',
    featureFastDesc: 'Fast page loads and responsive layouts across desktop and mobile devices.',
    workflowTitle: 'How it works in three simple steps',
    workflowSubtitle: 'Start right away with zero clutter and clear next actions.',
    steps: [
      { step: '01', title: 'Choose what you need', description: 'Pick an option or enter your details to get started in seconds.' },
      { step: '02', title: 'Review the details', description: 'Check everything clearly in one place before confirming.' },
      { step: '03', title: 'Complete & stay updated', description: 'Finish your action and return anytime to review your history.' },
    ],
    faq: [
      { q: 'How do I get started?', a: 'Use the primary action button on this page to begin right away.' },
      { q: 'Does it work on mobile and desktop?', a: 'Yes. Every screen adapts cleanly to phones, tablets, and desktop displays.' },
      { q: 'How can I stay updated on new releases?', a: 'Join the waitlist or check the changelog anytime for the latest updates.' },
    ],
    ctaTitle: 'Ready to get started?',
    ctaSubtitle: 'Explore the experience right now or join the waitlist for upcoming updates.',
  },
  zh: {
    featuresTitle: '克制清晰、开箱即用的产品体验',
    featuresSubtitle: '围绕核心使用场景打磨每一步细节，去掉多余干扰。',
    featureGlobalTitle: '原生支持 8 种语言',
    featureGlobalDesc: '支持 8 种主流语言与浅色/深色主题自适应切换，随时舒适浏览。',
    featureFocusedTitle: '聚焦核心流程',
    featureFocusedDesc: '界面清晰简洁，引导访客直达核心操作，减少多余步骤。',
    featurePrivacyTitle: '安全与隐私守护',
    featurePrivacyDesc: '清晰透明的服务条款与隐私政策，稳妥保护用户数据与操作记录。',
    featureAccountTitle: '清晰的账户与订单管理',
    featureAccountDesc: '在一个地方随时查看个人资料、历史订单与服务状态。',
    featureFastTitle: '多端流畅访问',
    featureFastDesc: '针对手机、平板与桌面端精心适配，页面打开迅捷流畅。',
    workflowTitle: '三步轻松完成核心体验',
    workflowSubtitle: '流程透明直观，打开页面即可开始。',
    steps: [
      { step: '01', title: '明确你的需求', description: '进入首页选择适合的选项或填写你的具体要求。' },
      { step: '02', title: '核对关键信息', description: '在提交前同屏确认所有细节，一目了然。' },
      { step: '03', title: '完成并随时回看', description: '顺利完成操作，并可随时查看最新状态与记录。' },
    ],
    faq: [
      { q: '如何开始体验？', a: '点击页面上的主操作按钮即可立即开始，无需复杂准备。' },
      { q: '支持手机端和暗色模式吗？', a: '支持。所有页面均已适配手机端与浅色/深色主题，自动跟随系统偏好。' },
      { q: '如何获取后续更新通知？', a: '你可以加入候补名单，或随时查看更新日志了解最新进展。' },
    ],
    ctaTitle: '准备好开始体验了吗？',
    ctaSubtitle: '立即开始使用，或加入候补名单第一时间接收后续更新。',
  },
  ja: {
    featuresTitle: 'わかりやすく信頼できる体験設計',
    featuresSubtitle: '本当に必要な流れに集中し、迷わず使えるインターフェースに整えました。',
    featureGlobalTitle: '8言語とライト/ダーク対応',
    featureGlobalDesc: '8言語の切り替えとライト・ダークテーマに標準対応しています。',
    featureFocusedTitle: 'シンプルな主要フロー',
    featureFocusedDesc: '余計な装飾を省き、目的の操作へスムーズに進めます。',
    featurePrivacyTitle: 'プライバシー重視',
    featurePrivacyDesc: '明確な利用規約とプライバシー方針のもとで安心して利用できます。',
    featureAccountTitle: 'アカウントと注文を一元管理',
    featureAccountDesc: 'プロフィールや注文履歴をひとつの画面でわかりやすく確認できます。',
    featureFastTitle: 'モバイルでも快適',
    featureFastDesc: 'スマートフォンからデスクトップまで軽快に表示されます。',
    workflowTitle: '3ステップですぐに開始',
    workflowSubtitle: '迷わず進められるシンプルな手順です。',
    steps: [
      { step: '01', title: '内容を選ぶ', description: '目的に合わせてオプションを選ぶか詳細を入力します。' },
      { step: '02', title: '詳細を確認', description: '確定前に必要な情報をひと目で確認できます。' },
      { step: '03', title: '完了して管理', description: '手続きを終えた後もいつでも状況を確認できます。' },
    ],
    faq: [
      { q: 'どうやって始められますか？', a: 'ページのメインボタンからすぐに利用を始められます。' },
      { q: 'スマートフォンにも対応していますか？', a: 'はい。モバイル・タブレット・デスクトップのすべてに最適化されています。' },
      { q: '最新情報はどこで確認できますか？', a: 'ウェイトリストへの登録や変更履歴ページから確認できます。' },
    ],
    ctaTitle: 'さっそく始めてみませんか？',
    ctaSubtitle: '今すぐ体験するか、ウェイトリストに登録して最新情報を受け取りましょう。',
  },
  ko: {
    featuresTitle: '명확하고 안정적인 제품 경험',
    featuresSubtitle: '방문자가 가장 중요한 작업에 집중할 수 있도록 간결하게 구성했습니다.',
    featureGlobalTitle: '8개 언어 및 라이트/다크 지원',
    featureGlobalDesc: '8개 언어 전환과 라이트/다크 테마를 자연스럽게 지원합니다.',
    featureFocusedTitle: '핵심 흐름에 집중',
    featureFocusedDesc: '불필요한 요소 없이 핵심 동작으로 바로 이어집니다.',
    featurePrivacyTitle: '투명한 개인정보 보호',
    featurePrivacyDesc: '명확한 약관과 개인정보 처리방침으로 안전하게 운영됩니다.',
    featureAccountTitle: '간편한 계정 및 주문 관리',
    featureAccountDesc: '프로필과 주문 내역을 한곳에서 깔끔하게 관리할 수 있습니다.',
    featureFastTitle: '모든 기기에서 빠른 반응',
    featureFastDesc: '모바일과 데스크톱 어디서나 쾌적하게 이용할 수 있습니다.',
    workflowTitle: '세 단계로 간편하게 시작',
    workflowSubtitle: '복잡한 절차 없이 바로 이용해 보세요.',
    steps: [
      { step: '01', title: '필요한 내용 선택', description: '원하는 항목을 선택하거나 간단한 정보를 입력하세요.' },
      { step: '02', title: '세부 정보 확인', description: '진행 전에 핵심 내용을 한눈에 점검합니다.' },
      { step: '03', title: '완료 및 확인', description: '작업을 마무리하고 언제든 기록을 다시 확인할 수 있습니다.' },
    ],
    faq: [
      { q: '어떻게 시작하나요?', a: '페이지 상단의 주요 버튼을 눌러 바로 시작할 수 있습니다.' },
      { q: '모바일에서도 사용할 수 있나요?', a: '네, 모든 화면이 모바일과 데스크톱에 맞춰 깔끔하게 반응합니다.' },
      { q: '업데이트 소식은 어떻게 받나요?', a: '대기 명단에 등록하거나 변경 기록 페이지에서 확인할 수 있습니다.' },
    ],
    ctaTitle: '지금 시작할 준비가 되셨나요?',
    ctaSubtitle: '바로 체험해 보거나 대기 명단에 등록해 소식을 받아보세요.',
  },
  de: {
    featuresTitle: 'Klar strukturiert und sofort nutzbar',
    featuresSubtitle: 'Konzentriert auf die Aufgaben, für die deine Besucher tatsächlich hier sind.',
    featureGlobalTitle: '8 Sprachen & Hell/Dunkel',
    featureGlobalDesc: 'Nahtloser Sprachwechsel in acht Sprachen inklusive adaptivem Hell- und Dunkelmodus.',
    featureFocusedTitle: 'Fokussierter Ablauf',
    featureFocusedDesc: 'Aufgeräumte Ansichten ohne Ablenkung führen direkt zum gewünschten Ergebnis.',
    featurePrivacyTitle: 'Datenschutz im Blick',
    featurePrivacyDesc: 'Klare Richtlinien und saubere Trennung für ein verlässliches Nutzungserlebnis.',
    featureAccountTitle: 'Übersichtliches Konto',
    featureAccountDesc: 'Verwalte Profil, Bestellungen und Status transparent an einem Ort.',
    featureFastTitle: 'Schnell auf jedem Gerät',
    featureFastDesc: 'Optimiert für Smartphones, Tablets und Desktop-Bildschirme.',
    workflowTitle: 'In drei einfachen Schritten ans Ziel',
    workflowSubtitle: 'Ohne Umwege direkt loslegen.',
    steps: [
      { step: '01', title: 'Auswahl treffen', description: 'Wähle dein Anliegen oder gib die wichtigsten Angaben ein.' },
      { step: '02', title: 'Angaben prüfen', description: 'Kontrolliere alle Details übersichtlich auf einen Blick.' },
      { step: '03', title: 'Abschließen', description: 'Schließe den Vorgang ab und bleibe jederzeit auf dem Laufenden.' },
    ],
    faq: [
      { q: 'Wie starte ich?', a: 'Klicke einfach auf die Hauptaktion dieser Seite, um sofort loszulegen.' },
      { q: 'Funktioniert alles mobil?', a: 'Ja, alle Ansichten passen sich sauber an mobile und große Bildschirme an.' },
      { q: 'Wie bleibe ich über Updates informiert?', a: 'Trage dich in die Warteliste ein oder sieh jederzeit im Änderungsprotokoll nach.' },
    ],
    ctaTitle: 'Bereit loszulegen?',
    ctaSubtitle: 'Starte direkt oder trag dich für kommende Updates auf die Warteliste ein.',
  },
  fr: {
    featuresTitle: 'Pensé pour la clarté et la simplicité',
    featuresSubtitle: 'Des parcours essentiels conçus autour de ce que vos visiteurs viennent accomplir.',
    featureGlobalTitle: 'Disponible en 8 langues',
    featureGlobalDesc: 'Changez facilement parmi huit langues avec un thème clair et sombre adaptatif.',
    featureFocusedTitle: 'Parcours sans friction',
    featureFocusedDesc: 'Une interface épurée qui guide directement vers l’action principale.',
    featurePrivacyTitle: 'Respect de la vie privée',
    featurePrivacyDesc: 'Des politiques claires et transparentes pour une utilisation en toute confiance.',
    featureAccountTitle: 'Compte et commandes clairs',
    featureAccountDesc: 'Retrouvez votre profil et votre historique de commandes au même endroit.',
    featureFastTitle: 'Fluide sur tous les écrans',
    featureFastDesc: 'Chargement rapide et mise en page soignée sur mobile comme sur ordinateur.',
    workflowTitle: 'Comment ça fonctionne en trois étapes',
    workflowSubtitle: 'Démarrez simplement, sans détours.',
    steps: [
      { step: '01', title: 'Indiquez votre besoin', description: 'Choisissez une option ou saisissez vos informations en quelques secondes.' },
      { step: '02', title: 'Vérifiez les détails', description: 'Relisez chaque élément clairement avant de confirmer.' },
      { step: '03', title: 'Finalisez en confiance', description: 'Terminez votre démarche et retrouvez votre suivi à tout moment.' },
    ],
    faq: [
      { q: 'Comment démarrer ?', a: 'Utilisez le bouton principal de la page pour commencer immédiatement.' },
      { q: 'Est-ce compatible mobile ?', a: 'Oui, chaque écran s’adapte proprement aux téléphones, tablettes et ordinateurs.' },
      { q: 'Comment suivre les nouveautés ?', a: 'Rejoignez la liste d’attente ou consultez le journal des mises à jour.' },
    ],
    ctaTitle: 'Prêt à commencer ?',
    ctaSubtitle: 'Découvrez l’expérience dès maintenant ou inscrivez-vous sur la liste d’attente.',
  },
  es: {
    featuresTitle: 'Diseñado para la claridad y la fluidez',
    featuresSubtitle: 'Flujos directos enfocados en lo que tus visitantes necesitan resolver hoy.',
    featureGlobalTitle: 'Disponible en 8 idiomas',
    featureGlobalDesc: 'Cambia con naturalidad entre ocho idiomas y temas claro y oscuro.',
    featureFocusedTitle: 'Experiencia enfocada',
    featureFocusedDesc: 'Pantallas limpias y directas sin distracciones innecesarias.',
    featurePrivacyTitle: 'Privacidad transparente',
    featurePrivacyDesc: 'Políticas claras y trato responsable de tus datos desde el primer momento.',
    featureAccountTitle: 'Cuenta y pedidos ordenados',
    featureAccountDesc: 'Gestiona tu perfil y consulta tu historial desde un solo lugar.',
    featureFastTitle: 'Rápido en cualquier dispositivo',
    featureFastDesc: 'Diseño adaptable y ágil tanto en móvil como en escritorio.',
    workflowTitle: 'Tres pasos sencillos para empezar',
    workflowSubtitle: 'Un recorrido claro de principio a fin.',
    steps: [
      { step: '01', title: 'Indica lo que necesitas', description: 'Elige una opción o completa los datos básicos en segundos.' },
      { step: '02', title: 'Revisa los detalles', description: 'Comprueba toda la información antes de confirmar.' },
      { step: '03', title: 'Completa y haz seguimiento', description: 'Finaliza el proceso y vuelve cuando quieras para consultar tu historial.' },
    ],
    faq: [
      { q: '¿Cómo empiezo?', a: 'Pulsa el botón principal de esta página para comenzar al instante.' },
      { q: '¿Funciona en móvil?', a: 'Sí, todas las vistas se adaptan con claridad a teléfonos y ordenadores.' },
      { q: '¿Cómo recibo novedades?', a: 'Únete a la lista de espera o revisa el registro de cambios cuando quieras.' },
    ],
    ctaTitle: '¿Listo para comenzar?',
    ctaSubtitle: 'Explora ahora mismo o únete a la lista de espera para futuras novedades.',
  },
  pt: {
    featuresTitle: 'Feito para clareza e simplicidade',
    featuresSubtitle: 'Fluxos objetivos pensados no que seus visitantes realmente precisam fazer.',
    featureGlobalTitle: 'Pronto para 8 idiomas',
    featureGlobalDesc: 'Alterne facilmente entre oito idiomas com tema claro e escuro adaptativo.',
    featureFocusedTitle: 'Experiência direta',
    featureFocusedDesc: 'Telas limpas e organizadas que levam direto à ação principal.',
    featurePrivacyTitle: 'Privacidade transparente',
    featurePrivacyDesc: 'Termos claros e cuidado com os seus dados desde o primeiro acesso.',
    featureAccountTitle: 'Conta e pedidos organizados',
    featureAccountDesc: 'Acompanhe seu perfil e histórico de pedidos em um único lugar.',
    featureFastTitle: 'Ágil em qualquer tela',
    featureFastDesc: 'Layout responsivo e leve para celular, tablet e desktop.',
    workflowTitle: 'Comece em três passos simples',
    workflowSubtitle: 'Tudo claro do início ao fim.',
    steps: [
      { step: '01', title: 'Escolha o que precisa', description: 'Selecione uma opção ou informe seus dados em poucos segundos.' },
      { step: '02', title: 'Revise os detalhes', description: 'Confira tudo com clareza antes de confirmar.' },
      { step: '03', title: 'Conclua com tranquilidade', description: 'Finalize sua ação e consulte seu histórico quando quiser.' },
    ],
    faq: [
      { q: 'Como posso começar?', a: 'Use o botão principal desta página para iniciar imediatamente.' },
      { q: 'Funciona no celular?', a: 'Sim, todas as telas se adaptam perfeitamente a celulares e computadores.' },
      { q: 'Como acompanhar novidades?', a: 'Entre na lista de espera ou consulte o registro de atualizações.' },
    ],
    ctaTitle: 'Pronto para começar?',
    ctaSubtitle: 'Explore agora mesmo ou entre na lista de espera para receber novidades.',
  },
}

/**
 * Adapts landing page copy so non-media or customized products never leak
 * Launch Studio media-pipeline text ("15-second film", "posters & voiceovers")
 * or billing jargon when commerce is not installed.
 */
export function resolveLandingCopy({
  copy,
  locale,
  product,
  hasMedia,
  hasCommerce,
  isOfficialDemo = false,
  isLegacySite = false,
}: {
  readonly copy: MarketingCopy
  readonly locale: Locale
  readonly product: LandingProductInput
  readonly hasMedia: boolean
  readonly hasCommerce: boolean
  readonly isOfficialDemo?: boolean
  readonly isLegacySite?: boolean
}): MarketingCopy {
  const customProduct = !isOfficialDemo && isCustomizedProductInput(product)
  if (isLegacySite || isOfficialDemo || (hasMedia && !customProduct)) {
    return copy
  }

  const neutral = NEUTRAL_COPY[locale] ?? NEUTRAL_COPY.en
  const safePublicTagline =
    customProduct && !product.briefDerived && isSafePublicTagline(product.tagline, product.brief)
      ? product.tagline
      : neutral.featuresSubtitle
  const exampleFeatures =
    customProduct && !product.briefDerived
      ? product.examples
          .filter(item => isSafePublicExample(item, product.brief))
          .slice(0, 3)
          .map(item => ({
            title: item.title,
            description: item.prompt,
          }))
      : []

  const features = exampleFeatures.length >= 3
    ? [
        ...exampleFeatures,
        hasCommerce
          ? { title: neutral.featureAccountTitle, description: neutral.featureAccountDesc }
          : { title: neutral.featurePrivacyTitle, description: neutral.featurePrivacyDesc },
      ]
    : [
        { title: neutral.featureFocusedTitle, description: neutral.featureFocusedDesc },
        { title: neutral.featureGlobalTitle, description: neutral.featureGlobalDesc },
        hasCommerce
          ? { title: neutral.featureAccountTitle, description: neutral.featureAccountDesc }
          : { title: neutral.featureFastTitle, description: neutral.featureFastDesc },
        { title: neutral.featurePrivacyTitle, description: neutral.featurePrivacyDesc },
      ]

  return {
    ...copy,
    featuresTitle: neutral.featuresTitle,
    featuresSubtitle: safePublicTagline,
    features,
    workflowTitle: neutral.workflowTitle,
    workflowSubtitle: neutral.workflowSubtitle,
    workflow: [...neutral.steps],
    faq: [...neutral.faq],
    ctaBanner: {
      ...copy.ctaBanner,
      title: neutral.ctaTitle,
      subtitle: neutral.ctaSubtitle,
      secondary: customProduct ? product.primaryAction : copy.ctaBanner.secondary,
    },
    footer: {
      ...copy.footer,
      tagline: safePublicTagline,
    },
  }
}
