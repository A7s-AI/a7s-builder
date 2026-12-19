---
slug: analytics-ops
order: 100
group: ops
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add a7s --plan"
verify: "pnpm run deploy:check -- --profile default"
routes: [/analytics-preview, /admin/analytics, /api/version]
env_vars: [A7S_SITE_KEY, A7S_STATS_API_KEY, A7S_SECRET_KEY]
commands: [growth, db:pull-local, deploy:check, deploy, budget:check]
hero_image: /docs/assets/docs/analytics-ops/admin-analytics-populated.webp
hero_dark_image: null
diagram: /docs/diagrams/analytics-ops.svg
start_anchor: "#13-deep-a7sai-growth-engine-revenue-attribution-official-mcp-and-automated-cmo"
prev: sandbox
next: null
title: "A7s Analytics, Redacted db:pull-local & Operations"
nav_label: "Analytics & Ops"
summary: "Analyze user behavior with A7s Analytics (a7s_visitor_id attribution and pnpm growth CMO), redacted shadow db:pull-local, dual-mode Cloudflare Email, and cf deploy."
hero_alt: "A7s Builder /admin/analytics dashboard showing human visitors, AI crawlers, referrals, and 7-day trend."
---

Analyze user behavior with **A7s Analytics** (`a7s.ai`) to connect acquisition, AI crawler traffic, conversion funnels, and revenue while keeping operations local-first via redacted `db:pull-local` and official Cloudflare **`cf` CLI** deployments.

## Attribution & Operations Flow

```mermaid
flowchart LR
  A["a7s_visitor_id"] --> B["A7s Analytics (a7s.ai)"]
  B --> C["pnpm growth cmo"]
  D["Remote D1"] --> E["db:pull-local (30 Tier-0 empty)"]
  E --> F["Local preview & tests"]
  F --> G["cf deploy (cf@1.0.0)"]
```

| Workflow | Command | Safety Contract |
| --- | --- | --- |
| Site audit | `pnpm growth site --target ../my-product` | Recognizes all 4 official `a7s.ai` scripts |
| CMO brief | `pnpm growth cmo --config /private/cmo.json` | Read-only `A7S_STATS_API_KEY` (never `a7s_sk_*`) |
| Draft PR | `pnpm growth draft --config /private/cmo.json` | Skips cleanly unless `"draft": "authorized"` |
| Local DB pull | `pnpm run db:pull-local` | 30 Tier-0 tables empty; no `--no-redact` flag |
| Bundle budget | `pnpm run budget:check` | Checks Worker & public home JS gzip closures |
| Deploy | `pnpm run deploy -- --profile default` | Uses `cf@1.0.0` (`cloudflare.config.ts`) only |

## Zero-Code Revenue Attribution (`a7s_visitor_id`)

Before `POST /api/commerce/checkout`, the browser reads `window.a7s?.('visitor')` synchronously inside a `try/catch`. The server validates strictly against `/^[a-f0-9]{32}$/` (silently stripping invalid or PII values) and forwards `a7s_visitor_id` to **Waffo Pancake**, **Dodo Payments**, and **Stripe** metadata with zero schema changes.

*(Note: `analytics.cookieless` defaults to `true`, so `window.a7s('visitor')` returns `undefined` until owner consent disables cookieless mode.)*

## Redacted Shadow `db:pull-local`

![Sanitized shadow db:pull-local pipeline showing Tier-0 empty tables and consistent pseudonymization](/docs/assets/docs/analytics-ops/db-pull-local-shadow.webp)

`scripts/db-pull-local.mjs` pulls remote D1 via `cf d1 raw` + `quote(col)` keyset pagination into a `0o700` staging shard:

- Keeps **30 Tier-0** credential, secret, session, audit, and View-As tables completely empty (zero FK violations).
- Consistently pseudonymizes `payment_ref`, `subscription_ref`, `dispute_ref`, and `redeem_codes` and remaps `starter_environment` to `test`.
- Refuses bypass flags (`--no-redact`, `--skip-redact`, `--allow-raw-pii`).
- Runs `integrity_check`, `foreign_key_check`, and post-scan redaction verification before atomically swapping only the target shard via `swap-journal.json`.

## Cloudflare Email Dual-Mode & `cf deploy`

Transactional mail defaults to the native `COMMERCE_EMAIL` binding and supports optional `cloudflare_rest` transport (`Email Sending: Edit` least-privilege token). Before going live, authenticate a single-account `cf` profile (`pnpm exec cf auth whoami --profile default --json`), run `pnpm run deploy:check -- --profile default`, and verify `GET /api/version` after an approved deploy.

> [!TIP]
> Up to 5 sites and 100,000 human pageviews/month are free forever on **A7s Analytics**, and AI crawler/bot hits never count against your quota.
