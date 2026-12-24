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
title: "Temas, DESIGN.md y fuentes OFL propias"
nav_label: "Temas & DESIGN.md"
summary: "Compila 10 presets MIT seleccionados o un catálogo de 82 entradas offline a tokens CSS con cambio SSR sin parpadeos y fuentes OFL WOFF2 autohospedadas."
hero_alt: "Galería de temas de A7s Builder con 10 presets MIT en modo claro y oscuro."
---

Cada proyecto de **A7s Builder** incluye un compilador offline para `DESIGN.md`, **10 presets MIT seleccionados**, un **catálogo MIT de 82 entradas** y **10 fuentes SIL OFL WOFF2 autohospedadas**, sin llamadas a Google Fonts ni CDNs externos.

## Flujo de compilación

```mermaid
flowchart LR
  A["Preset DESIGN.md"] --> B["design-compiler.mjs"]
  B --> C["src/styles/design-tokens.css"]
  C --> D["SSR html[data-theme]"]
  D --> E["Sitio y /admin"]
```

![Cuatro presets de A7s Builder aplicados sobre los mismos componentes](/docs/assets/docs/themes-design-md/theme-morphing-4up.webp)

| Etapa | Archivo o comando | Resultado |
| --- | --- | --- |
| Preset local | `scripts/design-curated/<slug>/DESIGN.md` | Especificación MIT sin red |
| Cambio CLI | `pnpm run design:use -- <slug>` | Escribe `DESIGN.md`, compila tokens y actualiza `site.config.json` |
| Compilador | `pnpm run design:compile` | Genera `src/styles/design-tokens.css` offline |
| Sin parpadeo | `src/theme.ts` (`buildThemeBootstrapScript`) | Aplica `html[data-theme]` antes del primer pintado |

## Diez presets seleccionados

| Slug | Estilo | Polaridad base |
| --- | --- | --- |
| `vercel` | Monocromo preciso (por defecto) | Claro |
| `apple` | Neutros editoriales y aire generoso | Claro |
| `claude` | Papel cálido con acentos terracota | Claro |
| `airbnb` | Blanco limpio con coral cercano | Claro |
| `supabase` | Carbón técnico con esmeralda | Oscuro |
| `wise` | Alto contraste fintech | Claro |
| `ibm` | Retícula ordenada con azul frío | Claro |
| `clickhouse` | Oscuro técnico con ámbar | Oscuro |
| `posthog` | Estética práctica de documentación | Claro |
| `resend` | Estudio oscuro minimalista | Oscuro |

```sh
pnpm run design:use --list --curated
pnpm run design:use -- claude --mode system
pnpm run design:compile -- --dry-run
```

Los alias anteriores siguen funcionando mediante `LEGACY_PRESET_ALIASES` en `src/theme.ts`.

## Polaridad, tokens y cambios en vivo

- **Atributo único**: `theme.mode` (`system | light | dark`) gestiona un único `data-theme` en `<html>` mediante `a7s_theme_mode` y `a7s_theme_preset`.
- **Tonos semánticos separados**: `--primary` se mantiene desacoplado de `--success`, `--warning` y `--destructive`, con verificación WCAG AA.
- **Cambio desde administración**: edita `THEME_PRESET` en `/admin/settings` (**Appearance & DESIGN.md**); se propaga vía `starter_runtime_config` con TTL de 20 segundos.

> [!TIP]
> Añade `--offline` en CI o entornos sin red para usar exclusivamente los 10 presets incluidos localmente.

## Fuentes OFL autohospedadas

Los 10 archivos WOFF2 viven en `src/assets/fonts/` con sus licencias en `src/assets/fonts/LICENSES/`, importados por Vite desde `src/styles/fonts.css`.

| Familia | Peso / Estilo | Archivo |
| --- | --- | --- |
| Geist / Geist Mono | Sans y Mono | `geist-latin.woff2`, `geist-mono-latin.woff2` |
| Inter | Sans variable | `inter-latin.woff2` |
| Plus Jakarta Sans | Sans geométrica | `plus-jakarta-latin.woff2` |
| IBM Plex Sans / Mono | 400 y 500 Mono | `ibm-plex-sans-latin.woff2`, `ibm-plex-mono-{400,500}-latin.woff2` |
| Newsreader | Regular e itálica | `newsreader-latin.woff2`, `newsreader-italic-latin.woff2` |
| JetBrains Mono | Código Mono | `jetbrains-mono-latin.woff2` |

> [!WARNING]
> Al actualizar fuentes, copia los `.woff2` byte a byte con `cp` o `fs.copyFileSync` junto a `LICENSES/` y `src/styles/fonts.css`. No uses editores de texto ni fusiones por línea.

## Cambiar imágenes de portada, logo y añadir idiomas

- **Imágenes de portada y logo**: En sitios nuevos, reemplazar `public/favicon.svg` actualiza tanto el icono de pestaña como el logotipo predeterminado (los sitios anteriores sin `public/favicon.svg` conservan su marca previa); si configuras `BRAND_LOGO_URL` en `/admin/settings`, esa URL tiene prioridad. Guarda tus imágenes en `public/`, actualiza `seo.siteName` y `seo.ogImage` en `site.config.json` y edita `src/routes/index.tsx` o `src/components/ProductHeroVisual.tsx`.
- **Editar o añadir idiomas**: Los 8 idiomas integrados se editan directamente en `src/i18n/<lang>.ts` y diccionarios de módulos. Añadir un noveno idioma requiere completar unos 33 archivos (rutas, diccionarios, páginas legales, marketing y cuenta); ejecuta `pnpm run typecheck` para localizar lo que falte.
