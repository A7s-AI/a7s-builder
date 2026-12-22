---
type: fix
bump: patch
---

Preserve the originating page via `returnTo` when signing in from `SiteHeader` and `CommerceNavigation`, and block auth-route redirect loops in `destination()`.

- `SiteHeader` accepts an optional `signInReturnTo` prop (wired automatically from `MarketingLayout` via `useLocation().publicHref`, with a client-side fallback when omitted) so guests clicking **Sign in** on marketing or custom pages return to their original page after authentication.
- `CommerceNavigation` routes signed-out guests directly through `/sign-in?lang=<locale>&returnTo=<path>` via the new `signInHref()` helper instead of dropping the origin path.
- `destination()` in `return.ts` now also blocks `/sign-up`, `/forgot-password`, `/reset-password`, and trailing-slash auth route variants while keeping `/verify-email` allowed for email-verification handoff.
