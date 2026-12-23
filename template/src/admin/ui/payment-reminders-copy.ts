export const PAYMENT_REMINDER_LOCALES = ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt'] as const
export type PaymentReminderLocale = (typeof PAYMENT_REMINDER_LOCALES)[number]

export interface ProviderGuideCopy {
  readonly name: string
  readonly steps: string
  readonly docsLabel: string
  readonly docsUrl: string
}

export interface PaymentReminderCopy {
  readonly title: string
  readonly subtitle: string
  readonly refresh: string
  readonly channelHealthTitle: string
  readonly statusHealthy: string
  readonly statusCheckConfig: string
  readonly statusInsufficientSignal: string
  readonly statusNoEventsYet: string
  readonly lastValidNotice: string
  readonly neverReceived: string
  readonly recentOrders: string
  readonly merchantScope: string
  readonly configHintNote: string
  readonly insufficientSignalNote: string
  readonly orderRemindersTitle: string
  readonly orderRemindersEmpty: string
  readonly orderScopeHint: string
  readonly orderCountTruncated: string
  readonly orderNeutralNotice: string
  readonly returnedAt: string
  readonly elapsedMinutes: string
  readonly inspectOrder: string
  readonly manualGuideTitle: string
  readonly manualGuideToggle: string
  readonly waffoBlindSpotTitle: string
  readonly waffoBlindSpotBody: string
  readonly providers: {
    readonly stripe: ProviderGuideCopy
    readonly dodo: ProviderGuideCopy
    readonly waffo: ProviderGuideCopy
  }
}

export const PROVIDER_GUIDE_URLS = {
  stripe: 'https://docs.stripe.com/webhooks#manual-retries',
  dodo: 'https://docs.dodopayments.com/developer-resources/webhooks',
  waffo: 'https://docs.waffo.ai/guides/webhooks',
} as const

export function resolvePaymentReminderLocale(
  rawLang?: string | null,
  fallback: 'en' | 'zh' = 'en',
): PaymentReminderLocale {
  if (typeof rawLang === 'string') {
    const base = rawLang.trim().toLowerCase().split(/[-_]/)[0] ?? ''
    if ((PAYMENT_REMINDER_LOCALES as readonly string[]).includes(base)) {
      return base as PaymentReminderLocale
    }
  }
  return fallback
}

const COPY: Record<PaymentReminderLocale, PaymentReminderCopy> = {
  zh: {
    title: '支付通知提醒（仅本站只读）',
    subtitle: '仅基于本站订单与有效通知记录提示配置线索和延迟到账；绝不主动请求支付平台或修改账本。',
    refresh: '刷新',
    channelHealthTitle: '分渠道通知健康',
    statusHealthy: '通知正常',
    statusCheckConfig: '建议检查通知配置',
    statusInsufficientSignal: '暂无法判断',
    statusNoEventsYet: '尚未收到通知',
    lastValidNotice: '最后有效通知',
    neverReceived: '尚未收到',
    recentOrders: '近期新订单',
    merchantScope: '商户范围',
    configHintNote:
      '最近有新订单，但没有收到对应的支付通知。可能是通知没送到，也可能只是没有人付款，建议到支付平台看一眼发送记录。',
    insufficientSignalNote:
      '最近 {days} 天没有收到通知，新订单不多，暂时无法判断。可以到支付平台查看发送记录',
    orderRemindersTitle: '买家回站满 10 分钟仍未确认到账',
    orderRemindersEmpty: '当前没有买家从付款完成页返回满 10 分钟仍未确认到账的订单。',
    orderScopeHint: '检查范围：最近 {days} 天内回站订单，列表最多展示 {limit} 条。',
    orderCountTruncated: '显示 {shown} / 共 {total} 条',
    orderNeutralNotice:
      '买家从付款完成页返回已满 10 分钟，本站仍未确认到账。付款方式可能需要更长处理时间，也可能是支付通知尚未送达。请先到支付平台核对付款状态和通知投递记录。',
    returnedAt: '首次回站',
    elapsedMinutes: '已等待',
    inspectOrder: '查看订单',
    manualGuideTitle: '支付平台手动核对与重投指引',
    manualGuideToggle: '查看三渠道手动重投步骤',
    waffoBlindSpotTitle: 'Waffo 回站盲区说明',
    waffoBlindSpotBody:
      'Waffo 买家需在付款完成页点击 Done 才会返回。没点 Done 时，本站无法为这笔订单单独提醒，只能检查该渠道整体的通知情况。',
    providers: {
      stripe: {
        name: 'Stripe',
        steps: '前往 Workbench 的 Webhooks，选择对应目标与 Event deliveries，核对投递记录后对具体事件点击 Resend。',
        docsLabel: 'Stripe 重投文档',
        docsUrl: PROVIDER_GUIDE_URLS.stripe,
      },
      dodo: {
        name: 'Dodo Payments',
        steps: '前往 Webhooks 的 Logs，找到对应消息，在相应投递记录上点击 Replay。',
        docsLabel: 'Dodo Webhooks 文档',
        docsUrl: PROVIDER_GUIDE_URLS.dodo,
      },
      waffo: {
        name: 'Waffo Pancake',
        steps: '先在 Dashboard 投递记录检查通知配置，修复后对已耗尽重试的失败投递使用 Resend。',
        docsLabel: 'Waffo 投递记录文档',
        docsUrl: PROVIDER_GUIDE_URLS.waffo,
      },
    },
  },
  en: {
    title: 'Payment Notification Reminders (Read-Only)',
    subtitle: 'Local-only webhook health hints and delayed-return reminders. Never queries gateways or modifies ledger entries.',
    refresh: 'Refresh',
    channelHealthTitle: 'Webhook Health by Channel',
    statusHealthy: 'Receiving notices',
    statusCheckConfig: 'Check webhook config',
    statusInsufficientSignal: 'Unable to determine',
    statusNoEventsYet: 'Not received yet',
    lastValidNotice: 'Last valid notice',
    neverReceived: 'Not received yet',
    recentOrders: 'Recent checkouts',
    merchantScope: 'Merchant scope',
    configHintNote:
      'Recent checkouts were created without matching payment notifications. Deliveries may not be arriving, or nobody may have completed a payment yet. Check the delivery logs in your payment platform.',
    insufficientSignalNote:
      'No valid notices received in the last {days} days, and recent order volume is too low to tell. Check delivery logs in your payment dashboard.',
    orderRemindersTitle: 'Returned from Checkout 10+ Minutes Ago Without Confirmed Entitlement',
    orderRemindersEmpty: 'No orders are currently waiting 10+ minutes after a buyer checkout return.',
    orderScopeHint: 'Scope: buyer returns from the last {days} days, showing up to {limit} orders.',
    orderCountTruncated: 'Showing {shown} of {total}',
    orderNeutralNotice:
      'It has been 10+ minutes since the buyer returned from checkout completion and this site has not confirmed settlement yet. The payment method may take longer to clear, or the webhook may not have arrived. Check payment status and webhook delivery logs in your payment dashboard first.',
    returnedAt: 'First return',
    elapsedMinutes: 'Elapsed',
    inspectOrder: 'Inspect order',
    manualGuideTitle: 'Manual Gateway Check & Redelivery Guide',
    manualGuideToggle: 'Show manual redelivery steps for Stripe, Dodo & Waffo',
    waffoBlindSpotTitle: 'Waffo Return Visibility Note',
    waffoBlindSpotBody:
      'Waffo buyers only return to your site when they click Done on the completion page. If they do not click Done, this site cannot raise a per-order reminder and can only monitor overall channel webhook health.',
    providers: {
      stripe: {
        name: 'Stripe',
        steps: 'Open Workbench -> Webhooks, pick the destination and Event deliveries, review the attempt, and click Resend on the specific event.',
        docsLabel: 'Stripe manual retries',
        docsUrl: PROVIDER_GUIDE_URLS.stripe,
      },
      dodo: {
        name: 'Dodo Payments',
        steps: 'Open Webhooks -> Logs, locate the message, and click Replay on the matching delivery attempt.',
        docsLabel: 'Dodo Webhooks guide',
        docsUrl: PROVIDER_GUIDE_URLS.dodo,
      },
      waffo: {
        name: 'Waffo Pancake',
        steps: 'Inspect webhook configuration in Dashboard delivery logs, fix any endpoint issue, and click Resend on failed deliveries whose retries are exhausted.',
        docsLabel: 'Waffo Webhooks guide',
        docsUrl: PROVIDER_GUIDE_URLS.waffo,
      },
    },
  },
  ja: {
    title: '決済通知リマインダー（ローカル読み取り専用）',
    subtitle: '当サイトの注文と有効な通知履歴のみを参照します。決済ゲートウェイへの照会や台帳の書き換えは一切行いません。',
    refresh: '更新',
    channelHealthTitle: 'チャネル別の通知受信状況',
    statusHealthy: '正常受信中',
    statusCheckConfig: '通知設定の確認を推奨',
    statusInsufficientSignal: '判断不可',
    statusNoEventsYet: '未受信',
    lastValidNotice: '最終有効通知',
    neverReceived: '未受信',
    recentOrders: '直近の注文',
    merchantScope: '加盟店スコープ',
    configHintNote:
      '最近新しい注文がありましたが、対応する決済通知が届いていません。通知が届いていないか、単に支払いが完了していないだけの可能性があります。決済プラットフォームの送信履歴をご確認ください。',
    insufficientSignalNote:
      '直近 {days} 日間、有効な通知を受信しておらず、新規注文も少ないため現時点では判断できません。決済プラットフォームの送信履歴をご確認ください。',
    orderRemindersTitle: '決済完了ページからの帰還後 10 分以上未確認の注文',
    orderRemindersEmpty: '帰還から 10 分以上経過して未確認となっている注文はありません。',
    orderScopeHint: '対象範囲：直近 {days} 日以内の帰還注文（最大 {limit} 件を表示）。',
    orderCountTruncated: '{shown} / 全 {total} 件を表示',
    orderNeutralNotice:
      '購入者が決済完了ページから戻ってから 10 分以上経過しましたが、当サイトではまだ着金を確認できていません。決済手段の処理に時間がかかっているか、決済通知が未到達の可能性があります。まず決済プラットフォームで決済状況と通知配信ログをご確認ください。',
    returnedAt: '初回帰還',
    elapsedMinutes: '経過時間',
    inspectOrder: '注文を確認',
    manualGuideTitle: '決済プラットフォームでの手動確認・再送手順',
    manualGuideToggle: '3 チャネルの手動再送手順を表示',
    waffoBlindSpotTitle: 'Waffo 帰還の制約について',
    waffoBlindSpotBody:
      'Waffo では購入者が完了ページで Done をクリックした場合のみ当サイトに戻ります。Done を押さない場合、個別注文のリマインダーは出せず、チャネル全体の通知状況のみ確認できます。',
    providers: {
      stripe: {
        name: 'Stripe',
        steps: 'Workbench の Webhooks で送信先と Event deliveries を開き、配信履歴を確認してから対象イベントの Resend を実行してください。',
        docsLabel: 'Stripe 再送ガイド',
        docsUrl: PROVIDER_GUIDE_URLS.stripe,
      },
      dodo: {
        name: 'Dodo Payments',
        steps: 'Webhooks の Logs から該当メッセージを探し、対象の配信履歴で Replay をクリックしてください。',
        docsLabel: 'Dodo Webhooks ガイド',
        docsUrl: PROVIDER_GUIDE_URLS.dodo,
      },
      waffo: {
        name: 'Waffo Pancake',
        steps: 'Dashboard の配信ログで通知設定を確認・修正し、リトライ上限に達した失敗配信に対して Resend を実行してください。',
        docsLabel: 'Waffo 配信ログガイド',
        docsUrl: PROVIDER_GUIDE_URLS.waffo,
      },
    },
  },
  ko: {
    title: '결제 알림 리마인더 (로컬 읽기 전용)',
    subtitle: '사이트 내 주문과 유효한 알림 기록만 참조합니다. 결제 플랫폼을 직접 조회하거나 원장을 수정하지 않습니다.',
    refresh: '새로고침',
    channelHealthTitle: '채널별 알림 수신 상태',
    statusHealthy: '정상 수신 중',
    statusCheckConfig: '알림 설정 점검 권장',
    statusInsufficientSignal: '판단 보류',
    statusNoEventsYet: '아직 수신 없음',
    lastValidNotice: '마지막 유효 알림',
    neverReceived: '아직 수신 없음',
    recentOrders: '최근 주문',
    merchantScope: '가맹점 범위',
    configHintNote:
      '최근 새 주문이 있었지만 해당하는 결제 알림을 받지 못했습니다. 알림이 전달되지 않았거나 단순히 결제를 완료한 사람이 없었을 수 있으니 결제 플랫폼의 전송 기록을 확인해 보세요.',
    insufficientSignalNote:
      '최근 {days}일간 유효한 알림이 없었고 신규 주문도 적어 지금은 판단할 수 없습니다. 결제 플랫폼에서 전송 기록을 확인해 보세요.',
    orderRemindersTitle: '결제 완료 페이지 복귀 후 10분 이상 미확인 주문',
    orderRemindersEmpty: '구매자 복귀 후 10분 이상 미확인 상태인 주문이 없습니다.',
    orderScopeHint: '조회 범위: 최근 {days}일 내 복귀 주문, 최대 {limit}건 표시.',
    orderCountTruncated: '{shown} / 전체 {total}건 표시',
    orderNeutralNotice:
      '구매자가 결제 완료 페이지에서 돌아온 지 10분이 지났지만 사이트에서 아직 정산이 확인되지 않았습니다. 결제 수단 처리에 시간이 더 걸리거나 결제 알림이 아직 도착하지 않았을 수 있습니다. 먼저 결제 플랫폼에서 결제 상태와 알림 전송 로그를 확인하세요.',
    returnedAt: '최초 복귀',
    elapsedMinutes: '경과 시간',
    inspectOrder: '주문 보기',
    manualGuideTitle: '결제 플랫폼 수동 확인 및 재전송 안내',
    manualGuideToggle: 'Stripe, Dodo, Waffo 수동 재전송 방법 보기',
    waffoBlindSpotTitle: 'Waffo 복귀 사각지대 안내',
    waffoBlindSpotBody:
      'Waffo 구매자는 결제 완료 페이지에서 Done을 클릭해야 사이트로 돌아옵니다. Done을 누르지 않으면 개별 주문 리마인더를 띄울 수 없으며 채널 전체 알림 상태만 점검할 수 있습니다.',
    providers: {
      stripe: {
        name: 'Stripe',
        steps: 'Workbench의 Webhooks에서 대상과 Event deliveries를 확인한 뒤 해당 이벤트의 Resend를 누르세요.',
        docsLabel: 'Stripe 재전송 문서',
        docsUrl: PROVIDER_GUIDE_URLS.stripe,
      },
      dodo: {
        name: 'Dodo Payments',
        steps: 'Webhooks의 Logs에서 해당 메시지를 찾아 전송 기록의 Replay를 클릭하세요.',
        docsLabel: 'Dodo Webhooks 문서',
        docsUrl: PROVIDER_GUIDE_URLS.dodo,
      },
      waffo: {
        name: 'Waffo Pancake',
        steps: 'Dashboard 전송 기록에서 알림 설정을 점검 및 수정한 뒤 재시도가 소진된 실패 건에 대해 Resend를 실행하세요.',
        docsLabel: 'Waffo 전송 로그 문서',
        docsUrl: PROVIDER_GUIDE_URLS.waffo,
      },
    },
  },
  de: {
    title: 'Zahlungsbenachrichtigungs-Hinweise (nur lokal lesend)',
    subtitle: 'Nutzt ausschließlich lokale Bestell- und Webhook-Daten. Keine ausgehenden Gateway-Abfragen, keine Buchungen im Kontobuch.',
    refresh: 'Aktualisieren',
    channelHealthTitle: 'Webhook-Status je Kanal',
    statusHealthy: 'Benachrichtigungen aktiv',
    statusCheckConfig: 'Webhook-Konfiguration prüfen',
    statusInsufficientSignal: 'Nicht bestimmbar',
    statusNoEventsYet: 'Noch nichts empfangen',
    lastValidNotice: 'Letzte gültige Nachricht',
    neverReceived: 'Noch nichts empfangen',
    recentOrders: 'Aktuelle Bestellungen',
    merchantScope: 'Händlerbereich',
    configHintNote:
      'Für aktuelle Bestellungen gingen keine passenden Zahlungsbenachrichtigungen ein. Entweder kommen Benachrichtigungen nicht an oder es hat schlicht niemand die Zahlung abgeschlossen – prüfen Sie die Versandprotokolle beim Zahlungsanbieter.',
    insufficientSignalNote:
      'In den letzten {days} Tagen gingen keine gültigen Benachrichtigungen ein und die Bestellzahl ist zu gering für eine Einschätzung. Prüfen Sie die Versandprotokolle beim Zahlungsanbieter.',
    orderRemindersTitle: 'Seit 10+ Minuten nach Rückkehr unbestätigte Bestellungen',
    orderRemindersEmpty: 'Derzeit warten keine Bestellungen seit 10+ Minuten nach der Rückkehr des Käufers.',
    orderScopeHint: 'Prüfbereich: Rückkehrer der letzten {days} Tage, maximal {limit} Bestellungen angezeigt.',
    orderCountTruncated: '{shown} von {total} angezeigt',
    orderNeutralNotice:
      'Seit der Rückkehr des Käufers von der Abschlussseite sind mindestens 10 Minuten vergangen, ohne dass der Eingang bestätigt wurde. Die Zahlungsmethode benötigt möglicherweise länger oder die Benachrichtigung ist noch nicht eingetroffen. Prüfen Sie zuerst Zahlungsstatus und Zustellprotokolle beim Zahlungsanbieter.',
    returnedAt: 'Erste Rückkehr',
    elapsedMinutes: 'Wartezeit',
    inspectOrder: 'Bestellung prüfen',
    manualGuideTitle: 'Manuelle Prüfung & erneute Zustellung',
    manualGuideToggle: 'Schritte für Stripe, Dodo & Waffo anzeigen',
    waffoBlindSpotTitle: 'Hinweis zur Waffo-Rückkehr',
    waffoBlindSpotBody:
      'Waffo-Käufer kehren nur zurück, wenn sie auf der Abschlussseite auf Done klicken. Ohne Klick auf Done kann diese Seite keinen Einzelhinweis erstellen und nur den gesamten Kanalstatus prüfen.',
    providers: {
      stripe: {
        name: 'Stripe',
        steps: 'Öffnen Sie in Workbench den Bereich Webhooks, wählen Sie Ziel und Event deliveries und klicken Sie nach Prüfung auf Resend.',
        docsLabel: 'Stripe-Dokumentation',
        docsUrl: PROVIDER_GUIDE_URLS.stripe,
      },
      dodo: {
        name: 'Dodo Payments',
        steps: 'Öffnen Sie Webhooks -> Logs, suchen Sie die Nachricht und klicken Sie beim jeweiligen Zustellversuch auf Replay.',
        docsLabel: 'Dodo-Webhooks-Doku',
        docsUrl: PROVIDER_GUIDE_URLS.dodo,
      },
      waffo: {
        name: 'Waffo Pancake',
        steps: 'Prüfen Sie die Webhook-Konfiguration in den Dashboard-Zustellprotokollen und nutzen Sie nach der Behebung Resend für fehlgeschlagene Zustellungen ohne verbleibende Versuche.',
        docsLabel: 'Waffo-Webhooks-Doku',
        docsUrl: PROVIDER_GUIDE_URLS.waffo,
      },
    },
  },
  fr: {
    title: 'Rappels de notifications de paiement (lecture seule locale)',
    subtitle: 'Basé uniquement sur les commandes et notifications valides locales. Aucune requête sortante ni écriture comptable.',
    refresh: 'Actualiser',
    channelHealthTitle: 'Santé des webhooks par canal',
    statusHealthy: 'Notifications reçues',
    statusCheckConfig: 'Vérifier la configuration webhook',
    statusInsufficientSignal: 'Indéterminé',
    statusNoEventsYet: 'Aucune notification reçue',
    lastValidNotice: 'Dernière notification valide',
    neverReceived: 'Aucune notification reçue',
    recentOrders: 'Commandes récentes',
    merchantScope: 'Périmètre marchand',
    configHintNote:
      'Des commandes récentes ont été créées sans notification de paiement correspondante. Les notifications peuvent ne pas arriver, ou personne n’a simplement finalisé de paiement : vérifiez les journaux d’envoi sur la plateforme de paiement.',
    insufficientSignalNote:
      'Aucune notification valide reçue depuis {days} jours et trop peu de nouvelles commandes pour conclure. Vérifiez les journaux d’envoi sur la plateforme de paiement.',
    orderRemindersTitle: 'Commandes non confirmées 10+ minutes après retour acheteur',
    orderRemindersEmpty: 'Aucune commande n’attend depuis 10+ minutes après retour de paiement.',
    orderScopeHint: 'Périmètre : retours des {days} derniers jours, jusqu’à {limit} commandes affichées.',
    orderCountTruncated: '{shown} affichées sur {total}',
    orderNeutralNotice:
      'Plus de 10 minutes se sont écoulées depuis le retour de l’acheteur depuis la page de confirmation sans réception validée. Le moyen de paiement peut nécessiter plus de temps ou la notification n’est pas encore arrivée. Vérifiez d’abord le statut du paiement et les journaux de livraison sur la plateforme.',
    returnedAt: 'Premier retour',
    elapsedMinutes: 'Écoulé',
    inspectOrder: 'Voir la commande',
    manualGuideTitle: 'Vérification manuelle et renvoi sur les plateformes',
    manualGuideToggle: 'Afficher le guide manuel Stripe, Dodo et Waffo',
    waffoBlindSpotTitle: 'Limite de visibilité Waffo',
    waffoBlindSpotBody:
      'Les acheteurs Waffo ne reviennent sur le site qu’après avoir cliqué sur Done. Sans clic sur Done, aucun rappel par commande n’est possible ; seule la santé globale du canal peut être surveillée.',
    providers: {
      stripe: {
        name: 'Stripe',
        steps: 'Dans Workbench -> Webhooks, choisissez la destination et Event deliveries, vérifiez la tentative puis cliquez sur Resend.',
        docsLabel: 'Documentation Stripe',
        docsUrl: PROVIDER_GUIDE_URLS.stripe,
      },
      dodo: {
        name: 'Dodo Payments',
        steps: 'Dans Webhooks -> Logs, trouvez le message concerné puis cliquez sur Replay sur la livraison correspondante.',
        docsLabel: 'Documentation Dodo',
        docsUrl: PROVIDER_GUIDE_URLS.dodo,
      },
      waffo: {
        name: 'Waffo Pancake',
        steps: 'Vérifiez la configuration dans les journaux de livraison du Dashboard, corrigez-la puis utilisez Resend pour les livraisons échouées ayant épuisé leurs tentatives.',
        docsLabel: 'Documentation Waffo',
        docsUrl: PROVIDER_GUIDE_URLS.waffo,
      },
    },
  },
  es: {
    title: 'Recordatorios de notificaciones de pago (solo lectura local)',
    subtitle: 'Usa solo pedidos y avisos válidos locales. Nunca consulta plataformas externas ni modifica el libro contable.',
    refresh: 'Actualizar',
    channelHealthTitle: 'Estado de webhooks por canal',
    statusHealthy: 'Recibiendo avisos',
    statusCheckConfig: 'Revisar configuración webhook',
    statusInsufficientSignal: 'Sin datos suficientes',
    statusNoEventsYet: 'Aún no recibido',
    lastValidNotice: 'Último aviso válido',
    neverReceived: 'Aún no recibido',
    recentOrders: 'Pedidos recientes',
    merchantScope: 'Ámbito comercial',
    configHintNote:
      'Se registraron pedidos recientes sin notificaciones de pago correspondientes. Puede que los avisos no estén llegando o simplemente que nadie haya completado un pago; revisa los registros de envío en tu plataforma de pago.',
    insufficientSignalNote:
      'No se recibieron avisos válidos en los últimos {days} días y hay pocos pedidos nuevos para determinarlo. Revisa los registros de envío en la plataforma de pago.',
    orderRemindersTitle: 'Pedidos sin confirmar tras 10+ minutos desde el regreso del comprador',
    orderRemindersEmpty: 'No hay pedidos esperando más de 10 minutos tras el regreso del comprador.',
    orderScopeHint: 'Alcance: regresos de los últimos {days} días, mostrando hasta {limit} pedidos.',
    orderCountTruncated: 'Mostrando {shown} de {total}',
    orderNeutralNotice:
      'Han pasado más de 10 minutos desde que el comprador regresó de la página de pago sin confirmación en este sitio. El método de pago puede tardar más o la notificación aún no ha llegado. Verifica primero el estado del pago y los registros de entrega en la plataforma.',
    returnedAt: 'Primer regreso',
    elapsedMinutes: 'Transcurrido',
    inspectOrder: 'Ver pedido',
    manualGuideTitle: 'Guía de revisión manual y reenvío',
    manualGuideToggle: 'Mostrar pasos manuales para Stripe, Dodo y Waffo',
    waffoBlindSpotTitle: 'Nota sobre el regreso en Waffo',
    waffoBlindSpotBody:
      'Los compradores de Waffo solo regresan al hacer clic en Done en la página de finalización. Si no pulsan Done, este sitio no puede avisar por pedido individual y solo puede revisar la salud general del canal.',
    providers: {
      stripe: {
        name: 'Stripe',
        steps: 'Ve a Workbench -> Webhooks, elige el destino y Event deliveries, revisa el intento y pulsa Resend en el evento específico.',
        docsLabel: 'Documentación de Stripe',
        docsUrl: PROVIDER_GUIDE_URLS.stripe,
      },
      dodo: {
        name: 'Dodo Payments',
        steps: 'Ve a Webhooks -> Logs, busca el mensaje correspondiente y pulsa Replay en el intento de entrega.',
        docsLabel: 'Documentación de Dodo',
        docsUrl: PROVIDER_GUIDE_URLS.dodo,
      },
      waffo: {
        name: 'Waffo Pancake',
        steps: 'Revisa la configuración en los registros de entrega del Dashboard y, tras corregirla, usa Resend en las entregas fallidas que agotaron reintentos.',
        docsLabel: 'Documentación de Waffo',
        docsUrl: PROVIDER_GUIDE_URLS.waffo,
      },
    },
  },
  pt: {
    title: 'Lembretes de notificações de pagamento (somente leitura local)',
    subtitle: 'Usa apenas pedidos e avisos válidos locais. Nunca consulta gateways nem altera o livro-razão.',
    refresh: 'Atualizar',
    channelHealthTitle: 'Saúde de webhooks por canal',
    statusHealthy: 'Recebendo avisos',
    statusCheckConfig: 'Verificar configuração webhook',
    statusInsufficientSignal: 'Indeterminado',
    statusNoEventsYet: 'Ainda não recebido',
    lastValidNotice: 'Último aviso válido',
    neverReceived: 'Ainda não recebido',
    recentOrders: 'Pedidos recentes',
    merchantScope: 'Escopo do lojista',
    configHintNote:
      'Foram registrados pedidos recentes sem notificações de pagamento correspondentes. As notificações podem não estar chegando ou simplesmente ninguém concluiu um pagamento; confira os registros de envio na plataforma de pagamento.',
    insufficientSignalNote:
      'Nenhum aviso válido recebido nos últimos {days} dias e poucos pedidos novos para concluir. Verifique os registros de envio na plataforma de pagamento.',
    orderRemindersTitle: 'Pedidos sem confirmação 10+ minutos após o retorno do comprador',
    orderRemindersEmpty: 'Nenhum pedido está aguardando há 10+ minutos após o retorno do comprador.',
    orderScopeHint: 'Escopo: retornos dos últimos {days} dias, exibindo até {limit} pedidos.',
    orderCountTruncated: 'Exibindo {shown} de {total}',
    orderNeutralNotice:
      'Passaram-se mais de 10 minutos desde o retorno do comprador da página de conclusão sem confirmação neste site. O método de pagamento pode levar mais tempo ou a notificação ainda não chegou. Verifique primeiro o status do pagamento e os logs de entrega na plataforma.',
    returnedAt: 'Primeiro retorno',
    elapsedMinutes: 'Decorrido',
    inspectOrder: 'Ver pedido',
    manualGuideTitle: 'Guia de verificação manual e reenvio',
    manualGuideToggle: 'Mostrar passos manuais para Stripe, Dodo e Waffo',
    waffoBlindSpotTitle: 'Aviso sobre retorno no Waffo',
    waffoBlindSpotBody:
      'Compradores do Waffo só retornam ao clicar em Done na página de conclusão. Sem clicar em Done, este site não consegue lembrar por pedido individual e só pode verificar a saúde geral do canal.',
    providers: {
      stripe: {
        name: 'Stripe',
        steps: 'Acesse Workbench -> Webhooks, escolha o destino e Event deliveries, confira a tentativa e clique em Resend no evento específico.',
        docsLabel: 'Documentação Stripe',
        docsUrl: PROVIDER_GUIDE_URLS.stripe,
      },
      dodo: {
        name: 'Dodo Payments',
        steps: 'Acesse Webhooks -> Logs, localize a mensagem e clique em Replay na tentativa de entrega correspondente.',
        docsLabel: 'Documentação Dodo',
        docsUrl: PROVIDER_GUIDE_URLS.dodo,
      },
      waffo: {
        name: 'Waffo Pancake',
        steps: 'Verifique a configuração nos logs de entrega do Dashboard e, após corrigir, use Resend nas entregas com falha cujas tentativas terminaram.',
        docsLabel: 'Documentação Waffo',
        docsUrl: PROVIDER_GUIDE_URLS.waffo,
      },
    },
  },
}

export function getPaymentReminderCopy(locale: PaymentReminderLocale): PaymentReminderCopy {
  return COPY[locale] ?? COPY.en
}
