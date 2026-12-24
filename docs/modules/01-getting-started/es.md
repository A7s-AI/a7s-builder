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
title: "Inicio rápido: de una idea a la vista previa local"
nav_label: "Inicio rápido"
summary: "Arranca con una vista previa local de $0 sin Docker ni claves API, añade módulos con --add y valida el despliegue offline con cf CLI."
hero_alt: "Vista previa local de /studio con el campo de descripción del producto y ejemplos."
---

Todo proyecto en **A7s Builder** empieza con una vista previa local gratuita y sin Docker, antes de crear recursos en la nube o conectar pasarelas de pago.

## Resumen del flujo y costes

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

Al publicar en producción, Cloudflare Workers Paid parte de 5 $/mes (con cuota base incluida); el uso de APIs de modelos de IA y el consumo adicional se cobran aparte.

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

Descarga el código fuente MIT, revisa el plan, genera el proyecto e inicia `pnpm dev` con la CLI oficial `cf` de Cloudflare. El primer comando descarga el mismo contenido que la etiqueta pública, en un archivo pequeño. Para usar solo GitHub, ejecuta únicamente la parte que sigue a `||`:

```sh
curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz && tar -xzf a7s-builder.tgz || git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

El número de archivos varía según la versión. Salida típica de `--plan`:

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

## Publicar en tu cuenta de Cloudflare

Cuando la vista previa local y las pruebas estén en verde, inicia sesión con un perfil de la CLI oficial `cf` (`cf@1.0.0`) limitado a una sola cuenta, revisa los requisitos remotos en modo solo lectura y despliega tras confirmar recursos y costes:

```sh
pnpm exec cf auth login --profile default
pnpm exec cf auth whoami --profile default --json
node scripts/deploy.mjs --profile default --discover-url
pnpm run deploy --profile default --remote-check --url "$ORIGIN" --secrets-file "$SECRET_FILE"
pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE"
```

Guarda los secretos de ejecución en un archivo JSON `0600` fuera del proyecto, añade `--create-missing --apply-migrations` únicamente en una primera provisión aprobada de base de datos o medios reales y comprueba `GET /api/version` al publicar. Las guías completas están en [template/cloudflare.md](https://github.com/A7s-AI/a7s-builder/blob/main/template/cloudflare.md) y [docs/INSTALLATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/INSTALLATION.md).

## Conectar tu propio dominio

Una vez desplegado tu Worker y con tu dominio activo en la misma cuenta de Cloudflare (usando DNS de Cloudflare), enlaza un dominio propio desde el [Cloudflare Dashboard](https://dash.cloudflare.com/) sin crear registros DNS manualmente:

1. Abre **Workers & Pages**, entra en tu Worker desplegado y ve a **Settings** → **Domains & Routes**.
2. Pulsa **+ Add**, elige **Custom Domain**, escribe el nombre completo (por ejemplo `app.example.com`) y confirma con **Add Custom Domain**. Si ese nombre de host ya tiene un registro `CNAME`, no se podrá añadir el dominio personalizado; antes de migrar un sitio existente, confirma el momento del cambio y el uso del registro anterior antes de eliminar el `CNAME` en conflicto.
3. Cloudflare crea automáticamente el registro DNS y emite el certificado SSL/TLS; la emisión del certificado requiere un poco de tiempo antes de que el tráfico HTTPS quede activo (consulta [Cloudflare Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)).
4. Si usas Commerce o callbacks de medios reales, actualiza `STARTER_COMMERCE_ORIGIN` y `seo.siteUrl` al nuevo dominio `https://` y vuelve a comprobar `GET /api/version`.

## Errores de despliegue y sitio inaccesible

Si falla la instalación, el despliegue o el sitio no carga tras publicar, revisa estos tres puntos en orden:

- **Falla la instalación o la compilación local (`pnpm install`, `cf build`)**: Comprueba que `node -v` sea Node.js 24+ y `pnpm -v` sea `10.34.5`, y ejecuta `pnpm run deploy:check --profile default` para ver qué bindings o secretos faltan.
- **Error de despliegue o inicio de sesión en Cloudflare**: Ejecuta `pnpm exec cf auth whoami --profile default --json` para confirmar la cuenta, repite `--remote-check` y revisa el error de terminal junto con **Workers & Pages → Logs** en Cloudflare Dashboard.
- **El sitio no abre tras publicar**: Consulta `GET /api/version` para confirmar que el Worker responde, revisa en **Domains & Routes** el estado del certificado o un `CNAME` en conflicto y valida `STARTER_COMMERCE_ORIGIN` y los secretos obligatorios.
- **Puerto ocupado (`EADDRINUSE`) y tabla inexistente (`no such table`)**: Usa `pnpm dev -- --port <puerto>` si el puerto local está ocupado (los conflictos en 9229 cambian solo el puerto inspector sin tocar la BD local). Ante `no such table`, confirma que se aplicaron las migraciones (automáticas en `pnpm dev`, tanto con `commerce` como en apps base con `APP_DB`; para aplicarlas a mano en `APP_DB`, ejecuta `CI=true pnpm exec cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --dir app-migrations --table app_migrations`; en producción usa `--apply-migrations`).
- **Ver logs de Workers**: para ver logs en directo, abre **Workers & Pages → selecciona tu Worker → Logs → Live** sin cambiar la configuración. Si quieres guardar y buscar logs históricos, cambia `observability` en `cloudflare.config.ts` a `enabled: true` y vuelve a desplegar.

## Actualizar un proyecto existente

Para incorporar de forma segura nuevas versiones de **A7s Builder** a un proyecto ya generado (a mano o con Claude Code con Claude Opus 5.6, Codex u Orca), empieza en la raíz del proyecto con Node 24, Git y pnpm y sigue el flujo de tres comandos de [UPGRADING.md](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#upgrade-an-existing-site) (muestra primero el plan, respalda archivos y escribe solo actualizaciones seguras):

```sh
pnpm upgrade:starter --target /path/to/project-copy --apply-safe
```

Si prefieres una vista previa de solo lectura, usa `--plan`. Después ejecuta cada comando `Next:` en orden: revisa el [preflight de migración de Commerce](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight) sin modificar `0001..0015`, usa `--migrate --remote-config` para sitios publicados (`--local` solo en vista previa local detenida) y confirma con `--verify` hasta ver `verified: true` antes de desplegar. Los archivos `userOwned` nunca se sobrescriben y `src/routeTree.gen.ts` se regenera con `pnpm run typecheck`.
