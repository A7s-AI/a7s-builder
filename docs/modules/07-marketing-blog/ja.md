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

## 決定論的ブログ統合（`blog-merge.ts`）

`resolveBestLocaleVariant` は現在のロケールを最優先に選び、次に `defaultLocale`、最後に固定優先順 `['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']` を参照します（異なる言語のタイトルと本文が混ざることはありません）。

- **下書き・アーカイブの公開規則**: `published` のバリアントのみが `/blog`、`/sitemap.xml`、`/llms.txt` に掲載され、下書きやアーカイブ済み記事は公開側で `404` を返します。
- **CSV 出力保護**: `/admin/waitlist` のエクスポートは `POST` 書き込み操作として上限 `5,000` 行で実行され、CWE-1236 表計算数式インジェクションを中和します。

![Commerce カタログに連動した A7s Builder 料金ページ](/docs/assets/docs/marketing-blog/pricing-en.webp)

## 8言語 SEO と `/llms.txt`

- **`/sitemap.xml`**: 設定済みページと公開済みデュアルソース記事の全バリアントに対して `<xhtml:link rel="alternate" hreflang="..." />` 群と `x-default` を出力します。
- **`/robots.txt`**: 全ロケール接頭辞で `/admin`、`/account`、`/api/`、`/starter-owner`、`/owner/directory` を遮断します。`officialDemo` または `testProtection` 有効時は `Disallow: /` を返し、`/sitemap.xml` と `/llms.txt` は `404` になります。
- **`/llms.txt`**: `text/plain`（`Cache-Control: public, max-age=300`、`X-Content-Type-Options: nosniff`）としてブランド概要、公開ページ、公開記事をネイティブ配信します。
- **構造化データ**: ホームページは `Organization` と `WebSite` の JSON-LD を送出し、記事ページは `seo.siteUrl` 未設定時でも絶対 HTTPS の正規 URL 付きで `Article` メタデータを出力します。

> [!WARNING]
> `WAITLIST_DB` は `template/cloudflare.config.ts` に自動バインドされません。本番登録で `503 waitlist_storage_unconfigured` を防ぐには、`WAITLIST_DB` をバインドして `marketing/migrations` を適用するか、初期化済みの `COMMERCE_DB` に `marketing/migrations` を適用してください。
