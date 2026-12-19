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
title: "Admin Agent MCP・APIキー・承認キュー"
nav_label: "Agent と MCP"
summary: "ユーザー向け /mcp と管理制御面（a7s_adm_* SHA-256 鍵・上限・Idempotency-Key・承認キュー・不変監査）を分離します。"
hero_alt: "サービスアカウントと承認キューを管理する A7s Builder Admin Agent 制御面。"
---

**A7s Builder** は、顧客向け API（`/agent.md`、`/api/v1/media/tasks`、`POST /mcp`）と管理制御面（`/api/owner/agent/mcp`）を明確に分離しています。

## 制御フロー

```mermaid
flowchart LR
  A["a7s_adm_* Bearer"] --> B["権限上限"]
  B --> C["Idempotency-Key"]
  C --> D["承認キュー (202)"]
  D --> E["不変監査ログ"]
```

| プレーン | エンドポイント | 認証 | 備考 |
| --- | --- | --- | --- |
| 顧客 MCP | `POST /mcp` | 顧客キー（`/account/apikeys`） | Streamable HTTP `2025-11-25` |
| 顧客 REST | `/api/v1/media/tasks` | 顧客キー | `/agent.md` に仕様集約 |
| 管理 MCP | `POST /api/owner/agent/mcp` | `Bearer a7s_adm_*` | JSON-RPC、通知は `202` |
| 一覧・実行 | `/api/owner/agent/operations`, `/execute` | `a7s_adm_*` | 同一ポリシーエンジン |
| 仕様 | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | OpenAPI / スキル定義 |

## ハッシュ保存・上限・論理無効化

- `a7s_adm_*` 鍵は `/admin/agents` で発行し、生シークレットは1回のみ表示して SHA-256 ハッシュのみ保存します。
- 物理削除せず `revoked_at` / `status` で論理無効化し、失効鍵の承認待ちは `409 key_revoked` で遮断します。
- 実効権限は常に `min(callerGrant, ceiling)` です。RBAC 変更・承認・`admin.users.view_as`・`AGENT_FORBIDDEN_SETTING_KEYS` は人間専用です。

## べき等キーと承認キュー

更新系操作には `/^[A-Za-z0-9_.:-]{8,128}$/` の `Idempotency-Key` が必須です。競合時は `409`、高リスク更新は `202 approval_required` を返し、シークレット更新は `human_only` へ自動昇格します。

![顧客向け API キーを発行する A7s Builder アカウント画面](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

端末運用では `scripts/admin-client.mjs`（`0600` 権限 `~/.a7s-builder/admin-sites.json`）と `scripts/mcp-stdio-bridge.mjs <site-slug>` を利用できます。

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

> [!TIP]
> `POST /mcp` では `Accept: application/json, text/event-stream` を必ず送付してください（欠落時は `406 unsupported_accept`）。
