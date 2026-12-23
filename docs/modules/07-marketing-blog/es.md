---
slug: marketing-blog
order: 70
group: ops
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add marketing --plan"
verify: "pnpm run test:core"
routes: [/landing, /pricing, /blog, /changelog, /waitlist, /sitemap.xml, /llms.txt]
env_vars: [WAITLIST_DB]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/marketing-blog/blog-index-light.webp
hero_dark_image: null
diagram: /docs/diagrams/marketing-blog.svg
start_anchor: "#157-seo-llmstxt-upgrader-outputs-and-dual-end-bundle-budgets"
prev: agent-mcp
next: media-containers
title: "Marketing, blog de doble fuente y SEO en 8 idiomas"
nav_label: "Marketing y blog"
summary: "Rutas /landing, /pricing, /blog, /changelog y /waitlist en 8 idiomas uniendo Markdown estático con D1 starter_blog_posts, sitemap.xml y /llms.txt."
hero_alt: "Índice de blog de A7s Builder combinando Markdown estático y artículos en D1."
---

El módulo `marketing` entrega **páginas públicas en 8 idiomas** (`/landing`, `/pricing`, `/blog`, `/changelog`, `/waitlist`) con blog de doble fuente, `/sitemap.xml` y `/llms.txt`.

## Flujo de publicación

```mermaid
flowchart LR
  A["Archivos .md"] --> C["blog-merge.ts"]
  B["D1 starter_blog_posts"] --> C
  C --> D["SSR /blog y JSON-LD"]
  C --> E["/sitemap.xml y /llms.txt"]
```

| Ruta | Función |
| --- | --- |
| `/landing` | Página principal modular en 8 idiomas |
| `/pricing` | Precios y ciclos vivos desde Commerce |
| `/blog`, `/blog/$slug` | Markdown estático unido a D1 |
| `/changelog` | Historial multilingüe |
| `/waitlist` | Registro en `WAITLIST_DB` / `COMMERCE_DB` |

## Fusión determinista del blog (`blog-merge.ts`)

`resolveBestLocaleVariant` elige primero el idioma exacto, luego `defaultLocale` y después la prioridad fija `['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']` (nunca mezcla un título de un idioma con el cuerpo de otro).

- **Reglas de borrador y archivo**: solo las variantes `published` aparecen en `/blog`, `/sitemap.xml` y `/llms.txt`; los borradores y registros archivados devuelven `404` públicamente.
- **Seguridad CSV**: `/admin/waitlist` exporta mediante una operación de escritura `POST` limitada a `5,000` filas con neutralización de fórmulas CWE-1236.

![Página de precios de A7s Builder con ciclos de facturación reales](/docs/assets/docs/marketing-blog/pricing-en.webp)

## SEO en 8 idiomas y `/llms.txt`

- **`/sitemap.xml`**: emite grupos `<xhtml:link rel="alternate" hreflang="..." />` junto con `x-default` para todas las páginas configuradas y variantes publicadas del blog de doble fuente.
- **`/robots.txt`**: bloquea `/admin`, `/account`, `/api/`, `/starter-owner` y `/owner/directory` en todos los prefijos de idioma; bajo `officialDemo` o `testProtection`, sirve `Disallow: /` y devuelve `404` en `/sitemap.xml` y `/llms.txt`.
- **`/llms.txt`**: se sirve de forma nativa como `text/plain` (`Cache-Control: public, max-age=300`, `X-Content-Type-Options: nosniff`) indexando el contexto de marca, páginas públicas y artículos publicados.
- **Datos estructurados**: la portada emite JSON-LD de `Organization` y `WebSite`; los artículos emiten metadatos `Article` con URL canónicas HTTPS absolutas incluso si `seo.siteUrl` no está definido.

> [!WARNING]
> `WAITLIST_DB` no se vincula automáticamente en `template/cloudflare.config.ts`. Vincula `WAITLIST_DB` y aplica `marketing/migrations`, o bien aplica `marketing/migrations` sobre una `COMMERCE_DB` ya inicializada para evitar `503 waitlist_storage_unconfigured` en producción.
