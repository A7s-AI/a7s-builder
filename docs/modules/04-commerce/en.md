---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.5.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010014-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "Commerce, Three-Gateway Payments & Credit Ledger"
nav_label: "Commerce & Billing"
summary: "Waffo Pancake, Dodo Payments, and Stripe billing backed by 63 Commerce tables, 37 SQLite triggers, expiry-first credits, tri-state dispute freeze, and dual-tier E2E."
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

## Schema & Atomic Ledger Invariants

Per `SCHEMA_INVENTORY`, Commerce migrations `0001..0014` account for **63 Commerce tables, 1 view (`starter_batch_balance`), and 37 triggers**. Across all 19 SQL files in the repository, optional modules bring the total to **68 SQL tables and 37 triggers** (**69 distinct D1 table names** once runtime `starter_owner_environment` is included).

- **Never use `db.transaction()` on D1**: mutations run inside atomic `db.batch()` calls guarded by `BEFORE INSERT/UPDATE/DELETE` triggers and `chunkByD1Params` (`<= 80` bound parameters per query).
- **Duplicate subscription guard**: parallel or repeat subscription checkouts on an active paid group return HTTP `409 subscription_already_active`.
- **Redeem code protection**: enable via `COMMERCE_REDEEM_ENABLED=true`; redeeming over an active paid subscription returns `409 redeem_paid_subscription_conflict`, and revoking shifts overlapping windows cleanly.
- **Immutable `0001..0014`**: append new migrations after `0014` instead of editing released SQL files.

![A7s Builder account billing history showing pack purchases, subscriptions, and paid order receipts](/docs/assets/docs/commerce/account-billing-en.webp)

## Tri-State Dispute Freeze & Verified Signup Bonus

`src/commerce/billing/dispute.ts` processes chargebacks using monotonic `upstream_at_ms` updates and an irreversible `reclaim_applied` latch:

- **`open`**: freezes the disputed credits in `starter_dispute_freezes`.
- **`won`**: unfreezes credits back to the wallet.
- **`lost`**: reclaims credits once; later refund webhooks never double-debit the account.

![Verified signup bonus anti-abuse configuration panel with daily UTC caps and domain blocklist](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

Welcome credits (`SIGNUP_BONUS_ENABLED`) default to **`false`**. When enabled, each verified canonical email receives **`20` credits** expiring in **`30` days**, capped at **`200` grants per UTC day** (`SIGNUP_BONUS_DAILY_CAP`). Disposable email domains suppress free bonus grants only and never block paid checkout.

## Dual-Tier Commerce E2E Verification

![Dual-tier Commerce Playwright E2E report separating Tier 1 signed contracts from Tier 2 live sandboxes](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Tier | Command | Current status |
| --- | --- | --- |
| Tier 1 (signed contracts) | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (zero credentials; real Stripe HMAC, Dodo Standard Webhooks, Waffo RSA-SHA256) |
| Tier 2 (live sandboxes) | `pnpm run test:e2e:commerce:sandbox` | Ready; awaiting merchant test credentials and an HTTPS tunnel (skips honestly until set) |
| Cleanup | `pnpm run test:e2e:commerce:cleanup` | Idempotent cleanup refusing `livemode === true` resources |

> [!CAUTION]
> Only report Tier 2 as passed after a real run with merchant sandbox credentials.

## Read-only check before a Commerce migration

**Recheck before migrating.** The old standalone script exited 0 without querying the database. Rerun with the checker from v1.5.0 or later before this migration. With no arguments it prints usage and exits nonzero. That only identifies the new interface.

From the new A7s Builder checkout, run `pnpm upgrade:starter --target /path/to/project-copy --plan` against an isolated copy. Follow the plan to stage `commerce/preflight.mjs`, its dependencies in `scripts/` and `media/`, the applicable migration directories and matching code. Preserve customizations and historical SQL. Leave the running service and version metadata unchanged. In the generated project copy’s root, run `pnpm install --frozen-lockfile`.

Choose **one** read-only check there. Set `ORIGIN` to the bound site origin. Both origin and mode must match `starter_environment` exactly. Replace the example `test` or `live` with the recorded mode regardless of location. For Commerce alone use the command as shown. If Media shares the database, append `--media` to either command. Exclude the separate Owner ledger.

**Identify the local database.** Check the site’s original `STARTER_COMMERCE_DB_ID`, `STARTER_COMMERCE_ORIGIN` and `STARTER_COMMERCE_MODE` privately. The stock Commerce preview uses `http://127.0.0.1:5173` (substitute the actual port) and `test`. The site marker stores `test` or `live` independently of the `cf` configuration mode. Never share secrets or preview state files. For a stock preview, look up only the `database` field in `.cloudflare/commerce-preview-<port>.json`.

Stop local writers. From the project root, set `ORIGIN` and `MODE` to the expected site origin and Commerce mode. Run this in a POSIX shell with Node 24 (`cf` 1.0.0). It checks private temporary copies of each database and its `-wal` if present. If you used `--persist-to`, replace `$PWD/.cloudflare/state` with that state directory.

```sh
node --input-type=module -e '
import { copyFileSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
const [origin, mode, state] = process.argv.slice(1)
const dir = resolve(state, "v3/d1/miniflare-D1DatabaseObject")
const scratch = mkdtempSync(join(tmpdir(), "d1-"))
try {
  if (!origin || !["test", "live"].includes(mode)) throw Error()
  const matches = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".sqlite") || name === "metadata.sqlite") continue
    const file = join(dir, name), copy = join(scratch, name)
    if (lstatSync(file + "-journal", { throwIfNoEntry: false })) throw Error()
    for (const suffix of ["", "-wal"]) {
      const info = lstatSync(file + suffix, { throwIfNoEntry: false })
      if (!info && suffix) continue
      if (!info?.isFile()) throw Error()
      copyFileSync(file + suffix, copy + suffix)
    }
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type=? AND name=?").get("table", "starter_environment")) continue
      const rows = db.prepare("SELECT origin, mode FROM starter_environment WHERE slot=1").all()
      if (rows.length > 1) throw Error()
      if (rows[0]?.origin === origin && rows[0].mode === mode) matches.push(file)
    } finally { db.close() }
  }
  if (matches.length !== 1) throw Error()
  console.log(matches[0])
} catch {
  console.error("Stop. Check the state directory, database ID, expected origin and mode.")
  process.exitCode = 1
} finally { rmSync(scratch, { recursive: true }) }
' "$ORIGIN" "$MODE" "$PWD/.cloudflare/state"
```

Only a unique match prints a path. Set `SQLITE_FILE` to that absolute path. Never pick the first file or `metadata.sqlite`. If the marker is missing, another site appears or the match is ambiguous, stop and verify the database ID and state directory. For a confirmed target, correct only the mismatched flag (`--origin` includes scheme and port, no path or trailing slash, `--mode` matches the stored mode). Never edit the marker or initialize a database to make the check pass.

```sh
node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test
```

**Remote** — Set `DB_ID` to the exact D1 UUID and `PROFILE` to the authorized Cloudflare profile.

Use the [migration and recovery procedure](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). For compatible sites on v1.3.0 or later with Commerce through `0012`, consider a low-traffic online upgrade. Record a recovery point and check the target. Run the migration command once per history with pending files. Each command applies all pending files in order. Run only one migration command at a time per database. Recheck before deploying. Requests can wait or fail, including D1 `overloaded` errors when its queue fills. For earlier histories use a low-traffic window and switch promptly after verification. On v1.1.4, email-link sign-in on the old service may briefly fail after migration.

```sh
node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live
```

- Require exit 0 and a report for the intended database, origin and mode. Check applied and pending files against `d1_migrations` and, with Media, `starter_media_migrations`. A passing check can still have pending SQL.
- Stop on silence, failure or a mismatch. Check the path or UUID, profile and read permissions. Never initialize a missing target. Investigate schema or history gaps on a copy and reconcile conflicting migration numbers, duplicate owners or overlapping charges manually. Rerun after correction.
- If shared Media is detected without `--media`, expect a nonzero exit. Review the suggested command and rerun with `--media`. For a missing table or trigger, compare `sqlite_schema` with the recorded history on a copy. Resolve conflicting migration numbers without changing published SQL or recorded history.
- After a forced interruption, wait about 10 seconds before checking. A migration may still commit. The exit code, one old read or elapsed time cannot authorize a retry. Confirm the original operation ended and no other migration is running. Reconcile the ledger and repeatedly compare migration histories with `sqlite_schema` until they are stable and consistent. If anything changes or remains uncertain, wait and investigate. Only after ruling out partial changes and passing preflight again, resume verified pending files with approval. Never paste SQL to replay it.
