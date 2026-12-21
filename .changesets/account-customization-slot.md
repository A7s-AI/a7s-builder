---
type: feat
bump: minor
---

Add a user-owned `src/commerce/account-custom.tsx` extension slot for customizing the `/account` workspace without editing generated route files.

- Introduces `AccountCustomization` in `src/commerce/account-custom.types.ts` and a default empty `accountCustomization` export in `src/commerce/account-custom.tsx`.
- Supports customizing the sidebar brand link, topbar return link (for example returning to `/` or a custom workspace route instead of `/studio`), extra topbar actions, extra sidebar navigation items/groups, custom cards on overview/profile/security routes, and billing offer filtering/notices.
- Registers `src/commerce/account-custom.tsx` as a create-if-missing user-owned file in `upgrade:starter` so downstream customizations survive future upgrades cleanly.
