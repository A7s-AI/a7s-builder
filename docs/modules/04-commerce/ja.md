---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010015-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "課金・3ゲートウェイ決済・クレジット台帳"
nav_label: "課金と決済"
summary: "Waffo Pancake → Dodo Payments → Stripe、67テーブル・39トリガー、有効期限優先クレジット台帳、チャージバック3状態凍結、2層 E2E を備えます。"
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

- **まず何を売るかを確認**: Waffo Pancake と Dodo Payments はデジタル納品専用です。発送する商品や、人が行うサービス（対面・オンラインの個別対応）では申請しないでください。Stripe 対応国に事業者があれば Stripe を使い、なければサイトは注文・予約の受付だけにし、手付金は店頭などで受け取り、管理画面で支払い済みにします（[Waffo の規約](https://docs.waffo.ai/mor/prohibited-products.md)、[Dodo の規約](https://docs.dodopayments.com/miscellaneous/merchant-acceptance.md)）。
- **Alipay・WeChat Pay**: **Waffo Pancake** は法人不要・AIGC 対応で Alipay・WeChat Pay・主要カードに対応します。Alipay/WeChat Pay は CNY・USD 建ての買い切り決済のみ対応（サブスク非対応）で、WeChat Pay の 1 回上限は通貨別に 3,000 CNY / 420 USD です（Alipay には非適用）。法人向け **Dodo Payments** も WeChat Pay 等に対応します。
- **必須シークレット一覧**: 各決済・Webhook・認証に必要なキー一覧は [docs/CONFIGURATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/CONFIGURATION.md#3-runtime-secrets---secrets-file-text-bindings-resource-bindings--custom-extensions) を参照してください。

## スキーマと不変条件

`SCHEMA_INVENTORY` 基準で、`0001..0015` は **67テーブル・1ビュー（`starter_batch_balance`）・39トリガー**を構成します。20本の全 SQL ファイルでは **72テーブル・39トリガー**、実行時テーブル `starter_owner_environment` を含め **73 D1 テーブル名**です。

- **`db.transaction()` は D1 で使用禁止**: 更新は `BEFORE INSERT/UPDATE/DELETE` トリガーと `chunkByD1Params`（`<= 80` バインドパラメータ）で保護した原子的 `db.batch()` で実行します。
- **重複サブスクリプション防止**: 有効な有料プランに対する並行・重複決済は HTTP `409 subscription_already_active` を返します。
- **引き換えコード保護**: `COMMERCE_REDEEM_ENABLED=true` で有効化し、有効な有料サブスクとの衝突時は `409 redeem_paid_subscription_conflict` を返し、取り消し時は重複期間を整合的に再配置します。
- **不変の `0001..0015`**: 公開済み SQL ファイルを編集せず、`0015` 以降に新しいマイグレーションを追加します。

![クレジットパックやサブスクの支払い履歴を示す A7s Builder 請求画面](/docs/assets/docs/commerce/account-billing-en.webp)

## チャージバック3状態の一時凍結と初回特典

`dispute.ts` は `upstream_at_ms` と不可逆な `reclaim_applied` ラッチで二重控除を防ぎます。`open` で凍結、`won` で解除、`lost` で1回のみ回収します。

返金処理中や一部返金の段階では、ほかに制限がなければクレジットを引き続き利用できます。正式な異議申し立てが決済通知より先に届いた場合は、該当する決済を特定した時点で、解決するまで対象の利用権が凍結されます。

![日次 UTC 上限と使い捨てドメイン制限を備えた初回特典設定画面](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]

## 注文を返金する手順

1. 管理者として `/admin/orders` を開き、注文 ID・顧客メール・決済プロバイダから対象の決済済み注文を探します。
2. 注文詳細で金額とクレジットロットを確認し、返金理由を入力して「全額返金を確定」をクリックします（全額返金のみ対応）。
3. 元の決済ゲートウェイ（Waffo Pancake・Dodo Payments・Stripe）へ返金が送信され、Webhook 受信後に未使用クレジットと注文状態が原子的に更新されます。

## 2層決済 E2E

![Tier 1 署名契約テストと Tier 2 実サンドボックスを分けた E2E レポート](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| 層 | コマンド | 現状 |
| --- | --- | --- |
| Tier 1 | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`**（認証情報不要、3方式の実署名検証） |
| Tier 2 | `pnpm run test:e2e:commerce:sandbox` | 準備完了（実テスト認証情報と HTTPS トンネル待ち） |
| 掃除 | `pnpm run test:e2e:commerce:cleanup` | `livemode === true` を拒否する冪等クリーンアップ |

> [!CAUTION]
> 実際の加盟店用サンドボックス認証情報でテストを実行してから、Tier 2 の合否を報告してください。


## 動画講座を販売する方法

動画講座や会員限定動画を販売する場合は、`--modules commerce` を導入します（AI 動画生成用の `video` コンテナは入れないでください）。元の動画ファイルは非公開 R2 バケット（`PAID_FILES`、`public/` には置かない）に保存し、購入権限を検証する `Range` ストリーミング API 経由で再生して直リンクを防ぎます。完全な実装レシピは [START.md セクション 9](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#sell-access-inside-your-own-page-paid-videos-courses-downloads-pay-per-use) を参照してください。

## 3 つのコマンドで Commerce を更新

1. Node 24、Git、pnpm を用意し、サイトのソースのルートで端末を開きます。
2. `/admin/updates` の **Review and apply safe files**（`--apply-safe`）か[旧サイト用コマンド](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#first-command-for-older-sites)を実行します。計画も表示されます。先に `--plan` を実行すると計 4 回です。
3. `Next:` のコマンドをコピーします。公開サイトでは `--migrate --remote-config`、停止済みのローカルプレビューでは `--local` を使います。
4. DB・モード・未適用分と[書き込み停止](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce)を確認します。`0015` 時は書き込みを止めつつ決済 Webhook は有効のまま維持（メンテ時は `503` 応答）して `yes` で承認します。
5. `Next:` の `--verify` を含むコマンドで同じ対象を再確認します。`verified: true` で未処理がなければ、別途デプロイします。

### Commerce 移行前の読み取り専用チェック

v1.5.0 より前の単体スクリプトは DB を照会しません。[最新の CLI](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight) を取得してください。停止済みのプレビューが複数ある場合は `--local-port` と番号、Media と同じ DB なら `--media` を追加します。

```sh
node commerce/preflight.mjs --local-preview
```
