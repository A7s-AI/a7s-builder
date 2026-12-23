---
slug: analytics-ops
order: 100
group: ops
since: v1.0.0
updated: v1.4.2
install: "pnpm create:starter --target ../my-product --add a7s --plan"
verify: "pnpm run deploy:check --profile default"
routes: [/analytics-preview, /admin/analytics, /api/version]
env_vars: [A7S_SITE_KEY, A7S_STATS_API_KEY, A7S_SECRET_KEY]
commands: [growth, db:pull-local, deploy:check, deploy, budget:check]
hero_image: /docs/assets/docs/analytics-ops/admin-analytics-populated.webp
hero_dark_image: null
diagram: /docs/diagrams/analytics-ops.svg
start_anchor: "#13-deep-a7sai-growth-engine-revenue-attribution-official-mcp-and-automated-cmo"
prev: sandbox
next: null
title: "A7s Analytics, 비식별 db:pull-local 및 운영"
nav_label: "분석 & 운영"
summary: "A7s Analytics로 사용자 행동을 분석하고(a7s_visitor_id 귀속, pnpm growth CMO), 비식별 로컬 DB 동기화와 cf deploy를 수행합니다."
hero_alt: "인간 방문자, AI 크롤러 및 7일 추이를 표시하는 A7s Builder /admin/analytics 대시보드."
---

**A7s Analytics로 사용자 행동을 분석**(`a7s.ai`)하고, **비식별 로컬 DB 동기화**(`db:pull-local`) 및 공식 **`cf` CLI**(`cf@1.0.0`)로 안전하게 운영하세요.

## 귀속 및 운영 흐름

```mermaid
flowchart LR
  A["a7s_visitor_id"] --> B["A7s Analytics (a7s.ai)"]
  B --> C["pnpm growth cmo"]
  D["운영 D1"] --> E["db:pull-local (30 Tier-0 공백)"]
  E --> F["로컬 검증"]
  F --> G["cf deploy (cf@1.0.0)"]
```

| 워크플로우 | 명령 | 보안 계약 |
| --- | --- | --- |
| 설치 진단 | `pnpm growth site --target ../my-product` | 공식 4개 `a7s.ai` 스크립트 인식 |
| CMO 요약 | `pnpm growth cmo --config /private/cmo.json` | 읽기 전용 `A7S_STATS_API_KEY`(`a7s_sk_*` 금지) |
| 드래프트 PR | `pnpm growth draft --config /private/cmo.json` | `"draft": "authorized"` 없으면 안전 스킵 |
| 비식별 동기화 | `pnpm run db:pull-local` | 30개 Tier-0 공백·`--no-redact` 거부 |
| 번들 예산 | `pnpm run budget:check` | Worker 및 홈 JS gzip 한도 검증 |
| 운영 배포 | `pnpm run deploy --profile default` | `cf@1.0.0`(`cloudflare.config.ts`) 전용 |

## 무코드 매출 귀속(`a7s_visitor_id`)

`POST /api/commerce/checkout` 직전에 브라우저가 `try/catch` 안에서 `window.a7s?.('visitor')`를 동기 조회합니다. 서버는 `/^[a-f0-9]{32}$/` 기준으로 엄격 검증(잘못된 값이나 PII는 조용히 제거)한 `a7s_visitor_id`를 스키마 변경 없이 **Waffo Pancake**, **Dodo Payments**, **Stripe** 메타데이터로 전달합니다.

*(참고: `analytics.cookieless` 기본값은 `true`이므로 소유자 동의로 쿠키리스 모드를 끄기 전까지 `window.a7s('visitor')`는 `undefined`를 반환합니다.)*

## 비식별 섀도 `db:pull-local`

![Tier-0 공백 테이블과 일관된 가명 처리를 보여주는 db:pull-local 흐름](/docs/assets/docs/analytics-ops/db-pull-local-shadow.webp)

`scripts/db-pull-local.mjs`는 `cf d1 raw`와 `quote(col)` 키셋 페이지네이션으로 원격 D1 데이터를 `0o700` 임시 샤드에 가져옵니다.

- **30개 Tier-0** 자격 증명·시크릿·세션·감사·View-As 테이블을 완전히 비워 둡니다(FK 오류 없음).
- `payment_ref`, `subscription_ref`, `dispute_ref`, `redeem_codes`를 일관 가명 처리하고 `starter_environment`를 `test`로 다시 매핑합니다.
- 우회 플래그(`--no-redact`, `--skip-redact`, `--allow-raw-pii`)를 거부합니다.
- `integrity_check`, `foreign_key_check` 및 비식별 사후 스캔을 통과한 뒤 `swap-journal.json`으로 대상 샤드만 원자 교체합니다.

## Cloudflare Email 이중 모드 & `cf deploy`

기본 `COMMERCE_EMAIL` 바인딩과 최소 권한 `cloudflare_rest`(`Email Sending: Edit`)를 모두 지원합니다. 배포 전 `pnpm exec cf auth whoami --profile default --json`으로 단일 계정을 확인하고, `pnpm run deploy:check --profile default` 후 승인된 배포를 진행해 `GET /api/version`을 점검하세요.

> [!TIP]
> **A7s Analytics**는 최대 5개 사이트, 월 10만 PV까지 무료이며 AI 크롤러 트래픽은 한도에서 제외됩니다.
