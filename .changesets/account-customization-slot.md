---
type: feat
bump: minor
upgrade:
  action: For Commerce projects, update the account routes and types together. Create src/commerce/account-custom.tsx only if missing and preserve existing customizations.
  files:
    - src/commerce/account-custom.tsx
    - src/commerce/account-custom.types.ts
    - src/routes/account.tsx
    - src/routes/account.index.tsx
    - src/routes/account.profile.tsx
    - src/routes/account.security.tsx
    - src/routes/account.billing.tsx
  handoff:
    - Merge local route edits manually and move product-specific UI into account-custom.tsx where possible.
    - Run pnpm run typecheck and pnpm run lint, then check account navigation and owner billing.
---

Add a user-owned `src/commerce/account-custom.tsx` extension slot for customizing the `/account` workspace without editing generated route files.

- Introduces `AccountCustomization` in `src/commerce/account-custom.types.ts` and a default empty `accountCustomization` export in `src/commerce/account-custom.tsx`.
- Supports customizing the sidebar brand link, topbar return link (for example returning to `/` or a custom workspace route instead of `/studio`), extra topbar actions, extra sidebar navigation items/groups, custom cards on overview/profile/security routes, and billing offer filtering/notices.
- Registers `src/commerce/account-custom.tsx` as a create-if-missing user-owned file in `upgrade:starter` so downstream customizations survive future upgrades cleanly.

Thanks @netlogs (#37).
