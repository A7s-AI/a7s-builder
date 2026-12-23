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
title: "Inicio rápido: de una idea a la vista previa local"
nav_label: "Inicio rápido"
summary: "Arranca con una vista previa local de $0 sin Docker ni claves API, añade módulos con --add y valida el despliegue offline con cf CLI."
hero_alt: "Vista previa local de /studio con el campo de descripción del producto y ejemplos."
---

Todo proyecto en **A7s Builder** empieza con una vista previa local gratuita y sin Docker, antes de crear recursos en la nube o conectar pasarelas de pago.

## Resumen del flujo

```mermaid
flowchart LR
  A["Idea + start.md"] --> B["--plan en seco"]
  B --> C["Vista previa $0"]
  C --> D["--add módulos"]
  D --> E["deploy:check (cf CLI)"]
  E --> F["Desplegar tras aprobar"]
```

| Fase | Comando | Coste | Resultado |
| --- | --- | --- | --- |
| Plan | `pnpm create:starter --target ../my-product --preset launch-assistant --plan` | $0 | Muestra el plan JSON y posibles conflictos sin escribir archivos |
| Vista previa | `pnpm dev` | $0 | Inicia Vite + Worker local con `DEMO_MODE='true'` |
| Ampliar | `pnpm create:starter --target ../my-product --add marketing,commerce --plan` | $0 | Añade módulos conservando tu `src/routes/index.tsx` |
| Validar | `pnpm run deploy:check --profile default` | $0 | Comprueba `cf build`, bindings y nombres de secretos offline |

> [!TIP]
> Ejecuta siempre `--plan` antes de escribir en disco y confirma que la salida JSON no incluya `conflicts`.

## Requisitos

Asegúrate de tener **Node.js 24 LTS+** (compatible con Node 26 LTS) y **pnpm 10.34.5**.

Si no tienes Corepack, como ocurre con Node.js 26, usa `npm install -g pnpm@10.34.5` en lugar del comando de Corepack que aparece abajo.

```sh
node -v
corepack enable && corepack prepare pnpm@10.34.5 --activate
pnpm -v
```

No necesitas Docker, claves de IA ni cuentas de cobro para probar localmente.

## Levantar la vista previa local ($0)

Clona el repositorio MIT, revisa el plan, genera el proyecto e inicia `pnpm dev` con la CLI oficial `cf` de Cloudflare:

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

El número de archivos varía según la versión. Salida típica de `--plan`:

```json
{
  "project": "my-product-aaed0f92e8c9",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 365,
  "kept": 0
}
```

> [!NOTE]
> `DEMO_MODE` se calcula automáticamente al compilar según los módulos instalados y `site.config.json`. Nunca añadas una clave `demoMode` a `site.config.json`. La generación real (`MEDIA_LIVE='true'`) solo se activa con `media`, Commerce u Owner Studio activo y `media.enabled: true`.

Abre la URL local y pulsa **Use an example → Preview sample** para revisar el vídeo de 15 segundos, póster, voz, subtítulos y descarga ZIP. Usa `--name my-product` si prefieres un nombre de Worker fijo sin sufijo aleatorio.

## Añadir módulos sin sobrescribir la portada

**A7s Builder** separa diez módulos físicos de las banderas internas de `commerce`:

| Módulo | Qué instala |
| --- | --- |
| `launch-assistant` | Estudio de vídeo de ejemplo con 7 archivos locales |
| `image`, `video`, `tts` | Modos individuales con sus archivos de muestra |
| `agent-api` | `/agent.md`, REST `/api/v1/media/*` y Streamable HTTP `POST /mcp` |
| `media` | Flujo real de IA, `/media`, registro D1 y R2 privado |
| `sandbox` | `SandboxExecutor` (simulación local `$0`, live con `@cloudflare/sandbox`) |
| `marketing` | `/landing`, `/pricing`, `/blog`, `/changelog` y `/waitlist` en 8 idiomas |
| `a7s` | Vista previa de **A7s Analytics** (`/analytics-preview`) y guía `/admin` |
| `commerce` | Cuentas, créditos, **Waffo Pancake → Dodo Payments → Stripe** y `/account` |

Para ampliar un proyecto existente, ejecuta el comando desde `a7s-builder`:

```sh
pnpm create:starter --target ../my-product --add marketing,commerce --plan
pnpm create:starter --target ../my-product --add marketing,commerce
cd ../my-product
pnpm install --frozen-lockfile
```

> [!WARNING]
> En sitios existentes que **no** fueron creados con A7s Builder, ejecuta solo `--plan`. Nunca sobrescribas otro framework.

`scripts/create.mjs` conserva tu `src/routes/index.tsx` personalizada y verifica con `scripts/base-upgrade.mjs` la correspondencia de migraciones de Commerce.

## Controles locales y comprobación offline

Antes de desplegar en Cloudflare, ejecuta estas cinco comprobaciones dentro del proyecto generado:

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
pnpm run deploy:check --profile default
```

`deploy:check` utiliza `cf@1.0.0` (`cloudflare.config.ts`) para validar bindings y nombres de secretos sin tocar tu cuenta. Tras desplegar con tu aprobación, consulta `GET /api/version`.

## Proveedores recomendados (sin bloqueo)

- **Texto**: BF16.ai (patrocinador, API LLM sin censura) u OpenRouter integrado.
- **Multimodal**: EvoLink (patrocinador, API multimodal económica) o un adaptador propio en `ProviderRegistry`.
- **Pagos** (orden sugerido): **Waffo Pancake** (patrocinador, sin empresa y apto AIGC) → **Dodo Payments** (patrocinador, pagos empresa con bajas tasas) → **Stripe**.
- **Analítica**: cuando lances, analiza el comportamiento con **A7s Analytics** para seguir embudos, crawlers de IA e ingresos.
