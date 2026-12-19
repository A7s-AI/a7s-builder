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
title: "Admin-Agent-MCP, API-Keys & Freigabewarteschlange"
nav_label: "Agent & MCP"
summary: "Trennt Kunden-MCP (/mcp, /api/v1/media/tasks) von der Admin-Kontrollebene (a7s_adm_*, Idempotency-Key, Freigaben und Audit-Log)."
hero_alt: "A7s Builder Admin-Agent-Steuerungsebene für Servicekonten, Keys und Freigaben."
---

**A7s Builder** trennt die externe Medien-API (`/agent.md`, `/api/v1/media/tasks`, `POST /mcp`) strikt von der Admin-Kontrollebene (`/api/owner/agent/mcp`).

## Steuerungsablauf

```mermaid
flowchart LR
  A["a7s_adm_* Bearer"] --> B["Scope-Obergrenze"]
  B --> C["Idempotency-Key"]
  C --> D["Freigabe-Queue (202)"]
  D --> E["Unveränderliches Audit"]
```

| Ebene | Endpunkt | Authentifizierung | Hinweis |
| --- | --- | --- | --- |
| Kunden-MCP | `POST /mcp` | Kunden-Key (`/account/apikeys`) | Streamable HTTP `2025-11-25` |
| Kunden-REST | `/api/v1/media/tasks` | Kunden-Key | Doku unter `/agent.md` |
| Admin-MCP | `POST /api/owner/agent/mcp` | `Bearer a7s_adm_*` | JSON-RPC, Notifikationen `202` |
| Katalog/Aufruf | `/api/owner/agent/operations`, `/execute` | `a7s_adm_*` | Gleiche Policy-Engine |
| Spezifikation | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | OpenAPI & Skill-Manifest |

## Hashing, Obergrenze & Soft-Disable

- `a7s_adm_*`-Keys entstehen unter `/admin/agents`; das Klartext-Secret erscheint einmal und wird als SHA-256-Hash gespeichert.
- Konten und Keys werden nie hart gelöscht (`revoked_at`/`status`); offene Freigaben widerrufener Keys scheitern mit `409 key_revoked`.
- Effektive Rechte sind stets `min(callerGrant, ceiling)`. RBAC, Freigaben, `admin.users.view_as` und `AGENT_FORBIDDEN_SETTING_KEYS` bleiben rein menschlich.

## Idempotency-Key & Freigaben

Schreibvorgänge erfordern `Idempotency-Key` (`/^[A-Za-z0-9_.:-]{8,128}$/`). Doppelte Aufrufe liefern `409`, riskante Änderungen `202 approval_required`; Secret-Updates eskalieren zu `human_only`.

![A7s Builder Seite für kundenbezogene API-Keys im Konto](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

Für lokale Terminals stehen `scripts/admin-client.mjs` (`0600`-Vault `~/.a7s-builder/admin-sites.json`) und `scripts/mcp-stdio-bridge.mjs <site-slug>` bereit.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

> [!TIP]
> Sende bei `POST /mcp` immer `Accept: application/json, text/event-stream` (sonst `406 unsupported_accept`).
