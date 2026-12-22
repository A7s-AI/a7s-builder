---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.5.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010014-redeem-codes-and-direct-grants"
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

`SCHEMA_INVENTORY` 基準で、`0001..0014` は **63テーブル・1ビュー（`starter_batch_balance`）・37トリガー**を構成します。19本の全 SQL ファイルでは **68テーブル・37トリガー**、実行時テーブル `starter_owner_environment` を含め **69 D1 テーブル名**です。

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
> 実際の加盟店用サンドボックス認証情報でテストを実行してから、Tier 2 の合否を報告してください。

## Commerce 移行前の読み取り専用チェック

旧スクリプトは単独で実行するとデータベースを照会せずに終了コード 0 を返しました。今回の移行前に v1.5.0 以降で再確認してください。引数なしで使い方が表示され、非ゼロで終了するのは新版の確認にしかなりません。

新版の A7s Builder から隔離したプロジェクトのコピーに対して `pnpm upgrade:starter --target /path/to/project-copy --plan` を実行します。計画に従い、コピーに `commerce/preflight.mjs`、`scripts/` と `media/` 内の依存ファイル、対象の移行ディレクトリと対応するコードを用意します。独自の変更と過去の SQL を保持し、サービスとバージョン情報はまだ切り替えません。生成プロジェクトのコピーのルートで `pnpm install --frozen-lockfile` を実行します。

同じ場所で次のどちらかを実行します。`ORIGIN` は紐付けたサイトのオリジンです。オリジンと `--mode` は `starter_environment` に完全に合わせます。`test` と `live` は例で、接続先の種類から推測しません。Commerce のみならそのまま、Media と同じデータベースを使う場合はどちらのコマンドにも `--media` を付けます。独立した Owner 台帳は対象外です。

**ローカルのデータベースを特定します。** 元の設定の `STARTER_COMMERCE_DB_ID`、`STARTER_COMMERCE_ORIGIN`、`STARTER_COMMERCE_MODE` を手元で確認します。標準の Commerce プレビューは `http://127.0.0.1:5173`（実際のポートに置換）と `test` を使います。サイトに記録された `test` または `live` は `cf` の設定モードとは独立しています。秘密鍵やプレビューの状態ファイルは共有しないでください。標準プレビューでは `.cloudflare/commerce-preview-<port>.json` の `database` フィールドだけを確認します。

ローカルの書き込みを停止します。プロジェクトのルートで、`ORIGIN` と `MODE` に想定するサイトのオリジンと Commerce のモードを設定します。POSIX シェルと Node 24（`cf` 1.0.0）で実行します。各データベースと、存在する場合は `-wal` を非公開の一時ディレクトリにコピーして調べます。`--persist-to` を指定した場合は、`$PWD/.cloudflare/state` をその保存先に置き換えます。

```sh
node --input-type=module -e '
import { copyFileSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
const [origin, mode, state] = process.argv.slice(1)
const dir = resolve(state, "v3/d1/miniflare-D1DatabaseObject")
const scratch = mkdtempSync(join(tmpdir(), "d1-"))
try {
  if (!origin || !["test", "live"].includes(mode)) throw Error()
  const matches = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".sqlite") || name === "metadata.sqlite") continue
    const file = join(dir, name), copy = join(scratch, name)
    if (lstatSync(file + "-journal", { throwIfNoEntry: false })) throw Error()
    for (const suffix of ["", "-wal"]) {
      const info = lstatSync(file + suffix, { throwIfNoEntry: false })
      if (!info && suffix) continue
      if (!info?.isFile()) throw Error()
      copyFileSync(file + suffix, copy + suffix)
    }
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type=? AND name=?").get("table", "starter_environment")) continue
      const rows = db.prepare("SELECT origin, mode FROM starter_environment WHERE slot=1").all()
      if (rows.length > 1) throw Error()
      if (rows[0]?.origin === origin && rows[0].mode === mode) matches.push(file)
    } finally { db.close() }
  }
  if (matches.length !== 1) throw Error()
  console.log(matches[0])
} catch {
  console.error("Stop. Check the state directory, database ID, expected origin and mode.")
  process.exitCode = 1
} finally { rmSync(scratch, { recursive: true }) }
' "$ORIGIN" "$MODE" "$PWD/.cloudflare/state"
```

一致するファイルが 1 つのときだけパスを表示します。その絶対パスを `SQLITE_FILE` に設定します。先頭のファイルを決め打ちしたり `metadata.sqlite` を選んだりしないでください。マーカーがない、別サイトを示す、候補が複数残る場合は中止し、DB の ID と保存先を確認します。対象が確かなら誤った引数だけを修正します。`--origin` にはプロトコルとポートを含め、パスや末尾のスラッシュは省きます。`--mode` は記録値に合わせます。マーカーの変更や初期化は行いません。

```sh
node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test
```

**リモート** `DB_ID` に対象の D1 UUID、`PROFILE` に権限のある Cloudflare プロファイルを指定します。

[移行と復旧の手順](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce)に従います。v1.3.0 以降で Commerce が `0012` まで適用済みの互換サイトは、閑散時のオンライン更新を検討できます。復元ポイントを記録し、事前確認を行います。未適用のファイルがある移行履歴ごとに、対応するコマンドを 1 回実行します。コマンドは未適用のファイルをすべて順番に適用します。同じ DB で複数の移行コマンドを同時に実行しないでください。再確認してからデプロイします。リクエストが待機または失敗し、D1 の待ち行列が満杯になると `overloaded` が返ることがあります。履歴が古い場合は閑散時に作業し、検証後すぐに切り替えます。v1.1.4 の旧サービスでは移行後にメールリンクでのログインが一時的に失敗することがあります。

```sh
node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live
```

- 終了コード 0 と、報告されたデータベース、origin、mode の一致を確認します。`d1_migrations` と該当する `starter_media_migrations` で適用済みと未適用（pending）のファイルを照合します。合格でも未適用分が残ることがあります。
- 出力なし、失敗、不一致なら中止します。初期化せず、パス、UUID、プロファイル、読み取り権限を確認します。構造や履歴の異常はコピーで調べ、番号の競合、Owner の重複、請求期間の重なりは人が確認し、解決後に再実行します。
- 同じデータベースに Media が検出され、`--media` がない場合は非ゼロで終了します。表示されたコマンドを確認し、`--media` を追加して再実行します。テーブルやトリガーが欠けている場合はコピーで `sqlite_schema` と履歴を照合します。独自の移行番号との競合は公開済みの SQL や履歴を変更せずに解決します。
- 強制中断後も移行が反映されることがあります。約 10 秒待って確認を始めます。終了コード、古い結果 1 回、経過時間だけで再実行しないでください。元の処理が終了し、ほかの移行が実行中でないことを確認し、台帳、移行履歴と `sqlite_schema` を繰り返し照合します。変化や不明点があれば待って調査します。結果が安定して一致し、部分適用がなく、再検査に合格してから承認を得て未適用分（pending）だけ再開します。SQL の手動再実行は禁止です。
