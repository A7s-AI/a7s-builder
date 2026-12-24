---
slug: admin-console
order: 50
group: core
since: v1.2.0
updated: v1.7.0
install: "pnpm create:starter --target ../my-product --add marketing,commerce --plan"
verify: "pnpm run test:core"
routes: [/admin, /admin/analytics, /admin/users, /admin/roles, /admin/permissions, /admin/orders, /admin/redeem, /admin/settings, /admin/audit, /admin/agents, /admin/updates]
env_vars: [BRAND_NAME, THEME_PRESET, SUPPORT_EMAIL]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/admin-console/view-as-readonly-banner.webp
hero_dark_image: null
diagram: /docs/diagrams/admin-console.svg
start_anchor: "#152-bilingual-admin-console-admin-and-white-label-settings"
prev: commerce
next: agent-mcp
title: "バイリンガル管理画面・RBAC・15分読み取り専用表示"
nav_label: "管理画面"
summary: "19のグループ化 /admin ページ、英中UI、RBAC上限とラストオーナートリガー、10グループ暗号化設定（20秒TTL）、15分読み取り専用表示を提供します。"
hero_alt: "顧客確認中の書き込みを遮断する A7s Builder 15分読み取り専用バナー。"
---

`/admin` 管理画面は **19のサイドバーページ**（＋ `/admin/users/$id`）を RBAC、ラストオーナー保護トリガー、**10グループの暗号化設定**、**15分読み取り専用表示**で保護します。

## 制御フロー

```mermaid
flowchart LR
  A["人間セッション"] --> B["RBAC上限"]
  B --> C["ラストオーナー保護"]
  C --> D["10グループ設定 (20s TTL)"]
  B --> E["15分読み取り専用表示"]
```

| グループ | ルート | 内容 |
| --- | --- | --- |
| Insights (2) | `/admin`, `/admin/analytics` | KPI・ファネル・**A7s Analytics** |
| Users (3) | `/admin/users`, `/admin/roles`, `/admin/permissions` | ユーザー360・RBACマトリクス |
| Billing (5) | `/admin/orders`, `/admin/subscriptions`, `/admin/credits`, `/admin/redeem`, `/admin/reviews` | 返金・台帳・引き換え・審査 |
| Content (5) | `/admin/posts`, `/admin/categories`, `/admin/waitlist`, `/admin/tickets`, `/admin/media-jobs` | ブログ・ウェイトリスト・サポート・キュー |
| System (4) | `/admin/agents`, `/admin/audit`, `/admin/settings`, `/admin/updates` | Agent鍵・監査・設定・更新 |

言語優先順位は `?lang=` → `a7s_admin_locale` Cookie → サイト設定の `defaultLocale` → `Accept-Language` → `en` です。

## RBAC 上限とラストオーナー保護

![折りたたみサイドバー下の A7s Builder 英語 RBAC 権限マトリクス](/docs/assets/docs/admin-console/admin-roles-en.webp)

内蔵マトリクスには **38個の権限コード**（ワイルドカード `*`、機密操作の `admin.redeem.export`、人間専用の `admin.users.view_as` を含む）が定義されています。

- **人間専用操作の強制**: RBAC 権限付与、承認判断、View-As セッションは Agent Bearer 鍵を拒否し、書き込み時に `X-Owner-Confirm-Token` を必須とします（欠落時は fail-closed）。
- **ラストオーナー不変条件**: 最後の有効オーナーを削除・無効化・降格しようとすると HTTP `409` を返し、サービス層と `0009`/`0012` の SQLite トリガー（ユーザー状態・ロール状態・権限削除/更新を守る5トリガー）の双方で阻止します。
- **SQL 検索の堅牢化**: あいまい検索では `escapeSqlLike` と `ESCAPE '\'` で `\`、`%`、`_` をエスケープします。

## 10グループ暗号化ランタイム設定（20秒 TTL）

`/admin/settings` は非シークレット設定の上書き値を `starter_runtime_config` に暗号化保存し、`resolveEffectiveRuntimeEnv`（`20` 秒 TTL の `WeakMap` キャッシュ、書き込み Isolate では即時無効化）でリクエストごとに合成します。

| グループ ID | 制御内容 |
| --- | --- |
| `general` | `BRAND_NAME`、`SUPPORT_EMAIL`、既定ロケール |
| `appearance` | `THEME_PRESET`、カラーモード、サイドバー初期状態 |
| `analytics` | **A7s Analytics** サイトキーおよび計測設定 |
| `auth` | Turnstile サイトキー、エイリアス正規化、初回特典 |
| `payments` | 決済ゲートウェイ切替およびカタログメタデータ |
| `mail` | Cloudflare Email（バインディング / REST）、Resend、SMTP リレー |
| `storage_ai` | R2 および非保護 AI プロバイダーエンドポイント |
| `support_widget` | Crisp / Tawk ウィジェット設定 |
| `ops_notify` | Telegram、Feishu、WeCom、Discord、署名付き Webhook |
| `custom_kv` | 製品機能フラグおよびカスタム項目 |

保護対象のシークレットや Cloudflare リソースバインディング（D1、R2、Queue、DO）は上書きできません。破損した暗号文行は `rawEnv` へフォールバックし、サイトを止めずに `corruptedKeys` として可視化します。

## 15分読み取り専用表示（4層ロック）

`admin.users.view_as` を持つ権限者は、4つの独立したロックのもとで **900秒（15分）**間、顧客の `/account/*` 状態を確認できます。

1. **HMAC Cookie + D1 行**: `starter_admin_view_as_sessions` が取り消し可能なセッション状態を管理し、HMAC 署名付き `HttpOnly` Cookie を発行します。
2. **管理者セッション連動**: `admin_session_hash` に紐づいており、管理者のログアウト・凍結・降格と同時に View-As も即時終了します。
3. **リアルタイム権限検証**: 毎リクエストで有効な RBAC 行に対して `admin.users.view_as` を再検証します。
4. **書き込み完全遮断とウィジェット抑止**: あらゆる変更操作は HTTP `403 view_as_read_only` を返し（30秒ごとに1回 `view_as_write_blocked` を記録）、`CRISP_IDENTITY_SECRET` / `TAWK_API_KEY` の HMAC 本人認証ヘッダーを抑止します。

> [!WARNING]
> `/admin` は `X-Frame-Options: DENY` と `robots: noindex, nofollow` を送出するため、`iframe` へ埋め込まないでください。
