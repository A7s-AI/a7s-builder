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
title: "Pipeline de mídia, contêineres e provedores de IA"
nav_label: "Mídia e contêineres"
summary: "Worker → MEDIA_QUEUE → pool DO MEDIA_RENDERER → R2 privado (MEDIA_BUCKET) com liquidação atômica de créditos e provedores sem aprisionamento."
hero_alt: "Workspace /studio do A7s Builder exibindo o saldo de créditos disponível."
---

O módulo `media` executa geração assíncrona usando **Cloudflare Queues**, pool DO **`MEDIA_RENDERER`** e **R2 privado (`MEDIA_BUCKET`)**.

## Fluxo de renderização

```mermaid
flowchart LR
  A["Worker (/studio, /media)"] --> B["MEDIA_QUEUE"]
  B --> C["MEDIA_RENDERER DO"]
  C --> D["R2 (MEDIA_BUCKET)"]
  D --> E["Captura / estorno"]
```

| Componente | Padrão |
| --- | --- |
| `MEDIA_QUEUE` | Retira renders longos do timeout HTTP |
| `MEDIA_RENDERER` | `4` slots padrão (máx. `32`, `starter-renderer-`) |
| `MEDIA_BUCKET` | R2 privado com `nosniff` |
| Liquidação | `held` → `spent` na entrega / `released` na falha |
| Limites de sonda e render | Orçamento de sonda `45 s`, sonda de slot `15 s`, limite de render `90 s` |

## Provedores de IA (sem lock-in)

| Modalidade | Patrocinador padrão | Alternativa | Chave |
| --- | --- | --- | --- |
| Texto | **BF16.ai** *(API LLM sem censura)* | **OpenRouter** | `BF16_API_KEY` / `OPENROUTER_API_KEY` |
| Multimodal | **EvoLink** *(API multimodal acessível)* | Adaptador próprio | `EVOLINK_API_KEY` |

> [!NOTE]
> Deixe `BF16_BASE_URL` vazio ou apenas com a origem `https://api.bf16.ai` (sem sufixo `/v1`), pois `BF16TextProvider` adiciona `/v1/chat/completions` automaticamente. O OpenRouter integrado é bloqueado intencionalmente no Owner Studio e em `acceptanceOnly`.

## Monitoramento e novas tentativas (`/admin/media-jobs`)

![Monitor de tarefas de mídia do A7s Builder exibindo sucessos, em processamento e falhas](/docs/assets/docs/media-containers/admin-media-jobs-en.webp)

Os operadores acompanham estados e linhas do tempo em milissegundos, cancelam tarefas travadas (liberando créditos retidos) e reenfileiram jobs com falha diretamente em `/admin/media-jobs`.

```sh
pnpm run test:media
pnpm media:owner --dry-run
```

> [!TIP]
> A geração real (`MEDIA_LIVE='true'`) só liga com `media` instalado, Commerce ou Owner Studio ativo e `media.enabled: true` em `site.config.json`.


## A IA consegue ler fotos?

Sim: visão e compreensão multimodal de imagens funcionam sem instalar o contêiner de renderização de vídeo. Chame um modelo com suporte a visão (veja a seleção em [START.md Seção 8](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#vision--photo-understanding-let-ai-read-photos--bf16ai--openai-compatible-gateways)) em uma rota de servidor que limite o tamanho com `withRequestBodyLimit` e a frequência de requisições com `checkRateLimit`.
