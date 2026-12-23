---
slug: themes-design-md
order: 20
group: core
since: v1.0.0
updated: v1.3.0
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
title: "Themes, DESIGN.md & Self-Hosted Fonts"
nav_label: "Themes & DESIGN.md"
summary: "Compile 10 curated zero-purple MIT presets or an 82-entry DESIGN.md catalog offline into CSS tokens with SSR zero-FOUC switching and self-hosted OFL WOFF2 fonts."
hero_alt: "A7s Builder theme gallery showing 10 curated MIT zero-purple presets across light and dark polarities."
---

Every **A7s Builder** project ships with an offline `DESIGN.md` compiler, **10 curated pure-MIT presets**, an **82-entry MIT catalog**, and **10 self-hosted SIL OFL WOFF2 font files** so your product never calls Google Fonts or third-party font CDNs.

## Compilation Pipeline

```mermaid
flowchart LR
  A["DESIGN.md preset"] --> B["design-compiler.mjs"]
  B --> C["src/styles/design-tokens.css"]
  C --> D["SSR html[data-theme]"]
  D --> E["Storefront + /admin"]
```

![Four curated A7s Builder theme presets morphed across identical components](/docs/assets/docs/themes-design-md/theme-morphing-4up.webp)

| Stage | File or Command | Output |
| --- | --- | --- |
| Curated source | `scripts/design-curated/<slug>/DESIGN.md` | Pure-MIT visual spec (no network fetch) |
| CLI switcher | `pnpm run design:use -- <slug>` | Writes `DESIGN.md`, compiles tokens, updates `site.config.json` |
| Compiler | `pnpm run design:compile` | Generates `src/styles/design-tokens.css` offline |
| Polarity boot | `buildThemeBootstrapScript` in `src/theme.ts` | Applies `html[data-theme]` before first paint (zero FOUC) |

## Ten Curated Zero-Purple Presets

| Preset slug | Character | Default polarity |
| --- | --- | --- |
| `vercel` | Crisp monochrome precision (default) | Light |
| `apple` | Editorial light neutrals with restrained ink | Light |
| `claude` | Warm paper surface with terracotta accents | Light |
| `airbnb` | Approachable editorial coral on clean white | Light |
| `supabase` | Developer charcoal with emerald accents | Dark |
| `wise` | High-contrast lime and forest fintech clarity | Light |
| `ibm` | Structured enterprise grid with cool blue ink | Light |
| `clickhouse` | Technical obsidian with amber highlights | Dark |
| `posthog` | Pragmatic documentation tones with warm accents | Light |
| `resend` | Minimal obsidian studio with crisp hairlines | Dark |

Switch presets from your project root or inspect all **82 catalog entries**:

```sh
pnpm run design:use --list --curated
pnpm run design:use -- claude --mode system
pnpm run design:compile -- --dry-run
```

Legacy preset names continue to resolve cleanly through `LEGACY_PRESET_ALIASES` in `src/theme.ts`.

## Polarity, Tokens & Runtime Override

- **Single polarity attribute**: `theme.mode` (`system | light | dark`) writes a single `data-theme` attribute on `<html>`, persisted via `a7s_theme_mode` and `a7s_theme_preset` cookies.
- **Decoupled semantic inks**: `--primary` stays separate from `--success`, `--warning`, `--destructive`, and chart palettes with WCAG AA contrast checks inside the compiler.
- **Live Admin override**: Change `THEME_PRESET` in `/admin/settings` under **Appearance & DESIGN.md**; updates propagate through `starter_runtime_config` with a 20-second TTL cache.

> [!TIP]
> Pass `--offline` to `pnpm run design:use -- <slug> --offline` in CI or air-gapped environments to use the 10 bundled presets without hitting `raw.githubusercontent.com`.

## Self-Hosted OFL Fonts

All font binaries live inside `src/assets/fonts/` with matching license texts in `src/assets/fonts/LICENSES/` and are declared via Vite imports in `src/styles/fonts.css`:

| Family | Weight / Style | Binary |
| --- | --- | --- |
| Geist / Geist Mono | Sans & Mono | `geist-latin.woff2`, `geist-mono-latin.woff2` |
| Inter | Variable Sans | `inter-latin.woff2` |
| Plus Jakarta Sans | Geometric Sans | `plus-jakarta-latin.woff2` |
| IBM Plex Sans / Mono | 400 & 500 Mono | `ibm-plex-sans-latin.woff2`, `ibm-plex-mono-{400,500}-latin.woff2` |
| Newsreader | Regular & Italic | `newsreader-latin.woff2`, `newsreader-italic-latin.woff2` |
| JetBrains Mono | Code Mono | `jetbrains-mono-latin.woff2` |

> [!WARNING]
> When upgrading fonts across project versions, always copy `.woff2` files byte-for-byte with `cp` or `fs.copyFileSync` alongside `LICENSES/` and `src/styles/fonts.css`. Never run binary fonts through text editors or line-based merges.

## Replace Homepage Images, Logo & Add Languages

- **Homepage images and logo**: On new sites, replacing `public/favicon.svg` updates both the browser tab icon and the default brand mark across pages; legacy sites without `public/favicon.svg` keep their existing mark; if `BRAND_LOGO_URL` is set in `/admin/settings`, that setting takes precedence. Place custom images in `public/`, update `seo.siteName` and `seo.ogImage` in `site.config.json`, and edit `src/routes/index.tsx` or `src/components/ProductHeroVisual.tsx` for hero visuals.
- **Add or edit languages**: The 8 built-in locales (`en/zh/ja/ko/de/fr/es/pt`) can be edited directly in `src/i18n/<lang>.ts` and module dictionaries. Adding a 9th language requires updating roughly 33 files across routes, dictionaries, legal pages, marketing, and account copy; run `pnpm run typecheck` to find every missing entry.
