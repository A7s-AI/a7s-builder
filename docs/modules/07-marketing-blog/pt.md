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
title: "Marketing, blog de fonte dupla e SEO em 8 idiomas"
nav_label: "Marketing e blog"
summary: "Páginas /landing, /pricing, /blog, /changelog e /waitlist em 8 idiomas unindo Markdown estático e D1 starter_blog_posts, sitemap.xml e /llms.txt."
hero_alt: "Índice do blog do A7s Builder unindo Markdown estático e posts em D1."
---

O módulo `marketing` traz **páginas públicas em 8 idiomas** (`/landing`, `/pricing`, `/blog`, `/changelog`, `/waitlist`) com blog de fonte dupla, `/sitemap.xml` e `/llms.txt`.

## Fluxo de publicação

```mermaid
flowchart LR
  A["Arquivos .md"] --> C["blog-merge.ts"]
  B["D1 starter_blog_posts"] --> C
  C --> D["SSR /blog e JSON-LD"]
  C --> E["/sitemap.xml e /llms.txt"]
```

| Rota | Função |
| --- | --- |
| `/landing` | Landing modular em 8 idiomas |
| `/pricing` | Ciclos e valores reais do catálogo |
| `/blog`, `/blog/$slug` | Markdown estático + D1 |
| `/changelog` | Histórico multilíngue |
| `/waitlist` | Cadastros em `WAITLIST_DB` / `COMMERCE_DB` |

## Mescla determinística e SEO

`resolveBestLocaleVariant` seleciona o idioma exato e depois `defaultLocale`, sem misturar título e texto de idiomas diferentes. Apenas posts `published` entram em `/sitemap.xml` e `/llms.txt`.

![Página de preços do A7s Builder derivada do catálogo Commerce](/docs/assets/docs/marketing-blog/pricing-en.webp)

- **Proteção CSV**: `/admin/waitlist` exporta via `POST` (limite `5,000` linhas, neutralização CWE-1236).
- **Robots / JSON-LD**: em `officialDemo` / `testProtection` retorna `Disallow: /` (`404` em `/sitemap.xml` e `/llms.txt`); em produção gera JSON-LD `Organization`, `WebSite` e `Article`.

> [!WARNING]
> `WAITLIST_DB` não é vinculado automaticamente. Adicione o binding ou aplique `marketing/migrations` em `COMMERCE_DB` para evitar `503 waitlist_storage_unconfigured`.
