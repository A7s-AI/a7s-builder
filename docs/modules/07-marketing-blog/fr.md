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
title: "Marketing, blog double source et SEO 8 langues"
nav_label: "Marketing & blog"
summary: "Pages /landing, /pricing, /blog, /changelog et /waitlist en 8 langues fusionnant Markdown statique et D1 starter_blog_posts, sitemap.xml et /llms.txt."
hero_alt: "Index du blog A7s Builder mêlant Markdown statique et articles D1."
---

Le module `marketing` fournit **8 langues publiques** (`/landing`, `/pricing`, `/blog`, `/changelog`, `/waitlist`) avec fusion blog double source, `/sitemap.xml` et `/llms.txt`.

## Chaîne de publication

```mermaid
flowchart LR
  A["Markdown statique"] --> C["blog-merge.ts"]
  B["D1 starter_blog_posts"] --> C
  C --> D["SSR /blog & JSON-LD"]
  C --> E["/sitemap.xml & /llms.txt"]
```

| Route | Rôle |
| --- | --- |
| `/landing` | Page vitrine modulaire 8 langues |
| `/pricing` | Tarifs et cycles issus du catalogue |
| `/blog`, `/blog/$slug` | Markdown statique + D1 |
| `/changelog` | Notes de version multilingues |
| `/waitlist` | Inscriptions dans `WAITLIST_DB` / `COMMERCE_DB` |

## Fusion déterministe du blog (`blog-merge.ts`)

`resolveBestLocaleVariant` choisit d’abord la langue exacte, puis `defaultLocale`, puis l’ordre fixe `['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']` (sans jamais mêler le titre d’une langue au corps d’une autre).

- **Table de vérité brouillon et archive** : seules les variantes `published` apparaissent dans `/blog`, `/sitemap.xml` et `/llms.txt` ; les brouillons et entrées archivées renvoient `404` publiquement.
- **Sécurité CSV** : `/admin/waitlist` exporte via une opération d’écriture `POST` limitée à `5,000` lignes avec neutralisation des formules CWE-1236.

![Page tarifaire A7s Builder générée depuis le catalogue Commerce](/docs/assets/docs/marketing-blog/pricing-en.webp)

## SEO 8 langues et `/llms.txt`

- **`/sitemap.xml`** : émet les groupes `<xhtml:link rel="alternate" hreflang="..." />` ainsi que `x-default` pour toutes les pages configurées et variantes publiées du blog double source.
- **`/robots.txt`** : bloque `/admin`, `/account`, `/api/`, `/starter-owner` et `/owner/directory` sous tous les préfixes de langue ; avec `officialDemo` ou `testProtection`, renvoie `Disallow: /` et retourne `404` sur `/sitemap.xml` et `/llms.txt`.
- **`/llms.txt`** : servi nativement en `text/plain` (`Cache-Control: public, max-age=300`, `X-Content-Type-Options: nosniff`) pour indexer le contexte produit, les pages publiques et les articles publiés.
- **Données structurées** : la page d’accueil émet `Organization` et `WebSite` en JSON-LD ; les articles émettent les métadonnées `Article` avec URL canoniques HTTPS absolues même lorsque `seo.siteUrl` n’est pas défini.

> [!WARNING]
> `WAITLIST_DB` n’est pas lié automatiquement dans `template/cloudflare.config.ts`. Liez `WAITLIST_DB` et appliquez `marketing/migrations`, ou appliquez `marketing/migrations` sur une base `COMMERCE_DB` déjà initialisée afin d’éviter `503 waitlist_storage_unconfigured` en production.
