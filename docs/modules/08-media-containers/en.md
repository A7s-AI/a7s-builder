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
title: "Live Media Pipeline, Containers & Provider Registry"
nav_label: "Media & Containers"
summary: "Worker → Queue → MEDIA_RENDERER DO container pool → private R2 (MEDIA_BUCKET) with atomic credit settlement and sponsor-first, zero-lock-in AI providers."
hero_alt: "A7s Builder /studio workspace showing live media generation with available credit balance."
---

The `media` module orchestrates asynchronous AI generation and FFmpeg composition using **Cloudflare Queues**, a **`MEDIA_RENDERER` Durable Object container pool**, private **R2 (`MEDIA_BUCKET`)**, and atomic credit settlement on D1.

## Render & Credit Settlement Flow

```mermaid
flowchart LR
  A["Worker (/studio, /media)"] --> B["MEDIA_QUEUE"]
  B --> C["MEDIA_RENDERER DO pool"]
  C --> D["Private R2 (MEDIA_BUCKET)"]
  D --> E["deliver → capture / fail → refund"]
```

| Component | Default / Contract |
| --- | --- |
| `MEDIA_QUEUE` | Buffers async jobs outside Worker HTTP timeouts |
| `MEDIA_RENDERER` | Default pool `4` slots (`maxRendererPoolSize = 32`, prefix `starter-renderer-`) |
| `MEDIA_BUCKET` | Private R2 with `nosniff` and safe inline MIME allowlist |
| Credit settlement | `held` at enqueue → `deliver → capture` (`spent`) or `fail → refund` (`released`) |
| Probe & render timeouts | `45 s` probe budget, `15 s` slot probe, `90 s` render timeout |

## AI Providers (`ProviderRegistry`, Zero Lock-In)

| Modality | Default Sponsor | Open Alternative | Required Key |
| --- | --- | --- | --- |
| Text / reasoning | **BF16.ai** *(uncensored LLM API)* | **OpenRouter** *(built-in Commerce option)* | `BF16_API_KEY` or `OPENROUTER_API_KEY` |
| Image / video / audio | **EvoLink** *(lower-cost multimodal API)* | Custom `ProviderRegistry` adapter | `EVOLINK_API_KEY` |

> [!NOTE]
> Leave `BF16_BASE_URL` unset or origin-only (`https://api.bf16.ai`, no `/v1` suffix) because `BF16TextProvider` appends `/v1/chat/completions` automatically. Built-in OpenRouter is intentionally blocked in Owner Studio and `acceptanceOnly` mode.

## Monitoring & Retries (`/admin/media-jobs`)

![A7s Builder media jobs queue monitor showing succeeded, processing, and failed tasks](/docs/assets/docs/media-containers/admin-media-jobs-en.webp)

Operators inspect job states, millisecond timelines, cancel stuck tasks (releasing held credits), and re-enqueue failed jobs directly from `/admin/media-jobs`.

```sh
pnpm run test:media
pnpm media:owner --dry-run
```

> [!TIP]
> Live generation turns on only when `media` is installed, Commerce or Owner Studio is active, and `media.enabled` is set to `true` in `site.config.json`.


## Can AI Read Photos?

Yes—vision and multimodal image understanding work without installing the video rendering container. Call a vision-capable model (see provider and model selection in [START.md Section 8](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#vision--photo-understanding-let-ai-read-photos--bf16ai--openai-compatible-gateways)) from a server route that caps upload size with `withRequestBodyLimit` and limits how often it can be called with `checkRateLimit`.
