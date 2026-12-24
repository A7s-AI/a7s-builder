---
slug: analytics-ops
order: 100
group: ops
since: v1.0.0
updated: v1.7.0
install: "pnpm create:starter --target ../my-product --add a7s --plan"
verify: "pnpm run deploy:check --profile default"
routes: [/analytics-preview, /admin/analytics, /api/version]
env_vars: [A7S_SITE_KEY, A7S_STATS_API_KEY, A7S_SECRET_KEY]
commands: [growth, db:pull-local, deploy:check, deploy, budget:check]
hero_image: /docs/assets/docs/analytics-ops/admin-analytics-populated.webp
hero_dark_image: null
diagram: /docs/diagrams/analytics-ops.svg
start_anchor: "#13-deep-a7sai-growth-engine-revenue-attribution-official-mcp-and-automated-cmo"
prev: sandbox
next: null
title: "A7s Analytics, pull local D1 anonimizado y operación"
nav_label: "Analítica y Ops"
summary: "Analiza el comportamiento con A7s Analytics (a7s_visitor_id y pnpm growth), pull local D1 anonimizado, Cloudflare Email dual y cf deploy."
hero_alt: "Panel /admin/analytics de A7s Builder con tráfico humano, bots IA y tendencia de 7 días."
---

**Analiza el comportamiento con A7s Analytics** (`a7s.ai`), sincroniza bases locales mediante **pull local D1 anonimizado** (`db:pull-local`) y despliega solo con **`cf` CLI** (`cf@1.0.0`).

## Flujo de atribución y operación

```mermaid
flowchart LR
  A["a7s_visitor_id"] --> B["A7s Analytics (a7s.ai)"]
  B --> C["pnpm growth cmo"]
  D["D1 remoto"] --> E["db:pull-local (30 Tier-0 vacías)"]
  E --> F["Prueba local"]
  F --> G["cf deploy (cf@1.0.0)"]
```

| Flujo | Comando | Contrato de seguridad |
| --- | --- | --- |
| Auditoría | `pnpm growth site --target ../my-product` | Reconoce los 4 scripts oficiales de `a7s.ai` |
| Informe CMO | `pnpm growth cmo --config /private/cmo.json` | Solo `A7S_STATS_API_KEY` de lectura (nunca `a7s_sk_*`) |
| PR borrador | `pnpm growth draft --config /private/cmo.json` | Omite si falta `"draft": "authorized"` |
| Pull D1 | `pnpm run db:pull-local` | 30 tablas Tier-0 vacías; sin `--no-redact` |
| Presupuesto | `pnpm run budget:check` | Valida gzip de Worker y JS inicial |
| Despliegue | `pnpm run deploy --profile default` | Solo `cf@1.0.0` (`cloudflare.config.ts`) |

## Atribución de ingresos sin código (`a7s_visitor_id`)

Antes de `POST /api/commerce/checkout`, el navegador lee `window.a7s?.('visitor')` de forma síncrona dentro de un `try/catch`. El servidor valida estrictamente contra `/^[a-f0-9]{32}$/` (descartando en silencio valores no válidos o PII) y reenvía `a7s_visitor_id` a los metadatos de **Waffo Pancake**, **Dodo Payments** y **Stripe** sin cambiar el esquema.

*(Nota: `analytics.cookieless` está en `true` por defecto, por lo que `window.a7s('visitor')` devuelve `undefined` hasta que el propietario desactive el modo sin cookies con consentimiento.)*

## Pull local D1 anonimizado (`db:pull-local`)

![Flujo anonimizado db:pull-local mostrando tablas Tier-0 vacías](/docs/assets/docs/analytics-ops/db-pull-local-shadow.webp)

`scripts/db-pull-local.mjs` descarga la base D1 remota mediante `cf d1 raw` + paginación por clave con `quote(col)` hacia un shard temporal `0o700`:

- Mantiene completamente vacías **30 tablas Tier-0** de credenciales, secretos, sesiones, auditoría y View-As (sin errores de clave foránea).
- Seudonimiza de forma coherente `payment_ref`, `subscription_ref`, `dispute_ref` y `redeem_codes`, y reasigna `starter_environment` a `test`.
- Rechaza banderas de omisión (`--no-redact`, `--skip-redact`, `--allow-raw-pii`).
- Ejecuta `integrity_check`, `foreign_key_check` y una verificación posterior de anonimización antes de sustituir atómicamente solo el shard destino mediante `swap-journal.json`.

## Cloudflare Email y `cf deploy`

Por defecto usa el binding nativo `COMMERCE_EMAIL` y admite `cloudflare_rest` (`Email Sending: Edit`). Verifica tu perfil único con `pnpm exec cf auth whoami --profile default --json`, ejecuta `pnpm run deploy:check --profile default` y revisa `GET /api/version` tras el despliegue aprobado.

> [!TIP]
> **A7s Analytics** ofrece gratis hasta 5 sitios y 100.000 vistas humanas/mes sin contar bots ni rastreadores IA.
