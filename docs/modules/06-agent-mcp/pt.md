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
title: "MCP admin, chaves API e fila de aprovação"
nav_label: "Agentes e MCP"
summary: "Separa o MCP de clientes (/mcp, /api/v1/media/tasks) do plano admin (a7s_adm_*, Idempotency-Key, aprovações e auditoria imutável)."
hero_alt: "Plano de controle de agentes admin do A7s Builder com chaves e aprovações."
---

O **A7s Builder** separa a API externa (`/agent.md`, `/api/v1/media/tasks`, `POST /mcp`) do plano administrativo (`/api/owner/agent/mcp`).

## Fluxo de controle

```mermaid
flowchart LR
  A["a7s_adm_* Bearer"] --> B["Teto de escopo"]
  B --> C["Idempotency-Key"]
  C --> D["Aprovações (202)"]
  D --> E["Auditoria imutável"]
```

| Plano | Endpoint | Credencial | Nota |
| --- | --- | --- | --- |
| MCP cliente | `POST /mcp` | Chave (`/account/apikeys`) | Streamable HTTP `2025-11-25` |
| REST cliente | `/api/v1/media/tasks` | Chave cliente | Descoberta em `/agent.md` |
| MCP admin | `POST /api/owner/agent/mcp` | `Bearer a7s_adm_*` | JSON-RPC, avisos `202` |
| Catálogo/Execução | `/api/owner/agent/operations`, `/execute` | `a7s_adm_*` | Mesmo motor de política |
| Contrato | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | OpenAPI e manifesto |

## Hash SHA-256, teto e desativação lógica

- Chaves `a7s_adm_*` nascem em `/admin/agents`; o segredo é exibido uma única vez e armazenado como hash SHA-256.
- Sem exclusão física (`revoked_at`/`status`); aprovações ligadas a chave revogada retornam `409 key_revoked`.
- O escopo efetivo é `min(callerGrant, ceiling)`. RBAC, aprovações, `admin.users.view_as` e `AGENT_FORBIDDEN_SETTING_KEYS` são exclusivos de humanos.

## Idempotência e fila de aprovação

Toda escrita exige `Idempotency-Key` (`/^[A-Za-z0-9_.:-]{8,128}$/`). Duplicatas retornam `409`, ações críticas `202 approval_required` e segredos escalam para `human_only`.

![Página de chaves API do usuário na central da conta do A7s Builder](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

No terminal, use `scripts/admin-client.mjs` (`0600` em `~/.a7s-builder/admin-sites.json`) e `scripts/mcp-stdio-bridge.mjs <site-slug>`.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

> [!TIP]
> Envie sempre `Accept: application/json, text/event-stream` em `POST /mcp` para evitar `406 unsupported_accept`.
