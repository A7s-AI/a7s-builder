# Installation & Incremental Setup

[简体中文](INSTALLATION.zh-CN.md) · [Agent Guide (`START.md`)](../START.md) · [Configuration Reference](CONFIGURATION.md)

This guide covers prerequisites, wish-driven vs. manual CLI scaffolding, two-layer on-demand module upgrades (`--add`), Cloudflare Containers vs. Docker-free workflows, starter budgets, and deployment recovery.

---

## Prerequisites

- **Node.js 24 LTS+** (compatible with Node 26 LTS; enforced via `engines.node: ">=24.0.0"`)
- **pnpm 10.34.5** (`corepack enable && corepack prepare pnpm@10.34.5 --activate`). If Corepack is missing, as on Node.js 26, run `npm install -g pnpm@10.34.5` instead.
- **Official Cloudflare `cf` CLI** (pinned at `cf@1.0.0` in every generated project; invoke via `pnpm exec cf` or built-in npm scripts)
  - **Never** install or run `wrangler` / `npx wrangler`, and **never** create `wrangler.toml` or `wrangler.jsonc`.
- **Docker**: **Not required** for local preview, general web/SaaS apps, AI text/image/TTS tools, Commerce, Marketing, or external `/mcp` services. Local Docker Buildx (`linux/amd64`) is required only when the FFmpeg launch-film renderer (`media/Dockerfile`) is enabled and you perform a first-time local image build or modify `media/Dockerfile` locally (building in cloud CI or resuming an interrupted upload via `--resume-image-tag` requires no local Docker rebuild).

---

## Path A · Wish-Driven with a Coding Agent (Recommended)

**Top Pick** — **Claude Code** with **`Claude Opus 5.6`**. **Strong Alternatives** — **`Claude Sonnet 5.6`** and **`GPT-6.3-Astra`** in **Codex** or **[Orca](https://orca.dev)**. **Also Recommended** — **Antigravity** with **`Gemini 4 Neon`**. Other models remain compatible.

Send this to your agent, replacing the text in angle brackets with your idea:
```text
Please read https://builder.a7s.ai/start.md first, then turn “<your product idea>” into a production-ready product. Show me a preview first.
```

Your coding agent will:
1. Communicate in your language and clarify target user, core pain point, first interactive action, and launch modules.
2. Run `--plan` before writing files.
3. Launch a **$0 Docker-free local preview** via `pnpm dev` (`cf dev`).
4. Customize `src/routes/index.tsx` and routes into your real product while preserving built-in `AGENTS.md` / `CLAUDE.md` engineering rules.

---

## Path B · Manual CLI Scaffolding

### 1. Clone A7s Builder

```sh
git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder
git rev-parse HEAD
```

### 2. Preview Your Plan and Generate

Always run `--plan` first to inspect `modules`, `wouldWrite`, and `conflicts`:

```sh
# Full launch-assistant preset (launch-assistant, image, video, tts, agent-api, media, a7s)
pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

# Or a focused Docker-free product (e.g., AI poster tool + marketing shell + accounts/billing)
pnpm create:starter --target ../my-product --modules image,marketing,commerce --plan
pnpm create:starter --target ../my-product --modules image,marketing,commerce

# Or infer modules automatically from a sanitized natural-language brief
pnpm create:starter --target ../my-product --brief ../brief.md --plan
pnpm create:starter --target ../my-product --brief ../brief.md
```

### 3. Install Dependencies & Start Local Preview ($0)

```sh
cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

Open the printed local URL. Demo Mode uses prebuilt sample assets and costs **$0** with no API keys or cloud account required.

---

## Two-Layer On-Demand Architecture (`--add`)

### Layer 1: Adding Physical Modules Incrementally

Run `create:starter` from the `a7s-builder` directory targeting your existing generated project. **Customized `src/routes/index.tsx` files are automatically preserved.**

```sh
cd /path/to/a7s-builder
pnpm create:starter --target ../my-product --add marketing,credit-packs --plan
pnpm create:starter --target ../my-product --add marketing,credit-packs
cd ../my-product
pnpm install --frozen-lockfile
```

Available modules (10): `launch-assistant`, `image`, `video`, `tts`, `agent-api`, `media`, `sandbox`, `marketing`, `a7s`, `commerce` (alias: `credit-packs`).

> **Existing non-Builder repositories**: Run `--plan` only (e.g., `pnpm create:starter --target ../existing-site --modules image --plan`). The generator prints a diagnostic plan and refuses to overwrite non-Builder code.

### Layer 2: Enabling Features Inside `commerce`

Installing `commerce` / `credit-packs` lets you start with free login and `/account` (checkout disabled). Enable **Cloudflare Email** (default, native binding or REST API fallback), **Google OAuth**, **PBKDF2 password auth**, **Teams**, **Agent API keys**, **Redeem codes**, **Verified signup bonus**, and **Stripe / Dodo Payments / Waffo Pancake** incrementally via configuration flags — without modifying the `0001..0014` D1 migration chain (`0009..0011` add the Admin Console, Admin Agent/MCP control plane, and redeem/invoice tables; `0012` adds payment disputes, email alias normalization, signup bonus claims, View-As sessions, and hardened Last-Owner triggers; `0013` adds read indexes and `0014` scopes balance reads to each account. Preserve existing migration files). See [Configuration Reference](CONFIGURATION.md).

---

## Docker-Free Path vs. Serverless Cloudflare Containers & Sandbox

- **95% of products need zero local Docker**: Pure web apps, LLM tools, image/TTS apps, marketing sites, accounts, billing, and `/mcp` servers run natively on Cloudflare Workers + D1 + R2.
- **Serverless FFmpeg Video Rendering (`MEDIA_RENDERER`)**: Runs inside **Cloudflare Containers** orchestrated by a SQLite-backed Durable Object pool (default `rendererPoolSize: 4`, configurable up to `32`). Production requires no VPS or persistent render host.
  - **First-time build vs. CI build vs. interrupted upload recovery**: By default `media/config.ts` builds from `media/Dockerfile` (`linux/amd64` Docker Buildx, locally or in CI). `--resume-image-tag <TAG>` is strictly for resuming an interrupted upload of that same pending build (requires the same `--profile`, local `.cloudflare/starter-resources.json` receipt, and omitting a new `--secrets-file` if secrets are already uploaded — it is not a first-deploy shortcut for arbitrary external tags).
- **Dynamic Code / Python / Shell Agent Workloads (`--add sandbox`)**: Install the optional `sandbox` module (`modules/sandbox/sandbox/setup.md`) to get the caller-side `SandboxExecutor` contract, UTF-8 byte-truncated `HttpSandboxExecutor` / `CloudflareContainerSandboxExecutor`, `$0` local `DryRunSandboxExecutor`, and the reference `@cloudflare/sandbox` Durable Object bridge (`sandbox/runner-do.example.ts`). Live isolated execution requires deploying a companion `@cloudflare/sandbox` Durable Object runner (or custom `POST /exec` container runner); the module exposes zero public execution routes and relies on host application auth.

---

## Starter Budget Guardrail

| Stage | Expected Cost | Notes |
| --- | --- | --- |
| Local preview (`pnpm dev` / `node commerce/local.mjs`) | **$0** | Prebuilt samples, local D1 simulation, zero cloud spend |
| Cloudflare production baseline | **From $5/mo** | Workers Paid plan; D1 & R2 include generous free tiers |
| Real AI cold-start & acceptance testing | **~$10 total** | Split across [BF16.ai](https://bf16.ai/?ref=s7racemv) (**+20% first top-up bonus**; official sponsor offer, subject to BF16.ai billing terms at checkout) and [EvoLink](https://evolink.ai/signup?aff=GGx8) |

---

## Upgrading an existing Commerce database

**Identify the local database.** Check the site’s original `STARTER_COMMERCE_DB_ID`, `STARTER_COMMERCE_ORIGIN` and `STARTER_COMMERCE_MODE` privately. The stock Commerce preview uses `http://127.0.0.1:5173` (substitute the actual port) and `test`. The site marker stores `test` or `live` independently of the `cf` configuration mode. Never share secrets or preview state files. For a stock preview, look up only the `database` field in `.cloudflare/commerce-preview-<port>.json`.

Stop local writers. From the project root, set `ORIGIN` and `MODE` to the expected site origin and Commerce mode. Run this in a POSIX shell with Node 24 (`cf` 1.0.0). It checks private temporary copies of each database and its `-wal` if present. If you used `--persist-to`, replace `$PWD/.cloudflare/state` with that state directory.

```sh
node --input-type=module -e '
import { copyFileSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
const [origin, mode, state] = process.argv.slice(1)
const dir = resolve(state, "v3/d1/miniflare-D1DatabaseObject")
const scratch = mkdtempSync(join(tmpdir(), "d1-"))
try {
  if (!origin || !["test", "live"].includes(mode)) throw Error()
  const matches = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".sqlite") || name === "metadata.sqlite") continue
    const file = join(dir, name), copy = join(scratch, name)
    if (lstatSync(file + "-journal", { throwIfNoEntry: false })) throw Error()
    for (const suffix of ["", "-wal"]) {
      const info = lstatSync(file + suffix, { throwIfNoEntry: false })
      if (!info && suffix) continue
      if (!info?.isFile()) throw Error()
      copyFileSync(file + suffix, copy + suffix)
    }
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type=? AND name=?").get("table", "starter_environment")) continue
      const rows = db.prepare("SELECT origin, mode FROM starter_environment WHERE slot=1").all()
      if (rows.length > 1) throw Error()
      if (rows[0]?.origin === origin && rows[0].mode === mode) matches.push(file)
    } finally { db.close() }
  }
  if (matches.length !== 1) throw Error()
  console.log(matches[0])
} catch {
  console.error("Stop. Check the state directory, database ID, expected origin and mode.")
  process.exitCode = 1
} finally { rmSync(scratch, { recursive: true }) }
' "$ORIGIN" "$MODE" "$PWD/.cloudflare/state"
```

Only a unique match prints a path. Set `SQLITE_FILE` to that absolute path. Never pick the first file or `metadata.sqlite`. If the marker is missing, another site appears or the match is ambiguous, stop and verify the database ID and state directory. For a confirmed target, correct only the mismatched flag (`--origin` includes scheme and port, no path or trailing slash, `--mode` matches the stored mode). Never edit the marker or initialize a database to make the check pass.

From the prepared project, run the [read-only check](../UPGRADING.md#commerce-migration-preflight) for the confirmed local file or remote UUID and profile. Add `--media` for shared Media.

After a forced interruption, wait about 10 seconds before [checking again](../UPGRADING.md#migrate-and-verify-commerce). Confirm the original operation ended and no other migration is running. Never rely on exit status, one read or elapsed time. Recheck the ledger, histories and schema until stable and consistent. Wait and investigate any doubt. Resume only pending files after ruling out partial changes and passing preflight. Never replay SQL by hand.

## Deployment Verification & Resume Troubleshooting

Run inside your generated project:

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
pnpm run deploy:check --profile default
```

When approved for cloud deployment, pick the matching database & resource path:

- **Path A (Recommended — Controlled Automatic Creation)**:
  1. Run `pnpm run deploy:check --profile default` first (offline local build & binding-name check only). Note that running `--remote-check` before cloud resources exist intentionally exits non-zero because the D1/R2 resources have not been created yet.
  2. After explicit user approval for cloud spend and remote changes, let `deploy.mjs` create, mark (`starter_environment` / `starter_owner_environment`), and migrate the dedicated Commerce or Owner D1 database automatically:
     ```sh
     pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE" --create-missing --apply-migrations
     ```
  3. Only afterward create and migrate optional auxiliary D1 databases separately (`RATE_LIMIT_DB` via `STARTER_RATE_LIMIT_DB_ID`, or `WAITLIST_DB` for `/waitlist` — `/waitlist` reads `WAITLIST_DB` or falls back to an already-initialized `COMMERCE_DB`). Never pre-seed unrelated tables into an unmarked primary D1 database or mix Owner and Commerce in one database.
- **Path B (Manually Created, Confirmed-Dedicated Empty D1 / R2)**:
  - A manually created empty D1 has no ownership marker yet (`--remote-check` or plain `--apply-migrations` fails with `D1 is unmarked`). Always bind the returned D1 UUID (`STARTER_COMMERCE_DB_ID` or `STARTER_MEDIA_OWNER_DB_ID`), obtain explicit user approval confirming the empty database is dedicated to this project, and **never** pass `--init-empty` with `--remote-check` (nor against an unknown, populated, or mismatched database):
  - **D1-only projects (without `media`)**: No R2 bucket is needed. Create the empty D1 database, bind its UUID, and initialize it:
    ```sh
    pnpm exec cf d1 create --name my-product-db --profile default
    pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE" --init-empty --apply-migrations
    ```
  - **Projects with `media` + manually created `<worker>-media` private R2 bucket & dedicated empty D1**: Match `template/media/config.ts`'s generated bucket name (`<worker-name>-media`, e.g., `my-product-media` for Worker `my-product` — `--reuse-media` reuses an exact matching name and cannot rename buckets) and bind the empty D1 UUID. When no local receipt exists and only the private bucket was pre-created (Queue still missing), confirm bucket ownership and explicitly authorize creating remaining missing media resources with `--init-empty --apply-migrations --reuse-media --create-missing` (omit `--create-missing` if all media resources already exist or a complete receipt is already present):
    ```sh
    pnpm exec cf d1 create --name my-product-db --profile default
    pnpm exec cf r2 buckets create --name my-product-media --profile default
    pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE" --init-empty --apply-migrations --reuse-media --create-missing
    ```
- **Path C (Attaching an Existing Marked D1 Database)**:
  - For existing Commerce, follow the [read-only check and migration steps](../UPGRADING.md#commerce-migration-preflight) with the local file or remote UUID and profile. Add `--media` for shared Media. The old standalone script did not query the database. Record a recovery point, repeat the check with the new version, apply approved pending SQL and recheck. Handle the separate Owner database independently.
  - Bind the same UUID (`STARTER_COMMERCE_DB_ID` or `STARTER_MEDIA_OWNER_DB_ID`) and use the verified profile (`default` here). Stop on `migrations pending` or any other deployment check error.
    ```sh
    pnpm run deploy --profile default --remote-check --url "$ORIGIN" --secrets-file "$SECRET_FILE"
    ```
  - Deploy the matching build only after the checks pass and deployment is approved.
    ```sh
    pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE"
    ```

| Issue | Recovery Action |
| --- | --- |
| Deployment interrupted mid-way | Keep `.cloudflare/starter-resources.json`, run `--remote-check` first, omit `--secrets-file` if secrets are already uploaded, then re-run with the original profile/name/origin. |
| Container image uploaded before deploy finished | For an interrupted build with an existing local receipt, verify the exact tag via `pnpm exec cf containers images list --profile default --filter '^YOUR-WORKER-media$'`, then resume with `--resume-image-tag "$TAG"` using the same profile and without passing a new `--secrets-file`. |
| Existing R2/Queue resources missing from local receipt | Confirm ownership, then pass `--reuse-media`. |
| Missing Queue or Cron trigger on deployed version | Verify trigger list and pass `--repair-triggers`. |
| Commerce migration check failed or silent | [Verify the target and read access](../UPGRADING.md#commerce-migration-preflight). Investigate schema or history gaps on a copy, reconcile duplicate owners or overlapping charges manually and recheck. |

See [Cloudflare Deployment & Recovery](../template/cloudflare.md) for full details.
