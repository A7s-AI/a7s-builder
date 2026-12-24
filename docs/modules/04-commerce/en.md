---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010015-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "Commerce, Three-Gateway Payments & Credit Ledger"
nav_label: "Commerce & Billing"
summary: "Waffo Pancake, Dodo Payments, and Stripe billing backed by 67 Commerce tables, 39 SQLite triggers, expiry-first credits, tri-state dispute freeze, and dual-tier E2E."
hero_alt: "A7s Builder tri-state dispute freeze lifecycle showing open, won, and lost outcomes with atomic credit protection."
---

The `commerce` module handles subscriptions, credit packs, redeem codes, direct plan grants, and an **atomic credit ledger (expiry-first)** across **Waffo Pancake → Dodo Payments → Stripe** with zero external payment database.

## Payment & Dispute Pipeline

```mermaid
flowchart LR
  A["Waffo / Dodo / Stripe"] --> B["Signature verify"]
  B --> C["db.batch() ledger"]
  C --> D["Dispute open/won/lost"]
  D --> E["Credits & receipts"]
```

![Sanitized payment settings screen showing Waffo Pancake, Dodo Payments, and Stripe configuration](/docs/assets/docs/commerce/admin-settings-payments-sanitized.webp)

| Order | Provider | Best fit | Notes |
| --- | --- | --- | --- |
| 1 (default) | **Waffo Pancake** *(sponsor)* | No company required, AIGC-friendly | RSA-SHA256 webhooks (`/api/commerce/webhooks/waffo`) |
| 2 | **Dodo Payments** *(sponsor)* | Low-fee company payments (`3.8% + $0.40`) | Standard Webhooks (`/api/commerce/webhooks/dodo`) |
| 3 | **Stripe** *(built-in)* | Existing merchant accounts | HMAC webhooks (`/api/commerce/webhooks/stripe`) |

Checkout also reads `window.a7s?.('visitor')` synchronously and forwards strictly validated `/^[a-f0-9]{32}$/` `a7s_visitor_id` metadata to all three gateways without blocking payments.

- **Check what you sell first**: Waffo Pancake and Dodo Payments only support digital delivery. For goods you ship, or services done by a person (in person or live online), do not apply to them: use Stripe if you have a business in a country it supports, or take only orders and bookings on the site, collect the deposit offline, and mark it as paid yourself ([Waffo rules](https://docs.waffo.ai/mor/prohibited-products.md), [Dodo rules](https://docs.dodopayments.com/miscellaneous/merchant-acceptance.md)).
- **Alipay & WeChat Pay**: **Waffo Pancake** supports Alipay, WeChat Pay, and major cards for solo builders and AIGC products without requiring a company. Alipay and WeChat Pay support one-time payments priced in CNY or USD only (no subscriptions); WeChat Pay enforces per-transaction caps by currency of CNY 3,000 or USD 420 (WeChat Pay only, not Alipay). **Dodo Payments** also supports 40+ local methods (including WeChat Pay) for registered companies.
- **Required secrets table**: See the full required payment, webhook, and auth secrets list in [docs/CONFIGURATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/CONFIGURATION.md#3-runtime-secrets---secrets-file-text-bindings-resource-bindings--custom-extensions).

## Schema & Atomic Ledger Invariants

Per `SCHEMA_INVENTORY`, Commerce migrations `0001..0015` account for **67 Commerce tables, 1 view (`starter_batch_balance`), and 39 triggers**. Across all 20 SQL files in the repository, optional modules bring the total to **72 SQL tables and 39 triggers** (**73 distinct D1 table names** once runtime `starter_owner_environment` is included).

- **Never use `db.transaction()` on D1**: mutations run inside atomic `db.batch()` calls guarded by `BEFORE INSERT/UPDATE/DELETE` triggers and `chunkByD1Params` (`<= 80` bound parameters per query).
- **Duplicate subscription guard**: parallel or repeat subscription checkouts on an active paid group return HTTP `409 subscription_already_active`.
- **Redeem code protection**: enable via `COMMERCE_REDEEM_ENABLED=true`; redeeming over an active paid subscription returns `409 redeem_paid_subscription_conflict`, and revoking shifts overlapping windows cleanly.
- **Immutable `0001..0015`**: append new migrations after `0015` instead of editing released SQL files.

![A7s Builder account billing history showing pack purchases, subscriptions, and paid order receipts](/docs/assets/docs/commerce/account-billing-en.webp)

## Tri-State Dispute Freeze & Verified Signup Bonus

`src/commerce/billing/dispute.ts` processes chargebacks using monotonic `upstream_at_ms` updates and an irreversible `reclaim_applied` latch:

- **`open`**: freezes the disputed credits in `starter_dispute_freezes`.
- **`won`**: unfreezes credits back to the wallet.
- **`lost`**: reclaims credits once; later refund webhooks never double-debit the account.

Credits remain available while a refund is pending or only part of the payment has been refunded, unless another restriction applies. If a formal dispute arrives first, the matching payment stays frozen until the dispute is resolved.

![Verified signup bonus anti-abuse configuration panel with daily UTC caps and domain blocklist](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

Welcome credits (`SIGNUP_BONUS_ENABLED`) default to **`false`**. When enabled, each verified canonical email receives **`20` credits** expiring in **`30` days**, capped at **`200` grants per UTC day** (`SIGNUP_BONUS_DAILY_CAP`). Disposable email domains suppress free bonus grants only and never block paid checkout.

## How to Refund a Customer Order

1. Sign in as an admin and open `/admin/orders`, then locate the paid order by order ID, customer email, or payment provider.
2. Open the order details to review the amount and linked credit batch, click **Refund**, enter the reason, and click **Confirm full refund** (full refunds only).
3. The server submits the refund to the original gateway (Waffo Pancake, Dodo Payments, or Stripe) and automatically rolls back unused credits and updates order status once the refund webhook arrives.

## Dual-Tier Commerce E2E Verification

![Dual-tier Commerce Playwright E2E report separating Tier 1 signed contracts from Tier 2 live sandboxes](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Tier | Command | Current status |
| --- | --- | --- |
| Tier 1 (signed contracts) | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (zero credentials; real Stripe HMAC, Dodo Standard Webhooks, Waffo RSA-SHA256) |
| Tier 2 (live sandboxes) | `pnpm run test:e2e:commerce:sandbox` | Ready; awaiting merchant test credentials and an HTTPS tunnel (skips honestly until set) |
| Cleanup | `pnpm run test:e2e:commerce:cleanup` | Idempotent cleanup refusing `livemode === true` resources |

> [!CAUTION]
> Only report Tier 2 as passed after a real run with merchant sandbox credentials.


## How to Sell Video Courses

Install `--modules commerce` (do **not** install the `video` container module, which is for AI video generation). Store original lesson videos in a private R2 bucket (`PAID_FILES`, never inside `public/`) and stream them through an entitlement-checked `Range` endpoint so direct links cannot be shared. Copy the complete working recipe from **Sell Access Inside Your Own Page** in [START.md Section 9](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#sell-access-inside-your-own-page-paid-videos-courses-downloads-pay-per-use).

## Upgrade Commerce in three commands

1. Open the site source root with Node 24, Git and pnpm.
2. Run **Review and apply safe files** (`--apply-safe`) from `/admin/updates` or the [direct command](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#first-command-for-older-sites). It shows the plan. A separate `--plan` makes 4 commands.
3. Copy `Next:` with `--migrate --remote-config` for the deployed site or `--local` for a stopped preview.
4. Check the database, origin, mode and pending files. Follow the [write restrictions](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). Pause affected writers for `0015` before confirming with `yes`, and keep payment webhook endpoints enabled during maintenance (return `503` on maintenance pages rather than `200`).
5. Copy `Next:` with `--verify` for the same target. Require `verified: true` and nothing pending. Deploy separately.

### Read-only check before a Commerce migration

The pre-v1.5.0 script skipped the database. Get the [current CLI](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight). For a stopped preview add `--local-port` and the port if needed, plus `--media` for shared Media.

```sh
node commerce/preflight.mjs --local-preview
```
