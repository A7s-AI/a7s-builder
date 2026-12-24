# A7s Builder website

This package builds the eight-language homepage with three login-free interactive product examples (Animated MV Studio, Creator Offer Builder, and Store Reconciliation) and canonical `/start.md` on [builder.a7s.ai](https://builder.a7s.ai/). English is served directly at `/` (with automatic `Accept-Language` negotiation for first-time visitors and a lightweight `a7s_builder_lang` preference cookie when switching languages); legacy `/en/` and `/en/guide/` URLs permanently redirect (`308`) to `/` and `/#start`, while `/:lang/guide/` redirects (`308`) to `/:lang/#start` and bare `/guide/` negotiates (`302`) to the matching locale `#start`. Generated products use the separate `template/` tree.

## Preview and verify

Use a Node.js version supported by `package.json` and the pinned pnpm. From `website/`, run:

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm test:e2e
```

The browser suite uses a local Playwright Chromium installation and starts its own preview server. Set `BUILDER_SITE_PORT` to override the isolated local test port.

## Build & content notes

- `pnpm generate` copies the repository root `START.md` into `public/start.md` and renders all eight locales (`en`, `zh`, `ja`, `ko`, `de`, `es`, `fr`, `pt`) along with content-addressed CSS, JS, fonts, WebP stills, H.264/AAC MP4 clips (`preload="none"`), Excel workbooks, and OpenGraph assets.
- Edit copy in `content/<locale>.mjs`. Each homepage prompt uses the same canonical `/start.md` URL.
- `engineering.mjs` renders the six engineering examples with file references, the source guide and a responsive comparison table. Keep the two README tables aligned. `home.mjs` renders the three login-free interactive product examples, credit ledger receipts, and channel funnel numbers. `client.js` switches the prebuilt examples, loads MP4 clips strictly on demand, computes all 8 creator offer combinations, renders a brand-view modal preview plus standalone offline HTML export, and drives the 6-sheet reconciliation workbook view. The stage filters show the first 5, 9, 11 or all 16 entries in the capability list.
- The founder supplied the Raphael AI monthly user count and shared architecture statement. Keep that note separate from the sample examples. The small portrait in `assets/raphael.webp` comes from the public Raphael AI header. The site serves it locally.
- `GET /start.md` always serves `200 OK` with `Content-Type: text/markdown; charset=utf-8` and never redirects on `Accept-Language`. `GET /START.md` returns `308 Permanent Redirect` to `/start.md`.
- `pnpm generate` also packs the commit being built into `public/download/a7s-builder-v<version>.tar.gz` and the same bytes at the fixed address `a7s-builder-latest.tar.gz` (served with `no-store`, so a new release is live at once). Nothing is committed: `scripts/release/source-archive.mjs` reads the files from Git, so one tag always gives the same tar. The three large sample files sit under `public/download/samples/<sha256>/`, an address that only changes with their content, and are downloaded by the generator only when a chosen feature needs them. Each deployment serves the archive of its own version only.
- `pnpm social` regenerates the checked-in OpenGraph covers (`assets/social/home-*.jpg`) offline.
- The default build only binds `ASSETS`. An optional A7s Analytics integration uses first-party proxy and server-side collection bindings. Keep their values outside source control.
- License: Free and open source under the MIT License · Author: A7s AI (`builder@a7s.ai`).

## 中文维护说明

这里是 [A7s Builder 官网](https://builder.a7s.ai/zh/) 的独立源码。页面中的三个互动产品案例（动画 MV 工作室、视频博主报价助手、电商对账助手）、积分小票与渠道数据均为免登录预制示例。Builder 自有代码已按 MIT 协议免费开源。八种语言共用唯一英文启动文档 `/start.md`。

安装依赖后，在本目录依次运行 `pnpm test`、`pnpm build`、`pnpm check:deploy` 与 `pnpm test:e2e`，检查静态页面、Worker、八语布局、交互与无障碍。运行浏览器测试前，先关闭当前工作区手动启动的 Vite 预览服务。

## First-screen release check

Run `pnpm test:first-screen` from this directory with Chromium installed and full Git history available. The check renders the public v1.4.1 tree and the generated homepage in the same browser at 1440×900 and 390×844 in both themes for all eight languages. It compares visible element bounds and text, the exact instruction copied to the clipboard, and full viewport PNGs. A second reference capture uses only the pinned v1.4.2 responsive poster bytes on the original video element. Neither comparison masks any area of the viewport. The command prints the temporary directory containing PNGs and a JSON report.

The root `pnpm release:check` runs this after both generated project checks. The release workflow checks the resolved tag commit before publication and requires the same commit when publishing.
