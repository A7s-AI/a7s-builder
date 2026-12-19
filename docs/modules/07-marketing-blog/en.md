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
title: "Marketing Shell, Dual-Source Blog & 8-Locale SEO"
nav_label: "Marketing & Blog"
summary: "Eight-language /landing, /pricing, /blog, /changelog, and /waitlist merging static Markdown with D1 starter_blog_posts, sitemap.xml, hreflang, and /llms.txt."
hero_alt: "A7s Builder localized blog index combining static Markdown and D1-managed posts."
---

The `marketing` module delivers an **8-language public shell** (`/landing`, `/pricing`, `/blog`, `/changelog`, and `/waitlist`) with a dual-source blog engine, strict SEO metadata, and native `/llms.txt` discovery.

## Dual-Source Publishing Pipeline

```mermaid
flowchart LR
  A["Static .md posts"] --> C["blog-merge.ts"]
  B["D1 starter_blog_posts"] --> C
  C --> D["SSR /blog & Article JSON-LD"]
  C --> E["/sitemap.xml & /llms.txt"]
```

| Route | Behavior |
| --- | --- |
| `/landing` | Modular 8-locale product landing page |
| `/pricing` | Live billing cadence suffixes derived from Commerce catalog |
| `/blog`, `/blog/$slug` | Static Markdown merged with D1 drafts/published posts |
| `/changelog` | Chronological release notes across locales |
| `/waitlist` | Email capture backed by `WAITLIST_DB` (or `COMMERCE_DB`) |

## Deterministic Blog Merge (`blog-merge.ts`)

`resolveBestLocaleVariant` picks exact locale first, then `defaultLocale`, then fixed priority `['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']` (never mixing a title from one language with a body from another).

- **Draft and archive truth table**: Only `published` variants appear in `/blog`, `/sitemap.xml`, and `/llms.txt`; drafts and archived tombstones return `404` publicly.
- **CSV safety**: `/admin/waitlist` exports via a `POST` write operation capped at `5,000` rows with CWE-1236 spreadsheet formula neutralization.

![A7s Builder pricing page deriving real cadence suffixes from the Commerce catalog](/docs/assets/docs/marketing-blog/pricing-en.webp)

## 8-Locale SEO & `/llms.txt`

- **`/sitemap.xml`**: Emits `<xhtml:link rel="alternate" hreflang="..." />` clusters plus `x-default` across all configured pages and published dual-source blog variants.
- **`/robots.txt`**: Blocks `/admin`, `/account`, `/api/`, `/starter-owner`, and `/owner/directory` across locale prefixes; under `officialDemo` or `testProtection`, serves `Disallow: /` and returns `404` on `/sitemap.xml` and `/llms.txt`.
- **`/llms.txt`**: Served natively as `text/plain` (`Cache-Control: public, max-age=300`, `X-Content-Type-Options: nosniff`) indexing brand context, public pages, and published posts.
- **Structured data**: Homepage emits `Organization` and `WebSite` JSON-LD; articles emit `Article` metadata with absolute HTTPS canonical URLs even when `seo.siteUrl` is unset.

> [!WARNING]
> `WAITLIST_DB` is not bound automatically in `template/cloudflare.config.ts`. Either bind `WAITLIST_DB` and apply `marketing/migrations` or apply `marketing/migrations` to an initialized `COMMERCE_DB` so production sign-ups avoid `503 waitlist_storage_unconfigured`.
