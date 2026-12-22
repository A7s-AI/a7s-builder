---
slug: auth-account
order: 30
group: core
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:core"
routes: [/sign-in, /sign-up, /forgot-password, /reset-password, /verify-email, /account, /account/profile, /account/security, /account/redeem, /account/support]
env_vars: [EMAIL_ALIAS_NORMALIZATION_ENABLED, TURNSTILE_SECRET_KEY, TURNSTILE_HOSTNAMES, SIGNUP_BONUS_ENABLED]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/auth-account/auth-sign-in-en.webp
hero_dark_image: null
diagram: /docs/diagrams/auth-account.svg
start_anchor: "#155-standalone-auth-routes-account-center-and-dual-source-localized-blogs"
prev: themes-design-md
next: commerce
title: "인증 라우트, 이메일 정규화 및 계정 센터"
nav_label: "인증 & 계정"
summary: "5개의 독립 인증 라우트, PBKDF2-SHA256, 매직 링크, Google OAuth, Turnstile, 허용 목록 이메일 정규화 및 X-Account-Scope 격리를 제공합니다."
hero_alt: "매직 링크, 비밀번호, Google OAuth를 지원하는 A7s Builder 독립 로그인 화면."
---

`commerce` 모듈은 5개의 독립 인증 페이지, 9개의 핵심 계정 하위 페이지와 고객 문의 센터, 이메일 별칭 정규화, 개인/팀 공간 격리를 제공합니다.

## 인증 및 격리 흐름

```mermaid
flowchart LR
  A["5개 인증 라우트"] --> B["email-normalize"]
  B --> C["Session / OAuth"]
  C --> D["X-Account-Scope"]
  D --> E["/account/* AppShell"]
```

| 라우트 | 역할 |
| --- | --- |
| `/sign-in` | 비밀번호, 매직 링크, Google OAuth(One Tap 선택 가능) |
| `/sign-up` | 60초 교차 탭 재전송 쿨다운과 Turnstile 기반 가입 |
| `/forgot-password` | 이메일 열거 방지 재설정 링크 발송 |
| `/reset-password` | 토큰 검증 후 PBKDF2-SHA256 비밀번호 변경 |
| `/verify-email` | 이메일 인증 및 이메일 인증 후 1회 보너스 지급 |

기존 해시 링크(`/account#login=...`, `#reset=...`, `#verify-email=...`, `#invite=...`, `#orders`)는 각 독립 라우트로 투명하게 리디렉션됩니다.

## 계정 센터 및 공간 격리

![R2 아바타 업로드와 워크스페이스 전환기를 포함한 A7s Builder 프로필 화면](/docs/assets/docs/auth-account/account-profile-en.webp)

`/account/*`는 공유 `AppShell` 아래 **9개 핵심 페이지**(`/account`, `profile`, `security`, `billing`, `credits`, `team`, `files`, `apikeys`, `redeem`)와 `/account/support`로 구성되며 모든 요청에 `X-Account-Scope`와 `X-Account-Session`을 포함합니다.

- 다른 탭에서 개인/팀 공간을 전환하면 이전 요청은 `409 scope_changed`를 반환해 오기입을 막습니다.
- 주체 변경, `401` 만료, 로그아웃 시 `cancelQueries()` 후 `removeQueries()`로 캐시를 정리합니다.
- 아바타는 R2에서 `X-Content-Type-Options: nosniff`와 `ETag`/`304`로 제공하며 SVG/HTML/XML은 `attachment`를 강제합니다.

![세션 만료, Google 연동, 삭제 가드가 표시되는 A7s Builder 보안 화면](/docs/assets/docs/auth-account/account-security-en.webp)

### 계정 센터 맞춤 설정

Commerce를 설치한 후 `src/commerce/account-custom.tsx`의 `accountCustomization`을 편집해 탐색 메뉴, 작업 버튼이나 카드를 추가하세요. 업그레이드 계획은 이 파일이 없을 때만 추가하고 기존 수정 사항을 유지합니다. `src/commerce/account-custom.types.ts`와 계정 라우트를 함께 업데이트하세요.

`/account/billing?sku=pro`처럼 신뢰할 수 있는 사이트 내부 경로를 사용하세요. 사이드바는 쿼리 매개변수와 현재 언어를 유지합니다. 맞춤 브랜드 링크와 돌아가기 링크에는 `lang`을 직접 추가하세요. 작은 화면에서는 돌아가기 링크가 숨겨집니다. React Hooks는 콜백이 반환하는 컴포넌트 안에서 호출하세요. `billingNotice`는 워크스페이스 소유자에게만 표시됩니다. 상품 필터는 권한에 영향을 주지 않습니다.

## 이메일 정규화 및 이메일 인증 후 1회 보너스

`src/commerce/email-normalize.ts`는 기존 `starter_users.login_hash`를 건드리지 않고 정규화 HMAC 지문을 계산합니다.

- **Gmail 정규화**: `gmail.com` 및 `googlemail.com`의 점(`.`)과 `+tag`를 제거합니다.
- **`+tag` 정규화**: `outlook.com`, `hotmail.com`, `live.com`, `icloud.com`, `me.com`, `mac.com`, `fastmail.com`, `proton.me`, `protonmail.com`은 점을 유지한 채 `+tag`만 제거합니다.
- **일회용 도메인**: **무료 가입 보너스만** 차단하며 유료 결제는 막지 않습니다.

> [!NOTE]
> `SIGNUP_BONUS_ENABLED`의 기본값은 `false`입니다. 활성화하면 인증 트랜잭션 안에서 `20` 크레딧(`30`일 만료, UTC 기준 일일 `200`건 한도)을 1회 지급합니다.

## Turnstile 및 메일 장애 조치

`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_HOSTNAMES`를 설정해 로그인/가입에 Turnstile을 활성화하세요.

`sendMailWithFallback`은 기본 채널을 2회 재시도(200 ms 대기)한 뒤 Cloudflare Email, Resend, HTTPS SMTP 릴레이로 자동 전환합니다. 모두 실패하면 토큰 해시를 삭제하고 미등록 이메일과 동일한 응답을 반환해 계정 열거를 차단합니다.

![A7s Builder 계정 센터의 리딤 코드 화면](/docs/assets/docs/auth-account/account-redeem-en.webp)

> [!TIP]
> 공개 전에 `/admin/settings`의 **Authentication & Access**에서 정규화 및 Turnstile 바인딩 상태를 확인하세요.
