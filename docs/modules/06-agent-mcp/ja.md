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
| 管理 MCP | `POST /api/owner/agent/mcp` | `Authorization: Bearer a7s_adm_*` | 単一/バッチ JSON-RPC、通知は `202` |
| 一覧 | `GET /api/owner/agent/operations` | `a7s_adm_*` | 権限上限に応じて絞り込んだ操作一覧 |
| REST 実行 | `POST /api/owner/agent/execute` | `a7s_adm_*` | MCP と同一ポリシーエンジン |
| 仕様とスキル | `/api/owner/agent/openapi`, `/skill` | `a7s_adm_*` | OpenAPI スキーマおよびスキル定義 |

## ハッシュ保存・上限・論理無効化

- **1回限りのハッシュ化キー**: `a7s_adm_*` 鍵（43文字の base64url サフィックス）は人間のブラウザセッションで `/admin/agents` から発行し、生シークレットは1回のみ表示して SHA-256 ハッシュのみ保存します。
- **物理削除の禁止**: サービスアカウントと鍵は `revoked_at` / `status` で論理無効化し、物理削除しません。失効鍵は `401` を返し、失効鍵に紐づく承認待ちは `409 key_revoked` で安全側遮断します。
- **実効権限上限**: 常に `min(callerGrant, ceiling)`（`src/admin/control-plane/ceiling.ts`）となります。`readOnlyMode` では書き込みツールが `tools/list` から消え、人間専用操作（`admin.users.view_as`、RBAC 変更、承認判断）と `AGENT_FORBIDDEN_SETTING_KEYS` はエージェントから実行できません。

## べき等キーと承認キュー

すべての更新系呼び出しには `/^[A-Za-z0-9_.:-]{8,128}$/` に一致する `Idempotency-Key` ヘッダーが必要です。

- 並行した重複リクエストは `409 execution_in_progress_or_unknown` を返します。
- キーは操作名と正規化入力ハッシュの双方に紐づき、ペイロード差し替えを拒否します。
- 高リスクな書き込みは `202 approval_required` へ昇格し、`approvalId` と `/admin/agents` 内の人間承認 URL を返します。
- シークレット更新は動的に `human_only` へ昇格し、`starter_admin_approvals` に平文を保存しません。

```sh
curl -X POST https://app.example.com/api/owner/agent/mcp \
  -H "Authorization: Bearer $ADMIN_AGENT_KEY" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## 外部ユーザー API キー（`/account/apikeys`）

![顧客向け API キーを発行する A7s Builder アカウント画面](/docs/assets/docs/agent-mcp/account-apikeys-en.webp)

顧客は `/account/apikeys` でスコープ付き API キーを発行し、自身のワークスペース残高を使って `/api/v1/media/*` と `POST /mcp` を呼び出せます。端末からの運用では `scripts/admin-client.mjs` が `~/.a7s-builder/admin-sites.json` を `0600` 権限で保存し、`scripts/mcp-stdio-bridge.mjs <site-slug>` が stdio MCP クライアントを仲介します。

> [!TIP]
> `POST /mcp` では `Accept: application/json, text/event-stream` を必ず送付してください（欠落時は `406 unsupported_accept`）。
