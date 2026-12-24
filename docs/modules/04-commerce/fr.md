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
title: "Commerce, 3 passerelles et registre de crédits"
nav_label: "Commerce & paiements"
summary: "Waffo Pancake → Dodo Payments → Stripe avec 67 tables, 39 triggers, registre de crédits (expiration d'abord), gel réversible pour litige et E2E à deux niveaux."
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

- **D’abord, ce que vous vendez** : Waffo Pancake et Dodo Payments n’acceptent que la livraison numérique. Pour des produits à expédier ou des services assurés par une personne (sur place ou en direct en ligne), ne faites pas de demande chez eux : utilisez Stripe si vous avez une entreprise dans un pays pris en charge ; sinon, le site prend seulement les commandes ou réservations, l’acompte est réglé hors ligne et vous le marquez comme payé ([règles Waffo](https://docs.waffo.ai/mor/prohibited-products.md), [règles Dodo](https://docs.dodopayments.com/miscellaneous/merchant-acceptance.md)).
- **Alipay et WeChat Pay** : **Waffo Pancake** prend en charge Alipay, WeChat Pay et les cartes courantes sans société et convient aux produits AIGC. Alipay et WeChat Pay acceptent uniquement les paiements ponctuels en CNY ou USD (pas d’abonnements) ; WeChat Pay applique un plafond par transaction selon la devise de 3 000 CNY ou 420 USD (WeChat Pay uniquement, pas Alipay). **Dodo Payments** offre plus de 40 moyens locaux (dont WeChat Pay) pour les entreprises.
- **Tableau des secrets requis** : consultez la liste complète des clés paiement, webhook et auth dans [docs/CONFIGURATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/CONFIGURATION.md#3-runtime-secrets---secrets-file-text-bindings-resource-bindings--custom-extensions).

## Schéma et invariants

Selon `SCHEMA_INVENTORY`, `0001..0015` regroupe **67 tables, 1 vue (`starter_batch_balance`) et 39 triggers**. Les 20 fichiers SQL totalisent **72 tables et 39 triggers** (**73 noms de tables D1** avec `starter_owner_environment`).

- **Jamais de `db.transaction()` sur D1** : les écritures s’exécutent dans des appels atomiques `db.batch()` protégés par des triggers `BEFORE INSERT/UPDATE/DELETE` et `chunkByD1Params` (`<= 80` paramètres liés par requête).
- **Protection contre les abonnements en double** : les paiements d’abonnement parallèles ou répétés sur un groupe payant actif renvoient HTTP `409 subscription_already_active`.
- **Protection des codes promo** : activez-les via `COMMERCE_REDEEM_ENABLED=true` ; une activation sur un abonnement payant actif renvoie `409 redeem_paid_subscription_conflict`, et une révocation décale proprement les périodes qui se chevauchent.
- **Fichiers `0001..0015` immuables** : ajoutez les nouvelles migrations après `0015` au lieu de modifier les fichiers SQL déjà publiés.

![Historique de facturation A7s Builder avec packs, abonnements et reçus payés](/docs/assets/docs/commerce/account-billing-en.webp)

## Gel réversible pour litige et bonus d’inscription

`dispute.ts` utilise `upstream_at_ms` et le verrou `reclaim_applied` (`open` gèle, `won` débloque, `lost` récupère une seule fois).

Les crédits restent utilisables tant que le remboursement est en attente ou partiel, sauf si une autre restriction s’applique. Si un litige formel précède la notification de paiement, les droits correspondants sont gelés dès que le paiement est identifié et jusqu’au règlement du litige.

![Configuration du bonus unique après vérification avec plafond UTC et liste de domaines](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]

## Rembourser une commande client

1. Connectez-vous comme administrateur, ouvrez `/admin/orders` et retrouvez la commande payée par identifiant, e-mail ou passerelle.
2. Ouvrez le détail pour vérifier le montant et le lot de crédits lié, saisissez le motif puis cliquez sur « Confirmer le remboursement intégral » (remboursement intégral uniquement).
3. Le serveur transmet le remboursement à la passerelle d’origine (Waffo Pancake, Dodo Payments ou Stripe) puis ajuste atomiquement les crédits non consommés et le statut à réception du webhook.

## E2E à deux niveaux

![Rapport E2E distinguant les contrats signés Tier 1 et les sandboxes réelles Tier 2](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| Niveau | Commande | État |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`** (sans identifiants, vraies signatures) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | Prêt ; en attente des clés sandbox et d’un tunnel HTTPS |
| Nettoyage | `pnpm run test:e2e:commerce:cleanup` | Idempotent, refuse `livemode === true` |

> [!CAUTION]
> Ne validez le niveau 2 qu’après un test réel avec les identifiants du bac à sable du marchand.


## Comment vendre des cours vidéo

Installez `--modules commerce` (n’installez pas le module conteneur `video`, réservé à la génération vidéo par IA). Stockez les vidéos originales dans un bucket R2 privé (`PAID_FILES`, jamais dans `public/`) et diffusez-les via un endpoint `Range` vérifiant les droits d’achat pour empêcher le partage de liens directs. Retrouvez la recette complète dans [START.md Section 9](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#sell-access-inside-your-own-page-paid-videos-courses-downloads-pay-per-use).

## Mettre à niveau Commerce en trois commandes

1. Ouvrez un terminal à la racine des sources du site avec Node 24, Git et pnpm.
2. Dans `/admin/updates`, lancez **Review and apply safe files** (`--apply-safe`) ou la [commande directe](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#first-command-for-older-sites). Le plan est inclus. Avec un `--plan` séparé, comptez 4 commandes.
3. Copiez la commande après `Next:` avec `--migrate --remote-config` pour le site déployé ou `--local` pour un aperçu local arrêté.
4. Vérifiez la base, l’origine, le mode et les migrations en attente. Suivez les [consignes de maintenance](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). Pour `0015`, suspendez les écritures concernées tout en gardant les webhooks de paiement actifs (renvoyez `503` en maintenance) avant de confirmer avec `yes`.
5. Copiez la commande `--verify` après `Next:` pour la même cible. Attendez `verified: true` sans opération en attente. Déployez séparément.

### Contrôle en lecture seule avant la migration de Commerce

Avant v1.5.0, le script autonome ne consultait pas la base. Prenez la [CLI à jour](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight). Pour plusieurs aperçus arrêtés, ajoutez `--local-port` et le port. Ajoutez `--media` si Media partage la base.

```sh
node commerce/preflight.mjs --local-preview
```
