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
title: "主题系统、DESIGN.md 与自托管字体"
nav_label: "主题与 DESIGN.md"
summary: "内置 10 套零紫 MIT 预设与 82 条 DESIGN.md 目录，离线编译为 CSS Token，支持 SSR 零闪烁明暗切换与 10 个本地 OFL WOFF2 字体。"
hero_alt: "A7s Builder 主题画廊：展示 10 套零紫 MIT 预设在浅色与深色模式下的效果。"
---

每个 **A7s Builder** 生成项目都自带离线 `DESIGN.md` 编译器、**10 套精选零紫纯 MIT 预设**、**82 条 MIT 设计目录**以及 **10 个自托管 SIL OFL WOFF2 字体文件**，浏览器全程不请求 Google Fonts 或任何外部字体 CDN。

## 编译与注入流程

```mermaid
flowchart LR
  A["DESIGN.md 预设"] --> B["design-compiler.mjs"]
  B --> C["src/styles/design-tokens.css"]
  C --> D["SSR html[data-theme]"]
  D --> E["前台与 /admin"]
```

![四套 A7s Builder 预设主题在同一套组件上的形态切换效果](/docs/assets/docs/themes-design-md/theme-morphing-4up.webp)

| 阶段 | 文件或命令 | 产出 |
| --- | --- | --- |
| 内置预设 | `scripts/design-curated/<slug>/DESIGN.md` | 纯 MIT 视觉规范，离线可读 |
| 切换命令 | `pnpm run design:use -- <slug>` | 写入 `DESIGN.md`、编译 Token 并同步 `site.config.json` |
| 离线编译 | `pnpm run design:compile` | 生成 `src/styles/design-tokens.css` |
| 首屏防闪烁 | `src/theme.ts`（`buildThemeBootstrapScript`） | 首帧前写入 `html[data-theme]`，零闪烁切换 |

## 10 套内置零紫预设

| 预设名 | 气质特点 | 默认明暗 |
| --- | --- | --- |
| `vercel` | 克制黑白锐利线条（默认） | 浅色 |
| `apple` | 冷静中性留白与克制墨色 | 浅色 |
| `claude` | 暖色纸面与赤陶点缀 | 浅色 |
| `airbnb` | 明朗白底与亲和珊瑚红 | 浅色 |
| `supabase` | 炭黑研发底色与翡翠绿强调 | 深色 |
| `wise` | 高对比度金融清晰配色 | 浅色 |
| `ibm` | 规整企业栅格与冷调蓝墨 | 浅色 |
| `clickhouse` | 深曜技术风与琥珀高亮 | 深色 |
| `posthog` | 务实文档风与暖色点缀 | 浅色 |
| `resend` | 极简暗色工作室与细边框 | 深色 |

在项目根目录查看或切换预设：

```sh
pnpm run design:use --list --curated
pnpm run design:use -- claude --mode system
pnpm run design:compile -- --dry-run
```

旧版预设名通过 `src/theme.ts` 中的 `LEGACY_PRESET_ALIASES` 继续兼容。

## 明暗极性与后台动态覆盖

- **单一极性开关**：`theme.mode`（`system | light | dark`）只控制 `<html>` 上的 `data-theme`，并通过 `a7s_theme_mode` 与 `a7s_theme_preset` Cookie 保持 SSR 与客户端一致。
- **语义色解耦**：主色 `--primary` 与 `--success`、`--warning`、`--destructive` 及图表色板分开管理，编译期校验 WCAG AA 对比度。
- **后台热切换**：在 `/admin/settings` 的**外观与 DESIGN.md** 分组中修改 `THEME_PRESET`，变更经 `starter_runtime_config` 下发（20 秒 TTL 缓存）。

> [!TIP]
> 在 CI 或离线环境中，给命令加上 `--offline`（如 `pnpm run design:use -- claude --offline`），直接读取本地内置的 10 套预设，不访问 `raw.githubusercontent.com`。

## 自托管 OFL 字体

10 个拉丁 WOFF2 字体文件保存在 `src/assets/fonts/`，对应的 SIL OFL 许可文本保存在 `src/assets/fonts/LICENSES/`，经 `src/styles/fonts.css` 由 Vite 打包并附加内容哈希：

| 字体家族 | 字重与样式 | 文件 |
| --- | --- | --- |
| Geist / Geist Mono | 无衬线与等宽 | `geist-latin.woff2`、`geist-mono-latin.woff2` |
| Inter | 可变无衬线 | `inter-latin.woff2` |
| Plus Jakarta Sans | 几何无衬线 | `plus-jakarta-latin.woff2` |
| IBM Plex Sans / Mono | 400 与 500 等宽 | `ibm-plex-sans-latin.woff2`、`ibm-plex-mono-{400,500}-latin.woff2` |
| Newsreader | 常规与斜体衬线 | `newsreader-latin.woff2`、`newsreader-italic-latin.woff2` |
| JetBrains Mono | 代码等宽 | `jetbrains-mono-latin.woff2` |

> [!WARNING]
> 升级字体时务必用 `cp` 或 `fs.copyFileSync` 按字节原样拷贝 `.woff2`、`LICENSES/` 与 `src/styles/fonts.css`，切勿让文本编辑器或按行合并工具改动二进制字体文件。

## 替换首页图片、Logo 与新增多语言

- **换首页图片与 Logo**：新站替换 `public/favicon.svg` 会同步更新浏览器标签图标与全站默认页面标志；老站若没有 `public/favicon.svg` 则保持原有标志不变；如在 `/admin/settings` 配置了 `BRAND_LOGO_URL`，页面标志优先以后台配置为准。自定义首页图片放进 `public/`，在 `site.config.json` 修改 `seo.siteName` 与分享封面 `seo.ogImage`，首屏版式直接编辑 `src/routes/index.tsx` 或 `src/components/ProductHeroVisual.tsx`。
- **新增与修改多语言**：内置 8 套语言（`en/zh/ja/ko/de/fr/es/pt`）可直接编辑 `src/i18n/<lang>.ts` 等词典修改文案；如果要新增第 9 种语言，需补齐约 33 个文件（路由、词典、法律页、营销与账户文案等），改完后运行 `pnpm run typecheck` 逐项查缺。
