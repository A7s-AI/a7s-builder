---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010012-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "커머스, 3사 결제 및 크레딧 원장"
nav_label: "커머스 & 결제"
summary: "Waffo Pancake → Dodo Payments → Stripe 결제, 63개 테이블·37개 트리거, 만료 우선 크레딧 원장, 분쟁 3상태 가역 동결 및 2계층 E2E를 제공합니다."
hero_alt: "open, won, lost 상태에서 크레딧을 원자적으로 보호하는 A7s Builder 분쟁 3상태 동결 흐름."
---

`commerce` 모듈은 D1 기반 **만료 우선 크레딧 원장**과 **Waffo Pancake → Dodo Payments → Stripe** 3사 결제를 통합합니다.

## 결제 및 분쟁 흐름

```mermaid
flowchart LR
  A["Waffo / Dodo / Stripe"] --> B["서명 검증"]
  B --> C["db.batch() 원장"]
  C --> D["open/won/lost"]
  D --> E["크레딧 및 영수증"]
```

![Waffo Pancake, Dodo Payments, Stripe 구성을 보여주는 비식별 결제 설정 화면](/docs/assets/docs/commerce/admin-settings-payments-sanitized.webp)

| 순서 | 게이트웨이 | 적합 대상 | 웹훅 검증 |
| --- | --- | --- | --- |
| 1(기본) | **Waffo Pancake**(스폰서) | 개인 가능 · AIGC 친화 | RSA-SHA256(`/api/commerce/webhooks/waffo`) |
| 2 | **Dodo Payments**(스폰서) | 해외 법인 · 최저 수수료(`3.8% + $0.40`) | Standard Webhooks(`/api/commerce/webhooks/dodo`) |
| 3 | **Stripe**(내장) | 기존 가맹점 계정 | HMAC(`/api/commerce/webhooks/stripe`) |

## 스키마 및 원장 불변식

`SCHEMA_INVENTORY` 기준 `0001..0012`는 **63개 테이블, 1개 뷰(`starter_batch_balance`), 37개 트리거**로 구성됩니다. 전체 16개 SQL 파일은 **68개 테이블과 37개 트리거**이며, 런타임 `starter_owner_environment`를 포함하면 총 **69개 D1 테이블명**입니다.

- D1에서는 `db.transaction()` 대신 `db.batch()`, SQLite 트리거, `chunkByD1Params`(`<= 80` 파라미터)를 사용합니다.
- 중복 구독 결제는 `409 subscription_already_active`로 차단합니다.
- 리딤 코드(`COMMERCE_REDEEM_ENABLED=true`)가 활성 유료 구독과 겹치면 `409 redeem_paid_subscription_conflict`를 반환합니다.

![크레딧 팩과 구독 결제 내역이 표시된 A7s Builder 청구 화면](/docs/assets/docs/commerce/account-billing-en.webp)

## 분쟁 3상태 가역 동결 및 가입 보너스

`dispute.ts`는 단조 `upstream_at_ms`와 비가역 `reclaim_applied` 래치로 이중 차감을 방지합니다(`open` 동결, `won` 해제, `lost` 1회 회수).

![일일 UTC 한도와 일회용 도메인 차단을 표시하는 가입 보너스 설정 화면](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

이메일 인증 후 1회 보너스(`SIGNUP_BONUS_ENABLED`)는 기본 `false`입니다. 활성화 시 `20` 크레딧(`30`일 만료, UTC 일일 `200`건 한도)을 지급하며 일회용 도메인은 무료 보너스만 차단합니다.

## 2계층 결제 E2E

![Tier 1 서명 계약 테스트와 Tier 2 실 샌드박스를 구분한 E2E 리포트](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| 계층 | 명령 | 상태 |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`**(무인증, 실제 서명 검증) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | 준비 완료(샌드박스 자격 증명 및 HTTPS 터널 대기) |
| 정리 | `pnpm run test:e2e:commerce:cleanup` | `livemode === true`를 거부하는 멱등 정리 |

> [!CAUTION]
> 운영 마이그레이션 전 `node commerce/preflight.mjs`를 반드시 통과하고, 실제 자격 증명 없이 Tier 2 통과를 주장하지 마세요.
