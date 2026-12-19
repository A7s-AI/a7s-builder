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
title: "MCP de administración, claves API y aprobaciones"
nav_label: "Agentes y MCP"
summary: "Separa el MCP de usuarios (/mcp, /api/v1/media/tasks) del plano admin (a7s_adm_*, Idempotency-Key, cola de aprobación y auditoría inmutable)."
hero_alt: "Plano de control de agentes admin de A7s Builder con claves y cola de aprobaciones."
---

**A7s Builder** separa la API externa (`/agent.md`, `/api/v1/media/tasks`, `POST /mcp`) del plano de control administrativo (`/api/owner/agent/mcp`).

## Flujo de control

```mermaid
flowchart LR
  A["a7s_adm_* Bearer"] --> B["Techo de permisos"]
  B --> C["Idempotency-Key"]
  C --> D["Aprobaciones (202)"]
  D --> E["Auditoría inmutable"]
```

| Plano | Endpoint | Credencial | Nota |
| --- | --- | --- | --- |
| MCP usuario | `POST /mcp` | Clave en `/account/apikeys` | Streamable HTTP `2025-11-25` |
| REST usuario | `/api/v1/media/tasks` | Clave de usuario | Descubrimiento en `/agent.md` |
| MCP admin | `POST /api/owner/agent/mcp` | `Bearer a7s_adm_*` | JSON-RPC, avisos `202` |
| Catálogo/Ejecución | `/api/owner/agent/operations`, `/execute` | `a7s_adm_*` | Mismo motor de políticas |
| Esquema | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | OpenAPI y skill |

## Hash SHA-256, techo y desactivación lógica

- Las claves `a7s_adm_*` se crean en `/admin/agents`; el secreto se muestra una vez y solo se guarda el hash SHA-256.
- Nunca se borran físicamente (`revoked_at`/`status`); las aprobaciones de una clave revocada fallan con `409 key_revoked`.
- El alcance efectivo es `min(callerGrant, ceiling)`. RBAC, aprobaciones, `admin.users.view_as` y `AGENT_FORBIDDEN_SETTING_KEYS` son solo humanos.

## Idempotencia y aprobaciones

Toda escritura exige `Idempotency-Key` (`/^[A-Za-z0-9_.:-]{8,128}$/`). Los duplicados devuelven `409` y los cambios sensibles escalan a `202 approval_required`; actualizar secretos es siempre `human_only`.

![Página de claves API de usuario en el centro de cuenta de A7s Builder](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

Desde terminal usa `scripts/admin-client.mjs` (permisos `0600` en `~/.a7s-builder/admin-sites.json`) y `scripts/mcp-stdio-bridge.mjs <site-slug>`.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

> [!TIP]
> Envía siempre `Accept: application/json, text/event-stream` en `POST /mcp` para evitar `406 unsupported_accept`.
