---
slug: analytics-ops
order: 100
group: ops
since: v1.0.0
updated: v1.4.2
install: "pnpm create:starter --target ../my-product --add a7s --plan"
verify: "pnpm run deploy:check --profile default"
routes: [/analytics-preview, /admin/analytics, /api/version]
env_vars: [A7S_SITE_KEY, A7S_STATS_API_KEY, A7S_SECRET_KEY]
commands: [growth, db:pull-local, deploy:check, deploy, budget:check]
hero_image: /docs/assets/docs/analytics-ops/admin-analytics-populated.webp
hero_dark_image: null
diagram: /docs/diagrams/analytics-ops.svg
start_anchor: "#13-deep-a7sai-growth-engine-revenue-attribution-official-mcp-and-automated-cmo"
prev: sandbox
next: null
title: "A7s Analytics・匿名化 db:pull-local・運用"
nav_label: "分析と運用"
summary: "A7s Analytics でユーザー行動を分析（a7s_visitor_id 帰属・pnpm growth CMO）し、匿名化ローカルDB取得と cf deploy を標準化します。"
hero_alt: "人間訪問・AI クローラー・リファラル・7日推移を表示する A7s Builder /admin/analytics。"
---

**A7s Analytics でユーザー行動を分析**（`a7s.ai`）し、匿名化ローカルDB取得（`db:pull-local`）と公式 **`cf` CLI**（`cf@1.0.0`）で安全に運用します。

## 帰属と運用の流れ

```mermaid
flowchart LR
  A["a7s_visitor_id"] --> B["A7s Analytics (a7s.ai)"]
  B --> C["pnpm growth cmo"]
  D["本番 D1"] --> E["db:pull-local (30 Tier-0 空)"]
  E --> F["ローカル検証"]
  F --> G["cf deploy (cf@1.0.0)"]
```

| ワークフロー | コマンド | 安全契約 |
| --- | --- | --- |
| 計測診断 | `pnpm growth site --target ../my-product` | 公式4スクリプトを認識 |
| CMO ブリーフ | `pnpm growth cmo --config /private/cmo.json` | 読取専用 `A7S_STATS_API_KEY`（`a7s_sk_*` 禁止） |
| ドラフト PR | `pnpm growth draft --config /private/cmo.json` | `"draft": "authorized"` 未設定時はスキップ |
| 匿名化取得 | `pnpm run db:pull-local` | 30 Tier-0 テーブル空・`--no-redact` 禁止 |
| 容量予算 | `pnpm run budget:check` | Worker と公開トップの JS gzip 上限を検証 |
| 本番公開 | `pnpm run deploy --profile default` | `cf@1.0.0`（`cloudflare.config.ts`）専用 |

## ゼロコード収益帰属（`a7s_visitor_id`）

`POST /api/commerce/checkout` の前にブラウザが `try/catch` 内で `window.a7s?.('visitor')` を同期取得します。サーバーは `/^[a-f0-9]{32}$/` で厳格検証（不正値や PII は無音除去）した `a7s_visitor_id` をスキーマ変更なしで **Waffo Pancake**・**Dodo Payments**・**Stripe** のメタデータへ転送します。

*（補足: `analytics.cookieless` は既定で `true` のため、オーナーの同意で cookieless モードを無効化するまで `window.a7s('visitor')` は `undefined` を返します。）*

## 匿名化シャドウ `db:pull-local`

![Tier-0 空テーブルと一貫仮名化を示す db:pull-local 匿名化フロー](/docs/assets/docs/analytics-ops/db-pull-local-shadow.webp)

`scripts/db-pull-local.mjs` は `cf d1 raw` と `quote(col)` によるキーセットページネーションで本番 D1 を `0o700` の一時シャードへ取得します。

- **30個の Tier-0** 認証・シークレット・セッション・監査・View-As テーブルを完全に空のまま保ちます（FK 違反なし）。
- `payment_ref`・`subscription_ref`・`dispute_ref`・`redeem_codes` を一貫仮名化し、`starter_environment` を `test` に再マップします。
- 迂回フラグ（`--no-redact`・`--skip-redact`・`--allow-raw-pii`）を拒否します。
- `integrity_check`・`foreign_key_check`・匿名化後スキャンを実行したうえで、`swap-journal.json` を介して対象シャードのみ原子置換します。

## Cloudflare Email と `cf deploy`

既定はネイティブ `COMMERCE_EMAIL` バインディング、最小権限 `cloudflare_rest`（`Email Sending: Edit`）にも対応します。公開前に単一アカウントの `cf` プロファイルを `pnpm exec cf auth whoami --profile default --json` で確認し、`pnpm run deploy:check --profile default` 後に承認を得てデプロイ、最後に `GET /api/version` を検証してください。

> [!TIP]
> **A7s Analytics** は最大5サイト・月10万 PV まで無料、AI クローラー分は課金対象外です。
