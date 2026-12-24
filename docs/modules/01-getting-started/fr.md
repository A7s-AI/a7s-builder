---
slug: getting-started
order: 10
group: start
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --preset launch-assistant"
verify: "pnpm run test:core"
routes: [/, /studio, /api/version]
env_vars: [DEMO_MODE, MEDIA_LIVE]
commands: [create:starter, dev, build, test:core, deploy:check]
hero_image: /docs/assets/docs/getting-started/hero-en-light.webp
hero_dark_image: /docs/assets/docs/getting-started/hero-en-dark.webp
diagram: /docs/diagrams/getting-started.svg
start_anchor: "#5-step-1-and-2-docker-free-local-preview-cli-reference-and-two-layer-modularity"
prev: null
next: themes-design-md
title: "Démarrage rapide : de l’idée à l’aperçu local"
nav_label: "Démarrage"
summary: "Lancez un aperçu local à 0 $ sans Docker ni clé API, ajoutez des modules avec --add et vérifiez le déploiement hors ligne avec cf CLI."
hero_alt: "Aperçu local de /studio avec le champ de description du produit et des exemples."
---

Chaque projet **A7s Builder** commence par un aperçu local gratuit sans Docker, avant de provisionner des ressources cloud ou des moyens de paiement.

## Vue d’ensemble et tarifs

```mermaid
flowchart LR
  A["Idée + start.md"] --> B["--plan à blanc"]
  B --> C["Aperçu local 0 $"]
  C --> D["--add modules"]
  D --> E["deploy:check (cf CLI)"]
  E --> F["Déployer après accord"]
```

| Étape | Commande | Coût | Effet |
| --- | --- | --- | --- |
| Plan | `pnpm create:starter --target ../my-product --preset launch-assistant --plan` | $0 | Affiche le plan JSON et les conflits sans écrire de fichiers |
| Aperçu | `pnpm dev` | $0 | Lance Vite + Worker local en mode `DEMO_MODE='true'` |
| Extension | `pnpm create:starter --target ../my-product --add marketing,commerce --plan` | $0 | Ajoute des modules en préservant `src/routes/index.tsx` |
| Contrôle | `pnpm run deploy:check --profile default` | $0 | Vérifie `cf build`, les bindings et les noms de secrets hors ligne |

En production, Cloudflare Workers Paid démarre à 5 $/mois (quota de base inclus) ; la consommation d’API de modèles IA et tout dépassement sont facturés séparément.

> [!TIP]
> Lancez toujours `--plan` avant d’écrire des fichiers et vérifiez l’absence du champ `conflicts` dans la sortie JSON.

## Prérequis

Vérifiez que **Node.js 24 LTS+** (compatible Node 26 LTS) et **pnpm 10.34.5** sont actifs.

Si Corepack est absent, comme avec Node.js 26, utilisez `npm install -g pnpm@10.34.5` à la place de la commande Corepack ci-dessous.

```sh
node -v
corepack enable && corepack prepare pnpm@10.34.5 --activate
pnpm -v
```

Aucun conteneur Docker, aucune clé IA et aucun compte marchand ne sont nécessaires pour l’aperçu local.

## Lancer l’aperçu local à 0 $

Téléchargez le code source MIT, consultez le plan, générez le projet puis démarrez `pnpm dev` (appuyé sur la CLI officielle `cf` de Cloudflare). La première commande télécharge le même contenu que le tag public, dans un petit fichier. Pour passer uniquement par GitHub, lancez seulement la partie après `||` :

```sh
curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz && tar -xzf a7s-builder.tgz || git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

Le nombre de fichiers varie selon la version. Exemple de réponse `--plan` :

```json
{
  "project": "my-product-<random>",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 404,
  "kept": 0
}
```

> [!NOTE]
> `DEMO_MODE` est déduit automatiquement au build à partir des modules installés et de `site.config.json`. N’ajoutez jamais de propriété `demoMode` dans `site.config.json`. Le mode réel (`MEDIA_LIVE='true'`) exige `media`, Commerce ou Owner Studio actif et `media.enabled: true`.

Ouvrez l’URL locale affichée et cliquez sur **Use an example → Preview sample** pour tester le clip de 15 s, l’affiche, la voix, les sous-titres et l’export ZIP. Passez `--name my-product` pour éviter le suffixe hexadécimal aléatoire.

## Ajouter des modules sans écraser la page d’accueil

**A7s Builder** distingue dix modules physiques et les options progressives de `commerce` :

| Module | Apport |
| --- | --- |
| `launch-assistant` | Studio de démonstration complet avec 7 fichiers locaux |
| `image`, `video`, `tts` | Modes dédiés et fichiers d’exemple associés |
| `agent-api` | `/agent.md`, REST `/api/v1/media/*` et Streamable HTTP `POST /mcp` |
| `media` | Pipeline IA réel, `/media`, registre D1 et R2 privé |
| `sandbox` | `SandboxExecutor` (simulation `0 $` en local, `@cloudflare/sandbox` en production) |
| `marketing` | `/landing`, `/pricing`, `/blog`, `/changelog` et `/waitlist` en 8 langues |
| `a7s` | Aperçu **A7s Analytics** (`/analytics-preview`) et guide `/admin` |
| `commerce` | Comptes, crédits, **Waffo Pancake → Dodo Payments → Stripe** et `/account` |

Pour étendre le projet depuis le dossier `a7s-builder` :

```sh
pnpm create:starter --target ../my-product --add marketing,commerce --plan
pnpm create:starter --target ../my-product --add marketing,commerce
cd ../my-product
pnpm install --frozen-lockfile
```

> [!WARNING]
> Sur un site existant qui n’a **pas** été généré avec A7s Builder, lancez uniquement `--plan`. N’écrasez jamais un autre framework.

`scripts/create.mjs` conserve votre `src/routes/index.tsx` personnalisée et `scripts/base-upgrade.mjs` vérifie l’appariement des migrations Commerce.

## Contrôles locaux et pré-vérification hors ligne

Avant le déploiement Cloudflare, exécutez ces cinq commandes dans le projet généré :

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
pnpm run deploy:check --profile default
```

`deploy:check` s’appuie sur `cf@1.0.0` (`cloudflare.config.ts`) pour contrôler les bindings et les noms de secrets hors ligne. Après déploiement approuvé, vérifiez `GET /api/version`.

## Fournisseurs par défaut (sans verrouillage)

- **Texte** : BF16.ai (sponsor, API LLM sans censure) ou OpenRouter intégré.
- **Multimodal** : EvoLink (sponsor, API multimodale abordable) ou un adaptateur personnalisé dans `ProviderRegistry`.
- **Paiements** (ordre recommandé) : **Waffo Pancake** (sponsor, sans société et pro-AIGC) → **Dodo Payments** (sponsor, paiements société à bas frais) → **Stripe**.
- **Analytique** : une fois en ligne, analysez le comportement avec **A7s Analytics** pour suivre vos tunnels, crawlers IA et revenus.

## Mettre en ligne sur votre compte Cloudflare

Une fois l’aperçu local et les contrôles validés, connectez-vous avec un profil `cf` CLI (`cf@1.0.0`) dédié à un seul compte, lancez la vérification distante en lecture seule, puis déployez après avoir validé les ressources et les coûts :

```sh
pnpm exec cf auth login --profile default
pnpm exec cf auth whoami --profile default --json
node scripts/deploy.mjs --profile default --discover-url
pnpm run deploy --profile default --remote-check --url "$ORIGIN" --secrets-file "$SECRET_FILE"
pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE"
```

Stockez les secrets d’exécution dans un fichier JSON `0600` hors du projet, n’ajoutez `--create-missing --apply-migrations` que lors d’une première mise en place approuvée de la base ou des médias réels, puis vérifiez `GET /api/version`. Les guides complets se trouvent dans [template/cloudflare.md](https://github.com/A7s-AI/a7s-builder/blob/main/template/cloudflare.md) et [docs/INSTALLATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/INSTALLATION.md).

## Connecter votre propre domaine

Lorsque votre Worker est en ligne et que votre domaine est actif dans le même compte Cloudflare (DNS géré par Cloudflare), associez votre nom d’hôte depuis le [Cloudflare Dashboard](https://dash.cloudflare.com/) sans créer d’enregistrement DNS à la main :

1. Ouvrez **Workers & Pages**, sélectionnez votre Worker déployé puis allez dans **Settings** → **Domains & Routes**.
2. Cliquez sur **+ Add**, choisissez **Custom Domain**, saisissez le nom d’hôte complet (par exemple `app.example.com`) et validez avec **Add Custom Domain**. Si ce nom d’hôte possède déjà un enregistrement `CNAME`, le domaine personnalisé ne peut pas être ajouté ; avant de migrer un site existant, vérifiez le moment de la bascule et le rôle de l’ancien enregistrement avant de supprimer le `CNAME` en conflit.
3. Cloudflare crée automatiquement l’enregistrement DNS et émet le certificat SSL/TLS ; l’émission du certificat prend un peu de temps avant que l’accès HTTPS ne devienne actif (voir [Cloudflare Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)).
4. Si Commerce ou les callbacks média sont activés, mettez à jour `STARTER_COMMERCE_ORIGIN` et `seo.siteUrl` vers le nouveau domaine `https://` et contrôlez `GET /api/version`.

## Erreurs de déploiement et site inaccessible

En cas d’échec d’installation, de déploiement ou si le site ne s’ouvre pas après mise en ligne, vérifiez dans cet ordre :

- **Échec d’installation ou de build local (`pnpm install`, `cf build`)** : vérifiez Node.js 24+ (`node -v`) et pnpm `10.34.5` (`pnpm -v`), puis lancez `pnpm run deploy:check --profile default` pour lister les bindings ou secrets manquants.
- **Échec de déploiement ou connexion Cloudflare impossible** : vérifiez le compte via `pnpm exec cf auth whoami --profile default --json`, relancez `--remote-check` et consultez l’erreur du terminal ainsi que **Workers & Pages → Logs** dans Cloudflare Dashboard.
- **Site inaccessible après mise en ligne** : testez `GET /api/version`, vérifiez le statut du certificat ou un éventuel `CNAME` en conflit dans **Domains & Routes**, puis contrôlez `STARTER_COMMERCE_ORIGIN` et les secrets requis.
- **Port occupé (`EADDRINUSE`) et table absente (`no such table`)** : lancez `pnpm dev -- --port <port>` si le port local est pris (les conflits sur 9229 changent uniquement le port inspecteur sans changer la BD locale). En cas de `no such table`, vérifiez que les migrations ont tourné (automatiques via `pnpm dev`, avec `commerce` comme pour une app de base avec `APP_DB` ; pour les appliquer vous-même à `APP_DB`, exécutez `CI=true pnpm exec cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --dir app-migrations --table app_migrations` ; `--apply-migrations` en production).
- **Consulter les logs Workers** : pour suivre les logs en direct, ouvrez **Workers & Pages → votre Worker → Logs → Live** sans modifier la configuration. Pour conserver et rechercher les logs historiques, passez `observability` dans `cloudflare.config.ts` à `enabled: true` et redéployez.

## Mettre à niveau un projet existant

Pour intégrer en toute sécurité une nouvelle version d’**A7s Builder** dans un projet déjà généré (manuellement ou avec Claude Code sur Claude Opus 5.6, Codex ou Orca), placez-vous à la racine du site avec Node 24, Git et pnpm puis lancez le flux en trois commandes décrit dans [UPGRADING.md](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#upgrade-an-existing-site) (affiche d’abord le plan, crée une sauvegarde et n’écrit que les fichiers sûrs) :

```sh
pnpm upgrade:starter --target /path/to/project-copy --apply-safe
```

Un aperçu optionnel en lecture seule utilise `--plan`. Suivez ensuite chaque commande `Next:` imprimée : vérifiez le [contrôle préalable Commerce](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight) sans modifier `0001..0015`, exécutez `--migrate --remote-config` pour un site déployé (`--local` uniquement pour un aperçu local arrêté), puis validez avec `--verify` jusqu’à `verified: true` avant de déployer. Les fichiers `userOwned` ne sont jamais écrasés et `src/routeTree.gen.ts` est régénéré via `pnpm run typecheck`.
