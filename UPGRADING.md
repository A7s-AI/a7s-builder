# Upgrading an A7s Builder Project

## Upgrade an existing site

Open a terminal in the **site source root** containing `starter.json`. You need Node 24 or later, the Git executable and pnpm. You can start without a Git repository or a Builder checkout. Review [uncommitted changes](#uncommitted-changes) first. If you only have a deployed site, recover its source first.

For an existing Commerce site with a known database, upgrades take **3 commands** (usually within a few minutes) when your edits do not overlap upstream changes (whether or not you added your own dependencies), **about 5 commands** (usually within a few minutes; the CLI guides you file by file through each merge) when customized files overlap upstream changes, and **4 commands** (usually within a few minutes) on a fresh clone without `node_modules` (`--verify --install`). When customized files overlap with upstream changes, the terminal guides you through each merge step by step before migration and verification. Adding the optional read-only preview (`--plan`) before a non-overlapping upgrade makes four commands.

1. **Review and apply files.** Copy **Review and apply safe files** (查看并应用安全文件) from `/admin/updates` or use the [first command below](#first-command-for-older-sites) on older sites, including v1.1.4. It downloads Builder, prepares its tools, shows the plan and runs `--apply-safe` in one go. It can write files immediately. Keep the download and the [recovery commands](#file-backups-and-recovery). Stop for any conflicts or [manual work](#owner-files-and-merge-proposals).
2. **Check the database and authorize migration.** Copy the full line after `Next:`. For a deployed site expect `--migrate --remote-config`. If it says `--local`, stop and [check the target](#choose-the-database) unless you intend to upgrade a stopped local preview. For multiple previews select the confirmed port with `--local-port`. Check the database, origin, mode, pending files and [write restrictions](#migrate-and-verify-commerce). Pause affected writers for `0015`. Only then type `yes` once. Non-interactive writes require explicit `--yes`. Without confirmation this step only checks. Pending SQL requires a verified recovery point.
3. **Verify.** Copy the new `Next:` command with `--verify` for the same target. This checks files, version metadata, migration histories, actual schema, and runs the project's native `pnpm run typecheck` (which automatically keeps the generated route tree in sync for newly added routes). When dependencies are missing or `package.json` / `pnpm-lock.yaml` changed, `--verify` reports **Not checked yet** (还没检查) with **exit code `3`** and prints `--verify --install` to run `pnpm install --frozen-lockfile` and `pnpm run typecheck`. Exit codes: **`0`** = complete, **`3`** = not checked yet, **`1`** = failed or missing changes. **Only deploy after `--verify` reports complete (exit code `0`, `verified: true`)** and no pending work (只有 `--verify` 显示完成且退出码为 0 才能部署), then obtain approval to deploy separately.

Both follow-up commands include the downloaded `scripts/upgrade.mjs` path and your project path after `--target`. Keep their quoting intact. If a step stops or repeats `--migrate`, resolve the reported issue before proceeding. Extra setup, retries, manual merges and deployment count separately. A site without a database goes straight to verification. Standalone Owner Studio and Media require [separate handling](#manual-upgrade).

### First command for older sites

Use this line from the site source root if the page only offers a preview or is missing (as in v1.1.4). Old commands hard-code `--plan` and remove their temporary copy. Never append flags to them. After a successful old preview, use the full apply command printed after `Next:` or copy this same line.

```sh
node -e "const{mkdtempSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path'),{execFileSync}=require('node:child_process');const m=process.argv[1];if(process.argv.length===2&&['--plan','--apply-safe'].includes(m)){}else process.exit(2);const d=mkdtempSync(join(tmpdir(),'a7s-upg-')),win=process.platform==='win32',env={...process.env};for(const k of Object.keys(env))if(/^GIT_|^NODE_OPTIONS$/i.test(k))delete env[k];Object.assign(env,{GIT_CONFIG_GLOBAL:win?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0'});const run=(bin,args,cwd=d)=>execFileSync(bin,args,{cwd,env,stdio:'inherit'});try{run('git',['-c','http.followRedirects=false','-c','protocol.allow=never','-c','protocol.https.allow=always','clone','--no-tags','--depth','1','https://github.com/A7s-AI/a7s-builder',d]);if(m==='--apply-safe'){const a=['install','--frozen-lockfile','--ignore-scripts'];run(win?'cmd.exe':'pnpm',win?['/d','/c','pnpm',...a]:a,join(d,'template'))}run(process.execPath,[join(d,'scripts/upgrade.mjs'),'--target',process.cwd(),m])}catch(e){process.exitCode=e.status||1}finally{if(m==='--plan')rmSync(d,{recursive:true,force:true})}" -- --apply-safe
```

### Choose the database

- **Deployed site.** The tool selects `--remote-config` when it finds `.cloudflare/starter-resources.json`. Use the original deployment receipt and the authorized environment with `STARTER_COMMERCE_DB_ID`, `STARTER_COMMERCE_ORIGIN`, `STARTER_COMMERCE_MODE` and `CF_PROFILE` (or `--profile`). Check the authorized single-account profile, database UUID, origin and `test` or `live` mode. If the receipt is missing, recover it from your deployment records before using this path. Never substitute a preview database.
- **Local preview.** Stop local writers first. `--local` uses a unique matching `http://127.0.0.1:` preview in `test` mode. For several candidates, use the full printed command with `--local-port` and the intended port number in place of `--local`. Verify the selected port again in the next command. Local failure never authorizes remote access. Keep `.cloudflare/commerce-preview-<port>.json` private.
- **Adding Commerce to an older site.** Upgrade and verify the base before running `--add commerce`. On a v1.3.0 image site, adding Commerce directly can finish with outdated admin and test helpers that fail type checking.

### File backups and recovery

With or without `.git`, the tool saves original bytes and a manifest of changed and added files outside the project under `~/.a7s-builder/upgrades/` before writing. Each subsequent step inherits earlier pre-upgrade snapshots so one final `--restore-files` command reverts upgraded files, manual merges, and version metadata together while also clearing saved confirmation records.

To undo an upgrade, first preserve any unrelated later edits (if you edited a manually merged file after confirming, `--restore-files` saves a verified copy first and aborts without overwriting if saving fails). If **no database migration has run yet**, restoring files alone is sufficient. Once a **database migration has already run**, restoring from **v1.3.0 or later (`>= v1.3.0`)** still only requires restoring files (old code works with the upgraded database with no differences for normal payments, refunds, and disputes), while restoring from an **earlier version (`< v1.3.0`: `v1.1.4` cannot restore files alone, and `v1.2.x` is untested and treated as requiring database restore)** requires restoring the database backup together with the files ([separate database recovery](#emergency-restore-only)). **Warning: restoring the database will lose any new orders and credits created after the upgrade — export any new orders and credits created since the upgrade before restoring the database backup, then reapply them manually afterward (恢复数据库会丢掉升级后新产生的订单和积分；恢复前请先导出升级后产生的新订单和积分，退回后再手工补上).** Stop on unexpected post-backup edits, links or a damaged manifest.

### Uncommitted changes

Review the paths reported by the tool. Save your intended changes in a commit or use a separate clean copy. Check ignored files and keep local secrets private. A project without Git must sit outside any other Git worktree. Never reset the site to make the check pass.

### Owner files and merge proposals

Keep `userOwned` files such as your homepage and site configuration intact. For `needsAgentMerge`, review the external `review.json` and give the agent the printed `agentInstructions`. Compare `owner`, the trusted `base` when available, `upstream` and `changes.diff`. Inspect each `proposed` result separately, even if it merged cleanly. Preserve originals on collisions and conflicts. A successful build alone cannot clear a pending review.

For a customized route, merge the source under `src/routes/` in an isolated copy. If `src/routeTree.gen.ts` appears in `needsAgentMerge`, regenerate it with `pnpm run typecheck` and inspect the result. Never merge the generated tree by hand. Keep migration and deployment on hold while the tool reports unresolved changes.

### Manual upgrade

Use the [agent procedure](#agent-upgrade-protocol-6-mandatory-steps) for a pinned release or an isolated investigation. Follow the [Commerce checks](#commerce-migration-preflight) for an existing database. For standalone Media follow the [Owner Studio guide](template/media/owner-setup.md) and keep `starter_owner_migrations` separate. Do not rerun old release instructions for work already verified.

## Agent Upgrade Protocol (6 Mandatory Steps)

For an agent performing a manual upgrade on an isolated copy, keep a separate record of these checks.

1. **Generate a read-only upgrade plan**. Run this command from the root of the new A7s Builder checkout. Replace `/path/to/project-copy` with the absolute path to an isolated copy of your project. Quote the path if it contains spaces.
   ```sh
   pnpm upgrade:starter --target /path/to/project-copy --plan
   ```
2. **Read the project baseline**: Inspect `starter.json` (`version`, `name`, `source`), installed markers in `src/features/installed/`, and whether `src/commerce/entry.ts` exists. Review [uncommitted changes](#uncommitted-changes) before touching files.
   Inspect `autoUpgrade` (unmodified stock base files), `userOwned` (never overwritten), `needsAgentMerge` (customized shared base files), `conflicts`, and `upgradingEntries`.

   After you add a page, `src/routeTree.gen.ts` may still appear in `needsAgentMerge`. Keep your source routes in `src/routes/` and merge any changes there. From the project copy’s root, run `pnpm run typecheck` to regenerate the tree. Do not merge the generated file by hand.
3. **Apply version entries oldest-to-newest**: Follow every `## vX.Y.Z` entry below strictly greater than `starter.json.version` up to your target version. Before any Commerce migration, follow the [read-only check](#commerce-migration-preflight) below. Keep every listed **Files that move together** group synchronized in the same commit. Always copy binary assets such as `.woff2` font files and images byte-for-byte with `cp` or `copyFileSync` (plus their license directories such as `src/assets/fonts/LICENSES/`), never with text editing or text merge tools.
4. **Never break D1 ledger invariants**: Never edit published historical Commerce migrations (`commerce/migrations/0001..0015`). Always upgrade Commerce runtime code and numbered migrations as a complete matched release set.
5. **Run full verification gates**:
   ```sh
   pnpm install --frozen-lockfile && pnpm run lint && pnpm run typecheck && pnpm run build && pnpm run test:core
   ```
   Run installed module suites (`test:commerce`, `test:marketing`, `test:media`, `test:sandbox`), `node .agents/skills/security-scan/scripts/scan.mjs`, and `pnpm run deploy:check`.
6. **Deliver an exact-value Human Handoff Checklist**: At the end of the upgrade, list every manual action required by the site owner using exact command names, migration filenames, and environment variable keys (never fabricate cloud IDs or secrets).

---

## Commerce migration preflight

**Repeat old checks.** Before v1.5.0 the standalone script could exit 0 without querying the database. With a current checker, running without arguments prints usage and exits nonzero. This only identifies the interface. Obtain the current CLI and matching files from the [first command](#first-command-for-older-sites) before relying on a result. For a manual copy, stage `commerce/preflight.mjs` and `commerce/settlement-preflight.mjs` with their dependencies in `scripts/` and `media/`, migrations and matching runtime. Preserve historical SQL. Install the locked dependencies with `pnpm install --frozen-lockfile` in the generated project copy.

The normal `--migrate` step includes preflight and detects shared Media. For an independent read-only check of a **stopped local preview**, run this in the upgraded project root.

```sh
node commerce/preflight.mjs --local-preview
```

For multiple previews append `--local-port` and the verified port. Add `--media` if Media shares the database. Stop on silence, errors, ambiguity or an unexpected result. Check the profile and read permissions. Never initialize a missing target, edit `starter_environment` or pick the first SQLite file.

### Explicit targets for manual checks

For a custom local state directory (including `--persist-to`), confirm the database ID, state root and absolute shard path privately. Exclude `metadata.sqlite` and preserve any `-wal`. Set `SQLITE_FILE` to that verified path. For remote D1 use the confirmed UUID as `DB_ID` and authorized profile as `PROFILE`. Set `ORIGIN` to the recorded origin with scheme and port, without a path or trailing slash. Use the recorded mode in place of the example `test` or `live`. Choose one read-only example and add `--media` for shared Media.

```sh
node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test
```

```sh
node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live
```

Require exit 0 and a report matching the intended target. A passing check can still list pending files. Inspect history gaps, duplicate owners or overlapping charges on an isolated copy. Resolve discrepancies and repeat the check before migration.

### Migrate and verify Commerce

Use the tool’s decision for the actual history and pending SQL. Check custom writers separately. Run only one migration command at a time per database. Follow [maintenance precautions](#when-maintenance-is-necessary) where a write pause is required.

- **Pending `0015_payment_settlement.sql`.** Schedule a low-traffic window starting before confirming `yes` on the migration and lasting until the upgraded build is deployed and serving traffic (the migration itself usually takes only a few seconds). During the window, do not issue refunds, adjust credits, or process historical disputes in the admin console, do not run custom scripts that write directly to D1, and pause queue consumers and scheduled jobs. **Do not disable or delete payment webhook endpoints** at Stripe, Dodo Payments, or Waffo Pancake during maintenance (Stripe stops all further automatic retries for an event if its webhook endpoint is disabled or deleted when a retry runs). If you use a maintenance page, it must return HTTP `503` (an error status) to payment webhook notifications, never `200`. Once the upgraded site is live and reachable, check delivery logs at every active provider regardless of how long maintenance took and manually redeliver any failed events (**Stripe**: open the event in Stripe Dashboard and click **Resend**; **Dodo Payments**: open **Developer → Webhooks → Logs** and click **Replay**; **Waffo Pancake**: select failed records in the delivery log and click **Resend**). Provider automatic retry windows differ: Stripe retries live-mode events for up to **3 days** with exponential backoff; Dodo Payments makes up to **8 delivery attempts total** (immediate, 5s, 5m, 30m, 2h, 5h, 10h, 10h); **Waffo Pancake retries only up to 3 times after the initial attempt (~12s, 2m 28s, 30m 8s — finishing within roughly 33 minutes)**, so try to keep Waffo maintenance within roughly 30 minutes as a practical target (not a retry guarantee) and always verify and resend afterward. This migration records payment and dispute evidence. Historical cases do not establish entitlement. Keep individual decisions disabled until all old writers have drained and ownership has been verified for the case. If an owner records or executes a legacy dispute decision and later rolls back to versions before v1.6.0, subsequent webhook deliveries for that dispute will be rejected and payment providers will keep retrying.
- **Index and view changes only.** If the checked history includes `0012` and the remaining work is limited to compatible `0013`, `0014` or Media index changes, stock writers can stay online at low traffic. This can apply to v1.3.0 sites. Requests may wait or fail with [`overloaded`](https://developers.cloudflare.com/d1/platform/limits/). Monitor and reconcile uncertain writes.
- **Earlier histories.** On v1.1.4 the old email-link sign-in can fail after migration. Use a low-traffic window and switch promptly after verification. Pause incompatible writers. For an unknown history, changed SQL or an unclear transition, stop and investigate.

During a standard upgrade the tool checks recovery after authorization, applies pending files in order and rechecks each history. Save the private recovery directory and `recovery.json`. For local recovery, restore `database.sqlite` into an empty isolated directory, keeping old WAL files away from it. Verify integrity, foreign keys, history, schema and each account’s available, spent and frozen credits, orders and jobs before considering a switch. Remote recovery uses an expiring bookmark. See [independent export](#optional-independent-sql-backup) and [emergency restore](#emergency-restore-only).

#### Manual recovery point

**Record a recovery point first.** For an authorized remote D1, confirm the account, `DB_ID` and `PROFILE`. Check the storage version and save the returned bookmark privately with the database UUID, UTC time and deployed Worker version. The [Time Travel window](https://developers.cloudflare.com/d1/reference/time-travel/) is **7 days** on Workers Free and **30 days** on Workers Paid for `production` storage. This storage label is independent of Commerce `test` or `live`. A bookmark expires and provides no offline copy. Legacy `alpha` storage requires a verified [snapshot backup](https://developers.cloudflare.com/d1/reference/backups/) instead. Stop if recovery is unverified.

```sh
pnpm exec cf d1 get "$DB_ID" --fields version --profile "$PROFILE"
```

```sh
pnpm exec cf d1 time-travel get-bookmark "$DB_ID" --profile "$PROFILE"
```

For a local database, pause local writers while taking a consistent file copy including the WAL. This local copy requirement does not impose an outage on remote D1. Verify the copy before migrating. Use the local D1 ID with `--local` and the original state root (including `--persist-to` if configured). The absolute SQLite path is for the checker. The migration tool takes an ID.

#### Apply only pending migrations

These are manual alternatives for a separately approved migration. Skip them when using `--migrate`. Follow the write restrictions above, including the pause for `0015`.

Run the [read-only check](#commerce-migration-preflight) against that exact target. If shared Media is detected without `--media`, expect a nonzero exit. Review the corrected command and append `--media` to the selected example before continuing. For a wrong origin or mode, check the site and correct that argument only. If a table or trigger is missing, compare `sqlite_schema` and recorded migrations with the verified schema on a copy. Resolve partial migrations before proceeding. If a custom migration occupies a shipped number, stop and reconcile it separately without renumbering applied files or editing history.

These commands apply SQL to **remote D1**. Confirm the profile and UUID again before authorizing changes. Run the corresponding command once for each history with pending files. It applies all pending files in order. Run only one migration command at a time. Finish Commerce before starting shared Media. For a local database substitute the local ID and replace `--profile "$PROFILE"` with `--local` plus any required state override. Never point a migration command at the SQLite path.

```sh
pnpm exec cf d1 migrations apply "$DB_ID" --dir commerce/migrations --table d1_migrations --profile "$PROFILE"
```

```sh
pnpm exec cf d1 migrations apply "$DB_ID" --dir media/migrations --table starter_media_migrations --profile "$PROFILE"
```

After a forced interruption, wait about 10 seconds before checking. A migration may still commit. The exit code, one old read or elapsed time cannot authorize a retry. Confirm the original operation ended and no other migration is running. Reconcile the ledger and repeatedly compare migration histories with `sqlite_schema` until they are stable and consistent. If anything changes or remains uncertain, wait and investigate. Only after ruling out partial changes and passing preflight again, resume verified pending files with approval. Never paste SQL to replay it. Recheck for zero pending files and verify balances and file access before switching service and version metadata.

#### When maintenance is necessary

There is no universal D1 pause switch. If you need a write-free window, save the active version and recovery plan. Use this [deployment](https://developers.cloudflare.com/api/workers/deployments/methods/create/) only if `WORKER` already has a tested maintenance version (`MAINTENANCE_VERSION`, a version UUID) that makes no writes. First preview the request.

```sh
pnpm exec cf workers deployments create --worker "$WORKER" --profile "$PROFILE" \
  --strategy percentage --versions "[{\"version_id\":\"$MAINTENANCE_VERSION\",\"percentage\":100}]" --dry-run
```

Only with explicit approval for this target and outage, remove `--dry-run` to activate that version. Confirm the 100% deployment with `pnpm exec cf workers deployments list --worker "$WORKER" --profile "$PROFILE"` and probe the site. This controls traffic to one Worker. Separately hold Queue consumers without losing messages, suspend scheduled jobs and other services, block direct writes and drain in-flight requests. **The maintenance version MUST return an error status (such as HTTP `503`) for payment webhook endpoints (`/api/commerce/webhooks/*`)** — returning `200` tells the payment provider the notice was delivered and stops automatic retries. Keep payment webhook endpoints enabled at Stripe, Dodo Payments, and Waffo Pancake (do not disable or delete endpoints during maintenance; Stripe stops further retries if an endpoint is disabled or deleted). Verify the logs and write activity for every source. If you cannot prove this window is quiet, stop. Resume traffic and jobs only with a compatible verified build, then check delivery logs at every active payment provider and manually redeliver any failed events (**Stripe**: **Resend**; **Dodo Payments**: **Replay**; **Waffo Pancake**: **Resend**) before reconciling balances.

#### Post-deploy check

Check every refund and dispute between the database migration and the moment the new version went live, even if you did not use a maintenance page. Refunds: open `/admin/reviews` → **Refunds & Exceptions**, open the order, then its customer. Disputes: open **Disputes** on the same page and look up the buyer's email at the payment provider. Then search that exact email in `/admin/users`, open the user and use **Adjust credits**. Do not use the refund button on the order; it sends another refund. Sites upgraded from v1.1.4 must check all open and lost disputes at the payment provider, because that version did not record them. Deduct only credits that are still unspent, and only when the payment was fully refunded or the dispute was finally lost. **Do not deduct credits while a dispute is still open**: if it is lost later, the system reclaims the credits automatically, and an earlier manual deduction would charge the buyer twice.

#### Optional independent SQL backup

The [D1 export API](https://developers.cloudflare.com/api/d1/methods/export/) makes D1 **unavailable for queries during export**. Schedule approved downtime and apply the maintenance safeguards above. Continuous polling is required or the export can cancel. Use Node 24 in a separate private shell with tracing disabled. Export the confirmed `ACCOUNT_ID`, `DB_ID`, an authorized `CLOUDFLARE_API_TOKEN` from a secret manager, and a new absolute `BACKUP_FILE` in a private directory outside the repository. Only after approval set `APPROVED_EXPORT_DB_ID` to that same UUID in the environment. Never share the token, signed URL or dump.

```sh
node --input-type=module -e '
import { createWriteStream } from "node:fs"
import { link, stat, unlink } from "node:fs/promises"
import { isAbsolute } from "node:path"
import { pipeline } from "node:stream/promises"
import { setTimeout as wait } from "node:timers/promises"
const { ACCOUNT_ID, DB_ID, CLOUDFLARE_API_TOKEN, BACKUP_FILE, APPROVED_EXPORT_DB_ID } = process.env
try {
  if (!/^[0-9a-f]{32}$/i.test(ACCOUNT_ID) || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(DB_ID) ||
      !CLOUDFLARE_API_TOKEN || !isAbsolute(BACKUP_FILE) || APPROVED_EXPORT_DB_ID !== DB_ID) throw Error()
  const url = "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID + "/d1/database/" + DB_ID + "/export"
  const signal = AbortSignal.timeout(900000)
  const body = { output_format: "polling" }
  for (;;) {
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal, body: JSON.stringify(body),
      headers: { Authorization: "Bearer " + CLOUDFLARE_API_TOKEN, "Content-Type": "application/json" }
    })
    if (!response.ok) throw Error()
    const data = await response.json()
    const job = data.result
    if (!data.success || !job?.success) throw Error()
    if (job.status === "active" && job.at_bookmark) {
      body.current_bookmark = job.at_bookmark
      await wait(1000, undefined, { signal })
      continue
    }
    if (job.status !== "complete") throw Error()
    const download = new URL(job.result.signed_url)
    if (download.protocol !== "https:") throw Error()
    const sql = await fetch(download, { redirect: "error", signal })
    if (sql.status !== 200 || !sql.body) throw Error()
    const part = BACKUP_FILE + ".part"
    await pipeline(sql.body, createWriteStream(part, { flags: "wx", mode: 0o600 }), { signal })
    if (!(await stat(part)).size) throw Error()
    await link(part, BACKUP_FILE)
    await unlink(part)
    console.log("Downloaded. Verify an isolated restore before relying on this file.")
    break
  }
} catch {
  console.error("Export failed or timed out. Stop and inspect the private backup directory.")
  process.exitCode = 1
}
'
```

The request times out after 15 minutes. Close the export shell before using a named profile again. Treat errors, timeouts and `.part` files as unverified. Use a fresh filename for each attempt. Restore the SQL to an empty disposable database in isolation. Require `PRAGMA integrity_check` to return `ok` and compare the site marker, histories, schema and ledger totals to the source. Protect the verified copy separately.

#### Emergency restore only

Restoring [overwrites D1 in place](https://developers.cloudflare.com/d1/reference/time-travel/#restore-a-database), cancels in-flight queries and discards writes after the bookmark. External payments and R2 objects do not roll back. First stop and drain every writer, preserve the current state and all later events, confirm the database, retention window, `BOOKMARK` and recovery build, and agree how to reconcile every later write. Preview only.

```sh
pnpm exec cf d1 time-travel restore "$DB_ID" --profile "$PROFILE" --bookmark "$BOOKMARK" --dry-run
```

Only after separate approval for the overwrite, remove `--dry-run` and confirm interactively. Save the returned undo bookmark. Recheck the schema, migration histories, payments, balances and files before reopening the site.

## Upgrading database read paths

Back up each database and check its migration history before updating the runtime. The plan lists new migration files for installed modules. A file already present on disk can still be pending in the database. Compare the two lists in a local copy first. If a custom migration occupies a shipped number or the balance view is customized, stop and reconcile the difference before applying anything. Preserve existing SQL files and recorded history. If `d1_migrations` ends at `0008`, apply `0009..0012` in order before the steps below. Base this decision on the installed modules and recorded history, regardless of the project version.

| Installed module | Migration history | Pending steps for a project on Commerce 0012 or Media 0001 |
| --- | --- | --- |
| Commerce or credit packs | `d1_migrations` | Apply `commerce/migrations/0013_read_path_indexes.sql` followed by `commerce/migrations/0014_account_scoped_balance_view.sql`. The second file replaces only `starter_batch_balance`. |
| Media | `starter_media_migrations` | Apply `media/migrations/0002_job_indexes.sql` after `0001_media_jobs.sql`. Use the Commerce database for customer jobs or the dedicated Owner database for Owner Studio. Keep `starter_owner_migrations` separate. |

These read-path changes precede `0015_payment_settlement.sql`. If it is pending, follow the [settlement write restrictions](#migrate-and-verify-commerce) for the whole migration.

Merge the matching runtime and tests, keeping custom files intact. Run the installed module tests, verify that personal and team balances and file access are unchanged, and confirm that both applicable migration histories have no pending files. Sites without Media can skip its database step even if the template includes media files.

---

## v1.8.0

Released 2026-12-24

- **Action required**: None when upgrading from v1.7.x or v1.6.0. There is no new database migration, and an existing `.dev.vars` stays as it is. From v1.5.x or earlier, follow the `v1.6.0` entry below for `0015_payment_settlement.sql` and its low-traffic window.
- **Files that move together**:
  - `scripts/dev-impl.mjs`, `scripts/dev-instance-lock.mjs`, `scripts/local-setup.mjs`, `scripts/wish-timing.mjs`, and `commerce/local.mjs`
  - `scripts/first-draft-check.mjs` and `scripts/framework-support-files.ts`
  - `vite.config.ts`, `src/studio/site.ts`, `src/studio/locale.ts`, and `src/studio/document-locale.ts`. If you edited `vite.config.ts`, keep your changes and the new build-time values when the tool asks you to merge.
- **Manual handoff**: Do not change `createdVersion` in `starter.json` by hand. Sites created before v1.8.0 keep their pages, wording, navigation, legal text, and language. Three small things change for visitors on sites with accounts: when password sign-in is off, `/sign-up` goes to the sign-in page and the password recovery pages say so clearly; when no email service is set up, the sign-in page no longer offers "Forgot password", which could not send anything; and the theme button in the account area is labelled in the visitor's language. On sites created with v1.7.0 or later, `deploy:check` now also stops when your own legal pages still contain a placeholder such as `[Company Name]` or `【公司名称】`, and names the file and line.

## v1.7.1

Released 2026-12-24

- **Action required**: None when upgrading from v1.7.0 or v1.6.0. There is no new database migration, so sites already on v1.7.0 or v1.6.0 do not need to touch the database. From v1.5.x or earlier, follow the `v1.6.0` entry below for `0015_payment_settlement.sql` and its low-traffic window.
- **Files that move together**: None.
- **Manual handoff**: None. This release only updates the default download path for new projects (the smaller `builder.a7s.ai` archive with automatic `git clone` fallback); already-generated project files are unchanged.

## v1.7.0

Released 2026-12-24

- **Action required**: None when upgrading from v1.6.0. There is no new database migration. From v1.5.x or earlier, follow the `v1.6.0` entry below for `0015_payment_settlement.sql` and its low-traffic window.
- **Files that move together**: `vite.config.ts` and `src/studio/site.ts`. If you edited `vite.config.ts`, keep your changes and the new build-time values when the tool asks you to merge.
- **Manual handoff**: Do not add `createdVersion` to `starter.json` by hand. Sites created before v1.7.0 work without it and keep their own pages, legal text, navigation, and sitemap. Adding it switches the site to the new defaults.

## v1.6.0

Released 2026-12-23

- **Action required**: Use the [site upgrade guide](#upgrade-an-existing-site) and pause affected writers before applying Commerce 0015.
- **Files that move together**:
  - `commerce/migrations/0015_payment_settlement.sql`
  - `commerce/preflight.mjs`
  - `commerce/settlement-preflight.mjs`
  - `src/commerce/billing/settlement.ts`
- **Manual handoff**:
  - Verify recovery and follow the [migration procedure](#migrate-and-verify-commerce) before switching the service.
  - Keep historical dispute decisions disabled until all old writers have drained and ownership has been verified; if an owner decides a legacy dispute and later rolls back to versions before v1.6.0, subsequent webhook deliveries for that dispute will be rejected and payment providers will keep retrying.

## v1.5.1

Released 2026-12-22

- **Action required**: No database steps are required when upgrading from v1.5.0. For sites upgrading from earlier versions, follow the `v1.5.0` migration entry and [Commerce migration preflight](#commerce-migration-preflight) below.
- **Files that move together**: None.
- **Manual handoff**: No manual D1 migrations or new secrets required when upgrading from v1.5.0.

## v1.5.0

Released 2026-12-22

- **Action required**:
  - Rerun the updated [Commerce migration preflight](#commerce-migration-preflight) before upgrading. The old standalone command did not query the database. Follow the [one-time migration steps](#migrate-and-verify-commerce) for your recorded history. Preserve any existing src/commerce/account-custom.tsx.
  - For Commerce projects, update the account routes and types together. Create src/commerce/account-custom.tsx only if missing and preserve existing customizations.
  - Update the admin layout, API client and shared table together to recheck access on navigation and idle tabs.
  - Back up the database and apply pending migrations for the installed modules alongside their matching runtime and tests.
- **Files that move together**:
  - `commerce/preflight.mjs`
  - `scripts/resources.mjs`
  - `scripts/cloudflare.mjs`
  - `src/commerce/account-custom.tsx`
  - `src/commerce/account-custom.types.ts`
  - `src/routes/account.tsx`
  - `src/routes/account.index.tsx`
  - `src/routes/account.profile.tsx`
  - `src/routes/account.security.tsx`
  - `src/routes/account.billing.tsx`
  - `src/routes/admin/route.tsx`
  - `src/admin/ui/api.ts`
  - `src/components/patterns/DataTable.tsx`
  - `tests/admin-dashboard.spec.ts`
  - `tests/e2e-commerce/specs/admin-session.spec.ts`
  - `commerce/migrations/0013_read_path_indexes.sql`
  - `commerce/migrations/0014_account_scoped_balance_view.sql`
  - `commerce/tests/`
  - `src/commerce/admin-service.ts`
  - `media/migrations/0002_job_indexes.sql`
  - `src/media/service.ts`
  - `tests/media/`
  - `tests/resources.spec.ts`
- **Manual handoff**:
  - Prepare the matching scripts and SQL first. Follow the [migration and recovery steps](#migrate-and-verify-commerce) to record a recovery point, check the database, run the migration command once per history with pending files and recheck before switching the service.
  - Follow the [Commerce migration preflight](#commerce-migration-preflight) for the local file or remote UUID and profile. Supply the expected origin and mode and add --media only for shared Media history.
  - Preserve local edits in `src/routes/` and move product-specific UI into `account-custom.tsx` where possible.
  - Run `pnpm run typecheck` to regenerate `src/routeTree.gen.ts`, even if the plan lists it in `needsAgentMerge` after you add a page. Run `pnpm run lint`, then check account navigation and owner billing.
  - Preserve local navigation and table customizations when merging.
  - Check browser history, sign-out in a second tab and the access denied page with local test accounts.
  - For Commerce, apply 0013 then 0014 in d1_migrations. Preserve previous SQL and verify balances for both personal and team accounts.
  - For Media, apply 0002 after 0001 in starter_media_migrations in the database that holds the jobs. Keep the Owner history separate.
  - Check for conflicting local migration numbers before applying anything. Verify the recorded histories and run the installed module tests.

## v1.4.3

Released 2026-12-22

- **Action required**: Merge admin tables, dashboard and ticket refresh changes together. For Marketing, verify poster selection before updating a customized landing page. This patch adds no database migrations.
- **Files that move together**:
  - `src/components/patterns/DataTable.tsx`, `src/routes/admin/index.tsx`, `src/routes/admin/tickets.tsx`, `tests/admin-dashboard.spec.ts`
  - With Commerce, `src/commerce/admin-service.ts`, `src/commerce/admin-operations.ts`, `commerce/tests/admin-platform.test.ts` and the matching payment test fixtures and specs.
  - With Marketing, `src/blocks/hero.tsx` and `tests/marketing/navigation.spec.ts`.
- **Manual handoff**:
  - Review `pnpm upgrade:starter --target <project> --plan` and preserve custom artwork. Inspect the hero image’s `currentSrc` on mobile and desktop. If an old sample wins, point the hero only at your own assets. For a single JPEG remove `srcSet` and `sizes`.
  - Run `pnpm test` and, for Commerce, `pnpm run test:e2e:commerce:mock`. Check pagination and retry behavior, ticket updates and the marketing poster before playback.

## v1.4.2

Released 2026-12-22

- **Action required**:
  - Update the admin routes, shared components and report queries together. For Commerce, merge the matching overview service and operations.
  - Run `pnpm upgrade:starter --target <project> --plan` and review changes before merging them. Keep your custom homepage, site settings and artwork.
  - Merge the Playwright configuration and the tests for the modules you use. Preserve any custom deployment checks when updating `scripts/deploy.mjs`.
  - For projects with Commerce and Marketing, merge `commerce/local.mjs` and rerun local setup to initialize the waitlist.
- **Files that move together**:
  - `src/routes/admin/`
  - `src/admin/report.ts`
  - `src/admin/ui/`
  - `src/components/admin/DeltaBadge.tsx`
  - `src/components/patterns/AccessibleTrendChart.tsx`
  - `src/components/patterns/DataTable.tsx`
  - `src/commerce/admin-operations.ts`
  - `src/commerce/admin-service.ts`
  - `src/studio/StudioApp.tsx`
  - `src/studio/NextSteps.tsx`
  - `src/studio/nextStepsCopy.ts`
  - `src/i18n/`
- **Manual handoff**:
  - For Marketing, review `pnpm upgrade:starter --target <project> --plan` first. Merge `src/blocks/hero.tsx` and `src/server.ts` together. If you already added Marketing, inspect the hero image’s `currentSrc` on `/landing` at mobile and desktop sizes. A sample WebP can take precedence over your custom JPEG. To restore your JPEG, set `src="/sample/poster.jpg"` and remove `srcSet` and `sizes`. For responsive artwork, export your own 640, 960 and 1280 pixel WebPs locally to a separate folder, verify them, then point `src` and `srcSet` only at your own files. Keep existing assets and check your share image URL.
  - Run `pnpm test` in the upgraded project. For Commerce, run `pnpm run test:e2e:commerce:mock` separately.
  - This patch adds no production migrations or secrets. Keep all previously applied SQL files unchanged.

## v1.4.1

Released 2026-12-19

- **Action required**: None for generated projects. This patch fixes verification of the documentation site's nested assets.

## v1.4.0

Released 2026-12-19

- **Action required**: None for generated projects. The multilingual guides and their Markdown versions are published on the A7s Builder website.

## v1.3.0

Released 2026-12-19

- **Action required**: Update template scripts and shared sidebar components, optionally adopt the dual-tier Commerce E2E runner, and verify D1 counts against migration 0012.
- **Files that move together**:
  - `template/scripts/db-pull-local.mjs`
  - `template/scripts/db-pull/source-d1.mjs`
  - `template/scripts/db-pull/redactor.mjs`
  - `template/scripts/db-pull/shadow-builder.mjs`
  - `template/scripts/db-pull/sql-lexer.mjs`
  - `template/playwright.commerce.config.ts`
  - `template/src/components/ui/sidebar.tsx`
  - `template/src/components/shell/AppShell.tsx`
  - `template/src/routes/admin/route.tsx`
  - `template/src/routes/admin/settings.tsx`
  - `template/src/routes/admin/roles.tsx`
  - `template/src/admin/ui/agents/AgentsTab.tsx`
  - `modules/commerce/src/routes/account.tsx`
- **Manual handoff**:
  - Keep published migrations 0001..0011 immutable, run `node scripts/db-pull-local.mjs --plan --from-db <uuid> --profile <profile>` before pulling remote data locally, and run `pnpm run test:e2e:commerce:mock` inside Commerce-enabled projects.

## v1.2.1

Released 2026-12-19

- **Action required**:
  - Before switching to Node.js 26, update the test commands and media constructors together, or stay on Node.js 24 LTS until you can merge both changes.
  - For Marketing sites using the v1.2.0 shared header and footer, merge the navigation updates and rerun the browser tests.
- **Files that move together**:
  - `package.json`
  - `src/media/contracts.ts`
  - `src/media/renderer.ts`
  - `src/media/service.ts`
  - `src/media/store.ts`
  - `src/marketing/MarketingLayout.tsx`
  - `src/components/site/SiteHeader.tsx`
  - `src/components/site/SiteFooter.tsx`
  - `src/components/site/SiteLink.tsx`
  - `tests/marketing/navigation.spec.ts`
- **Manual handoff**:
  - Remove `--experimental-transform-types` from `test:core`, `test:media`, `test:marketing` and `test:sandbox` where present. Even core tests import media code. Removing the flag alone can leave both suites unable to load.
  - Compare the four files with the new template. Replace constructor parameter properties with explicit fields and assignments, keeping field order and visibility. Merge customizations by hand. The v1.2.0 store already uses an explicit field.
  - Preview with `pnpm create:starter --target <project> --add <module> --plan`. Only when adding a missing default `test:media` command or restoring a missing manifest does the generator migrate exact stock matches from v1.0.2 through v1.2.0. It preserves existing scripts and compatible edits and reports incompatible media edits before writing. Older bases must still meet the runtime prerequisites.
  - Run `pnpm run test:core` and `pnpm run test:media`, then `pnpm test` and `pnpm run deploy:check`. To cover Commerce, set `STARTER_COMMERCE_FIXTURE` to a project containing Commerce for the media run.
  - Only Marketing sites with the shared v1.2.0 layout need this navigation update. Merge custom changes in these files together. Run `pnpm run test:e2e` and check that Back and Forward restore the language while Studio and account links open a new document.

## v1.2.0

Released 2026-12-18

- **Action required**:
  - Run route generation and typecheck to register all bilingual admin routes and enable the runtime config overlay
  - Back up D1 and follow the [Commerce migration preflight](#commerce-migration-preflight) before applying pending migrations 0009 through 0011 with matching runtime code. Redeem codes are optional.
  - Copy self-hosted font binaries byte-for-byte with cp and switch presets with pnpm design:use
  - Sync split auth and account routes, dual-source localized blog merge, baseline security headers, and bundle budget gates
- **Files that move together**:
  - `src/admin/`
  - `src/routes/admin/`
  - `src/components/shell/AppShell.tsx`
  - `src/kernel/runtime-config.ts`
  - `.agents/skills/a7s-site-admin/`
  - `.claude/skills/a7s-site-admin/`
  - `src/commerce/`
  - `src/routes/admin/redeem.tsx`
  - `commerce/migrations/0009_admin_platform.sql`
  - `commerce/migrations/0010_admin_agent_control_plane.sql`
  - `commerce/migrations/0011_redeem_and_invoices.sql`
  - `src/theme-fonts.ts`
  - `src/theme.ts`
  - `src/styles/fonts.css`
  - `src/assets/fonts/`
  - `src/assets/fonts/LICENSES/`
  - `src/styles/design-tokens.css`
  - `src/routes/sign-in.tsx`
  - `src/routes/sign-up.tsx`
  - `src/routes/forgot-password.tsx`
  - `src/routes/reset-password.tsx`
  - `src/routes/verify-email.tsx`
  - `src/routes/account.tsx`
  - `src/routes/account.billing.tsx`
  - `src/routes/account.credits.tsx`
  - `src/routes/account.profile.tsx`
  - `src/routes/account.security.tsx`
  - `src/routes/account.team.tsx`
  - `src/routes/account.files.tsx`
  - `src/routes/account.apikeys.tsx`
  - `src/routes/account.redeem.tsx`
  - `src/routes/account.support.tsx`
  - `src/kernel/security-headers.ts`
  - `src/request.ts`
  - `scripts/bundle-budget.mjs`
  - `scripts/deploy.mjs`
  - `public/.assetsignore`
- **Manual handoff**:
  - Run pnpm run typecheck so src/routeTree.gen.ts regenerates all 18 bilingual admin routes including settings, users, roles, permissions, redeem, posts, tickets, reviews, agents, audit, and updates.
  - Admin console localization supports English and Chinese via cookie and URL persistence with offline-ready zh-CN labels for all settings fields, groups, and connectivity tests.
  - External admin agents connect over Streamable HTTP MCP at /api/owner/agent/mcp using scoped API keys with capability ceiling enforcement, idempotency keys, approval queues, and human-only capability restrictions.
  - The old standalone script did not query D1. Rerun the [current read-only check](#commerce-migration-preflight) against `COMMERCE_DB` before migrating. Apply `commerce/migrations/0009_admin_platform.sql`, `0010_admin_agent_control_plane.sql` and `0011_redeem_and_invoices.sql` only if pending, then recheck before switching traffic.
  - Never modify published historical migrations `0001` through `0011` or edit already applied migration files; append new migrations starting at `0012+`.
  - Enable redeem code redemption only when desired with COMMERCE_REDEEM_ENABLED=true (or STARTER_COMMERCE_REDEEM=true at build time), and set COMMERCE_COOKIE_PREFIX to customize session cookie names.
  - Customize white-label transactional emails with BRAND_NAME, BRAND_LOGO_URL (PNG or WebP only), and SUPPORT_EMAIL.
  - Use cp or copyFileSync to copy all .woff2 binaries from src/assets/fonts/ and their OFL.txt licenses from src/assets/fonts/LICENSES/ rather than text editors or line-based merge tools.
  - Run pnpm run design:use -- <slug> to select any of the 10 built-in zero-purple presets (default vercel, apple, claude, airbnb, supabase, wise, ibm, clickhouse, posthog, resend) or one of the 82 pure-MIT catalog entries; this generates or updates the user-owned root DESIGN.md and src/styles/design-tokens.css on demand.
  - Legacy preset names continue to resolve transparently through preset aliases in src/theme.ts.
  - Run pnpm run typecheck after merging routes so src/routeTree.gen.ts includes standalone auth pages and the 9 account subpages plus /account/support.
  - Legacy hash URLs such as /account#login=..., /account#reset=..., and /account#invite=... redirect automatically to their standalone routes.
  - Run pnpm run budget:check after pnpm run build to verify prebuilt server gzip and client homepage static closure budgets; deploy.mjs runs this check automatically and accepts --prebuilt to reuse an existing build.
  - Configure optional live support widgets with SUPPORT_CHAT_PROVIDER set to none, crisp, or tawk together with CRISP_WEBSITE_ID or TAWK_PROPERTY_ID, and add OPS_NOTIFY_DISCORD_WEBHOOK_URL for Discord embed alerts.

## v1.1.4

Released 2026-12-18

- **Action required**: None for generated projects. This patch fixes the spacing around the guide URL in Chinese and French homepage prompts.

## v1.1.3

Released 2026-12-17

- **Action required**: Optional for existing projects unless using localized marketing routes or OpenRouter text generation.
  - Refresh `src/router.tsx` and `src/locale-paths.ts` if you use `--add marketing` and rely on repeated query keys or non-locale search parameters surviving language switches.
  - If opting into OpenRouter for standard Commerce live media, set `media.textProvider: "openrouter"` and `media.openrouterModel` in `site.config.json` and supply `OPENROUTER_API_KEY` via `.dev.vars` or `--secrets-file`.
- **Files that move together**:
  - `src/router.tsx`, `src/locale-paths.ts`, `src/route-head.ts`
  - `src/media/ai/openrouter-text.ts`, `src/media/ai/text-script.ts`, `media/text-provider.ts`
- **Manual handoff**:
  - No new D1 migrations.
  - Optional secret (only when `media.textProvider: "openrouter"`): `OPENROUTER_API_KEY`.

## v1.1.2

Released 2026-12-16

- **Action required**: None for generated user applications (changes were scoped to documentation and the generator website).
- **Files that move together**: None in generated projects.
- **Manual handoff**:
  - No D1 migrations or binding changes required.

## v1.1.1

Released 2026-12-15

- **Action required**: Recommended for projects using `--add marketing` or Commerce Turnstile / Cloudflare Email Service.
  - Ensure `cloudflare.config.ts` includes `turnstileBindings` (`TURNSTILE_SITE_KEY`, `TURNSTILE_HOSTNAMES`, `TURNSTILE_SECRET_KEY`) and spreads `...turnstileBindings` inside `worker.env`.
  - Ensure `src/server.ts` emits `404` + `X-Robots-Tag: noindex, nofollow` for unknown `/blog/:slug` routes.
- **Files that move together**:
  - `cloudflare.config.ts`, `src/turnstile.ts`, `src/server.ts`
- **Manual handoff**:
  - Optional secrets (only when enabling Turnstile): `STARTER_TURNSTILE_SITE_KEY` (build-time), `TURNSTILE_SECRET_KEY` (Worker secret).

## v1.1.0

Released 2026-12-14

- **Action required**: Required when adopting localized public routes (`/landing`, `/pricing`, `/blog`, `/changelog`, `/waitlist`) or upgrading Commerce through migration `0008`.
  - Upgrade Commerce runtime files and `commerce/migrations/0007_integrity_and_verification.sql` + `0008_consistency_and_hardening.sql` strictly as a matched set; never run `0008` against older Commerce runtime code.
  - Ensure `src/admin/auth.ts` enforces `email_verified = 1` for account-authenticated owner routes.
  - Ensure `src/analytics.ts` exports `initAnalytics()` and `recordWaitlistSignup()`, and `src/seo.ts` supports `PageMetaInput.noindex`.
- **Files that move together**:
  - `src/commerce/billing.ts`, `commerce/migrations/0007_integrity_and_verification.sql`, `commerce/migrations/0008_consistency_and_hardening.sql`
  - `src/router.tsx`, `src/locale-paths.ts`, `src/seo.ts`, `src/analytics.ts`
- **Manual handoff**:
  - Back up the bound Commerce D1 database and run the [current read-only check](#commerce-migration-preflight). Apply `0007_integrity_and_verification.sql` and `0008_consistency_and_hardening.sql` only if pending, then recheck.
  - Verify `A7S_ADMIN_AUTH` owner account has `email_verified = 1`.

## v1.0.8 – v1.0.11

Released 2026-12-10 – 2026-12-13

- **Action required**: Recommended for all projects deployed on Cloudflare Workers.
  - Add `'fetch_redirect_error'` to `worker.compatibilityFlags` in `cloudflare.config.ts` so outbound `fetch(..., { redirect: 'error' })` fails closed before following unexpected 3xx redirects.
  - Ensure `cloudflare.config.ts` uses the pinned official `cf` CLI (`cf@1.0.0`) exclusively.
- **Files that move together**:
  - `cloudflare.config.ts`, `package.json`, `pnpm-lock.yaml`
- **Manual handoff**:
  - Run `pnpm run deploy:check` to verify `compatibilityFlags` before deploying.

## v1.0.0 – v1.0.7

Released 2026-12-01 – 2026-12-09

- **Action required**: Baseline release series establishing Node.js 24 LTS+, `pnpm 10.34.5`, Cloudflare Workers + D1 + R2, and the Commerce migrations `0001..0006`.
- **Files that move together**:
  - `package.json`, `pnpm-lock.yaml`, `cloudflare.config.ts`, `src/server.ts`
- **Manual handoff**:
  - Upgrade runtime toolchain to Node.js 24 LTS+ and `pnpm 10.34.5` before upgrading to `v1.1.0+`.
