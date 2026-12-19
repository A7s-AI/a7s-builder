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
title: "Marketing-Shell, Dual-Source-Blog & 8-Sprachen-SEO"
nav_label: "Marketing & Blog"
summary: "Achtsprachiges /landing, /pricing, /blog, /changelog und /waitlist mit Merge aus Markdown und D1 starter_blog_posts, sitemap.xml und /llms.txt."
hero_alt: "A7s Builder Blogübersicht aus statischem Markdown und D1-Beiträgen."
---

Das Modul `marketing` liefert eine **achtsprachige Oberfläche** (`/landing`, `/pricing`, `/blog`, `/changelog`, `/waitlist`) mit Dual-Source-Blog, `hreflang`, `/sitemap.xml` und `/llms.txt`.

## Veröffentlichungs-Pipeline

```mermaid
flowchart LR
  A["Statische .md"] --> C["blog-merge.ts"]
  B["D1 starter_blog_posts"] --> C
  C --> D["SSR /blog & JSON-LD"]
  C --> E["/sitemap.xml & /llms.txt"]
```

| Route | Zweck |
| --- | --- |
| `/landing` | Modulare 8-Sprachen-Landingpage |
| `/pricing` | Live-Abrechnungsintervalle aus dem Katalog |
| `/blog`, `/blog/$slug` | Statisches Markdown + D1-Beiträge |
| `/changelog` | Mehrsprachige Release-Historie |
| `/waitlist` | Einträge in `WAITLIST_DB` / `COMMERCE_DB` |

## Deterministischer Merge & SEO

`resolveBestLocaleVariant` wählt exakt die aktive Sprache, dann `defaultLocale` und mischt niemals Titel und Text verschiedener Sprachen. Nur `published`-Varianten erscheinen in `/sitemap.xml` und `/llms.txt`.

![A7s Builder Preisseite mit Intervallen aus dem Commerce-Katalog](/docs/assets/docs/marketing-blog/pricing-en.webp)

- **CSV-Schutz**: `/admin/waitlist`-Export läuft als `POST` (Limit `5,000` Zeilen, CWE-1236-Neutralisierung).
- **Robots / JSON-LD**: Unter `officialDemo` / `testProtection` liefert `robots.txt` `Disallow: /` (`/sitemap.xml` und `/llms.txt` `404`); sonst `Organization`-, `WebSite`- und `Article`-JSON-LD.

> [!WARNING]
> `WAITLIST_DB` wird nicht automatisch gebunden. Binde die Datenbank oder führe `marketing/migrations` auf `COMMERCE_DB` aus, um `503 waitlist_storage_unconfigured` zu vermeiden.
