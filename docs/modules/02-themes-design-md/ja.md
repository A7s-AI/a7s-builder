---
slug: themes-design-md
order: 20
group: core
since: v1.0.0
updated: v1.7.0
install: "pnpm run design:use -- vercel"
verify: "pnpm run design:compile -- --dry-run"
routes: [/, /admin/settings]
env_vars: [THEME_PRESET]
commands: [design:use, design:compile, build, test:core]
hero_image: /docs/assets/docs/themes-design-md/theme-gallery-light.webp
hero_dark_image: /docs/assets/docs/themes-design-md/theme-gallery-dark.webp
diagram: /docs/diagrams/themes-design-md.svg
start_anchor: "#151-design-system-10-zero-purple-presets-82-entry-mit-catalog-and-self-hosted-ofl-fonts"
prev: getting-started
next: auth-account
title: "テーマ、DESIGN.md、セルフホストフォント"
nav_label: "テーマと DESIGN.md"
summary: "厳選された紫不使用の MIT プリセット10種と82件のカタログをオフラインで CSS トークンに変換し、SSR ゼロちらつき切替と OFL WOFF2 フォントを提供します。"
hero_alt: "A7s Builder テーマギャラリー：ライト・ダーク両対応の厳選 MIT プリセット10種。"
---

**A7s Builder** の全プロジェクトは、オフラインの `DESIGN.md` コンパイラ、**厳選10種の純 MIT プリセット**、**82件の MIT カタログ**、および **10個のセルフホスト SIL OFL WOFF2 フォント**を備え、Google Fonts などの外部フォント CDN に接続しません。

## コンパイルの流れ

```mermaid
flowchart LR
  A["DESIGN.md プリセット"] --> B["design-compiler.mjs"]
  B --> C["src/styles/design-tokens.css"]
  C --> D["SSR html[data-theme]"]
  D --> E["公開画面と /admin"]
```

![同じコンポーネント上で4種の A7s Builder プリセットを切り替えた比較](/docs/assets/docs/themes-design-md/theme-morphing-4up.webp)

| 段階 | ファイル / コマンド | 出力 |
| --- | --- | --- |
| 同梱プリセット | `scripts/design-curated/<slug>/DESIGN.md` | 純 MIT デザイン仕様（通信不要） |
| 切替 CLI | `pnpm run design:use -- <slug>` | `DESIGN.md` 書込・コンパイル・`site.config.json` 更新 |
| コンパイル | `pnpm run design:compile` | `src/styles/design-tokens.css` を生成 |
| ちらつき防止 | `src/theme.ts`（`buildThemeBootstrapScript`） | 初回描画前に `html[data-theme]` を適用 |

## 厳選10プリセット

| スラッグ | 印象 | 既定極性 |
| --- | --- | --- |
| `vercel` | シャープなモノクロ精密表現（既定） | ライト |
| `apple` | 抑制の効いた中立ニュートラル | ライト |
| `claude` | 温かい紙面とテラコッタ | ライト |
| `airbnb` | 清潔な白背景とコーラル | ライト |
| `supabase` | チャコール背景とエメラルド | ダーク |
| `wise` | 高コントラストなフィンテック配色 | ライト |
| `ibm` | 構造化されたグリッドとクールブルー | ライト |
| `clickhouse` | 黒曜テクニカルとアンバー | ダーク |
| `posthog` | 実務的ドキュメント調 | ライト |
| `resend` | 極細ボーダーのミニマルダーク | ダーク |

```sh
pnpm run design:use --list --curated
pnpm run design:use -- claude --mode system
pnpm run design:compile -- --dry-run
```

旧プリセット名は `src/theme.ts` の `LEGACY_PRESET_ALIASES` により引き続き動作します。

## 極性・トークン・管理画面からの変更

- **単一属性の極性管理**：`theme.mode`（`system | light | dark`）は `<html>` の `data-theme` だけを更新し、`a7s_theme_mode` / `a7s_theme_preset` Cookie で SSR と一致させます。
- **セマンティック色の分離**：`--primary` は `--success`・`--warning`・`--destructive` と分離され、コンパイル時に WCAG AA コントラストを検証します。
- **ランタイム上書き**：`/admin/settings` の **Appearance & DESIGN.md** から `THEME_PRESET` を変更でき、`starter_runtime_config` 経由で20秒 TTL で反映されます。

> [!TIP]
> CI やオフライン環境では `--offline` を付けると、外部通信を行わず同梱10プリセットのみを参照します。

## セルフホスト OFL フォント

10個の WOFF2 ファイルは `src/assets/fonts/` に、SIL OFL ライセンスは `src/assets/fonts/LICENSES/` に配置され、`src/styles/fonts.css` から Vite がハッシュ付きで配信します。

| ファミリー | スタイル | ファイル |
| --- | --- | --- |
| Geist / Geist Mono | サンセリフ / 等幅 | `geist-latin.woff2`, `geist-mono-latin.woff2` |
| Inter | 可変サンセリフ | `inter-latin.woff2` |
| Plus Jakarta Sans | 幾何学サンセリフ | `plus-jakarta-latin.woff2` |
| IBM Plex Sans / Mono | 400 / 500 等幅 | `ibm-plex-sans-latin.woff2`, `ibm-plex-mono-{400,500}-latin.woff2` |
| Newsreader | 通常 / イタリック | `newsreader-latin.woff2`, `newsreader-italic-latin.woff2` |
| JetBrains Mono | コード等幅 | `jetbrains-mono-latin.woff2` |

> [!WARNING]
> フォント更新時は必ず `cp` または `fs.copyFileSync` でバイト単位コピーし、テキストエディタや行単位マージを通さないでください。

## トップ画像・ロゴの変更と多言語の追加

- **トップ画像とロゴ**: 新規サイトでは `public/favicon.svg` を差し替えるとタブアイコンと既定ロゴが同時に更新されます（未配置の既存サイトは元の表示を維持）。`/admin/settings` の `BRAND_LOGO_URL` を設定した場合はそちらが優先されます。独自画像は `public/` に置き、`site.config.json` の `seo.siteName`・`seo.ogImage` や `src/routes/index.tsx` を編集してください。
- **多言語の編集と追加**: 同梱の 8 言語は `src/i18n/<lang>.ts` などで文言を直接編集できます。9 言語目を追加する場合は約 33 ファイル（辞書・法務・各モジュール等）の補完が必要で、`pnpm run typecheck` で漏れを確認できます。
