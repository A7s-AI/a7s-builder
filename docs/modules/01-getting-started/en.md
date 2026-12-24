---
slug: getting-started
order: 10
group: start
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --preset launch-assistant"
verify: "pnpm run test:core"
routes: [/, /studio, /api/version]
env_vars: [DEMO_MODE, MEDIA_LIVE]
commands: [create:starter, dev, build, test:core, deploy:check]
hero_image: /docs/assets/docs/getting-started/hero-en-light.webp
hero_dark_image: /docs/assets/docs/getting-started/hero-en-dark.webp
diagram: /docs/diagrams/getting-started.svg
start_anchor: "#5-step-1-and-2-docker-free-local-preview-cli-reference-and-two-layer-modularity"
prev: null
next: themes-design-md
title: "Quick Start: From Wish to Local Preview"
nav_label: "Quick Start"
summary: "Go from a single product wish to a Docker-free $0 local preview, add modules safely with --add, and preflight Cloudflare deployment with cf CLI."
hero_alt: "Local preview of Launch Studio at /studio with the product description form and sample briefs."
---

Start every **A7s Builder** project with a free, Docker-free local preview before touching cloud resources, API keys, or merchant accounts.

## Workflow & Pricing Overview

```mermaid
flowchart LR
  A["Wish + start.md"] --> B["--plan dry run"]
  B --> C["$0 local preview"]
  C --> D["--add modules"]
  D --> E["deploy:check (cf CLI)"]
  E --> F["Deploy after approval"]
```

| Stage | Command | Cost | What happens |
| --- | --- | --- | --- |
| Plan | `pnpm create:starter --target ../my-product --preset launch-assistant --plan` | $0 | Prints JSON file plan and checks for conflicts without writing files |
| Preview | `pnpm dev` | $0 | Runs Vite + local Worker runtime with `DEMO_MODE='true'` sample outputs |
| Extend | `pnpm create:starter --target ../my-product --add marketing,commerce --plan` | $0 | Adds modules while keeping your customized `src/routes/index.tsx` |
| Preflight | `pnpm run deploy:check --profile default` | $0 | Validates `cf build`, binding names, and required secret names offline |

Going live on Cloudflare Workers Paid starts at $5/month (including base usage allowances); AI model API usage and usage beyond included allowances are billed separately.

> [!TIP]
> Always run `--plan` before writing files. Verify the JSON output has no `conflicts` field before applying the command without `--plan`.

## Prerequisites

Make sure your machine has **Node.js 24 LTS+** (Node 26 LTS is compatible) and **pnpm 10.34.5**.

If Corepack is unavailable, as on Node.js 26, use `npm install -g pnpm@10.34.5` instead of the Corepack command below.

```sh
node -v
corepack enable && corepack prepare pnpm@10.34.5 --activate
pnpm -v
```

You do **not** need Docker, AI provider keys, or payment merchant accounts to run the local preview.

## Run a $0 Local Preview

Download the MIT-licensed source, inspect the dry-run plan, generate the project, and start `pnpm dev` (powered by the official Cloudflare `cf` CLI). The first command downloads the same public release as the Git tag, in one small file. To use GitHub only, run just the part after `||`:

```sh
curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz && tar -xzf a7s-builder.tgz || git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

File counts vary by release. A dry-run `--plan` response looks like this:

```json
{
  "project": "my-product-<random>",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 404,
  "kept": 0
}
```

> [!NOTE]
> `DEMO_MODE` is derived automatically at build time from your installed modules and `site.config.json`. Never add a `demoMode` field to `site.config.json`. Live media generation activates only after `media` is installed, Commerce or Owner Studio is active, and `media.enabled` is set to `true` (emitting `MEDIA_LIVE='true'`).

Open the printed local URL and click **Use an example → Preview sample** to test the full 15-second sample film, poster, voiceover, captions, and downloadable ZIP bundle. Pass `--name my-product` if you want a fixed Worker name instead of the random 12-hex suffix.

## Add Modules Without Overwriting Your Homepage

**A7s Builder** separates ten physical modules from feature flags inside `commerce`:

| Module | What it adds |
| --- | --- |
| `launch-assistant` | Full sample studio workflow and 7 prebuilt sample assets |
| `image`, `video`, `tts` | Individual studio modes and matching sample outputs |
| `agent-api` | `/agent.md`, REST `/api/v1/media/*`, and Streamable HTTP `POST /mcp` |
| `media` | Live AI generation pipeline, `/media` route, D1 queue ledger, and private R2 |
| `sandbox` | Caller-side `SandboxExecutor` (`$0` dry run locally, `@cloudflare/sandbox` for live) |
| `marketing` | 8-language `/landing`, `/pricing`, `/blog`, `/changelog`, and `/waitlist` |
| `a7s` | Preview for **A7s Analytics** (`/analytics-preview`) and read-only `/admin` setup |
| `commerce` | Accounts, credits ledger, **Waffo Pancake → Dodo Payments → Stripe**, and `/account` |

To add modules later from the `a7s-builder` checkout, run `--plan` first and then apply:

```sh
pnpm create:starter --target ../my-product --add marketing,commerce --plan
pnpm create:starter --target ../my-product --add marketing,commerce
cd ../my-product
pnpm install --frozen-lockfile
```

> [!WARNING]
> If you already have a live site that was **not** generated by A7s Builder, run `--plan` only. Never overwrite an existing framework directory.

When extending an A7s Builder project, `scripts/create.mjs` preserves your customized `src/routes/index.tsx` and checks Commerce migration pairing via `scripts/base-upgrade.mjs`.

## Local Quality Gates and Offline Deploy Check

Run these checks inside the generated project before deploying to Cloudflare:

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
pnpm run deploy:check --profile default
```

`deploy:check` runs offline with `cf@1.0.0` (`cloudflare.config.ts`) and verifies binding names and required secret names without touching your Cloudflare account. Check `GET /api/version` after an approved deploy to verify the running build metadata.

## Default Provider Choices (No Lock-In)

When you move past `$0` preview mode, you can keep any provider you already use or start with the official sponsors:

- **Text & reasoning**: BF16.ai (sponsor, uncensored LLM API) or OpenRouter (built-in Commerce text option).
- **Multimodal media**: EvoLink (sponsor, lower-cost multimodal API) or a custom adapter in `ProviderRegistry`.
- **Payments** (recommended order): **Waffo Pancake** (sponsor, no company required and AIGC-friendly) → **Dodo Payments** (sponsor, low-fee company payments) → **Stripe**.
- **Behavior analytics**: Analyze user behavior with **A7s Analytics** once you are ready to measure funnels, AI crawlers, and revenue attribution.

## Go Live on Your Cloudflare Account

When local preview and quality gates pass, sign in with a single-account `cf` CLI profile (`cf@1.0.0`), run the offline preflight, inspect remote prerequisites in read-only mode, and deploy only after reviewing resources and fees:

```sh
pnpm exec cf auth login --profile default
pnpm exec cf auth whoami --profile default --json
node scripts/deploy.mjs --profile default --discover-url
pnpm run deploy --profile default --remote-check --url "$ORIGIN" --secrets-file "$SECRET_FILE"
pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE"
```

Store runtime secrets in a `0600` JSON file outside the project, append `--create-missing --apply-migrations` only on an approved first-time database or live media rollout, and check `GET /api/version` once live. Full runbooks live in [template/cloudflare.md](https://github.com/A7s-AI/a7s-builder/blob/main/template/cloudflare.md) and [docs/INSTALLATION.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/INSTALLATION.md).

## Use Your Own Domain

Once your Worker is live and your domain is active in the same Cloudflare account (using Cloudflare DNS), attach a custom hostname through the [Cloudflare Dashboard](https://dash.cloudflare.com/) without manual DNS records:

1. Open **Workers & Pages**, select your deployed Worker, and go to **Settings** → **Domains & Routes**.
2. Click **+ Add**, choose **Custom Domain**, enter your full hostname (for example `app.example.com`), and confirm **Add Custom Domain**. If that hostname already has a `CNAME` record, Cloudflare cannot attach the Custom Domain; verify your cutover plan and what the existing record serves before removing any conflicting `CNAME`.
3. Cloudflare automatically creates the DNS record and provisions an SSL/TLS certificate; certificate issuance takes a short while before HTTPS traffic becomes active (see [Cloudflare Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)).
4. If Commerce or live Media callbacks are enabled, update `STARTER_COMMERCE_ORIGIN` and `seo.siteUrl` to the new `https://` domain and re-verify `GET /api/version`.

## Deploy Errors & Site Unreachable Troubleshooting

If installation, deployment, or opening your live site fails, check these three layers in order:

- **Install or local build fails (`pnpm install`, `cf build`)**: Verify `node -v` is Node.js 24+ and `pnpm -v` is `10.34.5`, then run `pnpm run deploy:check --profile default` to see exact missing bindings or secret names.
- **Deploy fails or Cloudflare login errors**: Run `pnpm exec cf auth whoami --profile default --json` to confirm the active account, re-run `--remote-check`, and inspect the full terminal error plus **Workers & Pages → Logs** in the Cloudflare Dashboard.
- **Site is unreachable after deploy**: Request `GET /api/version` to confirm the Worker responds, then check **Domains & Routes** for certificate status or a conflicting `CNAME`, and verify `STARTER_COMMERCE_ORIGIN` and required runtime secrets match your live URL.
- **Port in use (`EADDRINUSE`) and missing table (`no such table`)**: Pass `pnpm dev -- --port <free-port>` when the preview port is busy (port 9229 inspector conflicts auto-pick a free inspector port without switching your local DB). On `no such table`, verify migrations ran (`pnpm dev` applies local migrations automatically for `commerce` and for base-only apps with `APP_DB`; to run them yourself for `APP_DB`, use `CI=true pnpm exec cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --dir app-migrations --table app_migrations`; production deploys pass `--apply-migrations`).
- **Inspect live Workers logs**: To stream live logs, open **Workers & Pages → select your Worker → Logs → Live** — no config change needed. To store and search past logs, set `observability` in `cloudflare.config.ts` to `enabled: true` and redeploy.

## Upgrade an Existing Project

To pull newer **A7s Builder** updates safely into an existing generated project (whether you work manually or with Claude Code using Claude Opus 5.6, Codex, or Orca), start in the site source root with Node 24, Git, and pnpm and run the safe apply flow (it prints the plan first, backs up files, and writes only safe updates; see [UPGRADING.md](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#upgrade-an-existing-site)):

```sh
pnpm upgrade:starter --target /path/to/project-copy --apply-safe
```

Optional read-only preview uses `--plan`. Follow each printed `Next:` command in order—running `--migrate --remote-config` for a deployed site (or `--local` only for a stopped local preview) after reviewing the [Commerce migration preflight](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight) without editing `0001..0015`, then running `--verify` until `verified: true` before deploying. `userOwned` files are never overwritten, and `src/routeTree.gen.ts` is regenerated via `pnpm run typecheck`.
