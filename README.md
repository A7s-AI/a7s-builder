<div align="center">

# A7s Builder

Build with A7s Builder. Grow with A7s Analytics.

**Turn a single wish into a production-ready AI product on Cloudflare.**

[![Release](https://img.shields.io/github/v/release/A7s-AI/a7s-builder?style=flat-square&color=8F2429)](https://github.com/A7s-AI/a7s-builder/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-1D1C1A?style=flat-square)](LICENSE)
[![Website](https://img.shields.io/badge/website-builder.a7s.ai-FAF8F3?style=flat-square&labelColor=1D1C1A)](https://builder.a7s.ai/)
[![Agent Guide](https://img.shields.io/badge/agent%20guide-%2Fstart.md-8F2429?style=flat-square)](https://builder.a7s.ai/start.md)
[![Cloudflare Native](https://img.shields.io/badge/Cloudflare%20Native-cf%20CLI-F38020?style=flat-square&logo=cloudflare&logoColor=white)](docs/INSTALLATION.md)
[![Feedback](https://img.shields.io/badge/feedback-Issues-24292F?style=flat-square&logo=github)](https://github.com/A7s-AI/a7s-builder/issues/new/choose)

[简体中文](README.zh-CN.md) · [Agent Guide (`START.md`)](START.md) · **[Project Overview](https://builder.a7s.ai/)** · [Launch Story (X)](https://x.com/bourneliu66/status/2133824084421300387) · [Sponsors](#sponsors) · [Architecture](#core-architecture) · [Starter Comparison](#starter-comparison) · [Quick Start](#quick-start) · [About](#about-the-author--community)

</div>

---

Copy one sentence into **Codex · Orca · Claude Code · Antigravity** and preview the sample locally at **$0**:

```text
Please read https://builder.a7s.ai/start.md first, then turn “Create a poster and a narrated, captioned 15-second video from one product description” into a production-ready product. Show me a preview first.
```

> **Recommended Model & Harness (Updated Dec 2026)**
> - **Best Model**: **`GPT-6.3-Astra`** — consistently strongest on long-horizon architecture decomposition, Cloudflare resource binding, and multi-module verification.
> - **Best Harness**: **Codex** or **[Orca](https://orca.dev)** (Git worktree-isolated multi-agent execution & clean diff review; also fully compatible with **Claude Code** and **Antigravity**).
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

## Core Architecture

Born from the same production architecture behind **Raphael AI (3M+ monthly active users)**, A7s Builder is an MIT-licensed, agent-native AI product starter built natively for **Cloudflare** — designed for **Codex · Orca · Claude Code · Antigravity** from line one.

- **Wish-Driven Scaffolding & Two-Layer On-Demand Modularity**:
  - **Layer 1 (10 Physical Modules)**: Start lean with `--modules` or `--brief`, then grow incrementally with `--add` (`launch-assistant`, `image`, `video`, `tts`, `agent-api`, `media`, `sandbox`, `marketing`, `a7s`, `commerce`/`credit-packs`) — your customized homepage `src/routes/index.tsx` is always preserved.
  - **Layer 2 (Progressive Commerce Switches)**: Enable free sign-in and `/account` first, then turn on Google OAuth, PBKDF2 password auth, teams, Agent keys, Cloudflare Email, Turnstile bot protection, and payment gateways purely via configuration — zero database migration surgery.
- **100% Cloudflare-Native Core Triad (`Workers + D1 + R2`, `cf` CLI Only, Zero `wrangler`)**:
  - Standardized on **Cloudflare Workers (with Static Assets) + D1 + private R2** as the core foundation, paired with **Cloudflare Email Service** (default transactional email), opt-in **Cloudflare Turnstile** bot defense (canonical `siteverify` on template account sign-up and sign-in: email magic-link login/sign-up, password registration, and password login), **Queues + Cron + Access**, and **Serverless Cloudflare Containers & `@cloudflare/sandbox`** (`MEDIA_RENDERER` pool 4–32 slots + `--add sandbox` isolated agent execution).
  - Managed exclusively with the pinned official Cloudflare **`cf` CLI** and `cloudflare.config.ts`.
- **Full-Loop Payments: 3 Gateways × 3 Billing Models**:
  - **Waffo Pancake**, **Dodo Payments**, and **Stripe** are all end-to-end wired for **Subscriptions**, **Credit Packs**, and **One-Time Feature Unlocks** — with site-wide default + per-SKU provider routing, unified buyer checkout, webhook signature verification, idempotent grants, Dodo discount verification, Stripe proration review routing, and cross-batch full-refund reclaim.
- **Strict Ledger Isolation & Owner Governance**:
  - Personal and Team workspaces keep credits, orders, files, and API keys strictly isolated.
  - `/owner/directory` gives site owners audited user management, bans, manual credit adjustments, and review queue resolution with an immutable audit trail.
- **Agent-Ready Product Surface**:
  - Expose your own product to external agents out of the box via **`POST /api/v1/media/tasks` REST API** (prefix `/api/v1/media/*`, requires `media` + `agent-api`, active Commerce, `media.external`, and scoped user keys), Streamable HTTP **`POST /mcp`**, and **`GET /agent.md`** — sharing user-scoped `/account/apikeys` keys, separate rate limits for REST and MCP, and per-account `taskKey` deduplication.
- **Full Bilingual Admin Console, Admin MCP Control Plane & Redeem Codes**:
  - The RBAC-protected `/admin/*` workspace ships English and Chinese localization across overview, funnels, users (with ban durations, role filters, and page-size controls), credits, orders, subscriptions, redeem codes, blog CMS, reviews, support tickets, roles, permissions, audit, agent keys and approvals, waitlist, updates, and white-label runtime settings.
  - External admin agents connect via Streamable HTTP MCP at `/api/owner/agent/mcp` (or REST `/api/owner/agent/execute` and the `a7s-site-admin` CLI / local stdio MCP bridge) using revocable `a7s_adm_*` keys with capability ceilings, idempotency keys, human-only operation guards, approval queues, and immutable audit.
- **Commerce Migrations `0001..0011`, Redeem Codes & Split Auth / Account Center**:
  - Standalone sign-in routes (`/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, `/verify-email`) and an `AppShell` account center across `/account` overview, `profile`, `security`, `billing`, `credits`, `team`, `files`, `apikeys`, and `redeem` (plus `/account/support`), with legacy hash deep links redirected automatically.
  - Numbered migrations `0001..0011` (`0001..0008` immutable; `0009..0011` add admin RBAC, agent control plane, and redeem/invoices), toggleable redeem codes (`COMMERCE_REDEEM_ENABLED`), direct grants with `requestId` replay, OCP payment/auth lifecycle hooks, dual-source localized blogs, white-label emails and chrome, and 10 zero-purple presets (`vercel` default) with self-hosted OFL fonts.
- **Platform Security, Deliverability & Dual-End Bundle Budgets**:
  - Outermost baseline security headers (preserving `/admin` `DENY` and immutable caching), streaming request body byte limits returning HTTP `413`, safe R2 attachment/nosniff handling for active formats, `global_fetch_strictly_public`, and SQL `LIKE` wildcard escaping.
  - Password-reset and magic-link mail retries (200 ms backoff) with automatic failover to configured backup channels and anti-enumeration responses, plus Discord embed notifications alongside Telegram, Feishu, WeCom, and generic webhooks.
  - `pnpm run budget:check` verifies prebuilt server gzip and client homepage static `imports` closure budgets (keeping `/admin` chunks out of public home loads), wired into CI and `deploy.mjs` (`--prebuilt` supported); `/llms.txt` and `xhtml` sitemap hreflang alternates ship by default.
- **8 Languages Built In**:
  - English, 简体中文, 日本語, 한국어, Deutsch, Français, Español, and Português across the UI, marketing shell (`/landing`, `/pricing`, `/blog`, `/changelog`, `/waitlist`), legal pages (`/privacy`, `/terms`, `/refund`), and responsive HTML transactional emails.
- **Analyze User Behavior with [A7s Analytics](https://a7s.ai/?utm_source=github&utm_medium=readme&utm_campaign=a7s_builder_readme&utm_content=en) & Ship Data-Backed Fixes**:
  - See where users come from, what they try, where they get stuck, and which channel actually pays — with zero-code, non-blocking, PII-free `a7s_visitor_id` pass-through (strict 32-hex validation, zero DB schema changes) across **Waffo Pancake, Dodo Payments, and Stripe** (`cookieless: true` by default; retention & backfill rules in [`a7s.ai/docs/revenue.md`](https://a7s.ai/docs/revenue.md)).
  - Includes privacy-first `/analytics-preview`, RBAC-protected bilingual `/admin` console, full support for [`https://a7s.ai/agent.md`](https://a7s.ai/agent.md), the official remote MCP (`https://a7s.ai/mcp`, exposing 20–46 tools depending on connector and auth scope — see [`a7s.ai/docs/mcp.md`](https://a7s.ai/docs/mcp.md)), MIT offline skills (`npx skills add A7s-AI/a7s`), and local `pnpm growth site | read-event | cmo | preview | draft` so your agent reads real usage, previews a targeted fix on an isolated branch, and opens a GitHub Draft PR only when you approve.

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

- **Best for** Solo builders and small teams shipping paid AI tools with Codex, Orca, Claude Code or Antigravity who need credits, agent access and revenue attribution. [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) starts at $5/month. Extra usage and third-party services cost more.
- **When to look elsewhere** A static page builder may suit a brochure site. For a team committed to Next.js and self-hosted PostgreSQL or Kubernetes, consider Supastarter or MakerKit.

Across all modes, 43 distinct D1 tables include the separate Owner database and its deployment marker. Commerce accounts for 37 tables and 26 triggers, including five credit controls.

---

## Quick Start

### Path A · Wish-Driven with Your Coding Agent (Recommended)

Paste the wish at the top of this README into **Codex**, **[Orca](https://orca.dev)**, **Claude Code**, or **Antigravity**. Your agent reads `https://builder.a7s.ai/start.md`, aligns on your product idea, runs `--plan`, scaffolds a **Docker-free $0 local preview**, and customizes the app into your actual product.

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

- **Local preview cost**: **$0** (no Docker, no API keys, no merchant accounts).
- **Going live starter budget**: Cloudflare Workers Paid (**$5/mo**, generous D1/R2 free tiers) + roughly **$10** starter API credit across your chosen AI providers (e.g. default sponsors BF16.ai + EvoLink, or OpenRouter + fal.ai) to verify real AI generation.
- Every generated project includes built-in **`AGENTS.md`** & **`CLAUDE.md`** so your coding agent keeps following Cloudflare `cf` CLI, SOLID extension, and `--a7s-*` design rules for the lifetime of the repo.

---

## Documentation Matrix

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
