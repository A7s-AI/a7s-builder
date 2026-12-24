---
slug: getting-started
order: 10
group: start
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --preset launch-assistant"
verify: "pnpm run test:core"
routes: [/, /studio, /api/version]
env_vars: [DEMO_MODE, MEDIA_LIVE]
commands: [create:starter, dev, build, test:core, deploy:check]
hero_image: /docs/assets/docs/getting-started/hero-en-light.webp
hero_dark_image: /docs/assets/docs/getting-started/hero-en-dark.webp
diagram: /docs/diagrams/getting-started.svg
start_anchor: "#5-step-1-and-2-docker-free-local-preview-cli-reference-and-two-layer-modularity"
prev: null
next: themes-design-md
title: "クイックスタート：アイデアからローカルプレビューまで"
nav_label: "クイックスタート"
summary: "Docker・API キー不要の $0 ローカルプレビューから始め、--add で安全にモジュールを追加し、cf CLI で事前チェックを行います。"
hero_alt: "ローカルの /studio に表示される製品説明の入力欄とサンプル。"
---

**A7s Builder** では、クラウドリソースや API キー、決済アカウントを用意する前に、まず手元で無料のローカルプレビューを動かします。

## 全体フローと費用

```mermaid
flowchart LR
  A["要望 + start.md"] --> B["--plan 事前確認"]
  B --> C["$0 ローカルプレビュー"]
  C --> D["--add モジュール追加"]
  D --> E["deploy:check (cf CLI)"]
  E --> F["承認後にデプロイ"]
```

| 段階 | コマンド | 費用 | 内容 |
| --- | --- | --- | --- |
| 計画 | `pnpm create:starter --target ../my-product --preset launch-assistant --plan` | $0 | ファイル変更なしで JSON 計画と競合を表示 |
| プレビュー | `pnpm dev` | $0 | `DEMO_MODE='true'` のサンプルデータで Vite + Worker を起動 |
| 拡張 | `pnpm create:starter --target ../my-product --add marketing,commerce --plan` | $0 | 編集済み `src/routes/index.tsx` を保ったまま機能追加 |
| 検証 | `pnpm run deploy:check --profile default` | $0 | `cf build` とバインディング・シークレット名をオフライン検証 |

本番公開後の Cloudflare Workers Paid は月額 5 ドルから（基本枠込み）で、AI モデル API 利用料や基本枠を超えた分は従量課金となります。

> [!TIP]
> ファイルを書き込む前に必ず `--plan` を実行し、JSON 出力に `conflicts` が含まれていないことを確認してください。

## 前提条件

**Node.js 24 LTS+**（Node 26 LTS 対応）と **pnpm 10.34.5** を用意してください。

Node.js 26 などで Corepack がない場合は、下の Corepack コマンドの代わりに `npm install -g pnpm@10.34.5` を実行してください。

```sh
node -v
corepack enable && corepack prepare pnpm@10.34.5 --activate
pnpm -v
```

ローカルプレビューには Docker も API キーも決済審査も不要です。

## $0 ローカルプレビューを起動する

MIT ライセンスのソースコードをダウンロードし、`--plan` を確認してから生成・起動します（Cloudflare 公式 `cf` CLI を使用）。最初のコマンドは、公開タグと同じ内容を小さな 1 ファイルでダウンロードします。GitHub だけを使う場合は、`||` の後ろだけを実行してください。

```sh
curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz && tar -xzf a7s-builder.tgz || git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

ファイル数はバージョンによって異なります。 `--plan` の出力例：

```json
{
  "project": "my-product-<random>",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 404,
  "kept": 0
}
```

> [!NOTE]
> `DEMO_MODE` はインストール済みモジュールと `site.config.json` からビルド時に自動決定されます。`site.config.json` に `demoMode` キーを追加しないでください。実生成（`MEDIA_LIVE='true'`）は `media` の導入、Commerce または Owner モードの有効化、`media.enabled: true` の設定後に切り替わります。

表示されたローカル URL を開き、**Use an example → Preview sample** から 15 秒サンプル動画、ポスター、音声、字幕、ZIP 出力を確認できます。Worker 名を固定したい場合は `--name my-product` を指定してください。

## トップページを守りながらモジュールを追加する

**A7s Builder** は 10 個の物理モジュールと `commerce` 内の機能フラグを分離しています。

| モジュール | 追加される機能 |
| --- | --- |
| `launch-assistant` | 動画スタジオ一式と 7 つのサンプル資産 |
| `image`、`video`、`tts` | 個別生成モードと対応サンプル |
| `agent-api` | `/agent.md`、REST `/api/v1/media/*`、Streamable HTTP `POST /mcp` |
| `media` | 実 AI 生成パイプライン、`/media`、D1 ジョブ台帳、非公開 R2 |
| `sandbox` | `SandboxExecutor`（ローカル `$0` ドライラン、本番は `@cloudflare/sandbox`） |
| `marketing` | 8 言語 `/landing`、`/pricing`、`/blog`、`/changelog`、`/waitlist` |
| `a7s` | **A7s Analytics** プレビュー（`/analytics-preview`）と `/admin` 導入ガイド |
| `commerce` | 認証、クレジット台帳、**Waffo Pancake → Dodo Payments → Stripe**、`/account` |

後から追加する場合は `a7s-builder` ディレクトリで実行します。

```sh
pnpm create:starter --target ../my-product --add marketing,commerce --plan
pnpm create:starter --target ../my-product --add marketing,commerce
cd ../my-product
pnpm install --frozen-lockfile
```

> [!WARNING]
> 既存の別フレームワーク製サイトに対しては `--plan` のみを実行し、既存ディレクトリを上書きしないでください。

`scripts/create.mjs` はカスタマイズ済みの `src/routes/index.tsx` を保持し、`scripts/base-upgrade.mjs` で Commerce マイグレーションの整合性を検証します。

## ローカル品質ゲートとオフライン事前検証

デプロイ前に生成プロジェクト内で以下を実行してください。

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
pnpm run deploy:check --profile default
```

`deploy:check` は `cf@1.0.0`（`cloudflare.config.ts`）でバインディング名とシークレット名をオフライン確認します。公開後は `GET /api/version` で稼働バージョンを確かめます。

## デフォルトの推奨プロバイダー（ロックインなし）

- **テキストモデル**：BF16.ai（スポンサー・検閲なしLLM API）または組み込みの OpenRouter。
- **マルチモーダル**：EvoLink（スポンサー・低価格マルチモーダルAPI）または `ProviderRegistry` のカスタムアダプター。
- **決済**（推奨順）：**Waffo Pancake**（スポンサー・個人OK・AIGC対応）→ **Dodo Payments**（スポンサー・法人向け・最安手数料）→ **Stripe**。
- **行動分析**：ファネルや AI クローラー、収益帰属を確認する際は **A7s Analytics** でユーザー行動を分析します。

## Cloudflare アカウントへ本番公開する

ローカルプレビューと品質ゲートが通ったら、単一アカウント向けの公式 `cf` CLI プロファイル（`cf@1.0.0`）で認証し、読み取り専用のリモート事前確認を経てリソースと料金を確認したうえでデプロイします。

```sh
pnpm exec cf auth login --profile default
pnpm exec cf auth whoami --profile default --json
node scripts/deploy.mjs --profile default --discover-url
pnpm run deploy --profile default --remote-check --url "$ORIGIN" --secrets-file "$SECRET_FILE"
pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE"
```

実行時シークレットはプロジェクト外の `0600` 権限 JSON ファイルに保存し、初回の D1 や実メディア基盤作成時のみ承認のうえで `--create-missing --apply-migrations` を付与します。公開後は `GET /api/version` を確認してください。手順の詳細は [template/cloudflare.md](https://github.com/A7s-AI/a7s-builder/blob/main/template/cloudflare.md) と [docs/INSTALLATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/INSTALLATION.md) を参照してください。

## 独自ドメインを紐づける

Worker が公開され、対象ドメインが同じ Cloudflare アカウント上で有効化（Cloudflare DNS 管理）されていれば、[Cloudflare Dashboard](https://dash.cloudflare.com/) から手動 DNS 設定なしで独自ドメインを接続できます。

1. **Workers & Pages** を開き、デプロイ済み Worker の **Settings** → **Domains & Routes** へ進みます。
2. **+ Add** から **Custom Domain** を選び、完全なホスト名（例: `app.example.com`）を入力して **Add Custom Domain** を確定します。対象ホスト名に既存の `CNAME` レコードがあると追加できないため、旧サイト移行前に切替タイミングと既存レコードの用途を確認してから競合する `CNAME` を削除してください。
3. Cloudflare が DNS レコードの作成と SSL/TLS 証明書の発行を自動で行います。証明書の発行には少し時間がかかり、完了後に HTTPS 通信が有効になります（[Cloudflare Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)）。
4. Commerce 決済や実メディアコールバックを有効にしている場合は、`STARTER_COMMERCE_ORIGIN` と `seo.siteUrl` を新しい `https://` ドメインへ更新し、`GET /api/version` を再確認してください。

## デプロイエラー・サイトが開けない時の確認手順

インストール失敗、デプロイエラー、公開後にサイトが開けない場合は次の順で確認します。

- **インストールやローカルビルド失敗（`pnpm install`・`cf build`）**: `node -v` が Node.js 24+、`pnpm -v` が `10.34.5` であることを確認し、`pnpm run deploy:check --profile default` で不足しているバインディングや環境変数名を確認します。
- **デプロイ失敗や Cloudflare ログイン不可**: `pnpm exec cf auth whoami --profile default --json` で対象アカウントを確認し、`--remote-check` を再実行したうえでターミナル出力と Cloudflare Dashboard の **Workers & Pages → Logs** を確認します。
- **公開後にサイトが開けない**: まず `GET /api/version` で Worker 応答を確認し、**Domains & Routes** の証明書状態や競合 `CNAME`、`STARTER_COMMERCE_ORIGIN` と必須シークレット設定を見直します。
- **ポート競合（`EADDRINUSE`）・テーブル未作成（`no such table`）**: `EADDRINUSE` 時は `pnpm dev -- --port <空きポート>` を指定（9229 競合はデバッグポートのみ自動変更しローカル DB を維持）。`no such table` はマイグレーション実行を確認してください（`commerce` ありも `APP_DB` を使う基礎版も `pnpm dev` で自動適用されます。`APP_DB` を手動で適用する場合は `CI=true pnpm exec cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --dir app-migrations --table app_migrations`、本番は `--apply-migrations`）。
- **本番 Workers ログの確認**: リアルタイムログは設定変更なしで **Workers & Pages → 対象の Worker → Logs → Live** から確認できます。履歴ログを保存・検索したい場合のみ、`cloudflare.config.ts` の `observability` を `enabled: true` にして再デプロイします。

## 既存プロジェクトをアップグレードする

既存の **A7s Builder** 生成プロジェクトへ新版の変更を安全に取り込む場合（手動でも、Claude Opus 5.6 搭載の Claude Code・Codex・Orca に任せる場合でも）、Node 24・Git・pnpm を用意したプロジェクトルートから [UPGRADING.md](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#upgrade-an-existing-site) の 3 コマンド手順で安全なファイル更新を実行します（計画表示とバックアップ後に安全なファイルのみ反映）。

```sh
pnpm upgrade:starter --target /path/to/project-copy --apply-safe
```

読み取り専用の事前確認だけ行う場合は `--plan` を使います。続く `Next:` コマンドを順に実行し、Commerce 環境では `0001..0015` を変更せず [移行前プリフライト](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight) を確認のうえ公開サイトは `--migrate --remote-config`（停止済みローカルプレビューのみ `--local`）、最後に `--verify` で `verified: true` を確認してからデプロイします。`userOwned` は上書きされず、`src/routeTree.gen.ts` は `pnpm run typecheck` で再生成されます。
