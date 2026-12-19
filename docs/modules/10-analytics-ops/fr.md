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
title: "A7s Analytics, pull local D1 anonymisé et ops"
nav_label: "Analytique & Ops"
summary: "Analysez le comportement avec A7s Analytics (a7s_visitor_id, pnpm growth), pull local D1 anonymisé, Cloudflare Email et cf deploy."
hero_alt: "Tableau /admin/analytics d’A7s Builder présentant visiteurs, robots IA et tendance 7 jours."
---

**Analysez le comportement avec A7s Analytics** (`a7s.ai`), travaillez avec le **pull local D1 anonymisé** (`db:pull-local`) et déployez uniquement via **`cf` CLI** (`cf@1.0.0`).

## Flux d’attribution et d’exploitation

```mermaid
flowchart LR
  A["a7s_visitor_id"] --> B["A7s Analytics (a7s.ai)"]
  B --> C["pnpm growth cmo"]
  D["D1 distant"] --> E["db:pull-local (30 Tier-0 vides)"]
  E --> F["Vérification locale"]
  F --> G["cf deploy (cf@1.0.0)"]
```

| Flux | Commande | Contrat de sécurité |
| --- | --- | --- |
| Audit site | `pnpm growth site --target ../my-product` | Reconnaît les 4 scripts officiels `a7s.ai` |
| Brief CMO | `pnpm growth cmo --config /private/cmo.json` | Clé `A7S_STATS_API_KEY` seule (jamais `a7s_sk_*`) |
| PR brouillon | `pnpm growth draft --config /private/cmo.json` | Ignoré sans `"draft": "authorized"` |
| Pull D1 | `pnpm run db:pull-local` | 30 tables Tier-0 vides ; sans `--no-redact` |
| Budget bundle | `pnpm run budget:check` | Vérifie les poids gzip Worker et accueil |
| Déploiement | `pnpm run deploy -- --profile default` | Uniquement `cf@1.0.0` (`cloudflare.config.ts`) |

## Attribution revenus sans code (`a7s_visitor_id`)

Avant `POST /api/commerce/checkout`, `window.a7s?.('visitor')` est lu de manière synchrone et seules les valeurs `/^[a-f0-9]{32}$/` sont transmises à Waffo Pancake, Dodo Payments et Stripe. Par défaut, `analytics.cookieless` vaut `true` : `window.a7s('visitor')` renvoie `undefined` tant que le consentement n’est pas activé (sans bloquer le paiement).

## Pull local D1 anonymisé (`db:pull-local`)

![Pipeline anonymisé db:pull-local avec tables Tier-0 vides](/docs/assets/docs/analytics-ops/db-pull-local-shadow.webp)

- Extrait via `cf d1 raw` + `quote(col)` vers un staging `0o700` en laissant **30 tables Tier-0** vides (identifiants, secrets, sessions, audit, View-As).
- Pseudonymise `payment_ref`, `subscription_ref`, `dispute_ref` et `redeem_codes`, puis bascule `starter_environment` vers `test`.
- Refuse `--no-redact`, `--skip-redact` et `--allow-raw-pii` ; vérifie `integrity_check` et `foreign_key_check` avant échange atomique via `swap-journal.json`.

## Cloudflare Email et `cf deploy`

La liaison native `COMMERCE_EMAIL` est active par défaut, avec `cloudflare_rest` en option (`Email Sending: Edit`). Contrôlez le profil unique via `pnpm exec cf auth whoami --profile default --json`, exécutez `pnpm run deploy:check -- --profile default` puis vérifiez `GET /api/version` après déploiement approuvé.

> [!TIP]
> **A7s Analytics** est gratuit jusqu’à 5 sites et 100 000 pages vues humaines/mois sans compter les robots IA.
