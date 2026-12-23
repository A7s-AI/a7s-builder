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

## Deterministischer Blog-Merge (`blog-merge.ts`)

`resolveBestLocaleVariant` wählt zuerst die exakte Sprache, dann `defaultLocale` und schließlich die feste Priorität `['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']` (Titel einer Sprache werden niemals mit dem Text einer anderen gemischt).

- **Entwurfs- und Archivregeln**: Nur `published`-Varianten erscheinen unter `/blog`, `/sitemap.xml` und `/llms.txt`; Entwürfe und archivierte Einträge liefern öffentlich `404`.
- **CSV-Sicherheit**: `/admin/waitlist` exportiert als `POST`-Schreibvorgang mit einem Limit von `5,000` Zeilen und CWE-1236-Neutralisierung gegen Tabellenkalkulationsformeln.

![A7s Builder Preisseite mit Intervallen aus dem Commerce-Katalog](/docs/assets/docs/marketing-blog/pricing-en.webp)

## 8-Sprachen-SEO & `/llms.txt`

- **`/sitemap.xml`**: Erzeugt `<xhtml:link rel="alternate" hreflang="..." />`-Gruppen samt `x-default` für alle konfigurierten Seiten und veröffentlichten Dual-Source-Blogvarianten.
- **`/robots.txt`**: Sperrt `/admin`, `/account`, `/api/`, `/starter-owner` und `/owner/directory` über alle Sprachpräfixe; unter `officialDemo` oder `testProtection` wird `Disallow: /` ausgeliefert, und `/sitemap.xml` sowie `/llms.txt` liefern `404`.
- **`/llms.txt`**: Wird nativ als `text/plain` (`Cache-Control: public, max-age=300`, `X-Content-Type-Options: nosniff`) bereitgestellt und indexiert Markenkontext, öffentliche Seiten und veröffentlichte Beiträge.
- **Strukturierte Daten**: Die Startseite gibt `Organization`- und `WebSite`-JSON-LD aus; Artikel enthalten `Article`-Metadaten mit absoluten HTTPS-Canonical-URLs, selbst wenn `seo.siteUrl` nicht gesetzt ist.

> [!WARNING]
> `WAITLIST_DB` wird in `template/cloudflare.config.ts` nicht automatisch gebunden. Binde entweder `WAITLIST_DB` und wende `marketing/migrations` darauf an, oder wende `marketing/migrations` auf eine initialisierte `COMMERCE_DB` an, damit Produktiv-Anmeldungen `503 waitlist_storage_unconfigured` vermeiden.
