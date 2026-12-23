import type { AuthAndAccountCopy } from '../auth/auth-copy.ts'
import type { CreditLedgerEntryView } from './entitlements.ts'

export type CreditLedgerDisplayEntry = Pick<CreditLedgerEntryView, 'action' | 'taskId'>
export type CreditLedgerDisplayAmountEntry = Pick<CreditLedgerEntryView, 'action' | 'taskId' | 'units'>

/**
 * Presentation-only helpers for `/account/credits` ledger rows (never alters ledger math or SQL):
 * - `hold` and `release` are neutral temporary reservations (no +/- sign, muted gray, outline badge),
 *   matching the admin credits table so customers never mistake a hold + spend for a double charge.
 * - `grant` is positive (`+`).
 * - `admin_adjust` with no `taskId` is an owner credit grant (`+`);
 *   `admin_adjust` linked to a deduction `taskId` is an owner deduction (`-`).
 */
export function isCreditLedgerEntryNeutral(entry: Pick<CreditLedgerEntryView, 'action'>): boolean {
  return entry.action === 'hold' || entry.action === 'release'
}

export function isCreditLedgerEntryPositive(entry: CreditLedgerDisplayEntry): boolean {
  if (entry.action === 'grant') return true
  if (entry.action === 'admin_adjust') return !entry.taskId
  return false
}

export function formatCreditLedgerUnits(
  entry: CreditLedgerDisplayAmountEntry,
  formatter: Pick<Intl.NumberFormat, 'format'> = new Intl.NumberFormat('en'),
): string {
  const formatted = formatter.format(Math.abs(entry.units))
  if (isCreditLedgerEntryNeutral(entry)) return formatted
  return `${isCreditLedgerEntryPositive(entry) ? '+' : '-'}${formatted}`
}

export function creditLedgerAmountToneClass(entry: CreditLedgerDisplayEntry): string {
  if (isCreditLedgerEntryNeutral(entry)) return 'text-muted-foreground'
  return isCreditLedgerEntryPositive(entry) ? 'text-success-ink' : 'text-foreground'
}

export function creditLedgerActionLabel(
  action: string,
  ui: Pick<
    AuthAndAccountCopy,
    'actionGrant' | 'actionSpend' | 'actionHold' | 'actionRelease' | 'actionReclaim' | 'actionAdminAdjust'
  >,
): string {
  switch (action) {
    case 'grant':
      return ui.actionGrant
    case 'spend':
      return ui.actionSpend
    case 'hold':
      return ui.actionHold
    case 'release':
      return ui.actionRelease
    case 'reclaim':
      return ui.actionReclaim
    case 'admin_adjust':
      return ui.actionAdminAdjust
    default:
      return action
  }
}

export function creditLedgerActionVariant(
  entry: CreditLedgerDisplayEntry,
): 'success' | 'destructive' | 'warning' | 'secondary' | 'outline' {
  if (isCreditLedgerEntryNeutral(entry)) return 'outline'
  if (entry.action === 'grant') return 'success'
  if (entry.action === 'admin_adjust') return isCreditLedgerEntryPositive(entry) ? 'success' : 'warning'
  if (entry.action === 'reclaim') return 'destructive'
  return 'secondary'
}
