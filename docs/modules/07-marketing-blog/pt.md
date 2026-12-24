---
slug: marketing-blog
order: 70
group: ops
since: v1.0.0
updated: v1.7.0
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

## Mescla determinística do blog (`blog-merge.ts`)

`resolveBestLocaleVariant` escolhe primeiro o idioma exato, depois `defaultLocale` e então a prioridade fixa `['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']` (sem nunca misturar título de um idioma com corpo de outro).

- **Regras de rascunho e arquivamento**: apenas variantes `published` aparecem em `/blog`, `/sitemap.xml` e `/llms.txt`; rascunhos e registros arquivados retornam `404` publicamente.
- **Segurança CSV**: `/admin/waitlist` exporta via operação de escrita `POST` limitada a `5,000` linhas com neutralização de fórmulas CWE-1236.

![Página de preços do A7s Builder derivada do catálogo Commerce](/docs/assets/docs/marketing-blog/pricing-en.webp)

## SEO em 8 idiomas e `/llms.txt`

- **`/sitemap.xml`**: emite conjuntos `<xhtml:link rel="alternate" hreflang="..." />` com `x-default` para todas as páginas configuradas e variantes publicadas do blog de fonte dupla.
- **`/robots.txt`**: bloqueia `/admin`, `/account`, `/api/`, `/starter-owner` e `/owner/directory` em todos os prefixos de idioma; sob `officialDemo` ou `testProtection`, responde `Disallow: /` e retorna `404` em `/sitemap.xml` e `/llms.txt`.
- **`/llms.txt`**: servido nativamente em `text/plain` (`Cache-Control: public, max-age=300`, `X-Content-Type-Options: nosniff`) indexando contexto da marca, páginas públicas e posts publicados.
- **Dados estruturados**: a página inicial emite JSON-LD de `Organization` e `WebSite`; artigos emitem metadados `Article` com URLs canônicas HTTPS absolutas mesmo quando `seo.siteUrl` não está definido.

> [!WARNING]
> `WAITLIST_DB` não é vinculado automaticamente em `template/cloudflare.config.ts`. Vincule `WAITLIST_DB` e aplique `marketing/migrations`, ou aplique `marketing/migrations` em um `COMMERCE_DB` já inicializado para evitar `503 waitlist_storage_unconfigured` em produção.
