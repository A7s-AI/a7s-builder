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
title: "Live-Medien-Pipeline, Container & Provider-Registry"
nav_label: "Medien & Container"
summary: "Worker → MEDIA_QUEUE → MEDIA_RENDERER DO-Pool → privates R2 (MEDIA_BUCKET) mit atomarer Credit-Abrechnung und offenen KI-Providern."
hero_alt: "A7s Builder /studio Arbeitsbereich mit verfügbarem Guthabenstand."
---

Das Modul `media` verarbeitet asynchrone KI-Generierung über **Cloudflare Queues**, den **`MEDIA_RENDERER`-Container-Pool** und privates **R2 (`MEDIA_BUCKET`)**.

## Verarbeitungsfluss

```mermaid
flowchart LR
  A["Worker (/studio, /media)"] --> B["MEDIA_QUEUE"]
  B --> C["MEDIA_RENDERER DO"]
  C --> D["R2 (MEDIA_BUCKET)"]
  D --> E["Abbuchen / Erstattung"]
```

| Komponente | Standardwert |
| --- | --- |
| `MEDIA_QUEUE` | Entkoppelt lange Jobs vom HTTP-Timeout |
| `MEDIA_RENDERER` | `4` Slots Standard (max. `32`, `starter-renderer-`) |
| `MEDIA_BUCKET` | Privates R2 mit `nosniff` |
| Abrechnung | `held` → `spent` bei Lieferung / `released` bei Fehler |
| Probe- & Render-Timeouts | `45 s` Probe-Budget, `15 s` Slot-Probe, `90 s` Render-Timeout |

## KI-Provider (ohne Lock-in)

| Modalität | Standard-Sponsor | Alternative | Key |
| --- | --- | --- | --- |
| Text | **BF16.ai** *(Unzensierte LLM-API)* | **OpenRouter** | `BF16_API_KEY` / `OPENROUTER_API_KEY` |
| Multimodal | **EvoLink** *(Günstigere Multimodal-API)* | Eigener Adapter | `EVOLINK_API_KEY` |

> [!NOTE]
> `BF16_BASE_URL` ungesetzt lassen oder nur als Origin (`https://api.bf16.ai`, ohne `/v1`) angeben, da `BF16TextProvider` `/v1/chat/completions` automatisch anhängt. Integriertes OpenRouter ist in Owner Studio und `acceptanceOnly` absichtlich gesperrt.

## Überwachung & Wiederholungen (`/admin/media-jobs`)

![A7s Builder Medien-Job-Monitor mit erfolgreichen, laufenden und fehlgeschlagenen Aufgaben](/docs/assets/docs/media-containers/admin-media-jobs-en.webp)

Betreiber prüfen direkt unter `/admin/media-jobs` Job-Zustände und Millisekunden-Zeitachsen, brechen hängende Aufgaben ab (und geben reservierte Credits frei) und reihen fehlgeschlagene Jobs neu ein.

```sh
pnpm run test:media
pnpm media:owner --dry-run
```

> [!TIP]
> Live-Generierung (`MEDIA_LIVE='true'`) startet erst mit installiertem `media`, aktivem Commerce oder Owner Studio und `media.enabled: true` in `site.config.json`.


## Kann die KI Fotos lesen?

Ja—Bilderkennung und multimodales Bildverständnis funktionieren ohne Videorendering-Container. Rufe ein Vision-fähiges Modell (Modellauswahl siehe [START.md Abschnitt 8](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#vision--photo-understanding-let-ai-read-photos--bf16ai--openai-compatible-gateways)) über eine Server-Route auf und begrenze dort die Uploadgröße mit `withRequestBodyLimit` und die Anzahl der Anfragen mit `checkRateLimit`.
