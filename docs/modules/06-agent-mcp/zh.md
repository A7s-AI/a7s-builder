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
title: "Admin Agent MCP、API 密钥与审批队列"
nav_label: "Agent 与 MCP"
summary: "区分面向终端用户的 /mcp 与后台管理控制面（a7s_adm_* SHA-256 密钥、能力天花板、Idempotency-Key、审批队列与不可变审计）。"
hero_alt: "A7s Builder Admin Agent 控制面，展示服务账号、密钥管理与审批队列。"
---

**A7s Builder** 把两套机器接口彻底分开：一套给终端客户调用（`/agent.md`、`/api/v1/media/tasks`、`POST /mcp`），另一套给站长自动化运维调用（`/api/owner/agent/mcp`），全程受能力天花板、幂等键、人工审批和不可变审计约束。

## 控制面调用链路

```mermaid
flowchart LR
  A["a7s_adm_* Bearer"] --> B["能力天花板"]
  B --> C["Idempotency-Key"]
  C --> D["审批队列 (202)"]
  D --> E["不可变审计日志"]
```

| 平面 | 入口 | 凭证 | 说明 |
| --- | --- | --- | --- |
| 用户 MCP | `POST /mcp` | 用户 API Key（`/account/apikeys`） | 流式 HTTP `2025-11-25` |
| 用户 REST | `/api/v1/media/tasks` | 用户 API Key | 入口说明书 `/agent.md` |
| 后台 MCP | `POST /api/owner/agent/mcp` | `Bearer a7s_adm_*` | 支持单条或批量 JSON-RPC，通知返 `202` |
| 操作清单 | `GET /api/owner/agent/operations` | `a7s_adm_*` | 按授权裁剪可见操作 |
| 后台 REST | `POST /api/owner/agent/execute` | `a7s_adm_*` | 与 MCP 共用同一策略引擎 |
| 文档与技能 | `/api/owner/agent/openapi`、`/skill` | `a7s_adm_*` | OpenAPI 描述与技能清单 |

## 密钥哈希、能力天花板与软禁用

- **明文只显示一次**：人类管理员在 `/admin/agents` 创建 `a7s_adm_*` 密钥（43 位 base64url 后缀），数据库只保存 SHA-256 哈希。
- **只禁用不硬删**：服务账号与密钥通过 `revoked_at` / `status` 软禁用；已吊销密钥返回 `401`，挂起的审批单在执行时 fail-closed 返回 `409 key_revoked`。
- **能力天花板**：实际权限始终为 `min(callerGrant, ceiling)`。开启 `readOnlyMode` 时写工具会直接从 `tools/list` 隐藏。角色分配、审批裁决、`admin.users.view_as` 与 `AGENT_FORBIDDEN_SETTING_KEYS` 永远只允许人类操作。

## 幂等键与人工审批队列

所有写操作必须携带符合 `/^[A-Za-z0-9_.:-]{8,128}$/` 的 `Idempotency-Key`：

- 并发重复请求返回 `409 execution_in_progress_or_unknown`。
- 幂等键同时绑定操作名与规范化入参哈希，篡改参数重放会被拦截。
- 高风险写入返回 `202 approval_required`（附 `approvalId` 与 `/admin/agents` 审批链接）。
- 涉及密钥更新的请求动态升级为 `human_only`，`starter_admin_approvals` 永不落明文。

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## 客户 API 密钥（`/account/apikeys`）

![A7s Builder 个人中心 API 密钥管理页面](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

终端客户在 `/account/apikeys` 创建密钥后即可直接调用 `/api/v1/media/*` 与 `POST /mcp` 并扣减自己空间的积分。本地运维脚本 `scripts/admin-client.mjs` 会以 `0600` 权限把密钥保存在 `~/.a7s-builder/admin-sites.json`，`scripts/mcp-stdio-bridge.mjs <site-slug>` 负责把 stdio MCP 客户端桥接到远端 Streamable HTTP。

> [!TIP]
> 调用 `POST /mcp` 时若缺少 `Accept: application/json, text/event-stream`，接口会返回 `406 unsupported_accept`。
