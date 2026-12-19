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
title: "MCP admin, clés API et file d’approbation"
nav_label: "Agents & MCP"
summary: "Sépare le MCP client (/mcp, /api/v1/media/tasks) du plan de contrôle admin (a7s_adm_*, Idempotency-Key, approbations et audit immuable)."
hero_alt: "Plan de contrôle d’agents admin A7s Builder affichant clés et approbations."
---

**A7s Builder** distingue l’API client (`/agent.md`, `/api/v1/media/tasks`, `POST /mcp`) du plan d’administration (`/api/owner/agent/mcp`).

## Flux de contrôle

```mermaid
flowchart LR
  A["a7s_adm_* Bearer"] --> B["Plafond de portée"]
  B --> C["Idempotency-Key"]
  C --> D["Approbations (202)"]
  D --> E["Audit immuable"]
```

| Plan | Point d’entrée | Jeton | Remarque |
| --- | --- | --- | --- |
| MCP client | `POST /mcp` | Clé (`/account/apikeys`) | Streamable HTTP `2025-11-25` |
| REST client | `/api/v1/media/tasks` | Clé client | Découverte via `/agent.md` |
| MCP admin | `POST /api/owner/agent/mcp` | `Bearer a7s_adm_*` | JSON-RPC, notifications `202` |
| Catalogue/Exécution | `/api/owner/agent/operations`, `/execute` | `a7s_adm_*` | Même moteur de règles |
| Spécification | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | OpenAPI et manifeste |

## Hachage SHA-256, plafond et désactivation douce

- Les clés `a7s_adm_*` sont créées dans `/admin/agents` ; le secret brut n’apparaît qu’une fois et seul le SHA-256 est stocké.
- Aucune suppression physique (`revoked_at`/`status`) ; une approbation sur clé révoquée échoue avec `409 key_revoked`.
- La portée effective vaut `min(callerGrant, ceiling)`. RBAC, approbations, `admin.users.view_as` et `AGENT_FORBIDDEN_SETTING_KEYS` restent humains.

## Idempotence et approbations

Chaque écriture impose `Idempotency-Key` (`/^[A-Za-z0-9_.:-]{8,128}$/`). Les doublons renvoient `409`, les actions risquées `202 approval_required` et les secrets passent en `human_only`.

![Page des clés API utilisateur dans l’espace compte A7s Builder](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

En local, utilisez `scripts/admin-client.mjs` (`0600` dans `~/.a7s-builder/admin-sites.json`) et `scripts/mcp-stdio-bridge.mjs <site-slug>`.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

> [!TIP]
> Incluez toujours `Accept: application/json, text/event-stream` sur `POST /mcp` pour éviter `406 unsupported_accept`.
