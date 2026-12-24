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
title: "Temas, DESIGN.md e fontes OFL locais"
nav_label: "Temas & DESIGN.md"
summary: "Compile 10 presets MIT ou um catálogo de 82 entradas offline em tokens CSS, com troca SSR sem flash e fontes OFL WOFF2 auto-hospedadas."
hero_alt: "Galeria de temas do A7s Builder com 10 presets MIT nos modos claro e escuro."
---

Todo projeto **A7s Builder** traz um compilador offline de `DESIGN.md`, **10 presets MIT selecionados**, um **catálogo MIT com 82 entradas** e **10 arquivos WOFF2 SIL OFL auto-hospedados**, sem depender de Google Fonts ou CDNs externos.

## Fluxo de compilação

```mermaid
flowchart LR
  A["Preset DESIGN.md"] --> B["design-compiler.mjs"]
  B --> C["src/styles/design-tokens.css"]
  C --> D["SSR html[data-theme]"]
  D --> E["Site e /admin"]
```

![Quatro presets do A7s Builder aplicados aos mesmos componentes](/docs/assets/docs/themes-design-md/theme-morphing-4up.webp)

| Etapa | Arquivo ou comando | Saída |
| --- | --- | --- |
| Preset local | `scripts/design-curated/<slug>/DESIGN.md` | Especificação MIT sem rede |
| Troca CLI | `pnpm run design:use -- <slug>` | Grava `DESIGN.md`, compila tokens e atualiza `site.config.json` |
| Compilador | `pnpm run design:compile` | Gera `src/styles/design-tokens.css` offline |
| Sem flash | `src/theme.ts` (`buildThemeBootstrapScript`) | Aplica `html[data-theme]` antes da primeira pintura |

## Dez presets selecionados

| Slug | Estilo | Polaridade padrão |
| --- | --- | --- |
| `vercel` | Monocromático preciso (padrão) | Claro |
| `apple` | Neutros editoriais equilibrados | Claro |
| `claude` | Papel quente com terracota | Claro |
| `airbnb` | Branco limpo com coral | Claro |
| `supabase` | Carvão técnico com esmeralda | Escuro |
| `wise` | Alto contraste fintech | Claro |
| `ibm` | Grade estruturada com azul frio | Claro |
| `clickhouse` | Escuro técnico com âmbar | Escuro |
| `posthog` | Visual prático de documentação | Claro |
| `resend` | Estúdio escuro minimalista | Escuro |

```sh
pnpm run design:use --list --curated
pnpm run design:use -- claude --mode system
pnpm run design:compile -- --dry-run
```

Nomes antigos continuam compatíveis via `LEGACY_PRESET_ALIASES` em `src/theme.ts`.

## Polaridade, tokens e ajuste no painel

- **Atributo único**: `theme.mode` (`system | light | dark`) atualiza `data-theme` em `<html>` com sincronia via `a7s_theme_mode` e `a7s_theme_preset`.
- **Cores semânticas isoladas**: `--primary` fica separado de `--success`, `--warning` e `--destructive`, validado em contraste WCAG AA.
- **Alteração em execução**: ajuste `THEME_PRESET` em `/admin/settings` (**Appearance & DESIGN.md**); a mudança propaga via `starter_runtime_config` com TTL de 20 segundos.

> [!TIP]
> Use `--offline` em CI ou ambientes isolados para carregar apenas os 10 presets empacotados localmente.

## Fontes OFL auto-hospedadas

Os 10 arquivos WOFF2 ficam em `src/assets/fonts/` com licenças em `src/assets/fonts/LICENSES/`, importados pelo Vite via `src/styles/fonts.css`.

| Família | Peso / Estilo | Arquivo |
| --- | --- | --- |
| Geist / Geist Mono | Sans e Mono | `geist-latin.woff2`, `geist-mono-latin.woff2` |
| Inter | Sans variável | `inter-latin.woff2` |
| Plus Jakarta Sans | Sans geométrica | `plus-jakarta-latin.woff2` |
| IBM Plex Sans / Mono | 400 e 500 Mono | `ibm-plex-sans-latin.woff2`, `ibm-plex-mono-{400,500}-latin.woff2` |
| Newsreader | Regular e itálico | `newsreader-latin.woff2`, `newsreader-italic-latin.woff2` |
| JetBrains Mono | Código Mono | `jetbrains-mono-latin.woff2` |

> [!WARNING]
> Ao atualizar fontes, copie os `.woff2` byte a byte com `cp` ou `fs.copyFileSync` junto de `LICENSES/` e `src/styles/fonts.css`, nunca via editores de texto.

## Trocar imagens da página inicial, logo e adicionar idiomas

- **Imagens da página inicial e logo**: em sites novos, substituir `public/favicon.svg` atualiza o ícone da aba e o logo padrão das páginas (sites legados sem `public/favicon.svg` mantêm a marca anterior); se `BRAND_LOGO_URL` estiver configurado em `/admin/settings`, ele tem prioridade. Salve imagens em `public/`, atualize `seo.siteName` e `seo.ogImage` em `site.config.json` e edite `src/routes/index.tsx` ou `src/components/ProductHeroVisual.tsx`.
- **Editar ou adicionar idiomas**: os 8 idiomas integrados podem ser editados diretamente em `src/i18n/<lang>.ts` e nos dicionários dos módulos. Adicionar um 9º idioma exige atualizar cerca de 33 arquivos (rotas, dicionários, páginas legais, marketing e conta); execute `pnpm run typecheck` para encontrar o que faltar.
