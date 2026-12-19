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
title: "마케팅 셸, 이중 소스 블로그 및 8개 언어 SEO"
nav_label: "마케팅 & 블로그"
summary: "8개 언어 /landing, /pricing, /blog, /changelog, /waitlist와 정적 Markdown·D1 병합, sitemap.xml, /llms.txt를 제공합니다."
hero_alt: "정적 Markdown과 D1 게시물을 결합한 A7s Builder 블로그 목록."
---

`marketing` 모듈은 **8개 언어 공개 셸**(`/landing`, `/pricing`, `/blog`, `/changelog`, `/waitlist`)과 이중 소스 블로그, `/sitemap.xml`, `/llms.txt`를 제공합니다.

## 발행 파이프라인

```mermaid
flowchart LR
  A["정적 .md 글"] --> C["blog-merge.ts"]
  B["D1 starter_blog_posts"] --> C
  C --> D["SSR /blog & JSON-LD"]
  C --> E["/sitemap.xml & /llms.txt"]
```

| 라우트 | 역할 |
| --- | --- |
| `/landing` | 8개 언어 랜딩 페이지 |
| `/pricing` | Commerce 카탈로그 연동 실시간 요금표 |
| `/blog`, `/blog/$slug` | 정적 Markdown + D1 게시물 병합 |
| `/changelog` | 다국어 변경 이력 |
| `/waitlist` | `WAITLIST_DB` / `COMMERCE_DB` 대기자 등록 |

## 결정론적 병합 및 SEO

`resolveBestLocaleVariant`는 활성 언어→`defaultLocale`→고정 우선순위로 선택해 다른 언어의 제목과 본문이 섞이지 않도록 보장합니다. `published` 상태만 `/sitemap.xml`과 `/llms.txt`에 노출되며 초안·보관 글은 `404`를 반환합니다.

![Commerce 카탈로그에서 결제 주기를 불러오는 A7s Builder 요금 페이지](/docs/assets/docs/marketing-blog/pricing-en.webp)

- **CSV 보호**: `/admin/waitlist` 내보내기는 `POST` 쓰기 작업(`5,000`행 한도, CWE-1236 수식 중화)으로 실행됩니다.
- **Robots / JSON-LD**: `officialDemo` / `testProtection`에서는 `Disallow: /` 및 `/sitemap.xml`·`/llms.txt` `404`를 반환하며 `Organization`, `WebSite`, `Article` JSON-LD를 출력합니다.

> [!WARNING]
> `WAITLIST_DB`는 기본 바인딩되지 않습니다. 운영 배포 전 `WAITLIST_DB`를 연결하거나 `COMMERCE_DB`에 `marketing/migrations`를 적용하세요.
