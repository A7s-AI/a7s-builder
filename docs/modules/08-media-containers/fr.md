---
slug: media-containers
order: 80
group: ai_runtime
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --add media --plan"
verify: "pnpm run test:media"
routes: [/studio, /media, /admin/media-jobs, /api/media, /api/v1/media]
env_vars: [MEDIA_BUCKET, MEDIA_QUEUE, MEDIA_RENDERER, BF16_API_KEY, EVOLINK_API_KEY, OPENROUTER_API_KEY]
commands: [create:starter, test:media, media:owner, deploy:check]
hero_image: /docs/assets/docs/media-containers/studio-en.webp
hero_dark_image: null
diagram: /docs/diagrams/media-containers.svg
start_anchor: "#8-live-ai-providers-official-mcp-discovery-owner-studio-and-serverless-containers"
prev: marketing-blog
next: sandbox
title: "Pipeline média, conteneurs et fournisseurs IA"
nav_label: "Médias & conteneurs"
summary: "Worker → MEDIA_QUEUE → pool DO MEDIA_RENDERER → R2 privé (MEDIA_BUCKET) avec règlement atomique des crédits et fournisseurs IA sans verrouillage."
hero_alt: "Atelier /studio d’A7s Builder affichant le solde de crédits disponible."
---

Le module `media` orchestre la génération asynchrone via **Cloudflare Queues**, un pool DO **`MEDIA_RENDERER`** et **R2 privé (`MEDIA_BUCKET`)**.

## Flux de rendu

```mermaid
flowchart LR
  A["Worker (/studio, /media)"] --> B["MEDIA_QUEUE"]
  B --> C["MEDIA_RENDERER DO"]
  C --> D["R2 (MEDIA_BUCKET)"]
  D --> E["Capture / remboursement"]
```

| Composant | Valeur par défaut |
| --- | --- |
| `MEDIA_QUEUE` | Isole les rendus longs des délais HTTP |
| `MEDIA_RENDERER` | `4` emplacements (max. `32`, `starter-renderer-`) |
| `MEDIA_BUCKET` | R2 privé avec `nosniff` |
| Règlement | `held` → `spent` à la livraison / `released` en échec |
| Délais sonde & rendu | Budget sonde `45 s`, sonde slot `15 s`, délai de rendu `90 s` |

## Fournisseurs IA (sans verrouillage)

| Modalité | Sponsor par défaut | Alternative | Clé |
| --- | --- | --- | --- |
| Texte | **BF16.ai** *(API LLM sans censure)* | **OpenRouter** | `BF16_API_KEY` / `OPENROUTER_API_KEY` |
| Multimodal | **EvoLink** *(API multimodale abordable)* | Adaptateur dédié | `EVOLINK_API_KEY` |

> [!NOTE]
> Laissez `BF16_BASE_URL` vide ou indiquez uniquement l’origine `https://api.bf16.ai` (sans suffixe `/v1`), car `BF16TextProvider` ajoute `/v1/chat/completions` automatiquement. OpenRouter intégré est volontairement bloqué dans Owner Studio et `acceptanceOnly`.

## Supervision et relances (`/admin/media-jobs`)

![Moniteur des tâches média d’A7s Builder affichant succès, en cours et échecs](/docs/assets/docs/media-containers/admin-media-jobs-en.webp)

Les opérateurs consultent l’état des tâches et les chronologies à la milliseconde, annulent les tâches bloquées (en libérant les crédits réservés) et réinjectent les tâches en échec directement depuis `/admin/media-jobs`.

```sh
pnpm run test:media
pnpm media:owner --dry-run
```

> [!TIP]
> La génération réelle (`MEDIA_LIVE='true'`) s’active uniquement avec `media`, Commerce ou Owner Studio actif et `media.enabled: true` dans `site.config.json`.


## L’IA peut-elle lire des photos ?

Oui : la vision et la compréhension multimodale d’images fonctionnent sans installer le conteneur de rendu vidéo. Appelez un modèle compatible vision (voir le choix des modèles dans [START.md Section 8](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#vision--photo-understanding-let-ai-read-photos--bf16ai--openai-compatible-gateways)) depuis une route serveur qui limite la taille des fichiers avec `withRequestBodyLimit` et la fréquence des requêtes avec `checkRateLimit`.
