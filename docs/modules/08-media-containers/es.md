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
title: "Canalización multimedia, contenedores y proveedores"
nav_label: "Media y contenedores"
summary: "Worker → MEDIA_QUEUE → pool DO MEDIA_RENDERER → R2 privado (MEDIA_BUCKET) con liquidación atómica de créditos y proveedores sin bloqueo."
hero_alt: "Espacio /studio de A7s Builder mostrando créditos disponibles."
---

El módulo `media` ejecuta generación asíncrona con **Cloudflare Queues**, un pool DO **`MEDIA_RENDERER`** y **R2 privado (`MEDIA_BUCKET`)**.

## Flujo de renderizado

```mermaid
flowchart LR
  A["Worker (/studio, /media)"] --> B["MEDIA_QUEUE"]
  B --> C["MEDIA_RENDERER DO"]
  C --> D["R2 (MEDIA_BUCKET)"]
  D --> E["Cargo / reembolso"]
```

| Componente | Valor por defecto |
| --- | --- |
| `MEDIA_QUEUE` | Separa trabajos largos del límite HTTP |
| `MEDIA_RENDERER` | `4` slots (máx. `32`, `starter-renderer-`) |
| `MEDIA_BUCKET` | R2 privado con `nosniff` |
| Liquidación | `held` → `spent` al entregar / `released` al fallar |
| Tiempos de sondeo y render | Presupuesto de sondeo `45 s`, sondeo de slot `15 s`, límite de render `90 s` |

## Proveedores de IA (sin bloqueo)

| Modalidad | Patrocinador por defecto | Alternativa | Clave |
| --- | --- | --- | --- |
| Texto | **BF16.ai** *(API LLM sin censura)* | **OpenRouter** | `BF16_API_KEY` / `OPENROUTER_API_KEY` |
| Multimodal | **EvoLink** *(API multimodal económica)* | Adaptador propio | `EVOLINK_API_KEY` |

> [!NOTE]
> Deja `BF16_BASE_URL` sin definir o solo con el origen `https://api.bf16.ai` (sin sufijo `/v1`) porque `BF16TextProvider` añade `/v1/chat/completions` automáticamente. OpenRouter integrado queda bloqueado a propósito en Owner Studio y en modo `acceptanceOnly`.

## Monitorización y reintentos (`/admin/media-jobs`)

![Monitor de trabajos multimedia de A7s Builder con estados completado, en curso y fallido](/docs/assets/docs/media-containers/admin-media-jobs-en.webp)

Los operadores inspeccionan estados y líneas de tiempo en milisegundos, cancelan tareas atascadas (liberando créditos retenidos) y vuelven a encolar trabajos fallidos directamente desde `/admin/media-jobs`.

```sh
pnpm run test:media
pnpm media:owner --dry-run
```

> [!TIP]
> La generación real (`MEDIA_LIVE='true'`) se activa únicamente con `media` instalado, Commerce u Owner Studio activo y `media.enabled: true` en `site.config.json`.


## ¿Puede la IA leer fotos?

Sí: la visión y la comprensión multimodal de imágenes funcionan sin instalar el contenedor de renderizado de video. Llama a un modelo con soporte de visión (consulta la selección en [START.md Sección 8](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#vision--photo-understanding-let-ai-read-photos--bf16ai--openai-compatible-gateways)) desde una ruta de servidor que limite el tamaño con `withRequestBodyLimit` y la frecuencia de solicitudes con `checkRateLimit`.
