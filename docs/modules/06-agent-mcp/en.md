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
title: "Admin Agent MCP, API Keys & Approval Queue"
nav_label: "Agent & MCP"
summary: "Separate external user agent keys (/mcp, /api/v1/media/tasks) from the Bearer-only admin control plane (a7s_adm_*, Idempotency-Key, approvals, and immutable audit)."
hero_alt: "A7s Builder Admin Agent control plane managing service accounts, API keys, and approval queues."
---

**A7s Builder** separates two distinct machine interfaces: the external user-facing Media API (`/agent.md`, `/api/v1/media/tasks`, `POST /mcp`) and the privileged Admin Agent control plane (`/api/owner/agent/mcp`) guarded by capability ceilings, idempotency keys, approvals, and immutable audit logs.

## Admin Agent Control Flow

```mermaid
flowchart LR
  A["a7s_adm_* Bearer"] --> B["Scope ceiling"]
  B --> C["Idempotency-Key"]
  C --> D["Approval queue (202)"]
  D --> E["Immutable audit log"]
```

| Plane | Endpoint | Credential | Notes |
| --- | --- | --- | --- |
| User MCP | `POST /mcp` | User API key (`/account/apikeys`) | Streamable HTTP `2025-11-25` |
| User REST | `/api/v1/media/tasks` | User API key | Discovery via `/agent.md` |
| Admin MCP | `POST /api/owner/agent/mcp` | `Authorization: Bearer a7s_adm_*` | Single/batch JSON-RPC; `202` for notifications |
| Catalog | `GET /api/owner/agent/operations` | `a7s_adm_*` | Capability-pruned operations |
| REST Execute | `POST /api/owner/agent/execute` | `a7s_adm_*` | Same policy engine as MCP |
| Spec & Skill | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | OpenAPI schema and skill manifest |

## Credentials, Ceiling & Soft-Disable

- **Hashed once-only keys**: `a7s_adm_*` keys (43-char base64url suffix) are created by a human browser session at `/admin/agents`; the raw secret is shown once and stored strictly as a SHA-256 hash.
- **No hard delete**: Service accounts and keys are soft-disabled (`revoked_at` / `status`), never hard-deleted. Revoked keys return `401`, and pending approvals tied to a revoked key fail closed with `409 key_revoked`.
- **Effective scope ceiling**: Always `min(callerGrant, ceiling)` (`src/admin/control-plane/ceiling.ts`). In `readOnlyMode`, write tools disappear from `tools/list`. Human-only actions (`admin.users.view_as`, RBAC assignments, approval decisions) and `AGENT_FORBIDDEN_SETTING_KEYS` can never be executed by agents.

## Idempotency Keys & Approval Queue

Every mutating call requires an `Idempotency-Key` header matching `/^[A-Za-z0-9_.:-]{8,128}$/`:

- Concurrent duplicates return `409 execution_in_progress_or_unknown`.
- Keys bind to both operation name and canonical input hash so payload swaps are rejected.
- Risky writes escalate to `202 approval_required` with an `approvalId` and human review URL inside `/admin/agents`.
- Secret updates dynamically escalate to `human_only` and never store plaintext inside `starter_admin_approvals`.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## External User API Keys (`/account/apikeys`)

![A7s Builder account API keys page showing user-scoped agent tokens](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

Customers issue scoped API keys in `/account/apikeys` to drive `/api/v1/media/*` and `POST /mcp` against their own workspace credit wallet. For operator workflows from a terminal, `scripts/admin-client.mjs` stores credentials with `0600` permissions in `~/.a7s-builder/admin-sites.json` and `scripts/mcp-stdio-bridge.mjs <site-slug>` bridges stdio MCP clients cleanly.

> [!TIP]
> Missing `Accept: application/json, text/event-stream` on `POST /mcp` returns `406 unsupported_accept`. Always pass both media types.
