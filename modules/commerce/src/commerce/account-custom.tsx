import type { AccountCustomization } from './account-custom.types.ts'

/**
 * User-owned extension slot for `/account`. Customize this file to add product-specific
 * navigation, cards, billing filters, or a custom home/workspace return link while keeping
 * `src/routes/account*.tsx` cleanly upgradeable via `upgrade:starter`.
 */
export const accountCustomization: AccountCustomization = {}
