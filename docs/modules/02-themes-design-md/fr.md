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
title: "Thèmes, DESIGN.md et polices OFL locales"
nav_label: "Thèmes & DESIGN.md"
summary: "Compilez 10 préréglages MIT ou un catalogue de 82 entrées hors ligne en jetons CSS, avec bascule SSR sans flash et polices OFL WOFF2 auto-hébergées."
hero_alt: "Galerie de thèmes A7s Builder présentant 10 préréglages MIT en modes clair et sombre."
---

Chaque projet **A7s Builder** intègre un compilateur `DESIGN.md` hors ligne, **10 préréglages MIT**, un **catalogue MIT de 82 entrées** et **10 fichiers WOFF2 SIL OFL auto-hébergés**, sans aucun appel vers Google Fonts ni CDN tiers.

## Pipeline de compilation

```mermaid
flowchart LR
  A["Préréglage DESIGN.md"] --> B["design-compiler.mjs"]
  B --> C["src/styles/design-tokens.css"]
  C --> D["SSR html[data-theme]"]
  D --> E["Site et /admin"]
```

![Quatre préréglages A7s Builder appliqués aux mêmes composants](/docs/assets/docs/themes-design-md/theme-morphing-4up.webp)

| Étape | Fichier ou commande | Résultat |
| --- | --- | --- |
| Source locale | `scripts/design-curated/<slug>/DESIGN.md` | Spécification MIT sans accès réseau |
| CLI | `pnpm run design:use -- <slug>` | Écrit `DESIGN.md`, compile et met à jour `site.config.json` |
| Compilateur | `pnpm run design:compile` | Génère `src/styles/design-tokens.css` hors ligne |
| Sans flash | `src/theme.ts` (`buildThemeBootstrapScript`) | Définit `html[data-theme]` avant le premier rendu |

## Dix préréglages inclus

| Slug | Caractère | Polarité initiale |
| --- | --- | --- |
| `vercel` | Monochrome précis (par défaut) | Clair |
| `apple` | Neutres éditoriaux équilibrés | Clair |
| `claude` | Papier chaud et terre cuite | Clair |
| `airbnb` | Blanc net et corail accueillant | Clair |
| `supabase` | Charbon développeur et émeraude | Sombre |
| `wise` | Contraste élevé fintech | Clair |
| `ibm` | Grille structurée et bleu froid | Clair |
| `clickhouse` | Obsidienne technique et ambre | Sombre |
| `posthog` | Style documentation pragmatique | Clair |
| `resend` | Studio sombre minimaliste | Sombre |

```sh
pnpm run design:use --list --curated
pnpm run design:use -- claude --mode system
pnpm run design:compile -- --dry-run
```

Les anciens noms restent pris en charge via `LEGACY_PRESET_ALIASES` dans `src/theme.ts`.

## Polarité, jetons et surcharge en direct

- **Attribut unique** : `theme.mode` (`system | light | dark`) pilote `data-theme` sur `<html>` et synchronise `a7s_theme_mode` / `a7s_theme_preset`.
- **Couleurs sémantiques séparées** : `--primary` reste indépendant de `--success`, `--warning` et `--destructive` avec contrôle WCAG AA.
- **Surcharge Admin** : modifiez `THEME_PRESET` dans `/admin/settings` (**Appearance & DESIGN.md**) ; la valeur passe par `starter_runtime_config` (TTL 20 s).

> [!TIP]
> Ajoutez `--offline` en CI pour n’utiliser que les 10 préréglages embarqués localement.

## Polices OFL auto-hébergées

Les 10 fichiers WOFF2 résident dans `src/assets/fonts/` avec leurs licences dans `src/assets/fonts/LICENSES/`, chargés par Vite via `src/styles/fonts.css`.

| Famille | Graisse / Style | Fichier |
| --- | --- | --- |
| Geist / Geist Mono | Sans et Mono | `geist-latin.woff2`, `geist-mono-latin.woff2` |
| Inter | Sans variable | `inter-latin.woff2` |
| Plus Jakarta Sans | Sans géométrique | `plus-jakarta-latin.woff2` |
| IBM Plex Sans / Mono | 400 et 500 Mono | `ibm-plex-sans-latin.woff2`, `ibm-plex-mono-{400,500}-latin.woff2` |
| Newsreader | Regular et italique | `newsreader-latin.woff2`, `newsreader-italic-latin.woff2` |
| JetBrains Mono | Code Mono | `jetbrains-mono-latin.woff2` |

> [!WARNING]
> Lors des mises à jour, copiez toujours les fichiers `.woff2` octet par octet avec `cp` ou `fs.copyFileSync` ainsi que `LICENSES/` et `src/styles/fonts.css`.

## Remplacer les images d’accueil, le logo et ajouter des langues

- **Images d’accueil et logo** : sur les nouveaux sites, remplacer `public/favicon.svg` met à jour l’icône d’onglet et le logo par défaut (les anciens sites sans `public/favicon.svg` conservent leur marque d’origine) ; si `BRAND_LOGO_URL` est défini dans `/admin/settings`, ce réglage prévaut. Placez vos visuels dans `public/`, mettez à jour `seo.siteName` et `seo.ogImage` dans `site.config.json`, et éditez `src/routes/index.tsx` ou `src/components/ProductHeroVisual.tsx`.
- **Modifier ou ajouter des langues** : les 8 langues intégrées se modifient directement dans `src/i18n/<lang>.ts` et les dictionnaires des modules. Ajouter une 9e langue impose de compléter environ 33 fichiers (routes, dictionnaires, mentions légales, marketing, compte) ; lancez `pnpm run typecheck` pour repérer chaque manque.
