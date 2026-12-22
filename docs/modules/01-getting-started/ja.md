---
slug: getting-started
order: 10
group: start
since: v1.0.0
updated: v1.4.2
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

## 全体フロー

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

MIT ライセンスのリポジトリをクローンし、`--plan` を確認してから生成・起動します（Cloudflare 公式 `cf` CLI を使用）。

```sh
git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder
git rev-parse HEAD

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

ファイル数はバージョンによって異なります。 `--plan` の出力例：

```json
{
  "project": "my-product-aaed0f92e8c9",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 360,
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
