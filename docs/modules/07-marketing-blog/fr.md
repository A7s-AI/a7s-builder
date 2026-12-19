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

## Fusion déterministe et SEO

`resolveBestLocaleVariant` choisit la langue exacte puis `defaultLocale` sans jamais mélanger titre et corps. Seules les entrées `published` figurent dans `/sitemap.xml` et `/llms.txt`.

![Page tarifaire A7s Builder générée depuis le catalogue Commerce](/docs/assets/docs/marketing-blog/pricing-en.webp)

- **Sécurité CSV** : l’export `/admin/waitlist` passe par `POST` (`5,000` lignes max., neutralisation CWE-1236).
- **Robots / JSON-LD** : sous `officialDemo` / `testProtection`, `robots.txt` renvoie `Disallow: /` (`/sitemap.xml` et `/llms.txt` `404`) ; sinon JSON-LD `Organization`, `WebSite` et `Article`.

> [!WARNING]
> `WAITLIST_DB` n’est pas lié automatiquement. Ajoutez la liaison ou appliquez `marketing/migrations` sur `COMMERCE_DB` pour éviter `503 waitlist_storage_unconfigured`.
