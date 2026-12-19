---
slug: admin-console
order: 50
group: core
since: v1.2.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add marketing,commerce --plan"
verify: "pnpm run test:core"
routes: [/admin, /admin/analytics, /admin/users, /admin/roles, /admin/permissions, /admin/orders, /admin/redeem, /admin/settings, /admin/audit, /admin/agents, /admin/updates]
env_vars: [BRAND_NAME, THEME_PRESET, SUPPORT_EMAIL]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/admin-console/view-as-readonly-banner.webp
hero_dark_image: null
diagram: /docs/diagrams/admin-console.svg
start_anchor: "#152-bilingual-admin-console-admin-and-white-label-settings"
prev: commerce
next: agent-mcp
title: "이중 언어 관리자 콘솔, RBAC 및 15분 읽기 전용 보기"
nav_label: "관리자 콘솔"
summary: "19개 그룹화 /admin 페이지, 영·중 지원, RBAC 상한과 마지막 소유자 트리거, 10개 그룹 암호화 설정(20초 TTL), 15분 읽기 전용 보기를 제공합니다."
hero_alt: "고객 계정 점검 중 쓰기를 차단하는 A7s Builder 15분 읽기 전용 보기 배너."
---

`/admin` 콘솔은 **19개 사이드바 페이지**(및 `/admin/users/$id`)를 RBAC, 마지막 소유자 트리거, **10개 그룹 암호화 런타임 설정**, **15분 읽기 전용 보기**로 보호합니다.

## 제어 흐름

```mermaid
flowchart LR
  A["사람 세션"] --> B["RBAC 상한"]
  B --> C["마지막 소유자 트리거"]
  C --> D["10개 그룹 설정 (20s TTL)"]
  B --> E["15분 읽기 전용 보기"]
```

| 그룹 | 라우트 | 역할 |
| --- | --- | --- |
| Insights(2) | `/admin`, `/admin/analytics` | KPI, 퍼널, **A7s Analytics** |
| Users(3) | `/admin/users`, `/admin/roles`, `/admin/permissions` | 사용자 360, RBAC 매트릭스 |
| Billing(5) | `/admin/orders`, `/admin/subscriptions`, `/admin/credits`, `/admin/redeem`, `/admin/reviews` | 환불, 원장, 리딤, 분쟁 심사 |
| Content(5) | `/admin/posts`, `/admin/categories`, `/admin/waitlist`, `/admin/tickets`, `/admin/media-jobs` | 블로그, 대기자, 티켓, 큐 |
| System(4) | `/admin/agents`, `/admin/audit`, `/admin/settings`, `/admin/updates` | 에이전트 키, 감사, 설정, 업데이트 |

언어 우선순위는 `?lang=` → `a7s_admin_locale` → `defaultLocale` → `Accept-Language` → `en`이며 퍼지 검색은 `escapeSqlLike`(`ESCAPE '\'`)로 보호됩니다.

## RBAC 상한 및 마지막 소유자 보호

![접이식 사이드바 아래 A7s Builder 영문 RBAC 역할 및 권한 매트릭스](/docs/assets/docs/admin-console/admin-roles-en.webp)

`*`, `admin.redeem.export`, 사람 전용 `admin.users.view_as`를 포함한 **38개 권한 코드**를 제공합니다. 역할 부여·승인·View-As는 Agent 키를 거부하며 쓰기 요청은 `X-Owner-Confirm-Token`이 필수입니다. 마지막 활성 소유자 삭제·강등은 HTTP `409`와 `0009`/`0012`의 5개 트리거가 차단합니다.

## 10개 그룹 암호화 런타임 설정(20초 TTL)

`starter_runtime_config`에 저장된 설정을 `resolveEffectiveRuntimeEnv`가 20초 TTL 캐시로 병합합니다(`general`, `appearance`, `analytics`, `auth`, `payments`, `mail`, `storage_ai`, `support_widget`, `ops_notify`, `custom_kv`). 보호된 시크릿과 D1/R2/Queue/DO 바인딩은 덮어쓸 수 없으며 손상 시 `rawEnv`로 안전하게 폴백합니다.

## 15분 읽기 전용 보기(4계층 잠금)

`admin.users.view_as` 권한 보유자는 **900초(15분)** 동안 고객의 `/account/*`를 조회할 수 있습니다. HMAC 쿠키+D1 행, `admin_session_hash` 연동, 요청별 권한 재검증, `403 view_as_read_only` 쓰기 차단 및 지원 위젯 HMAC 억제로 이중 보호됩니다.

> [!WARNING]
> `/admin`은 `X-Frame-Options: DENY`와 `robots: noindex, nofollow`를 반환하므로 `iframe`에 삽입하지 마세요.
