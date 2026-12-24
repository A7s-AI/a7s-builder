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
| Admin-MCP | `POST /api/owner/agent/mcp` | `Authorization: Bearer a7s_adm_*` | Einzel-/Batch-JSON-RPC; `202` für Notifikationen |
| Katalog | `GET /api/owner/agent/operations` | `a7s_adm_*` | Nach Berechtigungen gefilterte Operationen |
| REST-Ausführung | `POST /api/owner/agent/execute` | `a7s_adm_*` | Gleiche Policy-Engine wie MCP |
| Spezifikation & Skill | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | OpenAPI-Schema und Skill-Manifest |

## Hashing, Obergrenze & Soft-Disable

- **Einmalig angezeigte gehashte Keys**: `a7s_adm_*`-Keys (43-Zeichen-base64url-Suffix) werden über eine menschliche Browser-Sitzung unter `/admin/agents` erzeugt; das Klartext-Secret erscheint einmalig und wird ausschließlich als SHA-256-Hash gespeichert.
- **Kein hartes Löschen**: Servicekonten und Keys werden per `revoked_at` / `status` deaktiviert statt endgültig gelöscht. Widerrufene Keys liefern `401`, und offene Freigaben für einen widerrufenen Key schlagen sicher mit `409 key_revoked` fehl.
- **Effektive Scope-Obergrenze**: Immer `min(callerGrant, ceiling)` (`src/admin/control-plane/ceiling.ts`). Im `readOnlyMode` verschwinden Schreibwerkzeuge aus `tools/list`. Rein menschliche Aktionen (`admin.users.view_as`, RBAC-Zuweisungen, Freigabeentscheidungen) sowie `AGENT_FORBIDDEN_SETTING_KEYS` sind für Agenten gesperrt.

## Idempotency-Key & Freigaben

Jeder schreibende Aufruf erfordert einen `Idempotency-Key`-Header nach `/^[A-Za-z0-9_.:-]{8,128}$/`:

- Parallele Duplikate liefern `409 execution_in_progress_or_unknown`.
- Keys binden sich an Operationsname und kanonischen Eingabe-Hash, sodass ausgetauschte Payloads abgelehnt werden.
- Riskante Schreibvorgänge eskalieren zu `202 approval_required` samt `approvalId` und Prüf-URL unter `/admin/agents`.
- Secret-Updates eskalieren dynamisch zu `human_only` und speichern niemals Klartext in `starter_admin_approvals`.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Externe Benutzer-API-Keys (`/account/apikeys`)

![A7s Builder Seite für kundenbezogene API-Keys im Konto](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

Kunden erstellen unter `/account/apikeys` eingeschränkte API-Keys, um `/api/v1/media/*` und `POST /mcp` über das eigene Workspace-Guthaben anzusteuern. Für Betreiber-Workflows im Terminal speichert `scripts/admin-client.mjs` Zugangsdaten mit `0600`-Rechten in `~/.a7s-builder/admin-sites.json`, und `scripts/mcp-stdio-bridge.mjs <site-slug>` bindet stdio-MCP-Clients sauber an.

> [!TIP]
> Sende bei `POST /mcp` immer `Accept: application/json, text/event-stream` (sonst `406 unsupported_accept`).
