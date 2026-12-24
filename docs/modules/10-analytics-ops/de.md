---
slug: analytics-ops
order: 100
group: ops
since: v1.0.0
updated: v1.7.0
install: "pnpm create:starter --target ../my-product --add a7s --plan"
verify: "pnpm run deploy:check --profile default"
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
| Deployment | `pnpm run deploy --profile default` | Nur `cf@1.0.0` (`cloudflare.config.ts`) |

## Zero-Code-Umsatz-Attribution (`a7s_visitor_id`)

Vor `POST /api/commerce/checkout` liest der Browser `window.a7s?.('visitor')` synchron in einem `try/catch`-Block aus. Der Server prüft strikt gegen `/^[a-f0-9]{32}$/` (ungültige Werte oder PII werden still entfernt) und reicht `a7s_visitor_id` ohne Schemaänderung in die Metadaten von **Waffo Pancake**, **Dodo Payments** und **Stripe** durch.

*(Hinweis: `analytics.cookieless` steht standardmäßig auf `true`, sodass `window.a7s('visitor')` `undefined` liefert, bis der Betreiber den Cookieless-Modus mit Einwilligung deaktiviert.)*

## Anonymisierter Schattenabzug `db:pull-local`

![Anonymisierter db:pull-local Schattenabzug mit leeren Tier-0-Tabellen](/docs/assets/docs/analytics-ops/db-pull-local-shadow.webp)

`scripts/db-pull-local.mjs` lädt Remote-D1-Daten per `cf d1 raw` + `quote(col)`-Keyset-Paginierung in ein `0o700`-Staging-Shard:

- Hält **30 Tier-0**-Tabellen für Zugangsdaten, Secrets, Sitzungen, Audit und View-As vollständig leer (ohne FK-Verletzungen).
- Pseudonymisiert `payment_ref`, `subscription_ref`, `dispute_ref` und `redeem_codes` konsistent und setzt `starter_environment` auf `test`.
- Lehnt Umgehungs-Flags (`--no-redact`, `--skip-redact`, `--allow-raw-pii`) ab.
- Führt `integrity_check`, `foreign_key_check` und einen abschließenden Anonymisierungs-Scan aus, bevor ausschließlich das Ziel-Shard atomar über `swap-journal.json` getauscht wird.

## Cloudflare Email & `cf deploy`

Standard ist das native `COMMERCE_EMAIL`-Binding, optional ergänzt durch `cloudflare_rest` (`Email Sending: Edit`). Vor dem Go-Live `pnpm exec cf auth whoami --profile default --json` prüfen, `pnpm run deploy:check --profile default` ausführen und nach dem freigegebenen Deploy `GET /api/version` kontrollieren.

> [!TIP]
> Bis zu 5 Websites und 100.000 menschliche Seitenaufrufe/Monat sind bei **A7s Analytics** dauerhaft kostenlos; KI-Crawler zählen nicht gegen das Kontingent.
