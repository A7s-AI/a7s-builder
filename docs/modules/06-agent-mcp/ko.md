---
slug: agent-mcp
order: 60
group: ai_runtime
since: v1.2.0
updated: v1.7.0
install: "pnpm create:starter --target ../my-product --add agent-api,commerce --plan"
verify: "pnpm run test:core"
routes: [/admin/agents, /account/apikeys, /agent.md, /mcp, /api/v1/media/tasks, /api/owner/agent/mcp, /api/owner/agent/operations, /api/owner/agent/execute, /api/owner/agent/openapi, /api/owner/agent/skill]
env_vars: [COMMERCE_AUTH_SECRET]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/agent-mcp/admin-agents-control-plane.webp
hero_dark_image: null
diagram: /docs/diagrams/agent-mcp.svg
start_anchor: "#153-streamable-http-admin-agent-mcp-and-dynamic-runtime-config-overlay"
prev: admin-console
next: marketing-blog
title: "Admin Agent MCP, API 키 및 승인 큐"
nav_label: "에이전트 & MCP"
summary: "사용자용 /mcp와 관리자 제어면(a7s_adm_* SHA-256 키, 권한 상한, Idempotency-Key, 승인 큐, 불변 감사)을 분리합니다."
hero_alt: "서비스 계정, API 키 및 승인 큐를 관리하는 A7s Builder Admin Agent 제어면."
---

**A7s Builder**는 사용자용 API(`/agent.md`, `/api/v1/media/tasks`, `POST /mcp`)와 관리자 제어면(`/api/owner/agent/mcp`)을 분리해 운영합니다.

## 제어 흐름

```mermaid
flowchart LR
  A["a7s_adm_* Bearer"] --> B["권한 상한"]
  B --> C["Idempotency-Key"]
  C --> D["승인 큐 (202)"]
  D --> E["불변 감사 로그"]
```

| 구분 | 엔드포인트 | 인증 | 설명 |
| --- | --- | --- | --- |
| 사용자 MCP | `POST /mcp` | 사용자 키(`/account/apikeys`) | Streamable HTTP `2025-11-25` |
| 사용자 REST | `/api/v1/media/tasks` | 사용자 키 | `/agent.md`에서 탐색 |
| 관리자 MCP | `POST /api/owner/agent/mcp` | `Authorization: Bearer a7s_adm_*` | 단일/배치 JSON-RPC, 알림 `202` |
| 카탈로그 | `GET /api/owner/agent/operations` | `a7s_adm_*` | 권한 상한에 맞춰 필터링된 작업 목록 |
| REST 실행 | `POST /api/owner/agent/execute` | `a7s_adm_*` | MCP와 동일한 정책 엔진 |
| 명세 및 스킬 | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | OpenAPI 스키마 및 스킬 매니페스트 |

## 해시 저장, 상한 및 소프트 비활성화

- **1회 노출 해시 키**: `a7s_adm_*` 키(43자 base64url 접미사)는 `/admin/agents`의 사람 브라우저 세션에서 생성하며, 원본 시크릿은 1회만 표시하고 SHA-256 해시만 저장합니다.
- **물리 삭제 금지**: 서비스 계정과 키는 `revoked_at` / `status`로 소프트 비활성화하며 영구 삭제하지 않습니다. 철회된 키는 `401`을 반환하고, 해당 키의 대기 중 승인은 `409 key_revoked`로 안전 차단됩니다.
- **실효 권한 상한**: 항상 `min(callerGrant, ceiling)`(`src/admin/control-plane/ceiling.ts`)을 적용합니다. `readOnlyMode`에서는 쓰기 도구가 `tools/list`에서 제거되며, 사람 전용 작업(`admin.users.view_as`, RBAC 할당, 승인 결정)과 `AGENT_FORBIDDEN_SETTING_KEYS`는 에이전트가 실행할 수 없습니다.

## 멱등성 키와 승인 큐

모든 변경 요청에는 `/^[A-Za-z0-9_.:-]{8,128}$/` 형식의 `Idempotency-Key` 헤더가 필수입니다.

- 동시에 중복 전송된 요청은 `409 execution_in_progress_or_unknown`을 반환합니다.
- 키는 작업 이름과 정규화된 입력 해시에 함께 바인딩되어 페이로드 바꿔치기를 차단합니다.
- 고위험 쓰기는 `202 approval_required`로 승격되며 `approvalId`와 `/admin/agents` 내 사람 검토 URL을 반환합니다.
- 시크릿 업데이트는 동적으로 `human_only`로 승격되며 `starter_admin_approvals`에 평문을 저장하지 않습니다.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## 외부 사용자 API 키(`/account/apikeys`)

![사용자 API 키를 발급하는 A7s Builder 계정 화면](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

고객은 `/account/apikeys`에서 범위가 제한된 API 키를 발급해 자신의 워크스페이스 크레딧 지갑으로 `/api/v1/media/*`와 `POST /mcp`를 호출할 수 있습니다. 터미널 운영에서는 `scripts/admin-client.mjs`가 `0600` 권한으로 `~/.a7s-builder/admin-sites.json`에 자격 증명을 저장하고 `scripts/mcp-stdio-bridge.mjs <site-slug>`가 stdio MCP 클라이언트를 연결합니다.

> [!TIP]
> `POST /mcp` 호출 시 `Accept: application/json, text/event-stream` 헤더를 반드시 포함하세요(누락 시 `406 unsupported_accept`).
