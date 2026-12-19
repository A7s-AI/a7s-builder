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
title: "营销外壳、双源博客与 8 语 SEO"
nav_label: "营销与博客"
summary: "提供 8 语 /landing、/pricing、/blog、/changelog 与 /waitlist，合并静态 Markdown 与 D1 starter_blog_posts，自动生成 sitemap.xml 与 /llms.txt。"
hero_alt: "A7s Builder 博客列表页，融合静态 Markdown 与 D1 动态文章。"
---

`marketing` 模块提供完整的 **8 语公开页面外壳**（`/landing`、`/pricing`、`/blog`、`/changelog`、`/waitlist`），内置双源博客合并引擎、多语言 SEO 与原生 `/llms.txt`。

## 双源发布流程

```mermaid
flowchart LR
  A["静态 .md 文章"] --> C["blog-merge.ts"]
  B["D1 starter_blog_posts"] --> C
  C --> D["SSR /blog 与 Article JSON-LD"]
  C --> E["/sitemap.xml 与 /llms.txt"]
```

| 路由 | 作用 |
| --- | --- |
| `/landing` | 8 语模块化产品落地页 |
| `/pricing` | 联动商品目录生成实时计费周期与价格 |
| `/blog`、`/blog/$slug` | 合并静态 Markdown 与 D1 后台文章 |
| `/changelog` | 多语言版本更新记录 |
| `/waitlist` | 候补名单收集，落库至 `WAITLIST_DB` 或 `COMMERCE_DB` |

## 确定性双源合并（`blog-merge.ts`）

`resolveBestLocaleVariant` 严格按当前语言 → `defaultLocale` → 固定优先级 `['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']` 挑选版本，绝不把甲语言的标题和乙语言的正文拼在一起。

- **草稿与归档规则**：只有 `published` 文章进入 `/blog`、`/sitemap.xml` 与 `/llms.txt`；草稿和归档文章对外返回 `404`。
- **导出防注入**：`/admin/waitlist` 导出走 `POST` 写操作（单页上限 `5,000` 行），并中和电子表格公式注入（CWE-1236）。

![A7s Builder 定价页，按真实商品目录展示计费周期与套餐卡片](/docs/assets/docs/marketing-blog/pricing-en.webp)

## 8 语 SEO 与 `/llms.txt`

- **`/sitemap.xml`**：输出全套 `<xhtml:link rel="alternate" hreflang="..." />` 与 `x-default`，覆盖已配置的公开页及全部已发布双源博客语言版本。
- **`/robots.txt`**：拦截各语言前缀下的 `/admin`、`/account`、`/api/`、`/starter-owner` 与 `/owner/directory`；演示或测试保护模式下返回 `Disallow: /`，并对 `/sitemap.xml` 与 `/llms.txt` 返回 `404`。
- **`/llms.txt`**：原生 `text/plain`（`max-age=300`、`nosniff`），列出品牌说明、核心公开页与已发布文章索引。
- **结构化数据**：首页输出 `Organization` 与 `WebSite` JSON-LD，文章输出 `Article` 数据，未填 `seo.siteUrl` 时回退到当前请求安全源站。

> [!WARNING]
> `template/cloudflare.config.ts` 默认不会自动绑定 `WAITLIST_DB`。上线前请显式绑定 `WAITLIST_DB` 并执行 `marketing/migrations`，或在已初始化的 `COMMERCE_DB` 上执行该迁移，避免出现 `503 waitlist_storage_unconfigured`。
