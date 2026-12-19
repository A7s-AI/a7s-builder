---
slug: agent-mcp
order: 60
group: ai_runtime
since: v1.2.0
updated: v1.3.0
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
| 관리자 MCP | `POST /api/owner/agent/mcp` | `Bearer a7s_adm_*` | JSON-RPC, 알림 `202` |
| 목록/실행 | `/api/owner/agent/operations`, `/execute` | `a7s_adm_*` | 동일 정책 엔진 |
| 명세 | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | OpenAPI 및 스킬 매니페스트 |

## 해시 저장, 상한 및 소프트 비활성화

- `a7s_adm_*` 키는 `/admin/agents`에서 발급하며 원본 시크릿은 1회만 노출하고 SHA-256 해시만 저장합니다.
- 물리 삭제 대신 `revoked_at`/`status`로 비활성화하며 철회된 키의 대기 승인은 `409 key_revoked`로 차단합니다.
- 실제 권한은 항상 `min(callerGrant, ceiling)`입니다. RBAC 변경, 승인, `admin.users.view_as`, `AGENT_FORBIDDEN_SETTING_KEYS`는 사람 전용입니다.

## 멱등성 키와 승인 큐

변경 요청은 `/^[A-Za-z0-9_.:-]{8,128}$/` 형식의 `Idempotency-Key`가 필수입니다. 중복 실행은 `409`, 고위험 쓰기는 `202 approval_required`를 반환하며 시크릿 변경은 `human_only`로 자동 승격됩니다.

![사용자 API 키를 발급하는 A7s Builder 계정 화면](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

터미널에서는 `scripts/admin-client.mjs`(`0600` 권한 `~/.a7s-builder/admin-sites.json`)와 `scripts/mcp-stdio-bridge.mjs <site-slug>`를 사용할 수 있습니다.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

> [!TIP]
> `POST /mcp` 호출 시 `Accept: application/json, text/event-stream` 헤더를 반드시 포함하세요(누락 시 `406 unsupported_accept`).
