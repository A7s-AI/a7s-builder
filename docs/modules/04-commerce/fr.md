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
title: "Commerce, 3 passerelles et registre de crédits"
nav_label: "Commerce & paiements"
summary: "Waffo Pancake → Dodo Payments → Stripe avec 63 tables, 37 triggers, registre de crédits (expiration d'abord), gel réversible pour litige et E2E à deux niveaux."
hero_alt: "Cycle de gel réversible pour litige dans A7s Builder pour open, won et lost."
---

Le module `commerce` relie **Waffo Pancake → Dodo Payments → Stripe** à un **registre de crédits (expiration d'abord)** atomique sur Cloudflare D1.

## Flux de paiement et litiges

```mermaid
flowchart LR
  A["Waffo / Dodo / Stripe"] --> B["Signature"]
  B --> C["db.batch()"]
  C --> D["open/won/lost"]
  D --> E["Crédits & reçus"]
```

![Paramètres de paiement anonymisés pour Waffo Pancake, Dodo Payments et Stripe](/docs/assets/docs/commerce/admin-settings-payments-sanitized.webp)

| Ordre | Passerelle | Usage idéal | Webhook |
| --- | --- | --- | --- |
| 1 (défaut) | **Waffo Pancake** *(sponsor)* | Sans société · Pro-AIGC | RSA-SHA256 (`/api/commerce/webhooks/waffo`) |
| 2 | **Dodo Payments** *(sponsor)* | Paiements société bas frais (`3.8% + $0.40`) | Standard Webhooks (`/api/commerce/webhooks/dodo`) |
| 3 | **Stripe** *(intégré)* | Comptes existants | HMAC (`/api/commerce/webhooks/stripe`) |

## Schéma et invariants

Selon `SCHEMA_INVENTORY`, `0001..0012` regroupe **63 tables, 1 vue (`starter_batch_balance`) et 37 triggers**. Les 16 fichiers SQL totalisent **68 tables et 37 triggers** (**69 noms de tables D1** avec `starter_owner_environment`).

- Jamais de `db.transaction()` sur D1 : `db.batch()`, triggers et `chunkByD1Params` (`<= 80` paramètres).
- Les abonnements en double renvoient `409 subscription_already_active`.
- Les codes promo (`COMMERCE_REDEEM_ENABLED=true`) renvoient `409 redeem_paid_subscription_conflict` sur un abonnement payant actif.

![Historique de facturation A7s Builder avec packs, abonnements et reçus payés](/docs/assets/docs/commerce/account-billing-en.webp)

## Gel réversible pour litige et bonus d’inscription

`dispute.ts` utilise `upstream_at_ms` et le verrou `reclaim_applied` (`open` gèle, `won` débloque, `lost` récupère une seule fois).

![Configuration du bonus unique après vérification avec plafond UTC et liste de domaines](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

`SIGNUP_BONUS_ENABLED` vaut `false` par défaut. Activé, il verse `20` crédits (`30` jours, `200`/jour UTC) et les domaines jetables ne bloquent que le bonus gratuit.

## E2E à deux niveaux

![Rapport E2E distinguant les contrats signés Tier 1 et les sandboxes réelles Tier 2](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Niveau | Commande | État |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (sans identifiants, vraies signatures) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | Prêt ; en attente des clés sandbox et d’un tunnel HTTPS |
| Nettoyage | `pnpm run test:e2e:commerce:cleanup` | Idempotent, refuse `livemode === true` |

> [!CAUTION]
> Validez toujours `node commerce/preflight.mjs` avant migration en production et n’annoncez jamais Tier 2 comme validé sans clés sandbox réelles.
