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
title: "Themes, DESIGN.md & lokale OFL-Schriften"
nav_label: "Themes & DESIGN.md"
summary: "Kompiliere 10 kuratierte MIT-Presets oder einen 82-Einträge-Katalog offline zu CSS-Tokens mit SSR-flackerfreiem Wechsel und selbst gehosteten OFL-WOFF2-Schriften."
hero_alt: "A7s Builder Themengalerie mit 10 kuratierten MIT-Presets in Hell- und Dunkelmodus."
---

Jedes **A7s Builder**-Projekt enthält einen Offline-Compiler für `DESIGN.md`, **10 kuratierte MIT-Presets**, einen **82-Einträge-MIT-Katalog** und **10 selbst gehostete SIL-OFL-WOFF2-Dateien** ohne externe Schrift-CDNs.

## Kompilierungsablauf

```mermaid
flowchart LR
  A["DESIGN.md Preset"] --> B["design-compiler.mjs"]
  B --> C["src/styles/design-tokens.css"]
  C --> D["SSR html[data-theme]"]
  D --> E["Frontend & /admin"]
```

![Vier kuratierte A7s Builder Presets auf identischen UI-Komponenten](/docs/assets/docs/themes-design-md/theme-morphing-4up.webp)

| Phase | Datei oder Befehl | Ergebnis |
| --- | --- | --- |
| Preset-Quelle | `scripts/design-curated/<slug>/DESIGN.md` | MIT-Spezifikation ohne Netzabruf |
| CLI-Wechsel | `pnpm run design:use -- <slug>` | Schreibt `DESIGN.md`, kompiliert Tokens, aktualisiert `site.config.json` |
| Compiler | `pnpm run design:compile` | Erzeugt `src/styles/design-tokens.css` offline |
| Flackerfrei | `src/theme.ts` (`buildThemeBootstrapScript`) | Setzt `html[data-theme]` vor dem ersten Paint |

## Zehn kuratierte Presets

| Slug | Charakter | Standardmodus |
| --- | --- | --- |
| `vercel` | Präzises Monochrom (Standard) | Hell |
| `apple` | Ruhige neutrale Flächen mit klarer Typografie | Hell |
| `claude` | Warmes Papier mit Terrakotta-Akzent | Hell |
| `airbnb` | Klare Weißflächen mit Koralle | Hell |
| `supabase` | Dunkles Anthrazit mit Smaragdgrün | Dunkel |
| `wise` | Kontrastreiche Fintech-Farben | Hell |
| `ibm` | Strukturiertes Raster mit kühlem Blau | Hell |
| `clickhouse` | Technisches Dunkel mit Bernstein | Dunkel |
| `posthog` | Sachlicher Dokumentationsstil | Hell |
| `resend` | Minimalistisches Studio-Dunkel | Dunkel |

```sh
pnpm run design:use --list --curated
pnpm run design:use -- claude --mode system
pnpm run design:compile -- --dry-run
```

Ältere Preset-Namen bleiben über `LEGACY_PRESET_ALIASES` in `src/theme.ts` kompatibel.

## Polarität, Tokens & Laufzeit-Änderung

- **Einzelnes Attribut**: `theme.mode` (`system | light | dark`) steuert genau ein `data-theme`-Attribut auf `<html>` und wird per `a7s_theme_mode` / `a7s_theme_preset` synchronisiert.
- **Entkoppelte Statusfarben**: `--primary` bleibt von `--success`, `--warning` und `--destructive` getrennt und wird auf WCAG-AA-Kontrast geprüft.
- **Admin-Override**: `THEME_PRESET` lässt sich unter `/admin/settings` (**Appearance & DESIGN.md**) ändern und wirkt über `starter_runtime_config` mit 20 Sekunden TTL.

> [!TIP]
> Mit `--offline` greift `pnpm run design:use` ausschließlich auf die 10 lokal gebündelten Presets zu.

## Selbst gehostete OFL-Schriften

Alle 10 WOFF2-Dateien liegen in `src/assets/fonts/` samt Lizenztexten in `src/assets/fonts/LICENSES/` und werden über `src/styles/fonts.css` mit Hash ausgeliefert.

| Familie | Schnitt | Datei |
| --- | --- | --- |
| Geist / Geist Mono | Sans & Mono | `geist-latin.woff2`, `geist-mono-latin.woff2` |
| Inter | Variable Sans | `inter-latin.woff2` |
| Plus Jakarta Sans | Geometrische Sans | `plus-jakarta-latin.woff2` |
| IBM Plex Sans / Mono | 400 & 500 Mono | `ibm-plex-sans-latin.woff2`, `ibm-plex-mono-{400,500}-latin.woff2` |
| Newsreader | Regular & Kursiv | `newsreader-latin.woff2`, `newsreader-italic-latin.woff2` |
| JetBrains Mono | Code-Mono | `jetbrains-mono-latin.woff2` |

> [!WARNING]
> Kopiere `.woff2`-Dateien bei Upgrades immer bytegenau per `cp` oder `fs.copyFileSync` zusammen mit `LICENSES/` und `src/styles/fonts.css`, niemals über Texteditoren oder Zeilen-Merges.

## Startseiten-Bilder, Logo und weitere Sprachen anpassen

- **Startseiten-Bilder und Logo**: Bei neuen Websites aktualisiert das Ersetzen von `public/favicon.svg` sowohl das Tab-Icon als auch das Standard-Logo (ältere Websites ohne `public/favicon.svg` behalten ihre bisherige Anzeige); ist `BRAND_LOGO_URL` unter `/admin/settings` gesetzt, hat diese Einstellung Vorrang. Eigene Bilder gehören in `public/`, `seo.siteName` und `seo.ogImage` in `site.config.json`, Hero-Bereiche in `src/routes/index.tsx` oder `src/components/ProductHeroVisual.tsx`.
- **Sprachen bearbeiten oder ergänzen**: Die 8 integrierten Sprachen lassen sich direkt in `src/i18n/<lang>.ts` und den Modulwörterbüchern anpassen. Eine 9. Sprache erfordert Ergänzungen in rund 33 Dateien (Routen, Wörterbücher, Rechtstexte, Marketing, Konto); `pnpm run typecheck` zeigt fehlende Einträge an.
