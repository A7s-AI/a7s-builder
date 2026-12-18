# Changelog

All notable user-visible changes to **A7s Builder** are documented in this file.

Format: [Semantic Versioning](https://semver.org/) · Release notes are generated from `.changesets/` cards via `pnpm release:prepare`.

## v1.1.4

Released 2026-12-18 · [Compare with v1.1.3](https://github.com/A7s-AI/a7s-builder/compare/v1.1.3...v1.1.4)

### Bug Fixes

- Chinese and French homepage prompts now separate the start guide URL from the following text with a space so copied links stay intact.

## v1.1.3

Released 2026-12-18 · [Compare with v1.1.2](https://github.com/A7s-AI/a7s-builder/compare/v1.1.2...v1.1.3)

### Bug Fixes

- Readers can move between marketing pages and blog posts without reloading the entire site. Browser history keeps the page, waitlist form, and search metadata in the language of the destination. Language redirects preserve repeated query parameters. Existing v1.1.0 sites can add marketing while keeping their custom routing code. Thanks @netlogs (#30).

## v1.1.2

Released 2026-12-17 · [Compare with v1.1.1](https://github.com/A7s-AI/a7s-builder/compare/v1.1.1...v1.1.2)

### Bug Fixes

- The A7s Builder website now fits product comparisons on small screens and keeps section links in view across all eight languages. Readers can compare starters without JavaScript, follow stable source links and copy all five Commerce release commands together. Existing projects need no changes.

## v1.1.1

Released 2026-12-17 · [Compare with v1.1.0](https://github.com/A7s-AI/a7s-builder/compare/v1.1.0...v1.1.1)

### Bug Fixes

- Marketing SSR tests now use directory junctions on Windows and skip only file symlink checks when Windows denies permission. This applies to new projects with marketing and to projects adding marketing for the first time. Running `--add marketing` again preserves the existing `tests/marketing/ssr-contracts.mjs`. Merge the changes from `modules/marketing/tests/marketing/ssr-contracts.mjs` into that file manually to adopt the fix. The file symlink exception is limited to Windows `EPERM` and `EACCES` errors. Thanks @jidekaixin2dian (#33).

### Documentation

- The A7s Builder site now explains billing safeguards, links to the source code and compares five paid starters in eight languages. The site, guides and generated interface use the A7s Builder and A7s Analytics names. Existing projects need no configuration or database changes for the new names.

## v1.1.0

Released 2026-12-16 · [Compare with v1.0.12](https://github.com/A7s-AI/a7s-builder/compare/v1.0.12...v1.1.0)

### Features

- Builders can keep Cloudflare email sign-in alone or add Google One Tap with step-by-step Google Cloud instructions in English and Chinese. One Tap is off by default. Existing Commerce projects keep email sign-in unchanged unless they opt in by merging the One Tap client, server and guide updates while keeping their own customizations, setting `STARTER_COMMERCE_GOOGLE_ONE_TAP=true` at build time and configuring `COMMERCE_GOOGLE_ID` (see `commerce/google-one-tap.md`). Thanks @netlogs (#24).
- Site owners can opt translated public pages into stable language paths with matching canonical links, language alternates and sitemap entries. Existing sites keep their current URLs by default. To opt in, generate a fresh reference site with the same modules and merge the routing, server, language selection and page metadata changes into your customized site. Adding marketing alone preserves older routing files. Set `seo.siteUrl` to the public origin and list only published translations in `seo.localePaths`. Enabling a page permanently redirects its existing language links to the corresponding paths. Before rollout, check the translated pages, redirects, canonical and alternate links, and sitemap. Test any links that rely on repeated query parameters. Thanks @netlogs (#32).

### Bug Fixes

- New starters let browsers reuse fingerprinted JavaScript, stylesheets and web fonts for a year without revalidation. For existing projects, copy `template/scripts/asset-headers.ts` to `scripts/asset-headers.ts`. Import `assetHeaders` from `./scripts/asset-headers.ts` in `vite.config.ts`, add it after `react()` in the plugins array, and rebuild. An existing `_headers` file takes precedence. Thanks @netlogs (#31).
- Generated marketing sites now keep blog and changelog Markdown out of browser scripts and send only the content needed for each page. Existing marketing sites should add `src/marketing/content.functions.ts` and merge the changes to `blog.index.tsx`, `blog.$slug.tsx` and `changelog.tsx` under `src/routes/`. Running `--add marketing` again preserves existing route files. Keep your own articles and customizations. Thanks @netlogs (#29).

## v1.0.12

Released 2026-12-16 · [Compare with v1.0.11](https://github.com/A7s-AI/a7s-builder/compare/v1.0.11...v1.0.12)

### Bug Fixes

- Marketing SSR tests now choose blog URLs from the Markdown posts in your project. This change affects tests only. If you use these tests, merge the changes to `tests/marketing/ssr-contracts.mjs` as needed, keeping your customizations. Thanks @netlogs (#12).
- Studio no longer flashes a sign-in prompt while restoring an active session. For existing projects, merge the changes to `src/studio/StudioApp.tsx` and keep your customizations. Thanks @netlogs (#23).
- The account page stops asking for Turnstile verification once a sign-in link has been sent. For existing Commerce projects, merge the changes to `src/routes/account.tsx` and `src/commerce/messages.ts` together, keeping your customizations and the `editEmail` label in all eight languages. Thanks @netlogs (#22).

## v1.0.11

Released 2026-12-16 · [Compare with v1.0.10](https://github.com/A7s-AI/a7s-builder/compare/v1.0.10...v1.0.11)

### Bug Fixes

- The account page now checks for delayed payment confirmations after checkout and updates orders and credits without a manual reload. For existing Commerce projects, copy modules/commerce/src/commerce/checkout-return.ts into src/commerce/checkout-return.ts and merge the changes to src/routes/account.tsx and src/commerce/order-card.tsx, keeping any local customizations. Thanks @netlogs (#14).
- Generated projects can now run `pnpm test` with the standalone pnpm build, not only with npm or corepack installs. If you customized scripts/test.mjs, merge only the change that selects how to run pnpm. Otherwise, copy template/scripts/test.mjs into your project as scripts/test.mjs. Thanks @dao1oad (#18).

## v1.0.10

Released 2026-12-15 · [Compare with v1.0.9](https://github.com/A7s-AI/a7s-builder/compare/v1.0.9...v1.0.10)

### Bug Fixes

- Generated projects now run the full Launch film test only when both the media and Launch Assistant modules are installed. The test reports the relative path of any missing sample, renderer, or media migration.

  For existing projects, merge the [changes to `template/tests/media/contracts.mjs`](https://github.com/A7s-AI/a7s-builder/commit/0aac39b9e02bdee5275fd0f3f97103be68b7a1f2#diff-91a947ec913f3d1402cbe203319b48dd28938e94860d98bbc33d97ec2d5e142e) into your own `tests/media/contracts.mjs`, keeping any local customizations.

## v1.0.9

Released 2026-12-15 · [Compare with v1.0.8](https://github.com/A7s-AI/a7s-builder/compare/v1.0.8...v1.0.9)

### Features

- Add a first-party A7s analytics reverse proxy, server-side AI crawler collection, conversion event tracking, UTM attribution, and a language-neutral llms index to the project website.

  - Serve `/_a7s/s.js` and `/_a7s/e` from the Cloudflare Worker with strict public-IP validation, bounded 8 KiB body streaming, status allowlisting, runtime `<script>` injection when `A7S_SITE_KEY` is configured, and non-blocking `waitUntil` AI crawler reporting without relaxing CSP.
  - Preserve `?utm_*` parameters across locale redirects, switch `Referrer-Policy` to `strict-origin-when-cross-origin`, and append UTM parameters with `rel="noopener"` on human-facing A7s links on the homepage and README files while keeping all machine and protocol endpoints clean.
  - Publish a language-neutral `/llms.txt` (`200 text/plain`) alongside `/start.md`.

## v1.0.8

Released 2026-12-15 · [Compare with v1.0.7](https://github.com/A7s-AI/a7s-builder/compare/v1.0.7...v1.0.8)

### Bug Fixes

- Generated CI workflows now use test Commerce bindings for deployment checks when administrators sign in with a site account. Thanks @netlogs (#11).
- Customers returning from the billing portal keep the language they were using on the account page. Thanks @netlogs (#13).
- Generated Workers can now send requests that reject redirects, including AI, reporting and payment requests. Includes a real Cloudflare `workerd` 302 regression test and a conservative exact-match upgrade for unmodified v1.0.0–v1.0.7 configurations (`guides/worker-redirect.md`). For customized projects with a compatibility date before 2026-12-22, add `fetch_redirect_error` to the Worker's `compatibilityFlags` in `cloudflare.config.ts`. Thanks @netlogs (#10).

## v1.0.7

Released 2026-12-15 · [Compare with v1.0.6](https://github.com/A7s-AI/a7s-builder/compare/v1.0.6...v1.0.7)

### Bug Fixes

- Align published website verification with root English locale routing so explicit English query overrides expect HTTP 200 instead of a redirect.

  - `website/verify.mjs` now asserts `200` English HTML (with `Content-Language: en`, `Vary: Accept-Language, Cookie`, and `Cache-Control: private, no-store`) on `/?lang=en` for both default and `Accept-Language: zh-CN` requests, keeps `302` checks for the other seven locales, verifies `/guide/?lang=en` preserves `lang=en`, and allows 90s for `.mp4` asset verification on slow links.

## v1.0.6

Released 2026-12-15 · [Compare with v1.0.5](https://github.com/A7s-AI/a7s-builder/compare/v1.0.5...v1.0.6)

### Features

- Add the four official sponsors showcase with key differentiators across all eight website languages, prioritize Waffo Pancake ahead of Dodo Payments and Stripe in payment defaults and docs, and serve the English homepage directly at the root path with browser language auto-detection and anti-loop preference cookies.

  - Website (`builder.a7s.ai`): displays monochrome-to-color logos and localized value tags for BF16, EvoLink, Waffo Pancake, and Dodo Payments between `#start` and the footer across light and dark themes.
  - Root locale routing: serves English at `/` (with `308` permanent redirects from `/en/` and `/en/guide/`), negotiates first-time visitors via `Accept-Language`, preserves explicit English selection via `a7s_builder_lang`, and sets `Vary: Accept-Language, Cookie` with `Cache-Control: private, no-store` on `/`.
  - Payments & docs: reorders payment registrations, bindings, catalog templates, and guides to Waffo Pancake -> Dodo Payments -> Stripe while preserving 100% compatibility for existing Stripe and Dodo configurations, and documents AIGC-aware payment selection guidance in `START.md`, `README.md`, `README.zh-CN.md`, and `AGENTS.md`.

## v1.0.5

Released 2026-12-15 · [Compare with v1.0.4](https://github.com/A7s-AI/a7s-builder/compare/v1.0.4...v1.0.5)

### Features

- Add a built-in OpenRouter text provider for standard Commerce live media and rewrite the onboarding guide with sponsor-first, zero-lock-in provider selection.

  - Register `OpenRouterTextProvider` (`src/media/ai/openrouter-text.ts`) in `ProviderRegistry` with strict key/model isolation, fixed `https://openrouter.ai/api/v1/chat/completions` routing, unified `media.textProvider` / `media.openrouterModel` deployment checks, and explicit Owner Studio and paid acceptance guards.
  - Add Quick Facts, an authoritative provider support matrix, live pricing lookup pointers, `cf auth` onboarding steps, runnable custom adapter instructions, `WAITLIST_DB` binding steps, and first-30-minute troubleshooting to `START.md` (synced with `AGENTS.md`, `template/AGENTS.md`, `README.md`, `README.zh-CN.md`, and `website/public/start.md`).

## v1.0.4

Released 2026-12-15 · [Compare with v1.0.3](https://github.com/A7s-AI/a7s-builder/compare/v1.0.3...v1.0.4)

### Bug Fixes

- Windows users can generate projects, install the x64 linter, run marketing previews and keep owner credentials private. See [the Windows upgrade guide](https://github.com/A7s-AI/a7s-builder/blob/main/guides/windows-upgrade.md) for existing projects. Thanks @jidekaixin2dian and @stud-f (#1).

## v1.0.3

Released 2026-12-15 · [Compare with v1.0.2](https://github.com/A7s-AI/a7s-builder/compare/v1.0.2...v1.0.3)

### Features

- Releases are now published automatically from version tags, with an English changelog and a matching website deploy. Contributors record user-visible changes as `.changesets/*.md` cards, and maintainers run `pnpm release:prepare` to update `CHANGELOG.md` and synchronized version manifests before tagging a release.

## v1.0.2

Released 2026-12-14 · [Compare with v1.0.1](https://github.com/A7s-AI/a7s-builder/compare/v1.0.1...v1.0.2)

### Features

- Made A7s.ai analytics copy plain-spoken and consistent across the 8-language website, READMEs, `START.md`, guides, and generated templates.
- The generator now recognizes more ways to ask for user behavior analytics.

### Documentation

- Refreshed the English and Chinese light/dark README hero screenshots to match the updated homepage copy.

## v1.0.1

Released 2026-12-14 · [Compare with v1.0.0](https://github.com/A7s-AI/a7s-builder/compare/v1.0.0...v1.0.1)

### Features

- Consolidated the 8-language website around the three login-free interactive product demos, replaced legacy `/guide/` routes with permanent `308` redirects, and upgraded the README heroes to dedicated Retina light/dark screenshots for English and Chinese.

### Bug Fixes

- Removed an extra space in the Chinese Raphael AI monthly user count copy on the website and cleaned up legacy documentation links.

## v1.0.0

Released 2026-12-14 · [View commits](https://github.com/A7s-AI/a7s-builder/commits/v1.0.0)

### Features

- Launched **a7S Builder**, an MIT-licensed, Cloudflare-native AI product starter powered by the official `cf` CLI (`Workers + Static Assets + D1 + private R2`, Cloudflare Email, opt-in Turnstile, and serverless Containers / `@cloudflare/sandbox`).
- Shipped two-layer on-demand modularity with 10 physical modules (`launch-assistant`, `image`, `video`, `tts`, `agent-api`, `media`, `sandbox`, `marketing`, `a7s`, `commerce`/`credit-packs`) and BF16.ai / EvoLink defaults via `ProviderRegistry`.
- Added 3 payment gateways (Stripe, Dodo Payments, Waffo Pancake) backed by an atomic D1 credit ledger, alongside built-in 8-language UI, marketing, legal, and email support.
- Included external `/api/v1/media/*` & Streamable HTTP `/mcp` APIs plus A7s.ai revenue attribution and local `pnpm growth` iteration workflows.

### Documentation

- Published the canonical self-contained agent onboarding guide (`START.md`, mirrored at `https://builder.a7s.ai/start.md`) together with installation, configuration, commerce, sandbox, media, and Cloudflare deployment guides.
