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
| MCP admin | `POST /api/owner/agent/mcp` | `Authorization: Bearer a7s_adm_*` | JSON-RPC único/lote; `202` para avisos |
| Catálogo | `GET /api/owner/agent/operations` | `a7s_adm_*` | Operações filtradas por capacidade |
| Execução REST | `POST /api/owner/agent/execute` | `a7s_adm_*` | Mesmo motor de política do MCP |
| Contrato & Skill | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | Esquema OpenAPI e manifesto de skill |

## Hash SHA-256, teto e desativação lógica

- **Chaves com hash exibidas uma única vez**: chaves `a7s_adm_*` (sufixo base64url de 43 caracteres) são criadas por uma sessão humana de navegador em `/admin/agents`; o segredo bruto aparece uma vez e é salvo estritamente como hash SHA-256.
- **Sem exclusão física**: contas de serviço e chaves são desativadas logicamente (`revoked_at` / `status`), nunca excluídas de vez. Chaves revogadas retornam `401` e aprovações pendentes vinculadas falham com `409 key_revoked`.
- **Teto efetivo de escopo**: sempre `min(callerGrant, ceiling)` (`src/admin/control-plane/ceiling.ts`). Em `readOnlyMode`, ferramentas de escrita desaparecem de `tools/list`. Ações exclusivas para humanos (`admin.users.view_as`, atribuições RBAC, decisões de aprovação) e `AGENT_FORBIDDEN_SETTING_KEYS` nunca podem ser executadas por agentes.

## Idempotência e fila de aprovação

Toda chamada de escrita exige o cabeçalho `Idempotency-Key` no padrão `/^[A-Za-z0-9_.:-]{8,128}$/`:

- Duplicatas simultâneas retornam `409 execution_in_progress_or_unknown`.
- As chaves se vinculam ao nome da operação e ao hash canônico da entrada para rejeitar trocas de payload.
- Escritas de risco escalam para `202 approval_required` com um `approvalId` e URL de revisão humana em `/admin/agents`.
- Atualizações de segredos escalam dinamicamente para `human_only` e nunca guardam texto simples em `starter_admin_approvals`.

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Chaves API externas de usuário (`/account/apikeys`)

![Página de chaves API do usuário na central da conta do A7s Builder](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

Os clientes emitem chaves API com escopo limitado em `/account/apikeys` para acionar `/api/v1/media/*` e `POST /mcp` usando a carteira de créditos do próprio workspace. Para fluxos de operador no terminal, `scripts/admin-client.mjs` grava credenciais com permissão `0600` em `~/.a7s-builder/admin-sites.json` e `scripts/mcp-stdio-bridge.mjs <site-slug>` conecta clientes MCP stdio com segurança.

> [!TIP]
> Envie sempre `Accept: application/json, text/event-stream` em `POST /mcp` para evitar `406 unsupported_accept`.
