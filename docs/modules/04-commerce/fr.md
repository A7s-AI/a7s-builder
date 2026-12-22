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

Selon `SCHEMA_INVENTORY`, `0001..0014` regroupe **63 tables, 1 vue (`starter_batch_balance`) et 37 triggers**. Les 19 fichiers SQL totalisent **68 tables et 37 triggers** (**69 noms de tables D1** avec `starter_owner_environment`).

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
> Ne validez le niveau 2 qu’après un test réel avec les identifiants du bac à sable du marchand.

## Contrôle en lecture seule avant la migration de Commerce

L’ancien script exécuté seul renvoyait le code 0 sans interroger la base. Recommencez le contrôle avant cette migration avec la version v1.5.0 ou ultérieure. Sans argument, l’affichage de l’aide et un code de sortie non nul confirment uniquement la nouvelle interface.

Depuis le nouveau dépôt A7s Builder, lancez `pnpm upgrade:starter --target /path/to/project-copy --plan` sur une copie isolée. Suivez le plan pour y préparer `commerce/preflight.mjs`, ses dépendances dans `scripts/` et `media/`, les répertoires de migration utiles et le code correspondant. Conservez les personnalisations et les anciens fichiers SQL. Ne changez ni le service ni sa version. Lancez `pnpm install --frozen-lockfile` à la racine de la copie du projet généré.

Choisissez une commande dans ce répertoire. `ORIGIN` désigne l’origine du site associé. L’origine et `--mode` doivent correspondre exactement à `starter_environment`. Les exemples `test` et `live` sont indépendants de l’emplacement. Pour Commerce seul, utilisez la commande telle quelle. Si Media partage la base, ajoutez `--media` dans les deux cas. Le registre distinct d’Owner est exclu.

**Identifier la base locale.** Vérifiez en privé `STARTER_COMMERCE_DB_ID`, `STARTER_COMMERCE_ORIGIN` et `STARTER_COMMERCE_MODE` dans la configuration d’origine du site. L’aperçu Commerce utilise par défaut `http://127.0.0.1:5173` (adaptez le port) et `test`. Le marqueur du site indique `test` ou `live` indépendamment du mode de configuration de `cf`. Ne communiquez ni clés ni fichiers d’état de l’aperçu. Pour l’aperçu standard, consultez uniquement le champ `database` de `.cloudflare/commerce-preview-<port>.json`.

Suspendez les écritures locales. À la racine du projet, définissez `ORIGIN` et `MODE` selon l’origine et le mode Commerce attendus. Exécutez cette commande dans un shell POSIX avec Node 24 (`cf` 1.0.0). Elle examine des copies temporaires privées de chaque base et de son fichier `-wal` éventuel. Si vous avez utilisé `--persist-to`, remplacez `$PWD/.cloudflare/state` par le répertoire indiqué.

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

Seule une correspondance unique affiche un chemin. Affectez ce chemin absolu à `SQLITE_FILE`. Ne choisissez ni le premier fichier par défaut ni `metadata.sqlite`. Si le marqueur manque, indique un autre site ou laisse un doute, arrêtez-vous et vérifiez l’identifiant de la base et le répertoire. Une fois la cible confirmée, corrigez uniquement le paramètre erroné. `--origin` inclut le protocole et le port, sans chemin ni barre finale. `--mode` correspond à la valeur enregistrée. Ne modifiez pas le marqueur et n’initialisez pas la base.

```sh
node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test
```

**À distance** Indiquez l’UUID de la base D1 dans `DB_ID` et le profil Cloudflare autorisé dans `PROFILE`.

Suivez la [procédure de migration et de restauration](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). Pour les sites compatibles à partir de v1.3.0 avec Commerce migré jusqu’à `0012`, vous pouvez envisager une mise à niveau en ligne en heures creuses. Enregistrez un point de restauration et vérifiez la cible. Pour chaque historique comportant des fichiers en attente, lancez une fois la commande correspondante. Elle applique tous les fichiers en attente dans l’ordre. Ne lancez qu’une commande de migration à la fois par base. Vérifiez à nouveau avant de déployer. Les requêtes peuvent attendre ou échouer. D1 peut renvoyer `overloaded` si la file est pleine. Si l’historique est antérieur, intervenez en heures creuses et basculez dès la vérification terminée. Sur la v1.1.4, la connexion par lien reçu par courriel peut échouer brièvement sur l’ancien service après la migration.

```sh
node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live
```

- Exigez un code de sortie 0 et vérifiez la base, l’origine et le mode du rapport. Comparez les fichiers appliqués et en attente (pending) à `d1_migrations` et, le cas échéant, `starter_media_migrations`. Des migrations peuvent rester en attente même si le contrôle réussit.
- En cas d’erreur, d’écart ou d’absence de rapport, arrêtez-vous. Vérifiez le chemin, l’UUID, le profil et les droits de lecture sans initialiser la base. Examinez les anomalies du schéma ou de l’historique sur une copie. Réglez manuellement les conflits de numéros, les propriétaires en double ou les périodes facturées qui se chevauchent, puis revérifiez.
- Si Media est détecté dans la même base sans `--media`, le code de sortie doit être non nul. Vérifiez la commande proposée et relancez-la avec `--media`. Si une table ou un déclencheur manque, comparez `sqlite_schema` à l’historique sur une copie. Résolvez les conflits de numérotation sans modifier le SQL publié ni l’historique.
- La migration peut aboutir après une interruption forcée. Attendez environ 10 secondes avant de vérifier. Le code de sortie, une seule lecture ancienne ou le délai ne suffisent pas pour relancer. Confirmez la fin de l’opération et l’absence d’autre migration en cours. Comparez plusieurs fois le registre comptable, les historiques et `sqlite_schema`. Si les résultats changent ou restent incertains, attendez et enquêtez. Une fois les résultats stables et cohérents, sans modification partielle, refaites le contrôle. S’il réussit, reprenez uniquement les fichiers en attente (pending) autorisés. Ne rejouez jamais le SQL manuellement.
