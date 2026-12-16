---
type: fix
bump: patch
---

The account page now checks for delayed payment confirmations after checkout and updates orders and credits without a manual reload.

For existing Commerce projects, copy modules/commerce/src/commerce/checkout-return.ts into src/commerce/checkout-return.ts and merge the changes to src/routes/account.tsx and src/commerce/order-card.tsx, keeping any local customizations. Thanks @netlogs (#14).
