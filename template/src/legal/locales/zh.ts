import type { LegalDocumentCopy, LegalDocumentKind, ResolvedLegalFields } from './types.ts'

export const UNFILLED_PREVIEW_ZH = '店主还没填写'

export function buildChineseDoc(kind: LegalDocumentKind, f: ResolvedLegalFields): LegalDocumentCopy {
  const effectiveLabel = f.effectiveDate ? `生效日期：${f.effectiveDate}` : '当前生效版本'
  const contactSentence = f.email
    ? `请发送邮件至 ${f.email} 与我们联系。`
    : f.isLocalPreview
      ? `客服邮箱：${UNFILLED_PREVIEW_ZH}。`
      : '请通过本网站公布的联系方式与我们联系。'
  const contactShort = f.email
    ? `联系 ${f.email}`
    : f.isLocalPreview
      ? `联系客服（客服邮箱：${UNFILLED_PREVIEW_ZH}）`
      : '通过本网站公布的联系方式联系我们'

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
    const orderWording =
      f.productType === 'booking'
        ? '付费服务、预约或一次性商品均按结账页公示的价格结算，适用税费将依账单地区规则计算。取消与退款细则请参阅我们的退款政策。'
        : f.productType === 'physical'
          ? '实体商品及配套服务均按结账页公示的价格结算，适用税费与运费将依收货地区规则计算。退换货与退款细则请参阅我们的退款政策。'
          : f.productType === 'digital'
            ? '数字内容、课程或一次性付费商品均按结账页公示的价格结算，适用税费将依账单地区规则计算。退款细则请参阅我们的退款政策。'
            : '付费服务、预约或一次性商品均按结账页公示的价格结算，适用税费将依账单地区规则计算。取消与退款细则请参阅我们的退款政策。'
    const thirdSection = f.hasCommerce
      ? {
          heading: '3. 订单与付款',
          paragraphs: [orderWording],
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
  const processingSentence = f.refundProcessingWindow
    ? `审核通过后，款项将在 ${f.refundProcessingWindow} 内原路退回。`
    : f.isLocalPreview
      ? `退款处理时效：${UNFILLED_PREVIEW_ZH}。`
      : '审核通过后，款项将按原支付渠道的处理时效尽快退回。'

  const howToEmail = (refLabel: string) =>
    f.email
      ? `请发送邮件至 ${f.email}，并附上你的${refLabel}与下单日期。${processingSentence}`
      : f.isLocalPreview
        ? `客服邮箱：${UNFILLED_PREVIEW_ZH}。${processingSentence}`
        : `请通过本网站公布的联系方式提交你的${refLabel}与下单日期。${processingSentence}`

  if (f.productType === 'credits') {
    const windowSentence = f.refundWindow
      ? `在首次购买后的 ${f.refundWindow} 内，如所购订阅、积分包或一次性产品尚未被实质性消耗，可提交退款审核申请。`
      : f.isLocalPreview
        ? `退款申请期限：${UNFILLED_PREVIEW_ZH}。`
        : '在符合页面说明的合理期限内，如所购订阅、积分包或一次性产品尚未被实质性消耗，可提交退款审核申请。'
    return {
      title: '退款政策',
      subtitle: `关于 ${f.product} 订阅、积分包与一次性购买的退款规则说明。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. 退款申请期限', paragraphs: [windowSentence] },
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
              : f.isLocalPreview
                ? `客服邮箱：${UNFILLED_PREVIEW_ZH}。${processingSentence}`
                : `请通过本网站公布的联系方式提交你的订单编号与购买日期。${processingSentence}`,
          ],
        },
      ],
    }
  }

  if (f.productType === 'digital') {
    const windowSentence = f.refundWindow
      ? `自购买之日起 ${f.refundWindow} 内，如所购数字内容、课程或电子文件尚未开始下载、完整解锁或被实质性消耗，可提交退款审核申请。`
      : f.isLocalPreview
        ? `退款申请期限：${UNFILLED_PREVIEW_ZH}。`
        : '在符合页面说明的合理期限内，如所购数字内容、课程或电子文件尚未开始下载、完整解锁或被实质性消耗，可提交退款审核申请。'
    return {
      title: '退款政策',
      subtitle: `关于 ${f.product} 数字内容与一次性购买的退款规则说明。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. 退款申请期限', paragraphs: [windowSentence] },
        {
          heading: '2. 交付异常与重复扣费处理',
          paragraphs: [
            `如因系统确认的技术故障导致所购数字内容无法正常访问或下载，或出现重复扣费，请携带订单编号${contactShort}，我们将尽快核实并办理补发或退款。`,
          ],
        },
        {
          heading: '3. 数字内容使用说明',
          paragraphs: [
            '数字内容、电子文件与课程权限具有即时交付特性，一经下载、完整解锁或实质性消耗后通常不支持无理由退款；如当地消费者保护法律另有强制规定，按适用法律执行。',
          ],
        },
        { heading: '4. 如何发起退款', paragraphs: [howToEmail('订单编号')] },
      ],
    }
  }

  if (f.productType === 'physical') {
    const windowSentence = f.refundWindow
      ? `自签收之日起 ${f.refundWindow} 内，如所购实物商品保持未拆封、未使用且原包装与配件完好，可提交退货与退款申请。`
      : f.isLocalPreview
        ? `退货退款期限：${UNFILLED_PREVIEW_ZH}。`
        : '在符合页面说明的合理期限内，如所购实物商品保持未拆封、未使用且原包装与配件完好，可提交退货与退款申请。'
    return {
      title: '退款政策',
      subtitle: `关于 ${f.product} 实物商品退货与退款的规则说明。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. 退货与退款期限', paragraphs: [windowSentence] },
        {
          heading: '2. 破损、错发与重复扣费处理',
          paragraphs: [
            `如收到的商品存在运输破损、质量瑕疵、错发漏发，或出现重复扣费，请保留包装与照片并携带订单编号${contactShort}，我们将尽快为你补发、换货或全额退款。`,
          ],
        },
        {
          heading: '3. 退货寄回与运费说明',
          paragraphs: [
            '非质量问题的退货需由买家寄回商品并保持原包装完好，寄回运费一般由买家承担；因商品破损、错发或质量问题引起的退换货运费由我们承担。如当地消费者保护法律另有规定，按适用法律执行。',
          ],
        },
        { heading: '4. 如何发起退款', paragraphs: [howToEmail('订单编号')] },
      ],
    }
  }

  // 'booking' (explicit opt-in) & 'general' (legacy < 1.8.0 zero-drift default)
  const windowNeutral = f.refundWindow
    ? `在首次下单或预约后的 ${f.refundWindow} 内，如所购服务或数字交付物尚未完成交付，可联系我们提交退款审核申请。`
    : f.isLocalPreview
      ? `退款申请期限：${UNFILLED_PREVIEW_ZH}。`
      : '在符合页面说明的合理期限内，如所购服务或数字交付物尚未完成交付，可联系我们提交退款审核申请。'
  return {
    title: '退款政策',
    subtitle: `关于 ${f.product} 服务与交付物的退款及取消规则说明。`,
    templateNotice: '',
    effectiveLabel,
    sections: [
      { heading: '1. 退款申请期限', paragraphs: [windowNeutral] },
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
      { heading: '4. 如何发起退款', paragraphs: [howToEmail('参考编号')] },
    ],
  }
}
