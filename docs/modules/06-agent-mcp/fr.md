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
| MCP admin | `POST /api/owner/agent/mcp` | `Authorization: Bearer a7s_adm_*` | JSON-RPC simple/lot ; `202` pour notifications |
| Catalogue | `GET /api/owner/agent/operations` | `a7s_adm_*` | Opérations filtrées selon les capacités |
| Exécution REST | `POST /api/owner/agent/execute` | `a7s_adm_*` | Même moteur de règles que MCP |
| Spécification & Skill | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | Schéma OpenAPI et manifeste de compétence |

## Hachage SHA-256, plafond et désactivation douce

- **Clés hachées affichées une seule fois** : les clés `a7s_adm_*` (suffixe base64url de 43 caractères) sont créées par une session navigateur humaine dans `/admin/agents` ; le secret brut n’apparaît qu’une fois et seul son hash SHA-256 est stocké.
- **Aucune suppression physique** : les comptes de service et clés sont désactivés en douceur (`revoked_at` / `status`), jamais supprimés définitivement. Une clé révoquée renvoie `401` et toute approbation en attente associée échoue avec `409 key_revoked`.
- **Plafond de portée effectif** : toujours `min(callerGrant, ceiling)` (`src/admin/control-plane/ceiling.ts`). En `readOnlyMode`, les outils d’écriture disparaissent de `tools/list`. Les actions humaines (`admin.users.view_as`, attributions RBAC, approbations) et `AGENT_FORBIDDEN_SETTING_KEYS` restent inaccessibles aux agents.

## Idempotence et approbations

Chaque appel de mutation exige un en-tête `Idempotency-Key` conforme à `/^[A-Za-z0-9_.:-]{8,128}$/` :

- Les doublons concurrents renvoient `409 execution_in_progress_or_unknown`.
- Chaque clé est liée au nom de l’opération et au hash canonique de l’entrée afin de rejeter toute modification de charge utile.
- Les écritures à risque passent en `202 approval_required` avec un `approvalId` et une URL de validation humaine dans `/admin/agents`.
- Les mises à jour de secrets passent dynamiquement en `human_only` et ne stockent jamais de texte en clair dans `starter_admin_approvals`.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Clés API utilisateur externes (`/account/apikeys`)

![Page des clés API utilisateur dans l’espace compte A7s Builder](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

Les clients émettent des clés API à portée limitée dans `/account/apikeys` pour appeler `/api/v1/media/*` et `POST /mcp` sur leur propre portefeuille de crédits. Pour opérer depuis un terminal, `scripts/admin-client.mjs` stocke les identifiants en mode `0600` dans `~/.a7s-builder/admin-sites.json` et `scripts/mcp-stdio-bridge.mjs <site-slug>` relie proprement les clients MCP stdio.

> [!TIP]
> Incluez toujours `Accept: application/json, text/event-stream` sur `POST /mcp` pour éviter `406 unsupported_accept`.
