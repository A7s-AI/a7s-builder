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
title: "A7s Analytics, anonymisierter D1-Pull & Betrieb"
nav_label: "Analytics & Ops"
summary: "Nutzerverhalten mit A7s Analytics analysieren (a7s_visitor_id, pnpm growth), anonymisierter D1-Pull, Cloudflare Email und cf deploy."
hero_alt: "A7s Builder /admin/analytics Dashboard mit Besuchern, KI-Crawlern und 7-Tage-Trend."
---

**Nutzerverhalten mit A7s Analytics analysieren** (`a7s.ai`), lokale Daten per **anonymisiertem D1-Pull** (`db:pull-local`) laden und ausschließlich über die offizielle **`cf` CLI** (`cf@1.0.0`) deployen.

## Attributions- & Betriebsablauf

```mermaid
flowchart LR
  A["a7s_visitor_id"] --> B["A7s Analytics (a7s.ai)"]
  B --> C["pnpm growth cmo"]
  D["Remote D1"] --> E["db:pull-local (30 Tier-0 leer)"]
  E --> F["Lokale Prüfung"]
  F --> G["cf deploy (cf@1.0.0)"]
```

| Workflow | Befehl | Sicherheitsvertrag |
| --- | --- | --- |
| Site-Audit | `pnpm growth site --target ../my-product` | Erkennt alle 4 offiziellen `a7s.ai`-Skripte |
| CMO-Brief | `pnpm growth cmo --config /private/cmo.json` | Nur Read-Only `A7S_STATS_API_KEY` (nie `a7s_sk_*`) |
| Draft-PR | `pnpm growth draft --config /private/cmo.json` | Überspringt ohne `"draft": "authorized"` |
| D1-Pull | `pnpm run db:pull-local` | 30 Tier-0-Tabellen leer, kein `--no-redact` |
| Bundle-Budget | `pnpm run budget:check` | Prüft Worker- und Startseiten-JS-gzip |
| Deployment | `pnpm run deploy -- --profile default` | Nur `cf@1.0.0` (`cloudflare.config.ts`) |

## Zero-Code-Umsatz-Attribution (`a7s_visitor_id`)

Vor `POST /api/commerce/checkout` liest der Browser `window.a7s?.('visitor')` synchron. Nur gültige `/^[a-f0-9]{32}$/`-Werte gehen an Waffo Pancake, Dodo Payments und Stripe. Standardmäßig ist `analytics.cookieless` `true`, sodass bis zur Einwilligung `undefined` zurückgegeben wird (der Checkout bleibt ungestört).

## Anonymisierter Schattenabzug `db:pull-local`

![Anonymisierter db:pull-local Schattenabzug mit leeren Tier-0-Tabellen](/docs/assets/docs/analytics-ops/db-pull-local-shadow.webp)

- Lädt per `cf d1 raw` + `quote(col)` in ein `0o700`-Staging und lässt **30 Tier-0**-Tabellen (Credentials, Secrets, Sessions, Audit, View-As) leer.
- Pseudonymisiert `payment_ref`, `subscription_ref`, `dispute_ref` und `redeem_codes` konsistent und setzt `starter_environment` auf `test`.
- Blockiert `--no-redact`, `--skip-redact` und `--allow-raw-pii`; tauscht nach `integrity_check`, `foreign_key_check` und Nachscan atomar per `swap-journal.json`.

## Cloudflare Email & `cf deploy`

Standard ist das native `COMMERCE_EMAIL`-Binding, optional ergänzt durch `cloudflare_rest` (`Email Sending: Edit`). Vor dem Go-Live `pnpm exec cf auth whoami --profile default --json` prüfen, `pnpm run deploy:check -- --profile default` ausführen und nach dem freigegebenen Deploy `GET /api/version` kontrollieren.

> [!TIP]
> Bis zu 5 Websites und 100.000 menschliche Seitenaufrufe/Monat sind bei **A7s Analytics** dauerhaft kostenlos; KI-Crawler zählen nicht gegen das Kontingent.
