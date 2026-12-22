import type { ReactNode } from 'react'
import type { AppShellNavGroup, AppShellNavItem } from '../components/shell/AppShell'
import type { AccountContextValue, AccountLanguage, AccountProduct } from './account-context.tsx'

export interface AccountBackLink {
  /** Use a trusted site path such as `/workspace?lang=${ctx.language}`. */
  readonly href: string
  /** Visible button label shown in the account console topbar. */
  readonly label: string
}

/**
 * Callbacks for customizing `/account` and its nested routes without modifying
 * generated route files (`src/routes/account*.tsx`). Edit `src/commerce/account-custom.tsx`
 * (preserved by `upgrade:starter`) to supply product-specific behavior.
 *
 * These callbacks can run conditionally during render. Keep them pure. If you need
 * React Hooks, return a component such as `<MyCard />` and call Hooks inside it.
 * Use trusted site paths starting with a single slash. Sidebar items keep query
 * parameters and use the current account language. For the brand and back links,
 * include `?lang=...` yourself to keep the language across a full page load.
 */
export interface AccountCustomization {
  /**
   * Customize or hide the topbar return link (defaults to `/studio?lang=<lang>`).
   * Return `null` to omit the link, or `undefined` to keep the default.
   * The link is hidden on small screens below the `sm` breakpoint.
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
   * Append items to the sidebar group with id `general`.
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
   * Render an informational notice on `/account/billing` for workspace owners only.
   */
  readonly billingNotice?: (ctx: AccountContextValue) => ReactNode
  /**
   * Filter or reorder offers for the owner-only billing view. This callback also
   * runs for non-owners. It only affects presentation and SKU matching, never authorization.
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
