import type { AuthAndAccountCopy, CommerceLocale } from '../auth/auth-copy.ts'
import type { messages } from '../messages.ts'
import type { settingsCopy } from '../settings-copy.ts'

type CommerceMessages = (typeof messages)[CommerceLocale]
type CommerceSettingsWords = (typeof settingsCopy)[CommerceLocale]

/**
 * Pure presentation-layer credit unit formatter.
 * Never touches D1 schemas, billing core, or ledger arithmetic.
 * When `creditUnit` is omitted, returns the exact existing default strings byte-for-byte.
 */
export type CreditUnitConfig = string | Readonly<Partial<Record<string, string>>>

function cleanUnit(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw.replace(/[\x00-\x1f\x7f]/g, '').trim()
  if (!cleaned) return null
  return Array.from(cleaned).slice(0, 24).join('')
}

export function resolveCreditUnit(
  locale: CommerceLocale,
  config?: CreditUnitConfig | null,
): string | null {
  if (!config) return null
  if (typeof config === 'string') return cleanUnit(config)
  if (typeof config !== 'object') return null
  const direct = cleanUnit(config[locale])
  if (direct) return direct
  const english = cleanUnit(config.en)
  if (english) return english
  for (const val of Object.values(config)) {
    const candidate = cleanUnit(val)
    if (candidate) return candidate
  }
  return null
}

export interface CreditUnitDisplayCopy {
  readonly unit: string | null
  readonly availableLabel: string
  readonly navCredits: string
  readonly navGroupBilling: string
  readonly quickTopUp: string
  readonly creditsSubtitle: string
  readonly batchesHeading: string
  readonly noBatches: string
  readonly noLedger: string
  readonly balanceHint: string
  readonly lowBalanceNotice: string
  readonly lowBalanceToggle: string
  readonly frozenDisputeText: (formattedAmount: string) => string
  readonly oneTimeUnitsText: (formattedUnits: string) => string
  readonly cycleUnitsText: (formattedUnits: string) => string
  readonly redeemSuccessText: (formattedUnits: string) => string
  readonly redeemHistoryUnit: string
}

export function resolveCreditUnitCopy(
  locale: CommerceLocale,
  config: CreditUnitConfig | null | undefined,
  defaults: {
    readonly copy: CommerceMessages
    readonly words: CommerceSettingsWords
    readonly ui: AuthAndAccountCopy
  },
): CreditUnitDisplayCopy {
  const unit = resolveCreditUnit(locale, config)
  const { copy, words, ui } = defaults
  if (!unit) {
    return {
      unit: null,
      availableLabel: copy.credits,
      navCredits: ui.navCredits,
      navGroupBilling: ui.navGroupBilling,
      quickTopUp: ui.quickTopUp,
      creditsSubtitle: ui.creditsSubtitle,
      batchesHeading: ui.batchesHeading,
      noBatches: ui.noBatches,
      noLedger: ui.noLedger,
      balanceHint: words.balance,
      lowBalanceNotice: words.low,
      lowBalanceToggle: words.notify,
      frozenDisputeText: amount => words.frozenCreditsHeld.replace('{amount}', amount),
      oneTimeUnitsText: units => copy.oneTimeCredits.replace('{units}', units),
      cycleUnitsText: units => copy.cycleCredits.replace('{units}', units),
      redeemSuccessText: units => ui.redeemSuccessCredits.replace('{units}', units),
      redeemHistoryUnit: copy.credits,
    }
  }

  switch (locale) {
    case 'zh':
      return {
        unit,
        availableLabel: `可用${unit}`,
        navCredits: `${unit}明细`,
        navGroupBilling: `订单与${unit}`,
        quickTopUp: `购买${unit}或升级`,
        creditsSubtitle: `查看${unit}发放批次与最近使用明细。`,
        batchesHeading: `${unit}批次`,
        noBatches: `暂无${unit}批次记录。`,
        noLedger: `暂无${unit}变动明细。`,
        balanceHint: `当前空间可用${unit}余额。`,
        lowBalanceNotice: `剩余${unit}偏低，建议及时补充。`,
        lowBalanceToggle: `剩余少于 10 ${unit}时在本页提醒，不发送邮件。`,
        frozenDisputeText: amount => `另有 ${amount} ${unit}因支付争议审核暂时冻结，不影响其他可用余额。`,
        oneTimeUnitsText: units => `一次性到账 ${units} ${unit}`,
        cycleUnitsText: units => `每周期包含 ${units} ${unit}`,
        redeemSuccessText: units => `兑换成功，已向当前空间发放 +${units} ${unit}。`,
        redeemHistoryUnit: unit,
      }
    case 'ja':
      return {
        unit,
        availableLabel: `利用可能な${unit}`,
        navCredits: `${unit}履歴`,
        navGroupBilling: `請求と${unit}`,
        quickTopUp: `${unit}を追加またはアップグレード`,
        creditsSubtitle: `${unit}の付与バッチと最近の利用履歴を確認できます。`,
        batchesHeading: `${unit}バッチ`,
        noBatches: `${unit}バッチはまだありません。`,
        noLedger: `${unit}の履歴はまだありません。`,
        balanceHint: `現在のワークスペースで利用可能な${unit}残高です。`,
        lowBalanceNotice: `残りの${unit}が少なくなっています。`,
        lowBalanceToggle: `残りが 10 ${unit}未満になったらこのページでお知らせする（メールは送信しません）。`,
        frozenDisputeText: amount => `決済異議申し立ての確認中のため、別途 ${amount} ${unit}が一時保留されています。`,
        oneTimeUnitsText: units => `買い切りで ${units} ${unit}を付与`,
        cycleUnitsText: units => `各期間に ${units} ${unit}を含む`,
        redeemSuccessText: units => `引き換えが完了しました。+${units} ${unit}が追加されました。`,
        redeemHistoryUnit: unit,
      }
    case 'ko':
      return {
        unit,
        availableLabel: `사용 가능한 ${unit}`,
        navCredits: `${unit} 내역`,
        navGroupBilling: `결제 및 ${unit}`,
        quickTopUp: `${unit} 충전 또는 업그레이드`,
        creditsSubtitle: `${unit} 지급 배치와 최근 사용 내역을 확인합니다.`,
        batchesHeading: `${unit} 배치`,
        noBatches: `아직 ${unit} 배치가 없습니다.`,
        noLedger: `아직 ${unit} 사용 내역이 없습니다.`,
        balanceHint: `현재 공간에서 사용 가능한 ${unit} 잔액입니다.`,
        lowBalanceNotice: `남은 ${unit}이(가) 부족합니다.`,
        lowBalanceToggle: `잔액이 10 ${unit} 미만일 때 이 페이지에서 알림(이메일 미발송).`,
        frozenDisputeText: amount => `결제 이의 검토 중으로 ${amount} ${unit}이(가) 일시 보류되어 있습니다.`,
        oneTimeUnitsText: units => `1회 지급 ${units} ${unit}`,
        cycleUnitsText: units => `주기당 ${units} ${unit} 포함`,
        redeemSuccessText: units => `코드가 등록되어 +${units} ${unit}이(가) 지급되었습니다.`,
        redeemHistoryUnit: unit,
      }
    case 'de':
      return {
        unit,
        availableLabel: `Verfügbare ${unit}`,
        navCredits: `${unit}-Verlauf`,
        navGroupBilling: `Abrechnung & ${unit}`,
        quickTopUp: `${unit} hinzufügen oder upgraden`,
        creditsSubtitle: `Übersicht über gewährte ${unit}, aktive Pakete und letzte Nutzung.`,
        batchesHeading: `${unit}-Pakete`,
        noBatches: `Noch keine ${unit}-Pakete vorhanden.`,
        noLedger: `Noch keine ${unit}-Aktivitäten vorhanden.`,
        balanceHint: `Aktuell verfügbares ${unit}-Guthaben in diesem Bereich.`,
        lowBalanceNotice: `Dein ${unit}-Guthaben ist niedrig.`,
        lowBalanceToggle: `Auf dieser Seite erinnern, wenn weniger als 10 ${unit} übrig sind (keine E-Mail).`,
        frozenDisputeText: amount => `Weitere ${amount} ${unit} sind wegen einer laufenden Zahlungsprüfung vorübergehend gesperrt.`,
        oneTimeUnitsText: units => `Einmalig ${units} ${unit}`,
        cycleUnitsText: units => `${units} ${unit} pro Zeitraum`,
        redeemSuccessText: units => `Eingelöst: +${units} ${unit} wurden diesem Bereich gutgeschrieben.`,
        redeemHistoryUnit: unit,
      }
    case 'fr':
      return {
        unit,
        availableLabel: `${unit} disponibles`,
        navCredits: `Historique (${unit})`,
        navGroupBilling: `Facturation & ${unit}`,
        quickTopUp: `Ajouter des ${unit} ou passer au supérieur`,
        creditsSubtitle: `Détail des attributions de ${unit}, lots actifs et utilisations récentes.`,
        batchesHeading: `Lots de ${unit}`,
        noBatches: `Aucun lot de ${unit} pour le moment.`,
        noLedger: `Aucune activité de ${unit} enregistrée.`,
        balanceHint: `Solde de ${unit} disponible dans cet espace.`,
        lowBalanceNotice: `Votre solde de ${unit} est bas.`,
        lowBalanceToggle: `Afficher un rappel ici s’il reste moins de 10 ${unit} (sans e-mail).`,
        frozenDisputeText: amount => `${amount} ${unit} supplémentaires sont temporairement gelés pendant l’examen d’un litige.`,
        oneTimeUnitsText: units => `${units} ${unit} ajoutés une fois`,
        cycleUnitsText: units => `${units} ${unit} par période`,
        redeemSuccessText: units => `Code utilisé : +${units} ${unit} ajoutés à cet espace.`,
        redeemHistoryUnit: unit,
      }
    case 'es':
      return {
        unit,
        availableLabel: `${unit} disponibles`,
        navCredits: `Historial de ${unit}`,
        navGroupBilling: `Facturación y ${unit}`,
        quickTopUp: `Añadir ${unit} o mejorar plan`,
        creditsSubtitle: `Detalle de asignaciones de ${unit}, lotes activos y uso reciente.`,
        batchesHeading: `Lotes de ${unit}`,
        noBatches: `Todavía no hay lotes de ${unit}.`,
        noLedger: `Todavía no hay actividad de ${unit}.`,
        balanceHint: `Saldo disponible de ${unit} en este espacio.`,
        lowBalanceNotice: `Te quedan pocos ${unit}.`,
        lowBalanceToggle: `Avisar en esta página si quedan menos de 10 ${unit} (sin correos).`,
        frozenDisputeText: amount => `Hay ${amount} ${unit} retenidos temporalmente mientras se revisa una disputa de pago.`,
        oneTimeUnitsText: units => `${units} ${unit} añadidos una sola vez`,
        cycleUnitsText: units => `${units} ${unit} por periodo`,
        redeemSuccessText: units => `Canje completado: +${units} ${unit} añadidos a este espacio.`,
        redeemHistoryUnit: unit,
      }
    case 'pt':
      return {
        unit,
        availableLabel: `${unit} disponíveis`,
        navCredits: `Histórico de ${unit}`,
        navGroupBilling: `Faturação e ${unit}`,
        quickTopUp: `Adicionar ${unit} ou atualizar plano`,
        creditsSubtitle: `Detalhe de concessões de ${unit}, lotes ativos e utilização recente.`,
        batchesHeading: `Lotes de ${unit}`,
        noBatches: `Ainda não existem lotes de ${unit}.`,
        noLedger: `Ainda não há movimentos de ${unit}.`,
        balanceHint: `Saldo de ${unit} disponível neste espaço.`,
        lowBalanceNotice: `O saldo de ${unit} está baixo.`,
        lowBalanceToggle: `Avisar nesta página quando restarem menos de 10 ${unit} (sem e-mail).`,
        frozenDisputeText: amount => `Mais ${amount} ${unit} estão temporariamente retidos durante a análise de uma disputa.`,
        oneTimeUnitsText: units => `${units} ${unit} adicionados de uma vez`,
        cycleUnitsText: units => `${units} ${unit} por período`,
        redeemSuccessText: units => `Código resgatado: +${units} ${unit} adicionados a este espaço.`,
        redeemHistoryUnit: unit,
      }
    default:
      return {
        unit,
        availableLabel: `Available ${unit}`,
        navCredits: `${unit} Ledger`,
        navGroupBilling: `Billing & ${unit}`,
        quickTopUp: `Add ${unit} or upgrade`,
        creditsSubtitle: `Detailed breakdown of ${unit} grants, active batches, and recent usage.`,
        batchesHeading: `${unit} batches`,
        noBatches: `No ${unit} batches yet.`,
        noLedger: `No ${unit} activity recorded yet.`,
        balanceHint: `Current available ${unit} balance in this space.`,
        lowBalanceNotice: `Your ${unit} balance is running low.`,
        lowBalanceToggle: `Remind me on this page when fewer than 10 ${unit} remain (no email).`,
        frozenDisputeText: amount => `Another ${amount} ${unit} are temporarily held while a payment dispute is under review.`,
        oneTimeUnitsText: units => `${units} ${unit} added once`,
        cycleUnitsText: units => `${units} ${unit} per billing cycle`,
        redeemSuccessText: units => `Redeemed! +${units} ${unit} added to this space.`,
        redeemHistoryUnit: unit,
      }
  }
}
