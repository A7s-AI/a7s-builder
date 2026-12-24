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
| MCP admin | `POST /api/owner/agent/mcp` | `Authorization: Bearer a7s_adm_*` | JSON-RPC simple/lote; `202` para avisos |
| Catálogo | `GET /api/owner/agent/operations` | `a7s_adm_*` | Operaciones filtradas por permisos |
| Ejecución REST | `POST /api/owner/agent/execute` | `a7s_adm_*` | Mismo motor de políticas que MCP |
| Esquema y Skill | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | Esquema OpenAPI y manifiesto de skill |

## Hash SHA-256, techo y desactivación lógica

- **Claves con hash mostradas una sola vez**: las claves `a7s_adm_*` (sufijo base64url de 43 caracteres) las crea una sesión humana en `/admin/agents`; el secreto en claro se muestra una vez y solo se guarda su hash SHA-256.
- **Sin borrado físico**: las cuentas de servicio y claves se desactivan de forma lógica (`revoked_at` / `status`), nunca se borran definitivamente. Una clave revocada devuelve `401` y sus aprobaciones pendientes fallan de forma segura con `409 key_revoked`.
- **Techo de alcance efectivo**: siempre `min(callerGrant, ceiling)` (`src/admin/control-plane/ceiling.ts`). En `readOnlyMode`, las herramientas de escritura desaparecen de `tools/list`. Las acciones solo humanas (`admin.users.view_as`, asignaciones RBAC, decisiones de aprobación) y `AGENT_FORBIDDEN_SETTING_KEYS` nunca pueden ser ejecutadas por agentes.

## Idempotencia y aprobaciones

Toda llamada de escritura requiere una cabecera `Idempotency-Key` que cumpla `/^[A-Za-z0-9_.:-]{8,128}$/`:

- Los duplicados simultáneos devuelven `409 execution_in_progress_or_unknown`.
- Las claves se vinculan al nombre de la operación y al hash canónico de la entrada para rechazar cambios de carga útil.
- Las escrituras de riesgo escalan a `202 approval_required` con un `approvalId` y una URL de revisión humana en `/admin/agents`.
- Las actualizaciones de secretos escalan dinámicamente a `human_only` y nunca guardan texto plano en `starter_admin_approvals`.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Claves API de usuario externas (`/account/apikeys`)

![Página de claves API de usuario en el centro de cuenta de A7s Builder](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

Los clientes emiten claves API acotadas en `/account/apikeys` para operar `/api/v1/media/*` y `POST /mcp` contra el saldo de su propio espacio de trabajo. Para flujos desde terminal, `scripts/admin-client.mjs` guarda credenciales con permisos `0600` en `~/.a7s-builder/admin-sites.json` y `scripts/mcp-stdio-bridge.mjs <site-slug>` conecta clientes MCP stdio de forma limpia.

> [!TIP]
> Envía siempre `Accept: application/json, text/event-stream` en `POST /mcp` para evitar `406 unsupported_accept`.
