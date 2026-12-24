---
slug: media-containers
order: 80
group: ai_runtime
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --add media --plan"
verify: "pnpm run test:media"
routes: [/studio, /media, /admin/media-jobs, /api/media, /api/v1/media]
env_vars: [MEDIA_BUCKET, MEDIA_QUEUE, MEDIA_RENDERER, BF16_API_KEY, EVOLINK_API_KEY, OPENROUTER_API_KEY]
commands: [create:starter, test:media, media:owner, deploy:check]
hero_image: /docs/assets/docs/media-containers/studio-en.webp
hero_dark_image: null
diagram: /docs/diagrams/media-containers.svg
start_anchor: "#8-live-ai-providers-official-mcp-discovery-owner-studio-and-serverless-containers"
prev: marketing-blog
next: sandbox
title: "メディアパイプライン・コンテナ・プロバイダー登録"
nav_label: "メディア & コンテナ"
summary: "Worker → MEDIA_QUEUE → MEDIA_RENDERER DO プール → プライベート R2 と原子クレジット決済、BF16.ai / EvoLink / OpenRouter 連携を提供します。"
hero_alt: "利用可能クレジット残高を表示する A7s Builder /studio ワークスペース。"
---

`media` モジュールは **Cloudflare Queues**・**`MEDIA_RENDERER` DO コンテナプール**・プライベート **R2（`MEDIA_BUCKET`）** で非同期生成とクレジット決済を実行します。

## 処理フロー

```mermaid
flowchart LR
  A["Worker (/studio, /media)"] --> B["MEDIA_QUEUE"]
  B --> C["MEDIA_RENDERER DO"]
  C --> D["R2 (MEDIA_BUCKET)"]
  D --> E["確定課金 / 返還"]
```

| 要素 | 既定値 |
| --- | --- |
| `MEDIA_QUEUE` | HTTP タイムアウト外で非同期処理 |
| `MEDIA_RENDERER` | 既定 `4` スロット（上限 `32`、`starter-renderer-`） |
| `MEDIA_BUCKET` | プライベート R2（`nosniff`・安全 MIME） |
| 決済 | `held` → 配信で `spent` / 失敗で `released` |
| プローブとレンダリング制限時間 | 全体プローブ `45 s`、スロット確認 `15 s`、レンダリング上限 `90 s` |

## プロバイダー（ロックインなし）

| 種別 | 既定スポンサー | 代替 | キー |
| --- | --- | --- | --- |
| テキスト | **BF16.ai**（検閲なしLLM API） | **OpenRouter** | `BF16_API_KEY` / `OPENROUTER_API_KEY` |
| マルチモーダル | **EvoLink**（低価格マルチモーダルAPI） | カスタムアダプタ | `EVOLINK_API_KEY` |

> [!NOTE]
> `BF16_BASE_URL` はオリジンのみ（`https://api.bf16.ai`、`/v1` なし）を指定してください。`BF16TextProvider` が自動で `/v1/chat/completions` を付与します。内蔵 OpenRouter は標準 Commerce ライブ専用で、Owner Studio と `acceptanceOnly` では意図的に無効化されます。

## 監視と再試行（`/admin/media-jobs`）

![成功・処理中・失敗状態を確認できる A7s Builder メディアジョブ管理画面](/docs/assets/docs/media-containers/admin-media-jobs-en.webp)

運用担当者は `/admin/media-jobs` からジョブ状態とミリ秒タイムラインを確認し、滞留タスクのキャンセル（確保済みクレジットの解放）や失敗ジョブの再投入を直接実行できます。

```sh
pnpm run test:media
pnpm media:owner --dry-run
```

> [!TIP]
> 実生成（`MEDIA_LIVE='true'`）は `media` 導入済み、Commerce または Owner Studio 有効、かつ `site.config.json` で `media.enabled: true` の場合のみ開始します。


## AI に写真を見せることはできますか

はい。動画レンダリング用コンテナを導入せずに、写真認識やマルチモーダル画像理解を利用できます。ビジョン対応モデル（選定方法は [START.md セクション 8](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#vision--photo-understanding-let-ai-read-photos--bf16ai--openai-compatible-gateways) を参照）をサーバー側ルートから呼び出し、`withRequestBodyLimit` でファイルサイズを、`checkRateLimit` で呼び出し回数を制限してください。
