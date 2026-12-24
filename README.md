<div align="center">

# A7s Builder

Build with A7s Builder. Grow with A7s Analytics.

**Turn a single wish into a production-ready AI product on Cloudflare.**

[![Release](https://img.shields.io/github/v/release/A7s-AI/a7s-builder?style=flat-square&color=8F2429)](https://github.com/A7s-AI/a7s-builder/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-1D1C1A?style=flat-square)](LICENSE)
[![Website](https://img.shields.io/badge/website-builder.a7s.ai-FAF8F3?style=flat-square&labelColor=1D1C1A)](https://builder.a7s.ai/)
[![Docs](https://img.shields.io/badge/docs-10%20guides%20%C3%97%208%20locales-8F2429?style=flat-square)](https://builder.a7s.ai/docs/)
[![Agent Guide](https://img.shields.io/badge/agent%20guide-%2Fstart.md-1D1C1A?style=flat-square)](https://builder.a7s.ai/start.md)
[![Cloudflare Native](https://img.shields.io/badge/Cloudflare%20Native-cf%20CLI-F38020?style=flat-square&logo=cloudflare&logoColor=white)](docs/INSTALLATION.md)
[![Feedback](https://img.shields.io/badge/feedback-Issues-24292F?style=flat-square&logo=github)](https://github.com/A7s-AI/a7s-builder/issues/new/choose)

[简体中文](README.zh-CN.md) · **[Docs](https://builder.a7s.ai/docs/)** · [Agent Guide (`START.md`)](START.md) · **[Project Overview](https://builder.a7s.ai/)** · [Launch Story (X)](https://x.com/bourneliu66/status/2133824084421300387) · [Sponsors](#sponsors) · [Capabilities](#core-capabilities) · [Starter Comparison](#starter-comparison) · [Quick Start](#quick-start) · [About](#about-the-author--community)

</div>

---

Copy one sentence into **Claude Code · Codex · Orca · Antigravity** and preview the sample locally at **$0**:

```text
Please read https://builder.a7s.ai/start.md first, then turn “Create a poster and a narrated, captioned 15-second video from one product description” into a production-ready product. Show me a preview first.
```

> **Recommended Models & Harnesses (Updated Dec 2026)**
> - **Top Pick**: **Claude Code** with **`Claude Opus 5.6`** — strongest overall on long-horizon architecture, multi-module changes, and end-to-end verification.
> - **Strong Alternatives**: **`Claude Sonnet 5.6`** and **`GPT-6.3-Astra`** (works smoothly in **Codex** or **[Orca](https://orca.dev)** for Git worktree-isolated parallel workflows).
> - **Also Recommended**: **Antigravity** with **`Gemini 4 Neon`**.
> - *Frontier models evolve quickly — we continuously benchmark and update this recommendation.*

> Build in your own coding agent using [`start.md`](https://builder.a7s.ai/start.md) to preview locally in minutes with zero Docker setup, or try all three login-free interactive product demos right on [builder.a7s.ai](https://builder.a7s.ai/).
>
> **Launch Story**: Read why we open-sourced A7s Builder — [Others Charge $299 for an AI SaaS Boilerplate. Today I'm Open-Sourcing Mine (MIT).](https://x.com/bourneliu66/status/2133824084421300387)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-en-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-en-light.png" />
    <img alt="A7s Builder homepage with one-line agent prompt and login-free interactive product demos" src="./docs/assets/hero-en-light.png" width="100%" />
  </picture>
</p>

---

## Sponsors

A7s Builder recommends our official sponsors **BF16.ai** and **EvoLink** for AI, and **Waffo Pancake** and **Dodo Payments** for billing. **OpenRouter** for Commerce text and **Stripe** for payments are also built in. Other providers such as **fal.ai** require an adapter. AI, payments, email and sandbox execution have separate interfaces. Hosting depends on Cloudflare.

Sponsor offers depend on current terms and eligibility. Payment providers review applicants, jurisdictions and product categories, including generative AI.

### AI Models

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>BF16.ai — Uncensored LLM API</h3>
      <p>Default text &amp; reasoning backend (<code>deepseek/deepseek-v4.1-flash-uncensored</code>) — <strong>dedicated uncensored LLM API with low refusal rates, Zero Data Retention (zero prompt/completion storage), and high prompt-cache hit rates</strong>, with one-key OpenAI &amp; Anthropic SDK compatibility.</p>
      <p><strong>🎁 Official Sponsor Perk: Register via the link below to get an extra +20% bonus credit on your first top-up!</strong> <small>(Official sponsor offer; subject to BF16.ai billing terms at checkout.)</small></p>
      <p><a href="https://bf16.ai/?ref=s7racemv"><strong>Claim +20% First Top-Up Bonus on BF16.ai →</strong></a></p>
    </td>
    <td width="50%" valign="top">
      <h3>EvoLink — Lower-Cost Multimodal API</h3>
      <p>Default multimodal generation backend — <strong>one API key covering 150+ image, video, speech/TTS, and music models</strong>, with public list pricing lower than fal.ai overall (about <strong>47% lower on Seedream 5.5</strong>, <strong>36–38% lower on Seedance 2.5</strong>, and <strong>30% lower on Wan 2.6</strong>; verify live rates before launch).</p>
      <p>Unified async task polling, callback verification, and official remote MCP (<code>https://mcp.evolink.ai/mcp</code>).</p>
      <p><a href="https://evolink.ai/signup?aff=GGx8"><strong>Sign up for EvoLink via Official Sponsor Link →</strong></a></p>
    </td>
  </tr>
</table>

### Payments

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Waffo Pancake — No Company · AIGC-Friendly (Recommended First)</h3>
      <p><strong>Recommended first payment gateway for solo builders and AIGC products</strong> — apply as an individual with <strong>no domestic or overseas company entity required</strong>, built to be friendly to <strong>AIGC</strong> (image, video, and generative content) products, with full subscription, credit-pack, and one-time checkout support.</p>
      <p><strong>🎁 Official Sponsor Perk: Register via our partner link to enjoy $0 processing fees on your first $1,000 in volume!</strong></p>
      <p><a href="https://waffo.ai?ref=RAPH01"><strong>Start Fee-Free ($1,000) on Waffo Pancake →</strong></a></p>
    </td>
    <td width="50%" valign="top">
      <h3>Dodo Payments — Low-Fee Company Payments</h3>
      <p><strong>Partner rates via our exclusive partner invite link when you have an overseas company and build non-AIGC general SaaS / tools</strong> — supports <strong>40+ local payment methods including WeChat Pay</strong> plus an official remote MCP server (<code>https://mcp.dodopayments.com/mcp</code>). <em>Objective note: Dodo applies stricter review to certain AIGC generative categories — pick Waffo Pancake first for AIGC apps.</em></p>
      <p><strong>🎁 Official Sponsor Perk: Register via the partner link below to apply for <code>3.8% + $0.40</code> (<code>0%</code> international card fee, <code>0%</code> subscription fee) plus your first $200 fee-free</strong> — do not sign up directly on their homepage or you will land on higher standard rates.</p>
      <p><a href="https://app.dodopayments.com/partners/W5PU4ZrGTK/signup"><strong>Lock In 3.8% + $0.40 on Dodo Payments →</strong></a></p>
    </td>
  </tr>
</table>

---

## 10 Zero-Purple Themes & `DESIGN.md`

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/docs/themes-design-md/theme-gallery-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="./docs/assets/docs/themes-design-md/theme-gallery-light.webp" />
        <img alt="10 curated zero-purple pure-MIT DESIGN.md theme presets inside Admin Settings (auto light and dark)" src="./docs/assets/docs/themes-design-md/theme-gallery-light.webp" width="100%" />
      </picture>
      <br />
      <sub><strong>10 Curated Zero-Purple Presets</strong> — live instant switching in <code>/admin/settings</code> (follows light / dark mode).</sub>
    </td>
    <td width="50%" valign="top">
      <img alt="One landing page morphed across four complete structural DESIGN.md personalities" src="./docs/releases/v1.2.0/theme-morphing-4up.png" width="100%" />
      <br />
      <sub><strong>Structural Morphing, Not Recoloring</strong> — radii, fonts, weights, elevation, and polarity compile offline.</sub>
    </td>
  </tr>
</table>

- **10 pure-MIT zero-purple presets** (`vercel` default, Apple, Claude, Airbnb, Supabase, Wise, IBM `0px`, ClickHouse, PostHog, Resend) plus an **82-entry MIT `DESIGN.md` catalog** compiled via `pnpm run design:use -- <slug>`.
- **10 self-hosted SIL OFL-1.1 WOFF2 fonts** bundled under `src/assets/fonts/` — zero external font CDN requests and full CSP hygiene.
- **SSR zero-FOUC polarity** via a single `data-theme` attribute (`system` / `light` / `dark`) and `--a7s-*` / `--radius-card` tokens so sharp presets like IBM Carbon stay `0px` everywhere.

---

## Bilingual Admin Console & Agent MCP Control Plane

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/admin-overview-dark.png" />
        <source media="(prefers-color-scheme: light)" srcset="./docs/assets/readme/admin-overview-light.png" />
        <img alt="A7s Builder v1.4.1 bilingual Admin Console overview with collapsible sidebar, Cmd+K quick jump, multi-currency KPIs, daily trend chart, and 7-dimension funnel" src="./docs/assets/readme/admin-overview-light.png" width="100%" />
      </picture>
      <br />
      <sub><strong>Admin Console Overview (v1.4.1)</strong> — collapsible sidebar, embedded <code>⌘K</code>, multi-currency KPIs, and 7-dimension funnel (auto light / dark).</sub>
    </td>
    <td width="50%" valign="top">
      <img alt="Admin Agent MCP control plane with scoped a7s_adm_* keys, policies, and approval queue" src="./docs/releases/v1.2.0/admin-agent-mcp-plane.png" width="100%" />
      <br />
      <sub><strong>Admin Agent MCP Control Plane</strong> — revocable <code>a7s_adm_*</code> keys, capability ceilings, approval queue, and immutable audit.</sub>
    </td>
  </tr>
</table>

- **19 grouped `/admin/*` pages (EN/ZH)** covering overview, A7s Analytics, users, roles, permissions, orders, subscriptions, credits ledger, redeem codes, billing reviews, blog CMS, categories, waitlist, tickets, media jobs, agents & MCP, audit log, dynamic settings, and updates — with collapsible nav groups, collapsed badge aggregation, and an embedded `⌘K` launcher.
- **38 RBAC permission codes & Last-Owner protection**, paired with **10-group AES-256-GCM encrypted runtime config** (`20s` TTL isolated overlays, live connectivity tests, and an 8-language email HTML sandbox).
- **Streamable HTTP Admin MCP (`/api/owner/agent/mcp`)** plus REST `/api/owner/agent/execute` and the `a7s-site-admin` CLI / local stdio bridge — scoped by `a7s_adm_*` SHA-256 keys, `Idempotency-Key` replay, human-only guards, approvals, and immutable audit logs.

<details>
<summary><strong>More Admin Screenshots (View-As, RBAC Matrix &amp; A7s Analytics)</strong></summary>
<br />
<table>
  <tr>
    <td width="33.3%" valign="top">
      <img alt="15-minute human-only read-only View-As amber banner with countdown timer" src="./docs/releases/v1.3.0/admin-view-as-readonly-banner.png" width="100%" />
      <br />
      <sub><strong>15m Read-Only View-As</strong> — human-only, four-layer write blocking, live revocation checks, and amber sticky banner.</sub>
    </td>
    <td width="33.3%" valign="top">
      <img alt="Admin RBAC 3-column roles and permissions matrix" src="./docs/assets/docs/admin-console/admin-roles-en.webp" width="100%" />
      <br />
      <sub><strong>RBAC Permission Matrix</strong> — 38 capability codes, role ceilings, and five Last-Owner SQLite triggers.</sub>
    </td>
    <td width="33.3%" valign="top">
      <img alt="Populated A7s Analytics dashboard inside Admin Console" src="./docs/assets/docs/analytics-ops/admin-analytics-populated.webp" width="100%" />
      <br />
      <sub><strong>A7s Analytics Console</strong> — human vs. AI crawler / referral breakdown, pages, countries, and devices inside <code>/admin/analytics</code>.</sub>
    </td>
  </tr>
</table>
</details>

---

## Production Commerce, Anti-Abuse & Ops Defense

<table>
  <tr>
    <td width="50%" valign="top">
      <img alt="Tri-state payment dispute engine showing open frozen, won restored, and lost reclaimed states" src="./docs/releases/v1.3.0/commerce-dispute-tristate-freeze.png" width="100%" />
      <br />
      <sub><strong>Tri-State Dispute Freeze</strong> — reversible <code>open</code> / <code>won</code> / <code>lost</code> state machine with SLA countdowns and <code>409 charge_dispute_open</code> refund guard.</sub>
    </td>
    <td width="50%" valign="top">
      <img alt="Sanitized shadow db:pull-local pipeline stripping 30 Tier-0 tables and pseudonymizing payment refs" src="./docs/releases/v1.3.0/db-pull-local-shadow-sanitized.png" width="100%" />
      <br />
      <sub><strong>Sanitized Shadow <code>db:pull-local</code></strong> — mandatory Tier-0 redaction, HMAC pseudonymization, and atomic single-shard swap via <code>cf</code> CLI.</sub>
    </td>
  </tr>
</table>

- **Three gateways × three billing models (`Waffo Pancake → Dodo Payments → Stripe`)**: Subscriptions, credit packs, and one-time unlocks with per-SKU routing, webhook signature verification, **tri-state reversible dispute freeze** (`open`/`won`/`lost`; Waffo formal `chargeback.*` only, never auto-bans), `409 subscription_already_active` conflict guard, and cross-batch full-refund reclaim.
- **Whitelist email normalization & opt-in welcome bonus**: Dot/`+tag` folding on supported consumer domains (corporate domains untouched), legacy-safe lookups, and `SIGNUP_BONUS_ENABLED=false` default single-claim post-verification credit batches strictly excluded from paid revenue KPIs.
- **Mandatory-redacted `db:pull-local` & hardened schema (`0001..0015`)**: Zero-dependency `cf@1.0.0 d1 raw` shadow pulls keep **30 Tier-0 sensitive tables empty** (no `--no-redact` bypass). Keep all numbered migrations immutable. Follow the [upgrade guide](UPGRADING.md#upgrade-an-existing-site) and pause affected writers before `0015` adds payment and dispute evidence. Verified single-source `SCHEMA_INVENTORY`: **`67` Commerce tables / `39` triggers**, **`72` SQL tables / `39` triggers**, and **`73` total D1 table names** (including the runtime Owner marker).

<details>
<summary><strong>Anti-Abuse Settings &amp; Honest E2E Verification Matrix</strong></summary>
<br />
<table>
  <tr>
    <td width="50%" valign="top">
      <img alt="Verified signup bonus guardrails, Turnstile warning, and live email alias normalizer in Admin Settings" src="./docs/releases/v1.3.0/signup-bonus-anti-abuse-settings.png" width="100%" />
      <br />
      <sub><strong>Signup Bonus Guardrails</strong> — max daily UTC exposure preview, Turnstile reminder, and zero-side-effect alias normalizer.</sub>
    </td>
    <td width="50%" valign="top">
      <img alt="Dual-tier Commerce payment E2E matrix distinguishing offline signed contracts from live sandbox readiness" src="./docs/releases/v1.3.0/payment-sandbox-e2e-report.png" width="100%" />
      <br />
      <sub><strong>Honest Dual-Tier Payment E2E</strong> — Tier 1 signed contracts vs. Tier 2 live sandbox readiness.</sub>
    </td>
  </tr>
</table>

- **Tier 1 (`pnpm run test:e2e:commerce:mock`)**: Tests mock payments on a fresh local D1 with migrations `0001..0015` using genuine Stripe HMAC, Dodo Svix HMAC, and Waffo RSA-2048 webhook signatures.
- **Tier 2 (`pnpm run test:e2e:commerce:sandbox`)**: **Ready · Skipped** — awaiting merchant sandbox credentials and a public HTTPS webhook tunnel for Waffo Pancake, Dodo Payments, and Stripe (no live sandbox pass claimed).
</details>

---

## Dual-Readable 8-Locale Documentation Site

<table>
  <tr>
    <td width="32%" valign="middle">
      <img alt="A7s Builder documentation hub showing 10 guides across 4 balanced groups" src="./docs/releases/v1.4.0/docs-hub-10-guides.png" width="100%" />
      <br />
      <sub><strong>10-Guide Docs Hub</strong> — balanced <code>1 / 2×2 / 3 / 2</code> grid across 8 locales.</sub>
    </td>
    <td width="68%" valign="middle">
      <img alt="Desktop lazy Cmd+K documentation search dialog alongside 390px mobile drawer layout" src="./docs/releases/v1.4.0/docs-cmdk-search-and-mobile.png" width="100%" />
      <br />
      <sub><strong>Lazy <code>⌘K</code> Search &amp; 390px Mobile Drawer</strong> — native <code>&lt;dialog&gt;</code> loading hashed per-locale shards on demand.</sub>
    </td>
  </tr>
</table>

- **10 modules × 8 locales**: `104` HTML pages, `80` zero-redirect `.md` twins (`200 text/markdown; charset=utf-8`), `10` `/llms*.txt` indexes (`/llms.txt`, 8 `/llms-<lang>.txt`, `/llms-full.txt`), and `8` lazy `⌘K` search shards (`search-<lang>.<sha16>.json`).
- **Strict content negotiation & lean budgets**: `Accept: text/markdown` q-value negotiation with `Vary: Accept`, `10` shared zero-purple SVG diagrams (`39 KB`), `docs.js` `3.7 KB gzip`, and Axe WCAG 2A/2AA `0` violations on desktop and mobile.
- **Zero bloat in generated apps**: Canonical [`START.md`](START.md) stays untouched in scope (`+20/-0` deep links appended) and generated products receive `+0 KB` of `docs/`.

<details>
<summary><strong>More Documentation Views (Dual-Readable Chinese Guide &amp; Dark Mode)</strong></summary>
<br />
<table>
  <tr>
    <td width="50%" valign="top">
      <img alt="Dual-readable Chinese Commerce guide with SVG diagram, Read/.md toggle, and Copy for Agent button" src="./docs/releases/v1.4.0/docs-dual-readable-commerce-zh.png" width="100%" />
      <br />
      <sub><strong>Read / <code>.md</code> Toggle &amp; Copy for Agent</strong> — editorial HTML and clean GFM twins generated from one source.</sub>
    </td>
    <td width="50%" valign="top">
      <img alt="Dark mode Themes guide with paper-framed SVG architecture diagram and dark preset gallery" src="./docs/releases/v1.4.0/docs-dark-mode-themes.png" width="100%" />
      <br />
      <sub><strong>Dark Mode &amp; Print-Shop Ink</strong> — paper-framed SVGs, <code>--a7s-code-*</code> highlighting, and strict <code>script-src 'self'</code> CSP.</sub>
    </td>
  </tr>
</table>
</details>

---

## Core Capabilities

Born from the same production architecture behind **Raphael AI (3M+ monthly active users)**, A7s Builder keeps every non-visual foundation modular and testable:

- **Two-Layer On-Demand Modularity**: Layer 1 scaffolds 10 physical modules (`launch-assistant`, `image`, `video`, `tts`, `agent-api`, `media`, `sandbox`, `marketing`, `a7s`, `commerce`/`credit-packs`) with incremental `--add` that preserves customized `src/routes/index.tsx`. Layer 2 enables Google OAuth, One Tap, PBKDF2 password auth, teams, agent keys, mail channels, Turnstile, and payments via flags without splitting migrations `0001..0015`.
- **Cloudflare-Native Triad (`Workers + D1 + R2`, `cf` CLI Only, Zero `wrangler`)**: Static Assets + D1 + private R2 paired with **Cloudflare Email** (native binding + REST fallback), opt-in **Turnstile** (`siteverify` on sign-up/sign-in flows), **Queues + Cron + Access**, and **Containers / `@cloudflare/sandbox`** (`MEDIA_RENDERER` 4–32 slot pool + isolated agent execution).
- **Split Auth & 9-View Account Center**: Standalone `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, and `/verify-email` routes plus an `AppShell` account center (`/account` overview, `profile`, `security`, `billing`, `credits`, `team`, `files`, `apikeys`, and `redeem`, alongside `/account/support`) with strict Personal vs. Team `X-Account-Scope` isolation and `/owner/directory` governance.
- **External Agent Surface**: Expose your product via **`POST /api/v1/media/tasks` REST API** (prefix `/api/v1/media/*`, requires `media` + `agent-api`, active Commerce, `media.external`, and scoped user keys), Streamable HTTP **`POST /mcp`**, and **`GET /agent.md`** with separate REST/MCP rate limits and per-account `taskKey` deduplication.
- **Platform Security, Mail Failover & Dual-End Budgets**: Outermost baseline security headers, streaming HTTP `413` body byte limits, R2 `attachment`/`nosniff` handling for active formats, `global_fetch_strictly_public`, SQL `LIKE` wildcard escaping, password-reset/magic-link mail retries (200 ms backoff) with backup channel failover and anti-enumeration responses, Discord embed notifications alongside Telegram/Feishu/WeCom/webhooks, and `pnpm run budget:check` guarding server gzip and homepage static imports closure.
- **8 Languages Built In**: English, 简体中文, 日本語, 한국어, Deutsch, Français, Español, and Português across UI, marketing shell (`/landing`, `/pricing`, `/blog`, `/changelog`, `/waitlist`), legal pages (`/privacy`, `/terms`, `/refund`), `sitemap.xml` `hreflang`, and responsive HTML transactional emails.
- **Analyze User Behavior with [A7s Analytics](https://a7s.ai/?utm_source=github&utm_medium=readme&utm_campaign=a7s_builder_readme&utm_content=en) & Ship Data-Backed Fixes**: Non-blocking, PII-free `a7s_visitor_id` pass-through (strict 32-hex validation, zero schema changes) across **Waffo Pancake, Dodo Payments, and Stripe** (`cookieless: true` by default; details in [`a7s.ai/docs/revenue.md`](https://a7s.ai/docs/revenue.md)), `/analytics-preview`, `/admin/analytics`, [`https://a7s.ai/agent.md`](https://a7s.ai/agent.md), remote MCP (`https://a7s.ai/mcp`, 20–46 tools per [`a7s.ai/docs/mcp.md`](https://a7s.ai/docs/mcp.md)), MIT skills (`npx skills add A7s-AI/a7s`), and local `pnpm growth site | read-event | cmo | preview | draft` opening a Draft PR only with your approval.

---

## Starter Comparison

| Feature | A7s Builder | Supastarter | MakerKit | TurboStarter | ShipAny | ShipFast |
| --- | --- | --- | --- | --- | --- | --- |
| License and plans | MIT open source | Commercial · Solo / Startup / Agency | Commercial · Pro / Teams | Commercial · Core / AI / Edge | Commercial · TanStack / Premium | Commercial · Starter / All-in |
| Runtime | Workers · D1 · R2 · Queues · Containers (cf CLI) | Next.js / TanStack Start | Void · Workers + PostgreSQL | Edge · Workers / D1 / R2 / Queues | TanStack · Workers + D1 | Next.js |
| Local setup | Sample · $0, no Docker or keys | Offline option · Compose + PostgreSQL | Void · PGlite without Docker | Edge · no Docker | SQLite (TanStack) | .env.local |
| Credits and refunds | Expiry first · full refund reclaim and review | Usage billing | Metered billing | Web guide to atomic deductions | FIFO with expiry | Custom credits via Stripe webhooks |
| Payments | Waffo Pancake / Dodo Payments / Stripe | Stripe / Polar / Creem / Dodo | Next.js + Supabase · Stripe / Lemon Squeezy | Core · Stripe / Polar / Dodo | TanStack · Stripe / Creem / Alipay / WeChat Pay | Stripe / Lemon Squeezy |
| AI, media and agents | FFmpeg · R2 · optional `/mcp` | AI chatbot | Void · optional customer `/api/mcp` | AI Kit · media and remote MCP server template | Video templates and admin Agent API | GPT privacy policy tutorial |
| Growth | A7s Analytics · `pnpm growth draft` with approval | Analytics integrations | PostHog / Google Analytics | Plausible / PostHog | DataAny | DataFast |

Based on public documentation as of Dec 2026. Commercial plans and pricing may change.

### When to Choose What

- **Best for** Solo builders and small teams shipping paid AI tools with Claude Code, Codex, Orca or Antigravity who need credits, agent access and revenue attribution. [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) starts at $5/month. Extra usage and third-party services cost more.
- **When to look elsewhere** A static page builder may suit a brochure site. For a team committed to Next.js and self-hosted PostgreSQL or Kubernetes, consider Supastarter or MakerKit.

Across all modes, 73 distinct D1 tables include the separate Owner database and its deployment marker. Commerce (`0001..0015`) accounts for 67 tables and 39 triggers, including five credit controls (`72` SQL tables across all migrations combined).

---

## Quick Start

### Path A · Wish-Driven with Your Coding Agent (Recommended)

Paste the wish at the top of this README into **Claude Code**, **Codex**, **[Orca](https://orca.dev)**, or **Antigravity**. Your agent reads `https://builder.a7s.ai/start.md`, aligns on your product idea, runs `--plan`, scaffolds a **Docker-free $0 local preview**, and customizes the app into your actual product.

### Path B · Manual CLI (3-Minute Docker-Free Local Preview)

Requires **Node.js 24 LTS+** (`>=24.0.0`, compatible with Node 26 LTS) and **`pnpm 10.34.5`**:

```sh
git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder
pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant
cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

If GitHub is slow or unreachable, replace the first line with the copy from our website, built from the same public tag: `curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz && tar -xzf a7s-builder.tgz`

- **Local preview cost**: **$0** (no Docker, no API keys, no merchant accounts).
- **Going live starter budget**: Cloudflare Workers Paid (**$5/mo**, generous D1/R2 free tiers) + roughly **$10** starter API credit across your chosen AI providers (e.g. default sponsors BF16.ai + EvoLink, or OpenRouter + fal.ai) to verify real AI generation.
- Every generated project includes built-in **`AGENTS.md`** & **`CLAUDE.md`** so your coding agent keeps following Cloudflare `cf` CLI, SOLID extension, and `--a7s-*` design rules for the lifetime of the repo.

---

## Documentation Matrix

### Online Dual-Readable Module Guides (All 10 Modules)

Human editorial HTML paired with zero-redirect GFM `.md` twins — also indexed at [`/llms.txt`](https://builder.a7s.ai/llms.txt), [`/llms-zh.txt`](https://builder.a7s.ai/llms-zh.txt), and [`/llms-full.txt`](https://builder.a7s.ai/llms-full.txt).

| # | Module | English | 简体中文 |
| :---: | --- | --- | --- |
| 01 | **Quick Start** | [HTML](https://builder.a7s.ai/docs/getting-started/) · [`.md`](https://builder.a7s.ai/docs/getting-started.md) | [HTML](https://builder.a7s.ai/zh/docs/getting-started/) · [`.md`](https://builder.a7s.ai/zh/docs/getting-started.md) |
| 02 | **Themes & DESIGN.md** | [HTML](https://builder.a7s.ai/docs/themes-design-md/) · [`.md`](https://builder.a7s.ai/docs/themes-design-md.md) | [HTML](https://builder.a7s.ai/zh/docs/themes-design-md/) · [`.md`](https://builder.a7s.ai/zh/docs/themes-design-md.md) |
| 03 | **Auth & Account** | [HTML](https://builder.a7s.ai/docs/auth-account/) · [`.md`](https://builder.a7s.ai/docs/auth-account.md) | [HTML](https://builder.a7s.ai/zh/docs/auth-account/) · [`.md`](https://builder.a7s.ai/zh/docs/auth-account.md) |
| 04 | **Commerce & Billing** | [HTML](https://builder.a7s.ai/docs/commerce/) · [`.md`](https://builder.a7s.ai/docs/commerce.md) | [HTML](https://builder.a7s.ai/zh/docs/commerce/) · [`.md`](https://builder.a7s.ai/zh/docs/commerce.md) |
| 05 | **Admin Console** | [HTML](https://builder.a7s.ai/docs/admin-console/) · [`.md`](https://builder.a7s.ai/docs/admin-console.md) | [HTML](https://builder.a7s.ai/zh/docs/admin-console/) · [`.md`](https://builder.a7s.ai/zh/docs/admin-console.md) |
| 06 | **Agent & MCP** | [HTML](https://builder.a7s.ai/docs/agent-mcp/) · [`.md`](https://builder.a7s.ai/docs/agent-mcp.md) | [HTML](https://builder.a7s.ai/zh/docs/agent-mcp/) · [`.md`](https://builder.a7s.ai/zh/docs/agent-mcp.md) |
| 07 | **Media & Containers** | [HTML](https://builder.a7s.ai/docs/media-containers/) · [`.md`](https://builder.a7s.ai/docs/media-containers.md) | [HTML](https://builder.a7s.ai/zh/docs/media-containers/) · [`.md`](https://builder.a7s.ai/zh/docs/media-containers.md) |
| 08 | **Sandbox** | [HTML](https://builder.a7s.ai/docs/sandbox/) · [`.md`](https://builder.a7s.ai/docs/sandbox.md) | [HTML](https://builder.a7s.ai/zh/docs/sandbox/) · [`.md`](https://builder.a7s.ai/zh/docs/sandbox.md) |
| 09 | **Marketing & Blog** | [HTML](https://builder.a7s.ai/docs/marketing-blog/) · [`.md`](https://builder.a7s.ai/docs/marketing-blog.md) | [HTML](https://builder.a7s.ai/zh/docs/marketing-blog/) · [`.md`](https://builder.a7s.ai/zh/docs/marketing-blog.md) |
| 10 | **Analytics & Ops** | [HTML](https://builder.a7s.ai/docs/analytics-ops/) · [`.md`](https://builder.a7s.ai/docs/analytics-ops.md) | [HTML](https://builder.a7s.ai/zh/docs/analytics-ops/) · [`.md`](https://builder.a7s.ai/zh/docs/analytics-ops.md) |

### In-Repository Guides & Reference Docs

| Guide | English | 简体中文 |
| --- | --- | --- |
| **Agent Build & Launch Guide** | [START.md](START.md) (`builder.a7s.ai/start.md`) | Unified canonical guide (auto-matches user language) |
| **Installation & Incremental `--add`** | [docs/INSTALLATION.md](docs/INSTALLATION.md) | [docs/INSTALLATION.zh-CN.md](docs/INSTALLATION.zh-CN.md) |
| **Environment & Configuration Reference** | [docs/CONFIGURATION.md](docs/CONFIGURATION.md) | [docs/CONFIGURATION.zh-CN.md](docs/CONFIGURATION.zh-CN.md) |
| **Accounts, Mail & 3-Gateway Payments** | [modules/commerce/commerce/setup.md](modules/commerce/commerce/setup.md) | [modules/commerce/commerce/setup.zh-CN.md](modules/commerce/commerce/setup.zh-CN.md) |
| **Files, Agent Keys & Owner Directory** | [modules/commerce/commerce/resources.md](modules/commerce/commerce/resources.md) | [modules/commerce/commerce/resources.zh-CN.md](modules/commerce/commerce/resources.zh-CN.md) |
| **Marketing Shell (`/landing`, `/pricing`, `/blog`)** | [modules/marketing/marketing/setup.md](modules/marketing/marketing/setup.md) | [modules/marketing/marketing/setup.zh-CN.md](modules/marketing/marketing/setup.zh-CN.md) |
| **Agent Sandbox & Containers (`--add sandbox`)** | [modules/sandbox/sandbox/setup.md](modules/sandbox/sandbox/setup.md) | [modules/sandbox/sandbox/setup.zh-CN.md](modules/sandbox/sandbox/setup.zh-CN.md) |
| **Live Customer Media & Owner Studio** | [template/media/setup.md](template/media/setup.md) · [owner-setup.md](template/media/owner-setup.md) | — |
| **Cloudflare Deployment & Recovery** | [template/cloudflare.md](template/cloudflare.md) | [template/cloudflare.zh-CN.md](template/cloudflare.zh-CN.md) |
| **A7s Analytics & Local Iteration** | [guides/growth.md](guides/growth.md) · [analytics-admin.md](guides/analytics-admin.md) | [guides/growth.zh-CN.md](guides/growth.zh-CN.md) · [analytics-admin.zh-CN.md](guides/analytics-admin.zh-CN.md) |
| **Changelog, Contributing, Security & Legal** | [CHANGELOG.md](CHANGELOG.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) | [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [LICENSE](LICENSE) |

---

## About the Author & Community

<table>
  <tr>
    <td width="62%" valign="top">
      <h3>Liu Xiaopai (刘小排)</h3>
      <p>Founder of <strong>Raphael AI</strong> (3M+ MAU) and <strong>A7s.ai</strong>. Building open-source, agent-native infrastructure so solo builders and small teams can turn sharp ideas into revenue-generating AI products.</p>
      <ul>
        <li><strong>X (Twitter)</strong>: <a href="https://x.com/bourneliu66">@bourneliu66</a></li>
        <li><strong>WeChat Official Account</strong>: <strong>刘小排r</strong> (scan QR on the right)</li>
        <li><strong>Free Product Idea Brainstorming</strong>: Scan the <strong>AI Liu Xiaopai</strong> WeChat Mini Program QR code (<a href="./docs/assets/ai-liuxiaopai-qr.png"><code>docs/assets/ai-liuxiaopai-qr.png</code></a>) for free office-hours-style product coaching</li>
        <li><strong>Feedback &amp; Feature Wishes</strong>: <a href="https://github.com/A7s-AI/a7s-builder/issues/new/choose">GitHub Issues</a></li>
        <li><strong>Support &amp; Security</strong>: <code>builder@a7s.ai</code></li>
      </ul>
    </td>
    <td width="19%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/A7s-AI/.github/main/assets/wechat-qrcode.jpg" alt="WeChat Official Account: 刘小排r" width="148" />
      <br />
      <sub><strong>WeChat · 刘小排r</strong></sub>
    </td>
    <td width="19%" align="center" valign="top">
      <img src="./docs/assets/ai-liuxiaopai-qr.png" alt="AI Liu Xiaopai — Free Product Advisor" width="148" />
      <br />
      <sub><strong>AI Liu Xiaopai · Free Advisor</strong></sub>
    </td>
  </tr>
</table>

---

## License

Original source code and synthetic example data in this repository are licensed under the [MIT License](LICENSE) © 2026 A7s AI. Reserved brand marks, founder-authorized endorsement portraits, and the official WeChat Mini Program QR code (`docs/assets/ai-liuxiaopai-qr.png`), along with third-party software/font/media notices, are detailed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [MEDIA-LICENSE.txt](template/public/sample/MEDIA-LICENSE.txt).
