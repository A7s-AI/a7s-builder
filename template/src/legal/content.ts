import type { Locale } from '../i18n'
import {
  catalogHasCreditsOrSubscriptions,
  formatRefundDays,
  formatRefundProcessingDays,
  isValidIsoDateString,
  resolveLocalizedJurisdiction,
  sanitizePositiveDays,
  type PublicLegalConfig,
} from './config.ts'

export { catalogHasCreditsOrSubscriptions, type PublicLegalConfig }

export type LegalDocumentKind = 'privacy' | 'terms' | 'refund'

export interface LegalSection {
  heading: string
  paragraphs: string[]
}

export interface LegalDocumentCopy {
  title: string
  subtitle: string
  templateNotice: string
  effectiveLabel: string
  sections: LegalSection[]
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

function cleanField(raw: unknown, maxLen = 120): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw.replace(/[\r\n]+/g, ' ').replace(/[\x00-\x1f\x7f]/g, '').trim()
  if (!cleaned || cleaned.includes('[') || cleaned.includes(']')) return null
  return Array.from(cleaned).slice(0, maxLen).join('')
}

interface ResolvedLegalFields {
  readonly product: string
  readonly entity: string
  readonly email: string | null
  readonly effectiveDate: string | null
  readonly jurisdiction: string | null
  readonly refundWindow: string | null
  readonly refundProcessingWindow: string | null
  readonly hasCommerce: boolean
  readonly hasCreditsOrSubscriptions: boolean
}

function resolveFields(locale: Locale, vars?: LegalBrandVars): ResolvedLegalFields {
  const defaultProduct = locale === 'zh' ? '本服务' : 'this service'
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
  }
}

function buildChineseDoc(kind: LegalDocumentKind, f: ResolvedLegalFields): LegalDocumentCopy {
  const effectiveLabel = f.effectiveDate ? `生效日期：${f.effectiveDate}` : '当前生效版本'
  const contactSentence = f.email
    ? `请发送邮件至 ${f.email} 与我们联系。`
    : '请通过本网站公布的联系方式与我们联系。'
  const contactShort = f.email ? `联系 ${f.email}` : '通过本网站公布的联系方式联系我们'

  if (kind === 'privacy') {
    const collectParagraph = f.hasCommerce
      ? `${f.entity}（下称“我们”）仅收集运行 ${f.product} 所必需的最少信息，例如账户联系方式、支付渠道产生的订单标识，以及你为使用核心功能主动提交的输入内容。`
      : `${f.entity}（下称“我们”）仅收集运行 ${f.product} 所必需的最少信息，例如你在使用页面功能时主动提交的输入内容及保障服务正常运行所需的基础技术日志。`
    const useParagraph = f.hasCommerce
      ? `我们仅将上述信息用于提供与保障 ${f.product} 的核心功能、防范滥用与未授权访问、响应客户支持请求以及履行法定义务与财务对账。`
      : `我们仅将上述信息用于提供与保障 ${f.product} 的核心功能、防范滥用与异常请求、响应用户支持咨询以及履行适用法律法规要求。`
    const retentionParagraph = f.hasCommerce
      ? '账户记录与生成内容仅在功能运行或法律法规要求的必要期限内留存。我们会谨慎选择受信任的云基础设施、邮件及支付服务提供方协助完成服务交付。'
      : '相关数据仅在功能运行或法律法规要求的必要期限内留存。我们会谨慎选择受信任的云基础设施与服务提供方协助保障系统稳定运行。'

    return {
      title: '隐私政策',
      subtitle: `说明 ${f.product} 如何收集、使用与保护你的个人数据。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. 我们收集的信息',
          paragraphs: [
            collectParagraph,
            '可选的产品使用分析功能默认关闭，仅在明确启用后生效。我们不会出售用户的个人数据。',
          ],
        },
        {
          heading: '2. 信息的使用方式',
          paragraphs: [useParagraph],
        },
        {
          heading: '3. 数据留存与服务提供方',
          paragraphs: [retentionParagraph],
        },
        {
          heading: '4. 你的权利与联系方式',
          paragraphs: [
            `根据适用法律，你有权请求查阅、更正、导出或删除你的个人数据。如需行使上述权利，${contactSentence}`,
          ],
        },
      ],
    }
  }

  if (kind === 'terms') {
    const useSection = f.hasCommerce
      ? {
          heading: '2. 账户安全与合规使用',
          paragraphs: [
            '你需妥善保管自己的登录凭证与访问令牌，并确保所提交的内容合法且不侵犯第三方知识产权。禁止超出合理限度的自动化滥用或任何绕过安全限制的行为。',
          ],
        }
      : {
          heading: '2. 合规使用说明',
          paragraphs: [
            '请确保你在使用本服务时提交的内容合法且不侵犯第三方知识产权。禁止超出合理限度的自动化滥用、恶意攻击或任何绕过安全保护措施的行为。',
          ],
        }
    const thirdSection = f.hasCommerce
      ? {
          heading: '3. 订单与付款',
          paragraphs: [
            '付费服务、预约或一次性商品均按结账页公示的价格结算，适用税费将依账单地区规则计算。取消与退款细则请参阅我们的退款政策。',
          ],
        }
      : {
          heading: '3. 服务可用性与变更',
          paragraphs: [
            `我们会尽力保障 ${f.product} 的持续稳定运行，并可能根据实际需要更新、优化或调整部分功能。如涉及重要规则调整，我们会通过页面公告及时说明。`,
          ],
        }
    const lawPrefix = f.jurisdiction ? `在 ${f.jurisdiction} 法律允许的最大范围内` : '在适用法律允许的最大范围内'

    return {
      title: '服务条款',
      subtitle: `使用 ${f.product} 服务时需遵守的规则与双方权责说明。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. 条款接受',
          paragraphs: [
            `访问或使用由 ${f.entity} 运营的 ${f.product}，即表示你同意遵守本服务条款及我们的隐私政策。`,
          ],
        },
        useSection,
        thirdSection,
        {
          heading: '4. 免责声明与适用法律',
          paragraphs: [
            `${lawPrefix}，${f.product} 按“现状”与“可用”基础提供服务。如对本条款有任何疑问，${contactSentence}`,
          ],
        },
      ],
    }
  }

  // Refund policy (zh)
  const windowSentenceCredits = f.refundWindow
    ? `在首次购买后的 ${f.refundWindow} 内，如所购订阅、积分包或一次性产品尚未被实质性消耗，可提交退款审核申请。`
    : '在符合页面说明的合理期限内，如所购订阅、积分包或一次性产品尚未被实质性消耗，可提交退款审核申请。'
  const windowSentenceNeutral = f.refundWindow
    ? `在首次下单或预约后的 ${f.refundWindow} 内，如所购服务或数字交付物尚未完成交付，可联系我们提交退款审核申请。`
    : '在符合页面说明的合理期限内，如所购服务或数字交付物尚未完成交付，可联系我们提交退款审核申请。'
  const processingSentence = f.refundProcessingWindow
    ? `审核通过后，款项将在 ${f.refundProcessingWindow} 内原路退回。`
    : '审核通过后，款项将按原支付渠道的处理时效尽快退回。'

  if (f.hasCreditsOrSubscriptions) {
    return {
      title: '退款政策',
      subtitle: `关于 ${f.product} 订阅、积分包与一次性购买的退款规则说明。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. 退款申请期限',
          paragraphs: [windowSentenceCredits],
        },
        {
          heading: '2. 任务失败与重复扣费处理',
          paragraphs: [
            `如因系统确认的技术故障导致付费任务未能交付且预占积分未自动退还，请携带订单号或任务编号${contactShort}，我们将尽快补发积分或办理退款。`,
          ],
        },
        {
          heading: '3. 订阅取消说明',
          paragraphs: [
            '你可随时在账户设置中取消自动续费。取消后，当前已付费周期的服务权限将继续保留至周期结束；如当地法律另有规定，按适用法律执行。',
          ],
        },
        {
          heading: '4. 如何发起退款',
          paragraphs: [
            f.email
              ? `请使用下单账户对应的邮箱发送邮件至 ${f.email}，并附上订单编号与购买日期。${processingSentence}`
              : `请通过本网站公布的联系方式提交你的订单编号与购买日期。${processingSentence}`,
          ],
        },
      ],
    }
  }

  return {
    title: '退款政策',
    subtitle: `关于 ${f.product} 服务与交付物的退款及取消规则说明。`,
    templateNotice: '',
    effectiveLabel,
    sections: [
      {
        heading: '1. 退款申请期限',
        paragraphs: [windowSentenceNeutral],
      },
      {
        heading: '2. 交付异常与重复扣费处理',
        paragraphs: [
          `如因系统确认的技术故障导致服务未能正常交付，或出现重复扣费，请携带订单或预约参考号${contactShort}，我们将尽快核实并办理补发或退款。`,
        ],
      },
      {
        heading: '3. 取消与改期说明',
        paragraphs: [
          `如需在交付或预约时间前取消或改期，请及时${contactShort}。具体处理方式将遵循页面公示规则与当地适用消费者保护法律。`,
        ],
      },
      {
        heading: '4. 如何发起退款',
        paragraphs: [
          f.email
            ? `请发送邮件至 ${f.email}，并附上你的参考编号与下单日期。${processingSentence}`
            : `请通过本网站公布的联系方式提交你的参考编号与下单日期。${processingSentence}`,
        ],
      },
    ],
  }
}

function buildEnglishDoc(kind: LegalDocumentKind, f: ResolvedLegalFields): LegalDocumentCopy {
  const effectiveLabel = f.effectiveDate ? `Effective Date: ${f.effectiveDate}` : 'Current version'
  const contactAction = f.email
    ? `emailing ${f.email}`
    : 'reaching out through the contact options listed on this site'
  const contactSentence = f.email
    ? `Contact ${f.email}`
    : 'Contact us through the contact options listed on this site'

  if (kind === 'privacy') {
    const collectParagraph = f.hasCommerce
      ? `${f.entity} ("we", "us") collects only the minimum information required to operate ${f.product}, such as account contact details, order identifiers processed through our payment partners, and user-submitted inputs needed to deliver requested results.`
      : `${f.entity} ("we", "us") collects only the minimum information required to operate ${f.product}, such as user-submitted inputs needed to deliver requested results and essential operational logs.`
    const useParagraph = f.hasCommerce
      ? `We process data strictly to provide and secure ${f.product}, prevent abuse and unauthorized access, respond to support inquiries, and meet legal or accounting obligations.`
      : `We process data strictly to provide and secure ${f.product}, prevent abuse and unauthorized access, respond to support inquiries, and meet applicable legal obligations.`
    const retentionParagraph = f.hasCommerce
      ? 'Account records and generated outputs are retained only for as long as needed to deliver the service or meet applicable legal requirements. We rely on vetted cloud infrastructure, email, and payment service providers to operate the service securely.'
      : 'Submitted inputs and operational records are retained only for as long as needed to deliver the service or meet applicable legal requirements. We rely on vetted cloud infrastructure providers to keep the service reliable and secure.'

    return {
      title: 'Privacy Policy',
      subtitle: `How ${f.product} collects, uses, and protects personal data.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Information We Collect',
          paragraphs: [
            collectParagraph,
            'Optional product analytics remain disabled unless explicitly enabled. We do not sell personal data.',
          ],
        },
        {
          heading: '2. How We Use Information',
          paragraphs: [useParagraph],
        },
        {
          heading: '3. Data Retention & Service Providers',
          paragraphs: [retentionParagraph],
        },
        {
          heading: '4. Your Rights & Contact',
          paragraphs: [
            `Depending on your jurisdiction, you may request access, correction, export, or deletion of your personal data by ${contactAction}.`,
          ],
        },
      ],
    }
  }

  if (kind === 'terms') {
    const useSection = f.hasCommerce
      ? {
          heading: '2. Accounts & Acceptable Use',
          paragraphs: [
            'You are responsible for keeping your credentials secure and ensuring that content you submit complies with applicable law and third-party intellectual property rights. Automated abuse, scraping beyond published rate limits, or attempts to bypass security controls are prohibited.',
          ],
        }
      : {
          heading: '2. Acceptable Use',
          paragraphs: [
            'You are responsible for ensuring that content you submit complies with applicable law and third-party intellectual property rights. Automated abuse, scraping beyond published rate limits, or attempts to bypass security controls are prohibited.',
          ],
        }
    const thirdSection = f.hasCommerce
      ? {
          heading: '3. Orders & Payments',
          paragraphs: [
            'Paid services, bookings, or one-time purchases are billed according to the pricing displayed at checkout. Applicable taxes may apply based on your billing address. See our Refund Policy for cancellation and refund eligibility.',
          ],
        }
      : {
          heading: '3. Service Availability & Updates',
          paragraphs: [
            `We strive to keep ${f.product} reliable and available, and we may update, improve, or modify features over time. When material changes affect how the service works, we will share updated terms on this page.`,
          ],
        }
    const lawClause = f.jurisdiction ? `under ${f.jurisdiction} law` : 'under applicable law'

    return {
      title: 'Terms of Service',
      subtitle: `Conditions governing your access to and use of ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Acceptance of Terms',
          paragraphs: [
            `By accessing or using ${f.product}, operated by ${f.entity}, you agree to these Terms of Service and our Privacy Policy.`,
          ],
        },
        useSection,
        thirdSection,
        {
          heading: '4. Disclaimers & Liability',
          paragraphs: [
            `${f.product} is provided on an "as is" and "as available" basis to the maximum extent permitted ${lawClause}. ${contactSentence} for questions about these terms.`,
          ],
        },
      ],
    }
  }

  // Refund policy (en)
  const windowCredits = f.refundWindow
    ? `Requests submitted within ${f.refundWindow} of the initial purchase date are eligible for review when the purchased subscription, credit pack, or one-time product has not been substantially consumed.`
    : 'Requests submitted promptly after the initial purchase date are eligible for review when the purchased subscription, credit pack, or one-time product has not been substantially consumed.'
  const windowNeutral = f.refundWindow
    ? `Requests submitted within ${f.refundWindow} of the initial purchase or booking date are eligible for review when the requested service or digital deliverable has not been fully delivered or completed.`
    : 'Requests submitted promptly after the initial purchase or booking date are eligible for review when the requested service or digital deliverable has not been fully delivered or completed.'
  const processing = f.refundProcessingWindow
    ? `Approved refunds are returned to the original payment method within ${f.refundProcessingWindow}.`
    : 'Approved refunds are returned to the original payment method according to standard payment processor timelines.'

  if (f.hasCreditsOrSubscriptions) {
    return {
      title: 'Refund Policy',
      subtitle: `Clear guidelines for subscriptions, credit packs, and one-time purchases on ${f.product}.`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. Eligibility Window',
          paragraphs: [windowCredits],
        },
        {
          heading: '2. Failed Tasks & Billing Errors',
          paragraphs: [
            `If a confirmed technical failure prevents delivery of a paid output and reserved credits are not automatically released, ${contactSentence.toLowerCase()} with your order or task reference for prompt credit restoration or refund.`,
          ],
        },
        {
          heading: '3. Subscription Cancellation',
          paragraphs: [
            'You may cancel recurring subscriptions at any time from your account settings. Access continues through the end of the current paid billing period unless a prorated refund is required by local law.',
          ],
        },
        {
          heading: '4. How to Request a Refund',
          paragraphs: [
            f.email
              ? `Email ${f.email} from your account email address with your order ID and purchase date. ${processing}`
              : `Submit your order ID and purchase date through the contact options listed on this site. ${processing}`,
          ],
        },
      ],
    }
  }

  return {
    title: 'Refund Policy',
    subtitle: `Clear guidelines for service and deliverable refunds on ${f.product}.`,
    templateNotice: '',
    effectiveLabel,
    sections: [
      {
        heading: '1. Eligibility Window',
        paragraphs: [windowNeutral],
      },
      {
        heading: '2. Service Issues & Billing Errors',
        paragraphs: [
          `If a confirmed technical issue prevents delivery of your requested service or you notice a duplicate charge, ${contactSentence.toLowerCase()} with your reference details for prompt resolution or refund.`,
        ],
      },
      {
        heading: '3. Cancellations & Rescheduling',
        paragraphs: [
          `Please ${contactSentence.toLowerCase()} before your scheduled delivery or appointment if you need to cancel or reschedule. Any applicable notice period or local consumer protection rules will apply.`,
        ],
      },
      {
        heading: '4. How to Request a Refund',
        paragraphs: [
          f.email
            ? `Email ${f.email} with your order or booking reference and purchase date. ${processing}`
            : `Submit your order or booking reference and purchase date through the contact options listed on this site. ${processing}`,
        ],
      },
    ],
  }
}

export function getLegalDocument(locale: Locale, kind: LegalDocumentKind, vars?: LegalBrandVars): LegalDocumentCopy {
  const bodyLocale: Locale = locale === 'zh' ? 'zh' : 'en'
  const fields = resolveFields(bodyLocale, vars)
  if (locale === 'zh') {
    return buildChineseDoc(kind, fields)
  }
  const base = buildEnglishDoc(kind, fields)
  if (locale === 'en') {
    return base
  }
  const ui = legalUi[locale]
  const titles: Record<LegalDocumentKind, string> = {
    privacy: ui.privacy,
    terms: ui.terms,
    refund: ui.refund,
  }
  return {
    ...base,
    title: titles[kind],
  }
}
