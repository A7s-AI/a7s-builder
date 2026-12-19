---
slug: marketing-blog
order: 70
group: ai_runtime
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

## Fusión determinista y SEO

`resolveBestLocaleVariant` elige idioma exacto, luego `defaultLocale`, sin mezclar título y cuerpo de idiomas distintos. Solo las variantes `published` entran en `/sitemap.xml` y `/llms.txt`.

![Página de precios de A7s Builder con ciclos de facturación reales](/docs/assets/docs/marketing-blog/pricing-en.webp)

- **Seguridad CSV**: `/admin/waitlist` exporta mediante `POST` (`5,000` filas máx., neutralización CWE-1236).
- **Robots / JSON-LD**: En `officialDemo` / `testProtection` emite `Disallow: /` (`404` en `/sitemap.xml` y `/llms.txt`); en producción incluye JSON-LD `Organization`, `WebSite` y `Article`.

> [!WARNING]
> `WAITLIST_DB` no se vincula automáticamente. Añade el binding o aplica `marketing/migrations` sobre `COMMERCE_DB` para evitar `503 waitlist_storage_unconfigured`.
