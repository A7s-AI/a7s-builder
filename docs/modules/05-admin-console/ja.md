---
slug: admin-console
order: 50
group: core
since: v1.2.0
updated: v1.3.0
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

言語優先順位は `?lang=` → `a7s_admin_locale` → `defaultLocale` → `Accept-Language` → `en` です。あいまい検索は `escapeSqlLike`（`ESCAPE '\'`）で保護されます。

## RBAC 上限とラストオーナー保護

![折りたたみサイドバー下の A7s Builder 英語 RBAC 権限マトリクス](/docs/assets/docs/admin-console/admin-roles-en.webp)

**38個の権限コード**（`*`、`admin.redeem.export`、人間専用の `admin.users.view_as` を含む）を備えます。ロール変更・承認・View-As は Agent 鍵を拒否し、書き込みには `X-Owner-Confirm-Token` を必須とします。最後の有効オーナー削除や降格は HTTP `409` および `0009`/`0012` の5つのトリガーで阻止されます。

## 10グループ暗号化ランタイム設定（20秒 TTL）

`starter_runtime_config` から `resolveEffectiveRuntimeEnv` 経由で `effectiveEnv` へ適用されます（`general`, `appearance`, `analytics`, `auth`, `payments`, `mail`, `storage_ai`, `support_widget`, `ops_notify`, `custom_kv`）。保護されたシークレットや D1/R2/Queue/DO バインディングは上書き不可で、復号失敗時は `rawEnv` にフォールバックします。

## 15分読み取り専用表示（4層ロック）

`admin.users.view_as` を持つ管理者は **900秒（15分）**顧客の `/account/*` を安全に確認できます。HMAC Cookie と D1 行、管理者セッション `admin_session_hash` 連携、毎リクエストの権限再検証、HTTP `403 view_as_read_only` とサポートウィジェット HMAC 抑止の4層で遮断されます。

> [!WARNING]
> `/admin` は `X-Frame-Options: DENY` と `robots: noindex, nofollow` を送出するため、`iframe` へ埋め込まないでください。
