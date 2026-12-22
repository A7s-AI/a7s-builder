import type { ReactNode } from 'react'
import type { AppShellNavGroup, AppShellNavItem } from '../components/shell/AppShell'
import type { AccountContextValue, AccountLanguage, AccountProduct } from './account-context.tsx'

export interface AccountBackLink {
  /** Target path or URL (for example `/` or `/workspace`). */
  readonly href: string
  /** Visible button label shown in the account console topbar. */
  readonly label: string
}

/**
 * Extension hooks for customizing `/account` and its nested routes without modifying
 * generated route files (`src/routes/account*.tsx`). Edit `src/commerce/account-custom.tsx`
 * (preserved by `upgrade:starter`) to supply product-specific behavior.
 */
export interface AccountCustomization {
  /**
   * Customize or hide the topbar return link (defaults to `/studio?lang=<lang>`).
   * Return `null` to omit the link, or `undefined` to keep the default.
   */
  readonly backLink?: (ctx: AccountContextValue) => AccountBackLink | null | undefined
  /**
   * Customize the brand header link target in the sidebar (defaults to `/?lang=<lang>`).
   */
  readonly brandHref?: (language: AccountLanguage) => string
  /**
   * Render extra action controls in the topbar before the language selector.
   */
  readonly topbarActions?: (ctx: AccountContextValue) => ReactNode
  /**
   * Append extra items to the primary sidebar navigation group.
   */
  readonly extraNavItems?: (ctx: AccountContextValue) => readonly AppShellNavItem[]
  /**
   * Append extra navigation groups to the sidebar.
   */
  readonly extraNavGroups?: (ctx: AccountContextValue) => readonly AppShellNavGroup[]
  /**
   * Render product-specific cards on `/account` (Overview).
   */
  readonly overviewSections?: (ctx: AccountContextValue) => ReactNode
  /**
   * Render product-specific cards on `/account/profile`.
   */
  readonly profileSections?: (ctx: AccountContextValue) => ReactNode
  /**
   * Render product-specific cards on `/account/security` (above account deletion).
   */
  readonly securitySections?: (ctx: AccountContextValue) => ReactNode
  /**
   * Render an informational notice card on `/account/billing`.
   */
  readonly billingNotice?: (ctx: AccountContextValue) => ReactNode
  /**
   * Filter or reorder catalog offers shown on `/account/billing`.
   */
  readonly filterProducts?: (
    products: readonly AccountProduct[],
    ctx: AccountContextValue,
  ) => readonly AccountProduct[]
  /**
   * When `true`, omits the raw SKU identifier from the unavailable-offer notice on `/account/billing`.
   */
  readonly hideUnavailableSkuCode?: boolean
}
