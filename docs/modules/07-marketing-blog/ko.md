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

## 결정론적 블로그 병합(`blog-merge.ts`)

`resolveBestLocaleVariant`는 정확한 로케일을 먼저 고른 뒤 `defaultLocale`, 고정 우선순위 `['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']` 순으로 선택하며 서로 다른 언어의 제목과 본문을 절대 섞지 않습니다.

- **초안 및 보관 규칙**: `published` 상태의 변형만 `/blog`, `/sitemap.xml`, `/llms.txt`에 노출되며 초안과 보관 항목은 공개 경로에서 `404`를 반환합니다.
- **CSV 안전성**: `/admin/waitlist` 내보내기는 최대 `5,000`행으로 제한된 `POST` 쓰기 작업으로 실행되며 CWE-1236 스프레드시트 수식 중화를 적용합니다.

![Commerce 카탈로그에서 결제 주기를 불러오는 A7s Builder 요금 페이지](/docs/assets/docs/marketing-blog/pricing-en.webp)

## 8개 언어 SEO 및 `/llms.txt`

- **`/sitemap.xml`**: 설정된 모든 페이지와 공개된 이중 소스 블로그 변형에 대해 `<xhtml:link rel="alternate" hreflang="..." />` 묶음과 `x-default`를 생성합니다.
- **`/robots.txt`**: 모든 로케일 접두사에서 `/admin`, `/account`, `/api/`, `/starter-owner`, `/owner/directory`를 차단합니다. `officialDemo` 또는 `testProtection`에서는 `Disallow: /`를 제공하고 `/sitemap.xml`과 `/llms.txt`는 `404`를 반환합니다.
- **`/llms.txt`**: 브랜드 컨텍스트, 공개 페이지, 게시된 글을 인덱싱해 `text/plain`(`Cache-Control: public, max-age=300`, `X-Content-Type-Options: nosniff`)으로 기본 제공합니다.
- **구조화 데이터**: 홈페이지는 `Organization`과 `WebSite` JSON-LD를 출력하며, 게시글은 `seo.siteUrl`이 비어 있어도 절대 HTTPS 정식 URL이 포함된 `Article` 메타데이터를 출력합니다.

> [!WARNING]
> `WAITLIST_DB`는 `template/cloudflare.config.ts`에 자동으로 바인딩되지 않습니다. 운영 환경 가입 시 `503 waitlist_storage_unconfigured` 오류를 방지하려면 `WAITLIST_DB`를 바인딩하고 `marketing/migrations`를 적용하거나, 초기화된 `COMMERCE_DB`에 `marketing/migrations`를 적용하세요.
