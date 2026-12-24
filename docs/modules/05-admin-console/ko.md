---
slug: admin-console
order: 50
group: core
since: v1.2.0
updated: v1.7.0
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

언어 우선순위는 `?lang=` → `a7s_admin_locale` 쿠키 → 사이트 `defaultLocale` → `Accept-Language` → `en` 순으로 결정됩니다.

## RBAC 상한 및 마지막 소유자 보호

![접이식 사이드바 아래 A7s Builder 영문 RBAC 역할 및 권한 매트릭스](/docs/assets/docs/admin-console/admin-roles-en.webp)

내장 매트릭스는 와일드카드 `*`, 민감 권한 `admin.redeem.export`, 사람 전용 `admin.users.view_as`를 포함해 **38개 권한 코드**를 제공합니다.

- **사람 전용 집행**: RBAC 역할 할당, 승인 결정, View-As 세션은 Agent Bearer 키를 거부하고 쓰기 요청에 `X-Owner-Confirm-Token`을 필수 요구합니다(누락 시 fail-closed).
- **마지막 소유자 불변식**: 마지막 활성 소유자를 삭제·비활성화·강등하면 HTTP `409`를 반환하며, 서비스 코드와 `0009`/`0012` SQLite 트리거(사용자 상태·역할 상태·권한 삭제/수정을 보호하는 5개 트리거) 모두에서 차단합니다.
- **SQL 검색 강화**: 퍼지 검색은 `escapeSqlLike`와 `ESCAPE '\'`로 `\`, `%`, `_` 문자를 이스케이프합니다.

## 10개 그룹 암호화 런타임 설정(20초 TTL)

`/admin/settings`는 비비밀 오버라이드 설정을 `starter_runtime_config`에 암호화해 저장하고 요청마다 `resolveEffectiveRuntimeEnv`(`20`초 TTL `WeakMap` 캐시, 기록 Isolate에서 즉시 무효화)로 병합합니다.

| 그룹 ID | 제어 항목 |
| --- | --- |
| `general` | `BRAND_NAME`, `SUPPORT_EMAIL`, 기본 로케일 |
| `appearance` | `THEME_PRESET`, 색상 모드, 사이드바 기본 상태 |
| `analytics` | **A7s Analytics** 사이트 키 및 추적 옵션 |
| `auth` | Turnstile 사이트 키, 별칭 정규화, 가입 보너스 |
| `payments` | 결제 제공자 전환 및 카탈로그 메타데이터 |
| `mail` | Cloudflare Email(바인딩 / REST), Resend, SMTP 릴레이 |
| `storage_ai` | R2 및 비보호 AI 제공자 엔드포인트 |
| `support_widget` | Crisp / Tawk 위젯 설정 |
| `ops_notify` | Telegram, Feishu, WeCom, Discord, 서명된 웹훅 |
| `custom_kv` | 제품 기능 플래그 및 사용자 정의 항목 |

보호된 시크릿과 Cloudflare 리소스 바인딩(D1, R2, Queue, DO)은 절대 덮어쓸 수 없습니다. 손상된 암호문 행은 `rawEnv`로 안전하게 폴백하며 사이트를 중단하지 않고 `corruptedKeys`에 표시됩니다.

## 15분 읽기 전용 보기(4계층 잠금)

`admin.users.view_as` 권한을 가진 소유자는 네 가지 독립 잠금 아래에서 **900초(15분)** 동안 고객의 `/account/*` 상태를 점검할 수 있습니다.

1. **HMAC 쿠키 + D1 행**: `starter_admin_view_as_sessions`가 취소 가능한 세션 상태를 추적하고 HMAC 서명된 `HttpOnly` 쿠키를 발급합니다.
2. **실시간 관리자 세션 연결**: `admin_session_hash`에 묶여 있어 관리자가 로그아웃·차단·강등되면 View-As도 즉시 종료됩니다.
3. **실시간 권한 재검증**: 모든 요청마다 활성 RBAC 행에서 `admin.users.view_as` 권한을 다시 검증합니다.
4. **강제 쓰기 잠금 + 위젯 억제**: 모든 변경 요청은 HTTP `403 view_as_read_only`를 반환하고(30초당 1회 `view_as_write_blocked` 기록) `CRISP_IDENTITY_SECRET` / `TAWK_API_KEY` HMAC 신원 헤더를 억제합니다.

> [!WARNING]
> `/admin`은 `X-Frame-Options: DENY`와 `robots: noindex, nofollow`를 반환하므로 `iframe`에 삽입하지 마세요.
