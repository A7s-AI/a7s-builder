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
title: "マーケティングシェル・デュアルソースブログ・8言語SEO"
nav_label: "ブログ & SEO"
summary: "8言語の /landing・/pricing・/blog・/changelog・/waitlist を提供し、静的 Markdown と D1 starter_blog_posts を統合します。"
hero_alt: "静的 Markdown と D1 記事を統合した A7s Builder ブログ一覧。"
---

`marketing` モジュールは、**8言語公開ページ**（`/landing`、`/pricing`、`/blog`、`/changelog`、`/waitlist`）とデュアルソースブログ、`/sitemap.xml`、`/llms.txt` を提供します。

## 公開フロー

```mermaid
flowchart LR
  A["静的 .md 記事"] --> C["blog-merge.ts"]
  B["D1 starter_blog_posts"] --> C
  C --> D["SSR /blog & JSON-LD"]
  C --> E["/sitemap.xml & /llms.txt"]
```

| ルート | 役割 |
| --- | --- |
| `/landing` | 8言語プロダクトランディング |
| `/pricing` | Commerce カタログ連動の価格表示 |
| `/blog`, `/blog/$slug` | 静的 Markdown と D1 記事を統合 |
| `/changelog` | 多言語更新履歴 |
| `/waitlist` | `WAITLIST_DB` / `COMMERCE_DB` への登録 |

## 決定論的マージと SEO

`resolveBestLocaleVariant` は言語一致→`defaultLocale`→固定優先順で選択し、異なる言語のタイトルと本文を混ぜません。公開状態（`published`）のみ `/sitemap.xml` と `/llms.txt` に掲載し、下書きやアーカイブは `404` を返します。

![Commerce カタログに連動した A7s Builder 料金ページ](/docs/assets/docs/marketing-blog/pricing-en.webp)

- **CSV 保護**：`/admin/waitlist` 出力は `POST` 書き込み操作（上限 `5,000` 行・CWE-1236 中和）。
- **Robots / JSON-LD**：`officialDemo` / `testProtection` 下では `Disallow: /` かつ `/sitemap.xml`・`/llms.txt` は `404`。公開ページは `Organization`・`WebSite`・`Article` JSON-LD を送出します。

> [!WARNING]
> `WAITLIST_DB` は自動バインドされません。本番では `WAITLIST_DB` をバインドするか `COMMERCE_DB` に `marketing/migrations` を適用してください。
