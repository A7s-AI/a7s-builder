---
slug: getting-started
order: 10
group: start
since: v1.0.0
updated: v1.4.2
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

## Vue d’ensemble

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

Clonez le dépôt MIT, consultez le plan, générez le projet puis démarrez `pnpm dev` (appuyé sur la CLI officielle `cf` de Cloudflare) :

```sh
git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder
git rev-parse HEAD

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

Le nombre de fichiers varie selon la version. Exemple de réponse `--plan` :

```json
{
  "project": "my-product-aaed0f92e8c9",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 360,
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
