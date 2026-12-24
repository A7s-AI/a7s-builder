---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010015-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "커머스, 3사 결제 및 크레딧 원장"
nav_label: "커머스 & 결제"
summary: "Waffo Pancake → Dodo Payments → Stripe 결제, 67개 테이블·39개 트리거, 만료 우선 크레딧 원장, 분쟁 3상태 가역 동결 및 2계층 E2E를 제공합니다."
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

- **무엇을 파는지 먼저 확인**: Waffo Pancake와 Dodo Payments는 디지털 제공만 지원합니다. 배송하는 상품이나 사람이 직접 하는 서비스(대면·온라인 1:1 포함)라면 두 곳에 신청하지 마세요. Stripe 지원 국가에 사업자가 있으면 Stripe를 쓰고, 없으면 사이트에서는 주문·예약만 받고 예약금은 오프라인으로 받은 뒤 운영자가 결제 완료로 표시하세요([Waffo 규정](https://docs.waffo.ai/mor/prohibited-products.md), [Dodo 규정](https://docs.dodopayments.com/miscellaneous/merchant-acceptance.md)).
- **Alipay 및 WeChat Pay**: 기본 채널인 **Waffo Pancake**는 개인·AIGC 서비스도 법인 없이 Alipay, WeChat Pay, 주요 카드를 지원합니다. Alipay와 WeChat Pay는 CNY 또는 USD 일회성 결제만 지원하며(구독 불가), WeChat Pay 1회 한도는 통화별로 CNY 3,000 또는 USD 420입니다(WeChat Pay 전용, Alipay 미적용). **Dodo Payments**는 법인 대상으로 WeChat Pay 포함 40+ 현지 수단을 지원합니다.
- **필수 시크릿 목록**: 결제·웹훅·인증에 필요한 전체 시크릿 표는 [docs/CONFIGURATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/CONFIGURATION.md#3-runtime-secrets---secrets-file-text-bindings-resource-bindings--custom-extensions)에서 확인하세요.

## 스키마 및 원장 불변식

`SCHEMA_INVENTORY` 기준 `0001..0015`는 **67개 테이블, 1개 뷰(`starter_batch_balance`), 39개 트리거**로 구성됩니다. 전체 20개 SQL 파일은 **72개 테이블과 39개 트리거**이며, 런타임 `starter_owner_environment`를 포함하면 총 **73개 D1 테이블명**입니다.

- **D1에서 `db.transaction()` 사용 금지**: 모든 변경은 `BEFORE INSERT/UPDATE/DELETE` 트리거와 `chunkByD1Params`(`<= 80` 바인드 파라미터)가 보호하는 원자적 `db.batch()` 호출로 실행됩니다.
- **중복 구독 방지**: 활성 유료 그룹에 대한 병렬 또는 반복 구독 결제는 HTTP `409 subscription_already_active`를 반환합니다.
- **리딤 코드 보호**: `COMMERCE_REDEEM_ENABLED=true`로 활성화하며 활성 유료 구독과 겹치면 `409 redeem_paid_subscription_conflict`를 반환하고, 회수 시 겹치는 기간을 깔끔하게 재조정합니다.
- **불변 `0001..0015`**: 배포된 SQL 파일을 수정하지 말고 `0015` 이후 번호로 새 마이그레이션을 추가하세요.

![크레딧 팩과 구독 결제 내역이 표시된 A7s Builder 청구 화면](/docs/assets/docs/commerce/account-billing-en.webp)

## 분쟁 3상태 가역 동결 및 가입 보너스

`dispute.ts`는 단조 `upstream_at_ms`와 비가역 `reclaim_applied` 래치로 이중 차감을 방지합니다(`open` 동결, `won` 해제, `lost` 1회 회수).

환불이 처리 중이거나 일부만 환불된 경우 다른 제한이 없으면 크레딧을 계속 사용할 수 있습니다. 정식 이의 제기가 결제 알림보다 먼저 도착하면 해당 결제가 확인된 시점부터 분쟁이 해결될 때까지 관련 이용 권한이 정지됩니다.

![일일 UTC 한도와 일회용 도메인 차단을 표시하는 가입 보너스 설정 화면](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]

## 고객 주문 환불 방법

1. 관리자로 `/admin/orders`에 접속해 주문 번호, 고객 이메일 또는 결제 채널로 대상 결제 주문을 찾습니다.
2. 주문 상세에서 금액과 연결된 크레딧 배치를 확인한 뒤 환불 사유를 입력하고 「전액 환불 확인」을 클릭합니다(전액 환불만 지원).
3. 서버가 원래 결제 게이트웨이(Waffo Pancake, Dodo Payments, Stripe)로 환불을 요청하며, 환불 웹훅 수신 시 미사용 크레딧과 주문 상태가 원자적으로 롤백됩니다.

## 2계층 결제 E2E

![Tier 1 서명 계약 테스트와 Tier 2 실 샌드박스를 구분한 E2E 리포트](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| 계층 | 명령 | 상태 |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`**(무인증, 실제 서명 검증) |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | 준비 완료(샌드박스 자격 증명 및 HTTPS 터널 대기) |
| 정리 | `pnpm run test:e2e:commerce:cleanup` | `livemode === true`를 거부하는 멱등 정리 |

> [!CAUTION]
> 실제 가맹점 샌드박스 인증 정보로 검증한 경우에만 Tier 2 통과를 보고하세요.


## 동영상 강의를 판매하는 방법

동영상 강의나 회원 전용 영상을 판매할 때는 `--modules commerce`만 설치하세요(AI 영상 생성용 `video` 컨테이너 모듈은 설치하지 않습니다). 원본 영상은 비공개 R2 버킷(`PAID_FILES`, `public/` 폴더에 두지 않음)에 보관하고 구매 권한을 검증하는 스트리밍 `Range` 엔드포인트로 재생해 직접 링크 유출을 막습니다. 전체 레시피는 [START.md 섹션 9](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#sell-access-inside-your-own-page-paid-videos-courses-downloads-pay-per-use)에서 확인할 수 있습니다.

## 명령 세 개로 Commerce 업그레이드

1. Node 24, Git, pnpm을 준비하고 사이트 소스 루트에서 터미널을 엽니다.
2. `/admin/updates`의 **Review and apply safe files**(`--apply-safe`) 또는 [기존 사이트용 명령](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#first-command-for-older-sites)을 실행합니다. 계획도 표시됩니다. `--plan`을 먼저 실행하면 총 4개입니다.
3. `Next:` 뒤의 명령 전체를 복사합니다. 배포된 사이트는 `--migrate --remote-config`, 중지된 로컬 미리보기는 `--local`을 사용합니다.
4. DB, 출처, 모드, 대기 항목과 [쓰기 중지 안내](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce)를 확인합니다. `0015` 적용 시 관련 쓰기를 중지하되 결제 웹훅 엔드포인트는 활성 상태로 유지하고(점검 페이지는 `503` 응답) `yes`로 승인합니다.
5. `Next:`의 `--verify` 명령으로 같은 대상을 읽기 전용으로 확인합니다. `verified: true`이고 대기 항목이 없으면 별도로 배포합니다.

### Commerce 마이그레이션 전 읽기 전용 검사

v1.5.0 이전 단독 스크립트는 DB를 조회하지 않았습니다. [최신 CLI](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight)를 받으세요. 중지된 미리보기가 여러 개면 `--local-port`와 포트 번호를, Media와 DB를 공유하면 `--media`를 추가합니다.

```sh
node commerce/preflight.mjs --local-preview
```
