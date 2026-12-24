/**
 * Pure presentation policy for `/account` navigation, role badges, support entry,
 * and avatar card visibility. Decoupled from React routes for unit testability
 * and strict legacy (< v1.8.0) zero-drift compatibility.
 */

export interface AccountChromePolicyInput {
  readonly teamsEnabled: boolean
  readonly accountKind: 'personal' | 'team'
  readonly accountCount: number
  readonly canAvatar: boolean
  readonly hasAvatarUrl: boolean
  readonly hasPlansOrCredits: boolean
  readonly showCredits: boolean
  readonly hasRedeem: boolean
  readonly supportOpenCount?: number
  readonly hasSupportTickets?: boolean
  readonly hasOpenDispute?: boolean
  readonly isV180Plus: boolean
}

export interface AccountChromePolicy {
  readonly isSoloPersonal: boolean
  /**
   * On v1.8.0+ sites, when billing has only a single "Orders" link whose label
   * duplicates the group header ("Orders" / "订单记录"), fold it into the primary
   * group so the sidebar never renders a duplicate heading above a single item.
   * Legacy (< v1.8.0) sites keep the separate group for zero drift.
   */
  readonly mergeSingleOrdersIntoGeneral: boolean
  /**
   * Hide the redundant "Personal · Owner" role badge / subtitle on v1.8.0+
   * single-user personal sites; always show for teams, multi-space, and legacy sites.
   */
  readonly showRoleBadge: boolean
  /**
   * Support navigation remains visible across personal, team, new, and legacy sites.
   */
  readonly showSupportInNav: boolean
  /**
   * Hide the empty dashed upload card & operator storage warning on v1.8.0+
   * sites when neither avatar upload nor an existing avatar URL is present.
   */
  readonly showAvatarUploadCard: boolean
}

export function resolveAccountChromePolicy(input: AccountChromePolicyInput): AccountChromePolicy {
  const isSoloPersonal = !input.teamsEnabled && input.accountKind === 'personal' && input.accountCount <= 1
  const mergeSingleOrdersIntoGeneral = input.isV180Plus && !input.showCredits && !input.hasPlansOrCredits && !input.hasRedeem
  const slimSoloCustomer = input.isV180Plus && isSoloPersonal

  const showRoleBadge = !slimSoloCustomer
  const showSupportInNav = true
  const showAvatarUploadCard = !input.isV180Plus || input.canAvatar || input.hasAvatarUrl

  return {
    isSoloPersonal,
    mergeSingleOrdersIntoGeneral,
    showRoleBadge,
    showSupportInNav,
    showAvatarUploadCard,
  }
}
