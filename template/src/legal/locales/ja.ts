import type { LegalDocumentCopy, LegalDocumentKind, ResolvedLegalFields } from './types.ts'

export const UNFILLED_PREVIEW_JA = '店主がまだ入力していません'

export function buildJapaneseDoc(kind: LegalDocumentKind, f: ResolvedLegalFields): LegalDocumentCopy {
  const effectiveLabel = f.effectiveDate ? `発効日：${f.effectiveDate}` : '現在の適用版'
  const contactSentence = f.email
    ? `${f.email} までメールでお問い合わせください。`
    : f.isLocalPreview
      ? `サポートメール：${UNFILLED_PREVIEW_JA}。`
      : '本サイトに記載のお問い合わせ窓口よりご連絡ください。'
  const contactShort = f.email
    ? `${f.email} まで`
    : f.isLocalPreview
      ? `サポート窓口（${UNFILLED_PREVIEW_JA}）まで`
      : '本サイトのお問い合わせ窓口まで'

  if (kind === 'privacy') {
    const collectParagraph = f.hasCommerce
      ? `${f.entity}（以下「当社」）は、${f.product} の運営に必要最小限の情報（アカウント連絡先、決済事業者を通じた注文識別子、機能利用のためにお客様が送信する入力内容など）のみを収集します。`
      : `${f.entity}（以下「当社」）は、${f.product} の運営に必要最小限の情報（機能利用のためにお客様が送信する入力内容および安定稼働に必要な基本ログなど）のみを収集します。`
    const useParagraph = f.hasCommerce
      ? `収集した情報は、${f.product} の提供・保護、不正利用や不正アクセスの防止、お問い合わせへの対応、および法令・会計上の義務の履行にのみ使用します。`
      : `収集した情報は、${f.product} の提供・保護、不正利用の防止、お問い合わせへの対応、および適用法令の遵守にのみ使用します。`
    const retentionParagraph = f.hasCommerce
      ? 'アカウント記録および生成データは、サービス提供または法令遵守に必要な期間に限り保持します。信頼できるクラウド基盤、メール、決済事業者を利用して安全にサービスを提供します。'
      : '送信データおよび稼働記録は、サービス提供または法令遵守に必要な期間に限り保持します。信頼できるクラウド基盤を利用して安定したサービスを提供します。'

    return {
      title: 'プライバシーポリシー',
      subtitle: `${f.product} における個人情報の収集・利用・保護方針について説明します。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. 収集する情報',
          paragraphs: [
            collectParagraph,
            '任意の利用分析機能は既定で無効であり、明示的に有効化された場合のみ動作します。当社がお客様の個人データを販売することはありません。',
          ],
        },
        { heading: '2. 情報の利用目的', paragraphs: [useParagraph] },
        { heading: '3. 保管期間と外部委託先', paragraphs: [retentionParagraph] },
        {
          heading: '4. お客様の権利とお問い合わせ',
          paragraphs: [
            `適用法令に基づき、お客様はご自身の個人情報の開示・訂正・エクスポート・削除を請求できます。ご請求の際は ${contactSentence}`,
          ],
        },
      ],
    }
  }

  if (kind === 'terms') {
    const useSection = f.hasCommerce
      ? {
          heading: '2. アカウント管理と適正利用',
          paragraphs: [
            'お客様はログイン認証情報およびアクセストークンを適切に管理し、送信するコンテンツが適用法令および第三者の知的財産権を侵害しないことを保証するものとします。過度な自動アクセスやセキュリティ制限の回避行為は禁止されます。',
          ],
        }
      : {
          heading: '2. 適正利用について',
          paragraphs: [
            'お客様は本サービスに送信するコンテンツが適用法令および第三者の知的財産権を侵害しないことを保証するものとします。過度な自動アクセスやセキュリティ保護の回避行為は禁止されます。',
          ],
        }
    const orderWording =
      f.productType === 'physical'
        ? '物理商品および関連注文は決済画面に表示された価格に基づき請求され、配送先に応じた税金・送料が適用される場合があります。返品・返金の詳細は返金ポリシーをご確認ください。'
        : f.productType === 'digital'
          ? 'デジタルコンテンツ、講座、および買い切り商品は決済画面に表示された価格に基づき請求され、請求先地域に応じた税金が適用される場合があります。返金の詳細は返金ポリシーをご確認ください。'
          : '有料サービス、予約、または買い切り商品は決済画面に表示された価格に基づき請求され、請求先地域に応じた税金が適用される場合があります。キャンセル・返金の詳細は返金ポリシーをご確認ください。'
    const thirdSection = f.hasCommerce
      ? { heading: '3. 注文と決済', paragraphs: [orderWording] }
      : {
          heading: '3. サービスの提供と変更',
          paragraphs: [
            `当社は ${f.product} の安定した提供に努めますが、必要に応じて機能の改善・変更を行うことがあります。重要な変更がある場合は本ページでお知らせします。`,
          ],
        }
    const lawPrefix = f.jurisdiction ? `${f.jurisdiction} の法令が許容する最大限の範囲において` : '適用法令が許容する最大限の範囲において'

    return {
      title: '利用規約',
      subtitle: `${f.product} のご利用に関する条件と双方の権利義務を定めます。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        {
          heading: '1. 規約への同意',
          paragraphs: [
            `${f.entity} が運営する ${f.product} にアクセスまたはこれを利用することにより、お客様は本利用規約およびプライバシーポリシーに同意したものとみなされます。`,
          ],
        },
        useSection,
        thirdSection,
        {
          heading: '4. 免責事項と準拠法',
          paragraphs: [
            `${lawPrefix}、${f.product} は「現状有姿」かつ「提供可能な範囲」で提供されます。本規約に関するご質問は ${contactSentence}`,
          ],
        },
      ],
    }
  }

  // Refund policy (ja)
  const processingSentence = f.refundProcessingWindow
    ? `承認された返金は ${f.refundProcessingWindow} 以内に元の決済方法へ返金されます。`
    : f.isLocalPreview
      ? `返金処理期間：${UNFILLED_PREVIEW_JA}。`
      : '承認された返金は決済事業者の標準処理期間に従い、元の決済方法へ返金されます。'

  const howToEmail = (refLabel: string) =>
    f.email
      ? `${f.email} 宛に${refLabel}と購入日を添えてご連絡ください。${processingSentence}`
      : f.isLocalPreview
        ? `サポートメール：${UNFILLED_PREVIEW_JA}。${processingSentence}`
        : `本サイトのお問い合わせ窓口より${refLabel}と購入日を添えてご連絡ください。${processingSentence}`

  if (f.productType === 'credits') {
    const windowSentence = f.refundWindow
      ? `初回購入日から ${f.refundWindow} 以内であり、購入したサブスクリプション、クレジットパック、または買い切り商品が実質的に消費されていない場合に返金審査の対象となります。`
      : f.isLocalPreview
        ? `返金申請期限：${UNFILLED_PREVIEW_JA}。`
        : '初回購入後すみやかに申請され、購入したサブスクリプション、クレジットパック、または買い切り商品が実質的に消費されていない場合に返金審査の対象となります。'
    return {
      title: '返金ポリシー',
      subtitle: `${f.product} のサブスクリプション、クレジットパック、買い切り購入に関する返金規定です。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. 返金申請の対象期間', paragraphs: [windowSentence] },
        {
          heading: '2. 処理失敗と重複課金への対応',
          paragraphs: [
            `システム上の技術的不具合により有料処理が完了せず、仮押さえクレジットが自動返還されない場合は、注文番号またはタスク番号を添えて ${contactShort} ご連絡ください。速やかにクレジットを補填または返金いたします。`,
          ],
        },
        {
          heading: '3. サブスクリプションの解約',
          paragraphs: [
            '定期購読はアカウント設定からいつでも自動更新を停止できます。解約後も支払い済み期間の終了までサービスを利用できます（適用法令で別途定めがある場合を除きます）。',
          ],
        },
        { heading: '4. 返金の申請方法', paragraphs: [howToEmail('注文番号')] },
      ],
    }
  }

  if (f.productType === 'digital') {
    const windowSentence = f.refundWindow
      ? `購入日から ${f.refundWindow} 以内であり、購入したデジタルコンテンツ・講座・電子ファイルが未ダウンロードかつ実質的に利用されていない場合に返金審査の対象となります。`
      : f.isLocalPreview
        ? `返金申請期限：${UNFILLED_PREVIEW_JA}。`
        : '購入後すみやかに申請され、購入したデジタルコンテンツ・講座・電子ファイルが未ダウンロードかつ実質的に利用されていない場合に返金審査の対象となります。'
    return {
      title: '返金ポリシー',
      subtitle: `${f.product} のデジタルコンテンツおよび買い切り購入に関する返金規定です。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. 返金申請の対象期間', paragraphs: [windowSentence] },
        {
          heading: '2. 配信不具合と重複課金への対応',
          paragraphs: [
            `技術的な不具合により購入したデジタルコンテンツにアクセスまたはダウンロードできない場合、または重複課金が発生した場合は、注文番号を添えて ${contactShort} ご連絡ください。確認のうえ速やかに再配信または返金いたします。`,
          ],
        },
        {
          heading: '3. デジタルコンテンツの特性と法定権利',
          paragraphs: [
            'デジタルファイルやオンライン講座は即時提供される性質上、ダウンロードや実質的な視聴・閲覧開始後の自己都合による返金には原則対応いたしかねます。ただし適用される消費者保護法令に定めがある場合は法令に従います。',
          ],
        },
        { heading: '4. 返金の申請方法', paragraphs: [howToEmail('注文番号')] },
      ],
    }
  }

  if (f.productType === 'physical') {
    const windowSentence = f.refundWindow
      ? `商品到着日から ${f.refundWindow} 以内であり、商品が未開封・未使用で元の梱包および付属品がすべて揃っている場合に返品・返金審査の対象となります。`
      : f.isLocalPreview
        ? `返品・返金期限：${UNFILLED_PREVIEW_JA}。`
        : '商品到着後すみやかに申請され、商品が未開封・未使用で元の梱包および付属品がすべて揃っている場合に返品・返金審査の対象となります。'
    return {
      title: '返金ポリシー',
      subtitle: `${f.product} の物理商品の返品・返金規定です。`,
      templateNotice: '',
      effectiveLabel,
      sections: [
        { heading: '1. 返品・返金の対象期間', paragraphs: [windowSentence] },
        {
          heading: '2. 破損・誤配送・重複課金への対応',
          paragraphs: [
            `お届けした商品に破損・初期不良・誤配送がある場合、または重複課金が発生した場合は、梱包状態と写真を保管のうえ注文番号を添えて ${contactShort} ご連絡ください。交換または全額返金にて対応いたします。`,
          ],
        },
        {
          heading: '3. 返送手続きと送料について',
          paragraphs: [
            'お客様都合による返品の返送料は原則お客様負担となります。破損・不良・誤配送による返品・交換の送料は当社が負担いたします。適用される消費者保護法令の定めがある場合は法令に従います。',
          ],
        },
        { heading: '4. 返金の申請方法', paragraphs: [howToEmail('注文番号')] },
      ],
    }
  }

  const windowNeutral = f.refundWindow
    ? `初回購入日または予約日から ${f.refundWindow} 以内であり、対象サービスまたは成果物が未提供の場合に返金審査の対象となります。`
    : f.isLocalPreview
      ? `返金申請期限：${UNFILLED_PREVIEW_JA}。`
      : '初回購入後すみやかに申請され、対象サービスまたは成果物が未提供の場合に返金審査の対象となります。'
  return {
    title: '返金ポリシー',
    subtitle: `${f.product} のサービスおよび成果物に関する返金・キャンセル規定です。`,
    templateNotice: '',
    effectiveLabel,
    sections: [
      { heading: '1. 返金申請の対象期間', paragraphs: [windowNeutral] },
      {
        heading: '2. 提供不具合と重複課金への対応',
        paragraphs: [
          `技術的な不具合によりサービスが提供されない場合、または重複課金が発生した場合は、注文または予約番号を添えて ${contactShort} ご連絡ください。速やかに確認のうえ対応いたします。`,
        ],
      },
      {
        heading: '3. キャンセルおよび日程変更',
        paragraphs: [
          `提供または予約日時の前にキャンセルや日程変更が必要な場合は、お早めに ${contactShort} ご連絡ください。ページ上の案内および適用法令に従って対応いたします。`,
        ],
      },
      { heading: '4. 返金の申請方法', paragraphs: [howToEmail('注文または予約番号')] },
    ],
  }
}
