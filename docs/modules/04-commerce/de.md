---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010012-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "Commerce, 3 Zahlungsanbieter & Guthaben-Ledger"
nav_label: "Commerce & Zahlung"
summary: "Waffo Pancake → Dodo Payments → Stripe mit 63 Commerce-Tabellen, 37 Triggern, Guthaben-Ledger (Ablauf zuerst), umkehrbarer Dispute-Sperre und 2-Stufen-E2E."
hero_alt: "A7s Builder Ablauf der umkehrbaren Dispute-Sperre für open, won und lost."
---

Das Modul `commerce` verbindet **Waffo Pancake → Dodo Payments → Stripe** mit einem atomaren **Guthaben-Ledger (Ablauf zuerst)** direkt auf Cloudflare D1.

## Zahlungs- & Dispute-Ablauf

```mermaid
flowchart LR
  A["Waffo / Dodo / Stripe"] --> B["Signaturprüfung"]
  B --> C["db.batch() Ledger"]
  C --> D["open/won/lost"]
  D --> E["Guthaben & Belege"]
```

![Anonymisierte Zahlungseinstellungen für Waffo Pancake, Dodo Payments und Stripe](/docs/assets/docs/commerce/admin-settings-payments-sanitized.webp)

| Reihenfolge | Anbieter | Profil | Webhook |
| --- | --- | --- | --- |
| 1 (Standard) | **Waffo Pancake** *(Sponsor)* | Ohne Firma · AIGC-freundlich | RSA-SHA256 (`/api/commerce/webhooks/waffo`) |
| 2 | **Dodo Payments** *(Sponsor)* | Günstige Firmenzahlungen (`3.8% + $0.40`) | Standard Webhooks (`/api/commerce/webhooks/dodo`) |
| 3 | **Stripe** *(integriert)* | Bestehende Konten | HMAC (`/api/commerce/webhooks/stripe`) |

## Schema & Invarianten

Laut `SCHEMA_INVENTORY` umfasst `0001..0012` **63 Commerce-Tabellen, 1 View (`starter_batch_balance`) und 37 Trigger**. Alle 16 SQL-Dateien definieren **68 Tabellen und 37 Trigger** (**69 D1-Tabellennamen** inklusive `starter_owner_environment`).

- Kein `db.transaction()` auf D1: Updates laufen über `db.batch()`, SQLite-Trigger und `chunkByD1Params` (`<= 80` Parameter).
- Doppelte Abos blockiert `409 subscription_already_active`.
- Einlösecodes (`COMMERCE_REDEEM_ENABLED=true`) auf aktiven Abos liefern `409 redeem_paid_subscription_conflict`.

![A7s Builder Abrechnungsübersicht mit Paketen, Abos und bezahlten Belegen](/docs/assets/docs/commerce/account-billing-en.webp)

## Umkehrbare Dispute-Sperre & Anmeldebonus

`dispute.ts` nutzt `upstream_at_ms` und eine irreversible `reclaim_applied`-Sperre (`open` friert ein, `won` gibt frei, `lost` bucht einmalig zurück).

![Konfiguration des verifizierten Anmeldebonus mit UTC-Tageslimit und Domain-Sperrliste](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

`SIGNUP_BONUS_ENABLED` startet auf `false`. Aktiviert vergibt die Verifizierung `20` Credits (`30` Tage, maximal `200`/UTC-Tag); Wegwerf-Domains sperren nur Gratis-Boni.

## Zweistufiges E2E-Testing

![E2E-Bericht mit Trennung zwischen Tier 1 Signaturtests und Tier 2 Live-Sandboxes](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Stufe | Befehl | Status |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (ohne Zugangsdaten, echte Signaturprüfung) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | Bereit; wartet auf Test-Credentials und HTTPS-Tunnel |
| Cleanup | `pnpm run test:e2e:commerce:cleanup` | Idempotent, lehnt `livemode === true` ab |

> [!CAUTION]
> Vor Produktiv-Migrationen immer `node commerce/preflight.mjs` ausführen und Tier 2 erst nach echten Sandbox-Läufen als bestanden melden.
