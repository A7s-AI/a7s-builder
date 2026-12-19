# Changelog

All notable user-visible changes to **A7s Builder** are documented in this file.

Format: [Semantic Versioning](https://semver.org/) · Release notes are generated from `.changesets/` cards via `pnpm release:prepare`.

## v1.2.1

Released 2026-12-19 · [Compare with v1.2.0](https://github.com/A7s-AI/a7s-builder/compare/v1.2.0...v1.2.1)

### Bug Fixes

- A7s Builder now runs its test suites on Node.js 24 and 26 using native TypeScript stripping.

  - Before switching an existing project to Node.js 26, remove `--experimental-transform-types` from `test:core`, `test:media`, `test:marketing` and `test:sandbox` where present. Core and media tests can still fail to load after that edit alone. In `src/media/`, compare `contracts.ts`, `renderer.ts`, `service.ts` and `store.ts` with the new template and replace constructor parameter properties with explicit fields and assignments. The v1.2.0 store already uses an explicit field. Merge customized files by hand or stay on Node.js 24 LTS until both changes are ready.

  - Only an incremental install that supplies a missing default `test:media` command or restores a missing `package.json` migrates exact stock matches from v1.0.2 through v1.2.0. Existing scripts and compatible customizations stay intact. Preview with `--plan` to see any incompatible media edits before writing. Older projects must still meet the base runtime requirements.

  - Verify with `pnpm run test:core`, `pnpm run test:media`, `pnpm test` and `pnpm run deploy:check`. For Commerce coverage, point `STARTER_COMMERCE_FIXTURE` at a project containing Commerce when running the media suite.

  Thanks to @jgsliu7, @CyrusJun and @dao1oad.
- Marketing links in the shared header and footer now keep visitors on the same document as they move between pages and return through browser history.

  - Projects using the v1.2.0 Marketing layout should merge `src/marketing/MarketingLayout.tsx`, `src/components/site/SiteHeader.tsx`, `src/components/site/SiteFooter.tsx`, the new `src/components/site/SiteLink.tsx` and `tests/marketing/navigation.spec.ts` together. Existing customized files are preserved by `--add`. Core-only projects need no navigation changes.
  - Run `pnpm run test:e2e` to verify language changes and browser history. Studio and account links still open a fresh document.

## v1.2.0

Released 2026-12-19 · [Compare with v1.1.4](https://github.com/A7s-AI/a7s-builder/compare/v1.1.4...v1.2.0)

**A7s Builder v1.2.0 turns a single Cloudflare Workers + D1 + R2 starter into a complete, theme-morphing SaaS & AI operations platform — with 10 zero-purple pure-MIT design systems, self-hosted OFL fonts, an 18-route bilingual Admin Console, AES-256-GCM live runtime configuration, a Streamable HTTP Admin MCP control plane, redeem codes, and edge-hardened commerce.**

> **Quick Upgrade Snapshot (v1.1.x → v1.2.0)**: Run `pnpm upgrade:starter --target <dir> --plan`, copy `src/assets/fonts/` binaries byte-for-byte with `cp`, apply matched Commerce D1 migrations `0009` through `0011` after backup and preflight, regenerate routes with `pnpm run typecheck`, and verify `pnpm run budget:check`. Powered exclusively by Cloudflare's official `cf@1.0.0` CLI.

---

### 1. Ten Zero-Purple Pure-MIT `DESIGN.md` Themes & 16-Token Structural Personality Engine

![A7s Builder v1.2.0 — 10 Zero-Purple Pure-MIT DESIGN.md Theme Gallery](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.2.0/docs/releases/v1.2.0/theme-gallery-10-curated.png)

Switching a preset in **A7s Builder** does not merely swap accent hex codes. Every curated theme compiles 16 structural personality tokens — border radii, display typography and weight, hairline vs. elevated surface depth, button geometry, and dark-first polarity — applied synchronously on SSR first paint with **zero FOUC** and **zero external font CDN requests**.

![A7s Builder v1.2.0 — One Landing Page, Four Complete Structural Morphs](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.2.0/docs/releases/v1.2.0/theme-morphing-4up.png)

| Capability | What Ships in v1.2.0 |
| :--- | :--- |
| **10 Curated Zero-Purple Presets** | `vercel` (default Swiss grid), `apple` (20px spatial cards & pill CTAs), `claude` (ivory parchment & `Newsreader` serif), `airbnb` (coral soft elevation), `supabase` (dark-first emerald console), `wise` (sage canvas & 800 display), `ibm` (`0px` sharp tiles & `IBM Plex Sans 300`), `clickhouse` (obsidian dark & electric yellow), `posthog` (field-manual paper & tactile amber), `resend` (OLED black serif stage) — plus the full **82-theme pure-MIT catalog** via `pnpm run design:use -- <slug>`. |
| **10 Self-Hosted SIL OFL-1.1 WOFF2 Fonts** | `Geist`, `Geist Mono`, `Inter`, `Plus Jakarta Sans`, `IBM Plex Sans`, `IBM Plex Mono` (400/500), `Newsreader` (Regular/Italic), and `JetBrains Mono` bundled locally under `src/assets/fonts/` with Vite content hashing and `LICENSES/*.txt` — zero requests to `fonts.googleapis.com` or `fonts.gstatic.com`. |
| **Contrast & Polarity Safety** | Single `data-theme` attribute with persistent `system` / `light` / `dark` preference, legacy preset alias compatibility in `src/theme.ts`, and WCAG AA contrast across status badges and charts. |

---

### 2. 18-Route Bilingual Admin Console & AES-256-GCM Live Runtime Configuration

![A7s Builder v1.2.0 — 18-Route Modular Admin Console Overview](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.2.0/docs/releases/v1.2.0/admin-console-overview.png)

Manage growth, billing, users, content, support, and runtime configuration from a unified, mobile-ready Admin Console localized in **English and Chinese (`zh-CN`)** with cookie + URL SSR persistence. Revenue tracking connects cleanly with **A7s.ai** for analyzing user behavior alongside multi-currency D1 commerce totals (`USD`, `EUR`, and additional currencies without FX distortion).

![A7s Builder v1.2.0 — macOS Dual-Pane Dynamic Settings & 8-Language Email Sandbox](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.2.0/docs/releases/v1.2.0/admin-dynamic-settings-mail.png)

| Area | Highlights |
| :--- | :--- |
| **Operations & Insights (18 Routes)** | Overview KPIs with multi-currency pills, accessible SVG revenue/signup trajectory, 7-dimension `A7s × Commerce` 5-step conversion funnel, 360° user directory with timed bans & role filters, RBAC 3-column permission matrix with Last-Owner & ceiling guards, orders & full gateway refunds with idempotency locks, subscriptions, credit ledger, billing reviews, blog CMS, waitlist leads, support tickets, media jobs, audit search, and GitHub Releases update checker. |
| **macOS Dual-Pane Dynamic Settings** | 10-group runtime configuration backed by **AES-256-GCM encrypted D1 storage** with per-request isolated env overlays, master-secret binding, live connectivity tests (Waffo Pancake, Dodo Payments, Stripe, Mail, AI providers), and an **8-language transactional email HTML sandbox** rendering live white-label templates before sending. |
| **Provider Ecosystem (Zero Lock-In)** | Out-of-the-box wiring for **BF16.ai** (uncensored text/reasoning LLM with zero retention & +20% first top-up bonus), **EvoLink** (150+ multimodal audio/image/video models on one key), **OpenRouter** (optional text alternative), **Waffo Pancake** (AIGC-friendly checkout with no company entity required and first $1,000 fee-free), **Dodo Payments** (low-fee overseas SaaS checkout with 40+ local methods and first $200 fee-free), and **Stripe** — all running on Cloudflare Workers + D1 + R2 + Email + Turnstile (`cf` CLI only). |

---

### 3. Streamable HTTP Admin Agent & MCP Control Plane (`2025-11-25`)

![A7s Builder v1.2.0 — Streamable HTTP Admin Agent & MCP Control Plane](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.2.0/docs/releases/v1.2.0/admin-agent-mcp-plane.png)

Give coding and operations agents (**Claude Code**, **Codex**, **Antigravity**, or any Streamable HTTP MCP client) safe, auditable access to your site's admin operations without handing over owner cookies or unrestricted keys.

| Control Plane Layer | Guarantee |
| :--- | :--- |
| **Dedicated Service Accounts & Hash-Only Keys** | Isolated `a7s_adm_` bearer credentials (plaintext shown once at issuance), dynamic tool pruning by granted capabilities, and soft-disable preservation for immutable audit history. |
| **Policy Ceilings & Human Approval Queue** | Per-action and 24-hour credit caps, hourly ban ceilings, rate limits, mandatory `requireApprovalFor` gates with **HMAC-verified sanitized payloads**, and strict `human_only` walls blocking agents from RBAC escalation, password resets, or approval self-execution. |
| **Zero-Friction Client Onboarding** | Native Streamable HTTP MCP endpoint (`/api/owner/agent/mcp`, spec `2025-11-25`), idempotency keys on mutating calls, and ready-to-copy `Claude Code`, `Codex`, and generic `.mcp.json` templates. |

---

### 4. Redeem Codes, 9-Route White-Label Account Center & Dual-Source Multilingual Blog

![A7s Builder v1.2.0 — Commerce Redeem Codes & 9-Route White-Label Account Center](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.2.0/docs/releases/v1.2.0/commerce-redeem-and-account.png)

| Module | What Changed |
| :--- | :--- |
| **Redeem Codes & Hardened Ledger (`0009..0011`)** | Batch generation for credit packs or subscription durations with expiry, CSV export, per-batch deduplication across personal and team accounts, paid-subscription conflict guards, exact unused-credit revocation, direct plan grants with idempotent `requestId` replay, partial/full refund proof checks, and receipt URL storage. |
| **Standalone Auth & 9-Route Account Center** | Dedicated `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, and `/verify-email` routes (with automatic legacy hash redirects) plus a 9-subpage `/account/*` workspace covering overview, profile (magic-byte validated PNG/JPEG/WebP avatars), security, billing, credits, team, files, API keys, redeem, and an in-app **Support Ticket Inbox** (`/account/support`) with React Query private cache isolation. |
| **Dual-Source 8-Locale Blog** | Seamlessly merges D1-published dynamic blog posts with static Markdown files across all 8 locales with GFM tables, fenced code blocks, TOC navigation, and localized pricing cadence labels. |

---

### 5. Edge Security, Dual-End Gzip Bundle Budgets, 8-Locale Contract Gates & `/llms.txt` SEO

| Engineering Gate | Enforcement |
| :--- | :--- |
| **Edge Security Hardening** | Baseline security headers on every response (without weakening stricter route CSPs), streaming multipart upload byte caps with instant 413 cancellation, password reset backup mail failover with anti-enumeration responses, forced `Content-Disposition: attachment` for active R2 file types, Feishu/WeCom business-code verification, and optional Crisp / Tawk live chat & Discord Embed ops alerts. |
| **Bundle & Localization Budgets** | Automated `pnpm run budget:check` validating both prebuilt Worker server gzip and client homepage static closure budgets (also integrated into `scripts/deploy.mjs --prebuilt`), plus `pnpm run test:i18n` contract checks across all 8 locales and restricted `src/` import guards in CI. |
| **Search & AI Discovery** | Hreflang-complete XML sitemaps including dynamic blog locale alternates and a public `/llms.txt` site directory for AI crawlers and agents. |

---

### Features

- Deliver the 18-route bilingual Admin Console and the Streamable HTTP Admin MCP control plane (`/api/owner/agent/mcp`) with least-privilege capability enforcement. The admin workspace covers overview and funnels, users with ban duration and role filters, credits, orders, subscriptions, redeem batches, content and blog posts, support tickets, billing reviews, RBAC roles and permissions, audit search, updates, and white-label settings. Runtime settings overlays apply from encrypted D1 storage onto an isolated per-request environment with master-secret binding and short TTL caching, while custom KV namespaces and protected infrastructure keys stay guarded. The admin updates checker queries the public GitHub Releases API with cache and honest unavailable status reporting.
- Add redeem codes, direct grants, receipts, partial refunds, and matched D1 migrations 0009 through 0011 with hardened ledger invariants. The billing layer splits catalog, checkout, entitlements, refund, webhook apply, and hook ports cleanly while keeping atomic D1 batch plus trigger protection on balances. Redeem codes support batch generation with expiry and usage limits, idempotent redemption, paid-subscription conflict guards, and cross-order window restoration on revoke. Direct grants support requestId idempotent replay and redeem-window extension, refunds validate merchant order proof and prevent double-credit issuance, and avatar uploads stream-count multipart bodies with PNG, JPEG, and WebP magic-byte validation.
- Ship ten curated zero-purple design presets with vercel as default and self-hosted OFL Latin WOFF2 fonts alongside the 82-theme pure-MIT catalog. Built-in presets remove purple accents from tokens and default seed values, resolve light or dark polarity through a single data-theme attribute with persistent system mode, and keep status and chart inks at WCAG AA contrast. All bundled font binaries and their SIL Open Font License notices live locally under `src/assets/fonts/` (imported through Vite so they are content-hashed) with no external font CDN requests.
- Introduce standalone auth pages, a nine-subpage account center, dual-source localized blogs, and platform-wide security and SEO hardening. Authentication routes move to `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, and `/verify-email` while `/account/*` provides overview, profile, security, billing, credits, team, files, API keys, redeem, and support views with React Query private cache isolation across account and tab switches. Marketing blogs merge D1 published posts with static Markdown files in eight locales and render pricing cadence labels correctly. Every response receives baseline security headers without overriding stricter route policies, streaming body limits protect multipart uploads, password reset mail retries with backup channel failover and anti-enumeration responses, and R2 downloads force active file types to attachment. Sitemaps emit hreflang alternates including blog locale variants, `/llms.txt` publishes a public directory, and core bundle budgets, i18n contracts, and restricted `src/` imports run in CI.

### Upgrading from v1.1.x

1. **Plan your non-destructive upgrade** from an up-to-date `a7s-builder` checkout:
   ```sh
   pnpm upgrade:starter --target /path/to/your-project --plan
   ```
2. **Copy self-hosted font binaries byte-for-byte**: Use `cp` (never text merge tools) to sync `src/assets/fonts/*.woff2` and `src/assets/fonts/LICENSES/*.txt`, then switch themes anytime with `pnpm run design:use -- <slug>`.
3. **Back up D1 and apply matched migrations `0009..0011`**: Never modify historical migrations `0001..0008`. Run `node commerce/preflight.mjs` before applying `0009_admin_platform.sql`, `0010_admin_agent_control_plane.sql`, and `0011_redeem_and_invoices.sql` together with the updated Commerce runtime.
4. **Regenerate routes and run quality gates**:
   ```sh
   pnpm install --frozen-lockfile && pnpm run typecheck && pnpm run lint && pnpm run build && pnpm run budget:check && pnpm run deploy:check
   ```
5. **Optional new environment variables**:
   - `RUNTIME_CONFIG_MASTER_KEY` (32-byte hex secret for AES-256-GCM encrypted D1 runtime settings)
   - `COMMERCE_REDEEM_ENABLED=true` (or `STARTER_COMMERCE_REDEEM=true` at build time)
   - `COMMERCE_COOKIE_PREFIX`, `BRAND_NAME`, `BRAND_LOGO_URL` (PNG/WebP only), `SUPPORT_EMAIL`
   - `SUPPORT_CHAT_PROVIDER` (`none` | `crisp` | `tawk`), `CRISP_WEBSITE_ID` / `TAWK_PROPERTY_ID`, `OPS_NOTIFY_DISCORD_WEBHOOK_URL`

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
