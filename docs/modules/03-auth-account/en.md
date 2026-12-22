---
slug: auth-account
order: 30
group: core
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:core"
routes: [/sign-in, /sign-up, /forgot-password, /reset-password, /verify-email, /account, /account/profile, /account/security, /account/redeem, /account/support]
env_vars: [EMAIL_ALIAS_NORMALIZATION_ENABLED, TURNSTILE_SECRET_KEY, TURNSTILE_HOSTNAMES, SIGNUP_BONUS_ENABLED]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/auth-account/auth-sign-in-en.webp
hero_dark_image: null
diagram: /docs/diagrams/auth-account.svg
start_anchor: "#155-standalone-auth-routes-account-center-and-dual-source-localized-blogs"
prev: themes-design-md
next: commerce
title: "Authentication, Email Normalization & Account Center"
nav_label: "Auth & Account"
summary: "Five standalone auth routes with PBKDF2-SHA256, magic links, Google OAuth, Turnstile, whitelist email normalization, and strict X-Account-Scope workspace isolation."
hero_alt: "A7s Builder standalone sign-in screen showing email magic link, password, and Google OAuth options."
---

The `commerce` module ships five dedicated authentication pages, a nine-section account center plus support tickets, whitelist email alias normalization, and strict workspace isolation between personal and team spaces.

## Auth & Isolation Flow

```mermaid
flowchart LR
  A["5 auth routes"] --> B["email-normalize"]
  B --> C["Session / OAuth"]
  C --> D["X-Account-Scope"]
  D --> E["/account/* AppShell"]
```

| Route | Purpose |
| --- | --- |
| `/sign-in` | Password, magic link, or Google OAuth (plus optional One Tap) |
| `/sign-up` | Registration with 60s cross-tab resend cooldown and Turnstile |
| `/forgot-password` | Reset link dispatch without email-enumeration leaks |
| `/reset-password` | Token validation and PBKDF2-SHA256 password update |
| `/verify-email` | Confirmation gate and optional verified signup bonus grant |

Legacy hash links (`/account#login=...`, `#reset=...`, `#verify-email=...`, `#invite=...`, `#orders`) redirect transparently to these standalone routes, and `returnTo` targets are validated to block open redirects.

## Account Center & Workspace Isolation

![A7s Builder account profile page with R2 avatar upload and workspace switcher](/docs/assets/docs/auth-account/account-profile-en.webp)

`/account/*` uses a shared `AppShell` with **9 core subpages** (`/account`, `profile`, `security`, `billing`, `credits`, `team`, `files`, `apikeys`, `redeem`) plus `/account/support`. Every authenticated request attaches `X-Account-Scope` and `X-Account-Session`:

- Switching between Personal and Team spaces in another tab returns HTTP `409 scope_changed` instead of writing into the wrong account.
- React Query caches run `cancelQueries()` before `removeQueries()` on actor switch, expiry (`401`), or cross-tab sign-out.
- Avatar reads serve safe raster images via R2 with `X-Content-Type-Options: nosniff` and `ETag`/`304`; SVG, HTML, and XML are forced to `attachment`.

![A7s Builder account security page with session expiry, Google linking, and deletion guard](/docs/assets/docs/auth-account/account-security-en.webp)

### Customize the account center

With Commerce installed, edit `accountCustomization` in `src/commerce/account-custom.tsx` to add navigation, actions or cards. The upgrade plan adds this file only if missing and preserves your edits. Update `src/commerce/account-custom.types.ts` and the account routes together.

Use trusted site paths such as `/account/billing?sku=pro`. Sidebar items keep the query and the current language. Include `lang` in custom brand and back links yourself. The back link is hidden on small screens. Call React Hooks inside a component returned by a callback. Only workspace owners see `billingNotice`. Filtering offers does not change permissions.

## Email Normalization & Verified Signup Bonus

`src/commerce/email-normalize.ts` computes a canonical HMAC fingerprint without mutating existing `starter_users.login_hash` values:

- **Gmail folding**: `gmail.com` and `googlemail.com` strip dots and `+tag` suffixes for bonus deduplication.
- **Plus-tag folding**: `outlook.com`, `hotmail.com`, `live.com`, `icloud.com`, `me.com`, `mac.com`, `fastmail.com`, `proton.me`, and `protonmail.com` strip `+tag` while preserving dots.
- **Disposable domains**: Built-in disposable domains suppress **free welcome credits only** and never block paid checkout.

> [!NOTE]
> `SIGNUP_BONUS_ENABLED` defaults to `false`. When explicitly enabled, verified accounts receive `20` credits expiring in `30` days inside the verification atomic batch, capped at `200` grants per UTC day (`SIGNUP_BONUS_DAILY_CAP`).

## Turnstile & Mail Deliverability

Enable Turnstile on sign-up and sign-in flows by setting `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, and `TURNSTILE_HOSTNAMES` (exact deployed hostnames).

For password reset, magic links, and verification mail, `sendMailWithFallback` retries the primary provider twice (200 ms backoff) before failing over across Cloudflare Email (default), Resend, or HTTPS SMTP relay. If every channel fails, the server deletes the undelivered token hash, logs a redacted warning, and returns the exact same success payload as an unknown address so attackers cannot enumerate accounts.

![A7s Builder redeem code page inside the account center](/docs/assets/docs/auth-account/account-redeem-en.webp)

> [!TIP]
> Check `email_alias_normalization` and Turnstile binding status from `/admin/settings` under **Authentication & Access** before launching public registration.
