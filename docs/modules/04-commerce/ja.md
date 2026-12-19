---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010012-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "課金・3ゲートウェイ決済・クレジット台帳"
nav_label: "課金と決済"
summary: "Waffo Pancake → Dodo Payments → Stripe、63テーブル・37トリガー、有効期限優先クレジット台帳、チャージバック3状態凍結、2層 E2E を備えます。"
hero_alt: "open・won・lost の3状態で残高を守る A7s Builder チャージバック一時凍結フロー。"
---

`commerce` モジュールは、D1 上の**有効期限優先クレジット台帳**と **Waffo Pancake → Dodo Payments → Stripe** の3ゲートウェイ決済を提供します。

## 決済とチャージバックの流れ

```mermaid
flowchart LR
  A["Waffo / Dodo / Stripe"] --> B["署名検証"]
  B --> C["db.batch() 台帳"]
  C --> D["open/won/lost"]
  D --> E["残高と領収書"]
```

![Waffo Pancake・Dodo Payments・Stripe を表示したサニタイズ済み決済設定画面](/docs/assets/docs/commerce/admin-settings-payments-sanitized.webp)

| 順序 | ゲートウェイ | 適した用途 | 検証方式 |
| --- | --- | --- | --- |
| 1（既定） | **Waffo Pancake**（スポンサー） | 個人OK・AIGC対応 | RSA-SHA256（`/api/commerce/webhooks/waffo`） |
| 2 | **Dodo Payments**（スポンサー） | 法人向け・最安手数料（`3.8% + $0.40`） | Standard Webhooks（`/api/commerce/webhooks/dodo`） |
| 3 | **Stripe**（内蔵） | 既存加盟店アカウント | HMAC（`/api/commerce/webhooks/stripe`） |

## スキーマと不変条件

`SCHEMA_INVENTORY` 基準で、`0001..0012` は **63テーブル・1ビュー（`starter_batch_balance`）・37トリガー**を構成します。16本の全 SQL ファイルでは **68テーブル・37トリガー**、実行時テーブル `starter_owner_environment` を含め **69 D1 テーブル名**です。

- `db.transaction()` は使わず、`db.batch()`・SQLite トリガー・`chunkByD1Params`（`<= 80` パラメータ）で更新します。
- 重複サブスクリプション決済は HTTP `409 subscription_already_active` で遮断します。
- 引き換えコード（`COMMERCE_REDEEM_ENABLED=true`）が有効な有料サブスクと衝突すると `409 redeem_paid_subscription_conflict` を返します。

![クレジットパックやサブスクの支払い履歴を示す A7s Builder 請求画面](/docs/assets/docs/commerce/account-billing-en.webp)

## チャージバック3状態の一時凍結と初回特典

`dispute.ts` は `upstream_at_ms` と不可逆な `reclaim_applied` ラッチで二重控除を防ぎます。`open` で凍結、`won` で解除、`lost` で1回のみ回収します。

![日次 UTC 上限と使い捨てドメイン制限を備えた初回特典設定画面](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

メール確認後の初回特典（`SIGNUP_BONUS_ENABLED`）は既定で `false` です。有効化時は `20` クレジット・`30` 日期限・UTC 日次上限 `200` 件で付与され、使い捨てドメインは無料特典のみ抑止します。

## 2層決済 E2E

![Tier 1 署名契約テストと Tier 2 実サンドボックスを分けた E2E レポート](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| 層 | コマンド | 現状 |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`**（認証情報不要、3方式の実署名検証） |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | 準備完了（実テスト認証情報と HTTPS トンネル待ち） |
| 掃除 | `pnpm run test:e2e:commerce:cleanup` | `livemode === true` を拒否する冪等クリーンアップ |

> [!CAUTION]
> 本番マイグレーション前に `node commerce/preflight.mjs` を必ず通過させ、実認証情報なしで Tier 2 合格と記載しないでください。
