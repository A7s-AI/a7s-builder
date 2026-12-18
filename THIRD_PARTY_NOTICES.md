# Third-Party Notices & Attributions

**A7s Builder** is licensed under the [MIT License](LICENSE) (`Copyright (c) 2026 A7s AI`, contact: `builder@a7s.ai`).

This repository and its generated projects include or reference the following third-party open-source assets, fonts, voices, container system packages, and upstream software packages.

## Optional sign-in service

- **Google Identity Services** — Sites opting into Google One Tap load the [Google-hosted JavaScript client](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) on the sign-in form. The client and Google branding are served by Google and are not redistributed in this repository.

## Fonts (SIL OFL-1.1)

- **Inter** — Designed by Rasmus Andersson. Licensed under the [SIL Open Font License 1.1](https://scripts.sil.org/OFL).
- **Newsreader** — Designed by Production Type. Licensed under the [SIL Open Font License 1.1](https://scripts.sil.org/OFL).
- **Geist & Geist Mono** — Copyright 2024 The Geist Project Authors (`https://github.com/vercel/geist-font`). Licensed under the [SIL Open Font License 1.1](https://scripts.sil.org/OFL).
- **Plus Jakarta Sans** — Copyright 2020 The Plus Jakarta Sans Project Authors (`https://github.com/tokotype/PlusJakartaSans`). Licensed under the [SIL Open Font License 1.1](https://scripts.sil.org/OFL).
- **IBM Plex Sans** — Copyright 2019 IBM Corp. All rights reserved. Licensed under the [SIL Open Font License 1.1](https://scripts.sil.org/OFL).
- **IBM Plex Mono** — Copyright 2017 IBM Corp. All rights reserved. Licensed under the [SIL Open Font License 1.1](https://scripts.sil.org/OFL).
- **JetBrains Mono** — Copyright 2020 The JetBrains Mono Project Authors (`https://github.com/JetBrains/JetBrainsMono`). Licensed under the [SIL Open Font License 1.1](https://scripts.sil.org/OFL).
- **Bundled WOFF2 Redistribution Notice**: Latin-subset WOFF2 binaries (obtained from pinned Fontsource OFL-1.1 distributions) and their complete license texts are redistributed under `template/src/assets/fonts/` and `template/src/assets/fonts/LICENSES/` and are copied into generated applications under the same SIL Open Font License 1.1 terms. Every WOFF2 file is redistributed verbatim from the official Fontsource distribution alongside its corresponding original Fontsource OFL license text, with no font binary modifications made by this project.
- **Liberation Fonts (`fonts-liberation`)** & **Noto CJK Fonts (`fonts-noto-cjk`)** — Licensed under the [SIL Open Font License 1.1](https://scripts.sil.org/OFL). Installed inside the optional Cloudflare Containers video renderer image (`template/media/Dockerfile`) at container build time from Debian repositories; no font binaries are redistributed in this source repository.
- Note: Offline sample rendering (`scripts/render-sample.py`) is a maintainer-only script that rasterizes sample frames locally using Python **Pillow** (MIT-CMU License) and open-source system fonts (Inter / Liberation / DejaVu / Newsreader / **Noto Sans** under SIL OFL-1.1) without bundling or redistributing font binaries inside generated projects.

## Icons (ISC License)

- **Lucide** — Open-source icon set licensed under the [ISC License](https://github.com/lucide-icons/lucide/blob/main/LICENSE).

## Design System Catalog & Reference Specifications (MIT License)

- **VoltAgent `awesome-design-md`** (`https://github.com/VoltAgent/awesome-design-md`, MIT License, `Copyright (c) 2026 VoltAgent`) — A7s Builder includes a cleaned 82-entry pure-MIT metadata index (`template/scripts/design-catalog.json`) and 10 offline-bundled, MIT-licensed `DESIGN.md` design system analysis documents under `template/scripts/design-curated/` (`airbnb`, `apple`, `claude`, `clickhouse`, `ibm`, `posthog`, `resend`, `supabase`, `vercel`, `wise`).
- **On-Demand Remote Entries**: Additional MIT-licensed catalog entries fetched directly by end users via `pnpm design:use <slug>` are not redistributed inside this repository; non-MIT entries with redistribution restrictions are excluded from `design-catalog.json`.
- **Trademark & Original Branding Notice**: All third-party brand names, trademarks, logos, and proprietary font names referenced in `DESIGN.md` analyses belong exclusively to their respective owners; A7s Builder is not affiliated with, endorsed by, or sponsored by any analyzed brand. These documents provide visual design tokens and layout guidelines only — developers must replace **100%** of brand names, logos, domains, and copy with their own original brand identity.

## Brand Visuals, QR Assets, Website Showcase Media & Sample Data

- **Official Documentation Visuals & QR Asset** — Original assets created by and belonging to **A7s AI** (`Copyright (c) 2026 A7s AI`):
  - `docs/assets/hero-en-light.png`, `docs/assets/hero-en-dark.png`, `docs/assets/hero-zh-light.png`, and `docs/assets/hero-zh-dark.png` (official English & Chinese light/dark README homepage showcase captures);
  - `docs/assets/ai-liuxiaopai-qr.png` (official WeChat Mini Program QR code for the free "AI Liu Xiaopai" product advisor; reserved brand/operational asset belonging to A7s AI — not licensed for impersonation or unauthorized redistribution).
- **Official Website Brand Mark & OpenGraph Cards** — Original assets created by and belonging to **A7s AI** (`Copyright (c) 2026 A7s AI`), distributed under the repository MIT License:
  - `website/assets/mark.svg` (A7s Builder brand mark);
  - `website/assets/social/home-{de,en,es,fr,ja,ko,pt,zh}.jpg` (8 offline-rendered OpenGraph social share cards generated by `website/social.mjs`).
- **Website Interactive Case 1 — Animated MV Studio ("Next Stop, Childhood" / 《下一站，小时候》)** — Original 3D animated short film clips, storyboard stills, posters, and original instrumental audio track created by **A7s AI** (`Copyright (c) 2026 A7s AI`, zero third-party restricted commercial music), shipped in this repository for prebuilt website demonstration and build verification under the repository MIT License:
  - `website/assets/next-stop.mp4` and `website/assets/next-stop-vertical.mp4`;
  - `website/assets/poster.webp` and `website/assets/poster-vertical.webp`;
  - `website/assets/shot-1.webp`, `website/assets/shot-2.webp`, `website/assets/shot-3.webp`, and `website/assets/shot-4.webp`.
- **Website Interactive Cases 2 & 3 — Creator Offer Builder & Store Reconciliation Sample Data** — 100% fictional synthetic business sample data containing zero real personal, customer, or company records, created by **A7s AI** (`Copyright (c) 2026 A7s AI`) and provided under the repository MIT License:
  - `website/assets/reconciliation.xlsx` (6-sheet November store reconciliation sample workbook);
  - Interactive creator quote dataset and synthetic ledger/funnel examples in `website/content/{de,en,es,fr,ja,ko,pt,zh}.mjs`.
- **Founder Endorsement Visual** — `website/assets/raphael.webp` (Raphael AI portrait displayed with explicit founder authorization for the Raphael AI shared-architecture attribution note on the official website; remains the property of its respective owner and is not licensed for unrelated third-party reuse).
- **Official Sponsor Trademarks & Logos** — Displayed solely to identify official sponsors of A7s Builder on `builder.a7s.ai` (`website/sponsors.mjs`, `website/assets/sponsors/{bf16,waffo,dodo}.svg`, and metadata-stripped `website/assets/evolink-logo.png`); all trademarks, brand names, and logos remain the exclusive property of their respective owners and are **not** licensed under the repository MIT License for unrelated third-party use or endorsement:
  - **BF16.ai** (`website/assets/sponsors/bf16.svg`) — Official trademark/logo of BF16.ai (`https://bf16.ai`).
  - **EvoLink.AI** (`website/assets/evolink-logo.png`) — Official trademark/logo of EvoLink (`https://evolink.ai`).
  - **Waffo Pancake** (`website/assets/sponsors/waffo.svg`) — Official trademark/logo of Waffo (`https://waffo.ai`).
  - **Dodo Payments** (`website/assets/sponsors/dodo.svg`) — Official trademark/logo of Dodo Payments (`https://dodopayments.com`).
- **Focal Arc Sample Campaign** (`template/public/sample/`) — Original visuals, copy, subtitle text, and edits created for A7s Builder (`Copyright (c) 2026 A7s AI`), dedicated under **CC0 1.0 Universal** as detailed in [template/public/sample/MEDIA-LICENSE.txt](template/public/sample/MEDIA-LICENSE.txt).

## Synthetic Voice Attribution

- **Piper `en_US-ljspeech-medium`** — Offline narration in the prebuilt Focal Arc sample was rendered using Piper's `en_US-ljspeech-medium` voice model. Per its [model card](https://huggingface.co/rhasspy/piper-voices/blob/v1.0.0/en/en_US/ljspeech/medium/MODEL_CARD), the underlying [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/) is in the public domain. No voice model weights are bundled in this repository.

## Container Runtime System Packages (Optional `media` Module)

When building the optional Cloudflare Containers video rendering image (`template/media/Dockerfile`), the user's container build installs system packages directly from official Debian package repositories (not redistributed in this repository):

- **FFmpeg / ffprobe** — Licensed under LGPL-2.1+ / GPL-2+ (per Debian package build configuration).
- **`fonts-liberation`** & **`fonts-noto-cjk`** — Licensed under SIL Open Font License 1.1.

## Major Direct Open-Source Dependencies (Summary)

The table below summarizes the direct open-source packages declared in `template/package.json`, `website/package.json`, and optional modules (permissive licenses for runtime/build tooling, plus `MPL-2.0` for `@axe-core/playwright` used strictly in `website/` E2E accessibility tests). For the exhaustive resolved dependency tree including every transitive package, inspect `template/pnpm-lock.yaml`, `website/pnpm-lock.yaml`, and each package's `LICENSE` file in `node_modules/`.

| Package / Ecosystem | License | Upstream |
| --- | --- | --- |
| React & React DOM | MIT | https://react.dev |
| TanStack Router, TanStack Start & `@tanstack/router-generator` | MIT | https://tanstack.com/router |
| Vite & `@vitejs/plugin-react` | MIT | https://vite.dev |
| Cloudflare `cf` CLI (`cf@1.0.0`) | MIT OR Apache-2.0 | https://developers.cloudflare.com/cf/ |
| `@cloudflare/vite-plugin` | MIT | https://developers.cloudflare.com/workers/vite-plugin/ |
| `@waffo/pancake-ts` (optional Commerce module) | MIT | https://github.com/waffo-com/waffo-pancake-sdk-ts |
| `@biomejs/biome` | MIT OR Apache-2.0 | https://biomejs.dev |
| TypeScript | Apache-2.0 | https://www.typescriptlang.org |
| `@types/node`, `@types/react`, `@types/react-dom` | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| Playwright (`@playwright/test`) | Apache-2.0 | https://playwright.dev |
| `@axe-core/playwright` (`website/package.json` direct devDependency, E2E test-only) | MPL-2.0 | https://github.com/dequelabs/axe-core-npm |
| `@fontsource-variable/inter` & `@fontsource-variable/newsreader` | OFL-1.1 | https://fontsource.org |
| `lucide-static` | ISC | https://github.com/lucide-icons/lucide |
| `caniuse-lite` (browser support metadata) | CC-BY-4.0 | https://github.com/browserslist/caniuse-lite |
| Pillow (maintainer offline sample script `scripts/render-sample.py` only) | MIT-CMU | https://python-pillow.org |

### Development & Test-Only Weak-Copyleft Tooling

The following weak-copyleft components appear strictly as **development, local-simulation, build, or accessibility-testing dependencies** and are **never bundled into or distributed with generated application source code or production Workers**:

- **`@axe-core/playwright` / `axe-core`** (MPL-2.0) — `@axe-core/playwright` is a direct `devDependency` of `website/package.json` and pulls in `axe-core` as a transitive dev dependency; both are used exclusively in `website/` Playwright accessibility audits and never shipped to production Workers.
- **`lightningcss`** (MPL-2.0) — Transitive CSS bundler dependency used by Vite during build time.
- **`libvips` via `@img/sharp-*`** (LGPL-3.0-or-later) — Transitive native dependency of `miniflare` (used by `cf dev` local simulation only).

For complete dependency license details, inspect the resolved packages in `template/pnpm-lock.yaml`, `website/pnpm-lock.yaml`, and each package's `LICENSE` file in `node_modules/`.
