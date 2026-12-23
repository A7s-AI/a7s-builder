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
start_anchor: "#154-commerce-ledger-migrations-00010015-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "Commerce, 3 Zahlungsanbieter & Guthaben-Ledger"
nav_label: "Commerce & Zahlung"
summary: "Waffo Pancake → Dodo Payments → Stripe mit 67 Commerce-Tabellen, 39 Triggern, Guthaben-Ledger (Ablauf zuerst), umkehrbarer Dispute-Sperre und 2-Stufen-E2E."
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

Laut `SCHEMA_INVENTORY` umfasst `0001..0015` **67 Commerce-Tabellen, 1 View (`starter_batch_balance`) und 39 Trigger**. Alle 20 SQL-Dateien definieren **72 Tabellen und 39 Trigger** (**73 D1-Tabellennamen** inklusive `starter_owner_environment`).

- Kein `db.transaction()` auf D1: Updates laufen über `db.batch()`, SQLite-Trigger und `chunkByD1Params` (`<= 80` Parameter).
- Doppelte Abos blockiert `409 subscription_already_active`.
- Einlösecodes (`COMMERCE_REDEEM_ENABLED=true`) auf aktiven Abos liefern `409 redeem_paid_subscription_conflict`.

![A7s Builder Abrechnungsübersicht mit Paketen, Abos und bezahlten Belegen](/docs/assets/docs/commerce/account-billing-en.webp)

## Umkehrbare Dispute-Sperre & Anmeldebonus

`dispute.ts` nutzt `upstream_at_ms` und eine irreversible `reclaim_applied`-Sperre (`open` friert ein, `won` gibt frei, `lost` bucht einmalig zurück).

Während einer laufenden oder teilweisen Erstattung bleiben Punkte ohne andere Einschränkungen nutzbar. Geht ein formeller Streitfall vor der Zahlungsbestätigung ein, bleiben die zugehörigen Leistungen nach der Zuordnung bis zur Klärung gesperrt.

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
> Tier 2 erst nach einem echten Sandbox-Lauf mit den Zugangsdaten des Händlers als bestanden melden.

## Commerce mit drei Befehlen aktualisieren

1. Öffne das Stammverzeichnis des Quellcodes mit Node 24, Git und pnpm.
2. Führe unter `/admin/updates` **Review and apply safe files** (`--apply-safe`) oder den [Direktbefehl](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#first-command-for-older-sites) aus. Der Plan ist enthalten. Mit separatem `--plan` sind es 4 Befehle.
3. Kopiere die Zeile nach `Next:` mit `--migrate --remote-config` für die bereitgestellte Website oder `--local` für die gestoppte Vorschau.
4. Prüfe Datenbank, Origin, Modus und offene Migrationen. Beachte die [Schreibpausen](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). Stoppe bei `0015` die betroffenen Schreibzugriffe vor der Bestätigung mit `yes`.
5. Kopiere nach `Next:` den Befehl mit `--verify` für dasselbe Ziel. Erst bei `verified: true` ohne offene Schritte separat bereitstellen.

### Commerce vor der Migration schreibgeschützt prüfen

Das Skript vor v1.5.0 prüfte keine Datenbank. Hole die [aktuelle CLI](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight). Für die gestoppte Vorschau ggf. `--local-port` mit Port und bei gemeinsamer Media-Datenbank `--media` ergänzen. Owner-Migrationen bleiben in `starter_owner_migrations` getrennt.

```sh
node commerce/preflight.mjs --local-preview
```
