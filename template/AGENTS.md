# AGENTS.md — Engineering Rules for This A7s Builder Project

This project was generated with **A7s Builder v1.8.0** (MIT, `https://github.com/A7s-AI/a7s-builder`). Follow these ground rules whenever extending, testing, or deploying this app with **Claude Code**, **Codex**, **Orca**, **Antigravity**, or any coding agent.

## 1. Six Non-Negotiable Safety Baselines

1. **Secret Hygiene**: Never hardcode API keys, webhook secrets, or tokens in code, logs, or client bundles; never ask users for plaintext secrets in chat; never commit `.dev.vars`, `.env*`, or `*.secrets.json`. Keep runtime secrets in an untracked local `.dev.vars` or an external `0600` JSON file passed to `--secrets-file` / Cloudflare Worker secrets.
2. **Cost & Cloud Infrastructure Boundary**: Local preview (`pnpm dev`) costs **$0**. Never provision billable cloud resources, deploy, or trigger paid AI / payment calls without explicit user approval. Standardize exclusively on **Cloudflare** with the pinned official `cf` CLI (`pnpm exec cf`, `cloudflare.config.ts`) — **NEVER** install/run `wrangler` or create `wrangler.toml` / `wrangler.jsonc`.
3. **Immutable SQL Migrations**: Never modify shipped numbered SQL migrations (`commerce/migrations/0001..0015` and existing `media/migrations/` files). Add schema changes only as new sequential migrations, and place custom domain tables in `app-migrations/` with an `app_` table prefix.
4. **Server-Side Auth & Tenant Isolation**: Enforce authentication and RBAC capability checks on the server for all protected and `/admin/*` endpoints. Strictly isolate personal and team/account scopes — never trust client-supplied `userId`/`accountId`, never auto-elevate the first registered user to admin, and cancel/clear private client caches on account switch or logout.
5. **Payment Idempotency**: Always verify payment gateway webhook signatures before processing, and deduplicate every event by unique provider event reference. Never double-credit, double-charge, or grant entitlements without verified settlement.
6. **Refund & Dispute Protection**: Route all refunds, chargebacks, and proration changes through the ledger reclaim state machine and owner review queue so already-spent credits stay reconciled. Never mutate credit balances directly outside the ledger.

> **Commerce Mandatory Read**: When Commerce is installed (`src/commerce/`), before modifying **any** payment, checkout, credit ledger, webhook, refund, dispute, or auth code (`src/commerce/**`, `commerce/**`), you **MUST** first read `.agents/skills/commerce-billing/SKILL.md` in full.

## 2. General Engineering Rules

- **Match User Language**: Communicate, plan, and author user-facing copy in the user's language (keep CLI commands, identifiers, and URLs verbatim).
- **Search Live Docs First**: Verify Cloudflare (`https://developers.cloudflare.com/llms.txt`, `https://developers.cloudflare.com/cf/llms.txt`, `pnpm exec cf cli search`, `pnpm exec cf schema`) and external AI/payment docs instead of relying on stale memory.
- **Runtime & Import Hygiene**: Require **Node.js 24 LTS+** and `pnpm 10.34.5`. Biome enforces `noRestrictedImports` on `src/**` (never import `node:fs`, `node:child_process`, `node:net`, `node:tls`, or `node:os` in browser/Worker modules; put Node scripts in `scripts/`).
- **Zero Vendor Lock-In & SOLID Extension Points**: Honor any user-selected AI or payment provider immediately and never silently switch or borrow another provider's key. Extend through built-in registries (`src/media/ai/registry.ts`, `src/commerce/providers/`, `src/commerce/mail/`, `src/kernel/auth-hooks.ts`, `src/commerce/account-custom.tsx`).
- **Apple-Grade, Zero-Purple UI**: Use Tailwind v4 OKLCH semantic tokens (`src/styles/`), keep `--primary` separate from `--destructive`/`--success`/`--warning`, preserve light/dark modes, 8-locale UI (`en/zh/ja/ko/de/fr/es/pt`), and `product.config.json` as the single source of product identity.

## 3. On-Demand Project Skills (Load Only When Needed)

Canonical skills live in `.agents/skills/` with thin Claude Code stubs in `.claude/skills/`. Read the matching `SKILL.md` before working in that area:

| Skill | Path | Trigger / Ownership |
| --- | --- | --- |
| `commerce-billing` | `.agents/skills/commerce-billing/SKILL.md` | **Mandatory before touching** payments, ledger, webhooks, refunds, auth, Google One Tap, mail, or `/account` |
| `media-providers` | `.agents/skills/media-providers/SKILL.md` | Live AI providers (BF16.ai, EvoLink, OpenRouter, fal.ai), `MEDIA_RENDERER`, Sandbox, security headers, SEO, presets |
| `a7s-site-admin` | `.agents/skills/a7s-site-admin/SKILL.md` | `/admin/*` RBAC console, runtime config, Admin Agent Control Plane CLI & stdio MCP bridge |
| `design-theme` | `.agents/skills/design-theme/SKILL.md` | Customize brand palette, `DESIGN.md` presets, typography, or visual polish |
| `generate-asset` | `.agents/skills/generate-asset/SKILL.md` | Generate static brand/hero/OG imagery via EvoLink MCP/API |
| `add-feature` | `.agents/skills/add-feature/SKILL.md` | Add a vertical feature slice (`app_*` D1 tables, API, UI, 8-locale i18n) |
| `security-scan` | `.agents/skills/security-scan/SKILL.md` | Run deterministic + semantic pre-ship security & hygiene checks |
| `launch-audit` | `.agents/skills/launch-audit/SKILL.md` | Five-dimension launch audit (responsive, theme, SEO, perf, security) |
| `deploy-cf` | `.agents/skills/deploy-cf/SKILL.md` | Interactive Cloudflare deployment via `scripts/deploy.mjs` & `cf` CLI |
| `upgrade-a7s` | `.agents/skills/upgrade-a7s/SKILL.md` | Plan and apply upstream A7s Builder template upgrades |
| `growth-loop` | `.agents/skills/growth-loop/SKILL.md` | A7s Analytics MCP + `pnpm growth` behavior-driven iteration |

## 4. Essential Commands

```sh
pnpm dev                        # $0 local preview (auto-runs commerce/local.mjs when Commerce is installed)
pnpm run first-draft:check      # Check for unreplaced starter placeholders
pnpm run lint && pnpm run typecheck && pnpm run build && pnpm run budget:check
pnpm test                       # Full verification suite
pnpm run deploy:check --profile default
```

- **Add modules later** (preserves customized `src/routes/index.tsx`): run `pnpm create:starter --target <this-dir> --add <module> --plan` then apply from your `a7s-builder` checkout (`launch-assistant`, `image`, `video`, `tts`, `agent-api`, `media`, `sandbox`, `marketing`, `a7s`, `commerce`).
- **Upstream bugs**: Draft a sanitized report (zero secrets, IDs, or local paths) and submit only after user approval at `https://github.com/A7s-AI/a7s-builder/issues/new/choose`.

See [README.md](README.md) and [cloudflare.md](cloudflare.md) for deployment and recovery details.
