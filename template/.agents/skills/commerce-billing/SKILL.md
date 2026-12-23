---
name: commerce-billing
description: Mandatory engineering rules for accounts, auth, Google One Tap, transactional mail, D1 credit ledger, Waffo Pancake / Dodo Payments / Stripe billing, webhooks, refunds, disputes, and /account customization in Commerce-enabled A7s Builder projects.
---

# Commerce, Accounts & Billing Engineering SOP

Read this skill **in full** before modifying any authentication, account center, credit ledger, checkout, webhook, refund, dispute, or transactional mail code (`src/commerce/**`, `commerce/**`).

## 1. Payment Providers, Billing Modules & Ledger Invariants

- **Three Built-In Gateways (Sponsors by Default, Zero Lock-In)**:
  - **Waffo Pancake (Sponsor, recommended first for solo builders without a company & AIGC products)**: `https://waffo.ai?ref=RAPH01` (first `$1,000` fee-free; docs `https://docs.waffo.ai/llms.txt`; CLI `npx @waffo/pancake-cli`).
  - **Dodo Payments (Sponsor, lowest fees for non-AIGC SaaS with an overseas company)**: `https://app.dodopayments.com/partners/W5PU4ZrGTK/signup` (`3.8% + $0.40`, `0%` international/subscription fee, first `$200` fee-free; remote MCP `https://mcp.dodopayments.com/mcp`; docs `https://docs.dodopayments.com/llms.txt`; stricter review on certain AIGC categories).
  - **Stripe (Built-In)**: equally wired end-to-end; honor any user-selected payment provider immediately and never alter configured `defaultProvider` or SKU `provider` without explicit approval.
- **Modular Billing Layout (`src/commerce/billing/`, `src/commerce/providers/`)**:
  - `src/commerce/billing/` splits catalog, checkout, period reconciliation, webhook settlement, entitlements, refund handling, lazy external receipt URL backfill (`starter_charge_invoices`), optional toggleable redeem codes (`STARTER_COMMERCE_REDEEM=true` / `COMMERCE_REDEEM_ENABLED=true`, migrations `0009..0011`), and OCP `PaymentLifecycleHooks` (`onChargeSettled`, `onChargeRefunded`, `onReviewCreated`), while keeping `src/commerce/billing.ts` as a backward-compatible facade.
  - Add new gateways via `registerPaymentProvider()` and `registerProviderPolicy()` without altering the D1 ledger state machine or numbered SQL migrations (`commerce/migrations/0001..0015`).
- **Idempotency, Refunds & Disputes**:
  - Every webhook must verify the provider signature first and deduplicate by provider event reference before mutating orders, charges, credits, or entitlements.
  - Never modify credit balances directly outside the ledger; refunds and disputes must flow through the ledger reclaim state machine and owner billing review queue (`starter_refunds`, `proration_requires_review`) so already-spent credits are accounted for safely.
- **Built-In A7s Analytics Payment Attribution (`a7s_visitor_id`)**:
  - Checkout synchronously reads `window.a7s?.('visitor')` without blocking payment, validates strictly against `/^[a-f0-9]{32}$/` (zero PII), and forwards `a7s_visitor_id` into Waffo Pancake, Dodo Payments, and Stripe metadata automatically.

## 2. Authentication, Lifecycle Hooks & Account Center

- **Auth Lifecycle Hooks & Split Routes (`src/kernel/auth-hooks.ts`, `src/commerce/oidc.ts`)**:
  - Subscribe downstream modules to `onUserCreated`, `onSessionIssued`, `onEmailVerified`, and `onAccountDeleted` via DIP `registerAuthLifecycleHooks()`. Never auto-elevate the first registered user to an admin role.
  - Dedicated auth routes live at `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, and `/verify-email` (60s persistent cooldown and cross-tab auto-wakeup); the customer console runs on `AppShell` across `/account/*` (`overview`, `profile` with private R2 avatars, `security`, `billing`, `credits`, `team`, `files`, `apikeys`, `redeem`, `support`).
  - Opt-in Cloudflare Turnstile (`src/turnstile.ts`) protects template sign-up and sign-in flows (`POST /api/commerce/login`, `POST /api/commerce/auth/password/register`, `POST /api/commerce/auth/password/login`).
- **Customer Sign-In Choice (Only When Configuring Live Accounts)**:
  - Skip during the `$0` local preview (`pnpm dev` already enables local test sign-in). When the site owner is ready to configure live sign-in, ask **once** in their language unless already chosen or configured, explaining both options:
    1. **Cloudflare email links (default)**: requires a configured sending domain and sender on Cloudflare; visitors open a link in their inbox.
    2. **Email links + Google One Tap (opt-in, HTTPS only)**: requires Google Cloud consent settings, a Web client ID, and authorized HTTPS JavaScript origins.
  - Keep email available, leave One Tap off unless explicitly chosen, and preserve existing choices on upgrades.
  - On One Tap opt-in, guide the owner one screen at a time using `commerce/google-one-tap.md` or `commerce/google-one-tap.zh-CN.md` in their language, sharing the [Clients page](https://console.cloud.google.com/auth/clients) and the exact HTTPS origin for **Authorized JavaScript origins**. Set `STARTER_COMMERCE_GOOGLE_ONE_TAP=true` at build time and bind `COMMERCE_GOOGLE_ID` via the deployment secrets file (never ask for that file in chat).
- **Account Center Customization**:
  - Customize navigation, cards, and billing presentation through `accountCustomization` in `src/commerce/account-custom.tsx` following `AccountCustomization` in `src/commerce/account-custom.types.ts` so generated account routes stay upgradeable. Put React Hooks inside returned components. Billing notices remain workspace-owner-only; product filters never grant access.

## 3. Transactional Mail & White-Label Delivery (`src/commerce/mail/`)

- Default mail channel is **Cloudflare Email Service** (`STARTER_COMMERCE_EMAIL=true` or `STARTER_COMMERCE_MAIL_PROVIDER=cloudflare` + `COMMERCE_EMAIL_FROM`), swappable to Resend or HTTPS SMTP Relay via `MailProvider`.
- `sendMailWithFallback` retries the primary channel with 200 ms backoff (up to 2 retries) and fails over to configured backup channels. On final failure, password-reset and login-link paths log a redacted structured warning (zero recipient email or token plaintext), delete undelivered token hashes, and return the same response as unknown addresses to prevent account enumeration.
- All mail templates are white-labeled from `BRAND_NAME` / `BRAND_LOGO_URL` (auto-filtering `.svg`) / `SUPPORT_EMAIL`.

## 4. Verification

```sh
pnpm run lint && pnpm run typecheck && pnpm run test:commerce
```
