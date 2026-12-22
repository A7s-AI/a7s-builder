---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.5.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010014-redeem-codes-and-direct-grants"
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

`SCHEMA_INVENTORY` 기준 `0001..0014`는 **63개 테이블, 1개 뷰(`starter_batch_balance`), 37개 트리거**로 구성됩니다. 전체 19개 SQL 파일은 **68개 테이블과 37개 트리거**이며, 런타임 `starter_owner_environment`를 포함하면 총 **69개 D1 테이블명**입니다.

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
> 실제 가맹점 샌드박스 인증 정보로 검증한 경우에만 Tier 2 통과를 보고하세요.

## Commerce 마이그레이션 전 읽기 전용 검사

이전 스크립트는 단독 실행 시 데이터베이스를 조회하지 않고 종료 코드 0을 반환했습니다. 이번 마이그레이션 전에 v1.5.0 이상으로 다시 검사하세요. 인수 없이 실행하면 사용법이 표시되고 0이 아닌 코드로 종료됩니다. 이 동작은 새 버전인지 확인하는 용도입니다.

새 A7s Builder 저장소에서 격리된 프로젝트 복사본을 대상으로 `pnpm upgrade:starter --target /path/to/project-copy --plan`을 실행하세요. 계획에 따라 복사본에 `commerce/preflight.mjs`, `scripts/`와 `media/`의 의존 파일, 해당 마이그레이션 디렉터리와 관련 코드를 준비하세요. 사용자 변경 사항과 기존 SQL을 보존하고 서비스와 버전 정보는 그대로 두세요. 생성된 프로젝트 복사본의 루트에서 `pnpm install --frozen-lockfile`을 실행하세요.

같은 위치에서 명령 하나를 고르세요. `ORIGIN`은 연결된 사이트의 origin입니다. origin과 `--mode`는 `starter_environment`와 정확히 일치해야 합니다. `test`와 `live`는 예시이므로 위치로 추정하지 마세요. Commerce만 쓰면 그대로 실행하고 Media가 같은 DB를 쓰면 어느 명령이든 `--media`를 추가하세요. 별도 Owner 원장에는 사용하지 마세요.

**로컬 DB 확인.** 기존 사이트 설정에서 `STARTER_COMMERCE_DB_ID`, `STARTER_COMMERCE_ORIGIN`, `STARTER_COMMERCE_MODE`를 직접 확인하세요. 기본 Commerce 미리보기는 `http://127.0.0.1:5173`(실제 포트로 변경)과 `test`를 사용합니다. 사이트에 기록된 `test` 또는 `live`는 `cf`의 설정 모드와 별개입니다. 키나 미리보기 상태 파일을 공유하지 마세요. 기본 미리보기에서는 `.cloudflare/commerce-preview-<port>.json`의 `database` 필드만 확인하세요.

로컬 쓰기를 중지하세요. 프로젝트 루트에서 `ORIGIN`과 `MODE`에 예상 사이트 출처와 Commerce 모드를 설정하세요. Node 24로 POSIX 셸에서 실행하세요(`cf` 1.0.0). 각 데이터베이스와 `-wal` 파일이 있으면 그 파일도 비공개 임시 디렉터리에 복사해 검사합니다. `--persist-to`를 사용했다면 `$PWD/.cloudflare/state`를 해당 저장 경로로 바꾸세요.

```sh
node --input-type=module -e '
import { copyFileSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
const [origin, mode, state] = process.argv.slice(1)
const dir = resolve(state, "v3/d1/miniflare-D1DatabaseObject")
const scratch = mkdtempSync(join(tmpdir(), "d1-"))
try {
  if (!origin || !["test", "live"].includes(mode)) throw Error()
  const matches = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".sqlite") || name === "metadata.sqlite") continue
    const file = join(dir, name), copy = join(scratch, name)
    if (lstatSync(file + "-journal", { throwIfNoEntry: false })) throw Error()
    for (const suffix of ["", "-wal"]) {
      const info = lstatSync(file + suffix, { throwIfNoEntry: false })
      if (!info && suffix) continue
      if (!info?.isFile()) throw Error()
      copyFileSync(file + suffix, copy + suffix)
    }
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type=? AND name=?").get("table", "starter_environment")) continue
      const rows = db.prepare("SELECT origin, mode FROM starter_environment WHERE slot=1").all()
      if (rows.length > 1) throw Error()
      if (rows[0]?.origin === origin && rows[0].mode === mode) matches.push(file)
    } finally { db.close() }
  }
  if (matches.length !== 1) throw Error()
  console.log(matches[0])
} catch {
  console.error("Stop. Check the state directory, database ID, expected origin and mode.")
  process.exitCode = 1
} finally { rmSync(scratch, { recursive: true }) }
' "$ORIGIN" "$MODE" "$PWD/.cloudflare/state"
```

일치하는 파일이 하나일 때만 경로를 출력합니다. 그 절대 경로를 `SQLITE_FILE`로 지정하세요. 첫 파일을 임의로 고르거나 `metadata.sqlite`를 사용하지 마세요. 정보가 없거나 다른 사이트이거나 후보를 구별할 수 없으면 중단하고 DB ID와 저장 경로를 확인하세요. 대상이 확실하면 잘못 입력한 인수만 수정하세요. `--origin`에 프로토콜과 포트를 포함하고 경로와 끝의 슬래시는 빼세요. `--mode`는 기록된 값과 일치해야 합니다. 사이트 정보를 바꾸거나 DB를 초기화하지 마세요.

```sh
node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test
```

**원격** `DB_ID`에 대상 D1 UUID를, `PROFILE`에 권한이 있는 Cloudflare 프로필을 지정하세요.

[마이그레이션 및 복구 절차](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce)를 따르세요. v1.3.0 이상이고 Commerce가 `0012`까지 적용된 호환 사이트는 한산한 시간대에 온라인 업그레이드를 고려할 수 있습니다. 복구 지점을 기록하고 사전 검사를 하세요. 미적용 파일이 있는 마이그레이션 이력마다 해당 명령을 한 번 실행하세요. 명령은 미적용 파일을 모두 순서대로 적용합니다. 같은 DB에서 여러 마이그레이션 명령을 동시에 실행하지 마세요. 다시 검사한 뒤 배포하세요. 요청이 지연되거나 실패할 수 있으며 대기열이 가득 차면 D1이 `overloaded`를 반환할 수 있습니다. 이력이 더 오래된 경우 한산할 때 작업하고 검증 후 바로 전환하세요. v1.1.4에서는 마이그레이션 후 기존 서비스의 이메일 링크 로그인이 잠시 실패할 수 있습니다.

```sh
node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live
```

- 종료 코드 0과 보고서의 DB, origin, mode가 대상과 일치하는지 확인하세요. `d1_migrations` 및 해당하는 `starter_media_migrations`에서 적용된 파일과 대기 중인 파일(pending)을 대조하세요. 검사를 통과해도 대기 항목이 남을 수 있습니다.
- 출력이 없거나 실패하거나 정보가 다르면 중단하세요. 초기화하지 말고 경로, UUID, 프로필, 읽기 권한을 확인하세요. 복사본에서 구조와 이력 오류를 조사하고 번호 충돌, 중복 소유자, 청구 기간 중복을 직접 확인한 뒤 해결하고 재검사하세요.
- 같은 DB에서 Media가 감지되고 `--media`가 빠진 경우 0이 아닌 종료 코드가 나와야 합니다. 안내된 명령을 확인하고 `--media`를 추가해 재실행하세요. 테이블이나 트리거가 없으면 복사본에서 `sqlite_schema`와 이력을 대조하세요. 기존 SQL이나 이력을 수정하지 않고 번호 충돌을 해결하세요.
- 강제 중단 후에도 마이그레이션이 적용될 수 있습니다. 약 10초 뒤 확인을 시작하세요. 종료 코드, 이전 상태를 한 번 읽은 결과나 대기 시간만으로 재실행하지 마세요. 원래 작업이 끝나고 다른 마이그레이션이 진행 중이지 않은지 확인하고 원장, 이력, `sqlite_schema`를 반복 대조하세요. 결과가 바뀌거나 불확실하면 더 기다리며 조사하세요. 결과가 안정적으로 일치하고 부분 적용 흔적이 없으며 재검사에 통과한 뒤 승인된 대기 항목(pending)만 재개하세요. SQL을 직접 붙여 넣어 재실행하지 마세요.
