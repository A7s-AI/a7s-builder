---
name: upgrade-a7s
description: Plan and apply upstream A7s Builder template upgrades cleanly using starter.json version metadata, pnpm upgrade:starter --plan, structured UPGRADING.md entries, and full verification gates.
---

# Upgrade A7s Builder — Structured Project Upgrade Workflow

Use this skill when bringing an existing generated project up to a newer release of **A7s Builder** while protecting user customizations and D1 financial ledger invariants.

## 1. Generate the Upgrade Plan

Run this command from the root of the new A7s Builder checkout. Replace `/path/to/project-copy` with the absolute path to an isolated copy of your project. Quote the path if it contains spaces.

```sh
pnpm upgrade:starter --target /path/to/project-copy --plan
```

## 2. Inspect the Baseline and Plan

1. Read `starter.json` in this project to record:
   - `version` (current template baseline, e.g., `1.1.3`)
   - `name` (Cloudflare Worker name — never change implicitly)
   - `source` (upstream commit SHA)
2. Check installed modules under `src/features/installed/` and whether `src/commerce/entry.ts` exists.
3. Ensure `git status` is clean before modifying files so every upgrade step is cleanly diffable and reversible.

Review the emitted file categories and metadata carefully:
- **`autoUpgrade`**: Unmodified stock base files and pure new files safe to write without touching user customizations.
- **`newFiles`** and **`migrationsToApply`** list file additions. The database can still have pending SQL already on disk. For example, a Commerce database through `0008` needs `0009..0014` in `d1_migrations`. Never edit the numbered Commerce files `0001..0014`. For Media, plan `0002_job_indexes.sql` after `0001_media_jobs.sql` using `starter_media_migrations`.
- **Binary assets (`.woff2` fonts, images)**: apply by direct byte-for-byte shell copy (`cp`) or Node `copyFileSync` from the upstream checkout (and copy their license files); never use text editors or text merge on binary files. List `src/assets/fonts/` and its styles together so font URLs never outrun binaries.
- **`userOwned`**: Project-owned files (`src/routes/index.tsx`, `site.config.json`, bespoke styles/routes) that must never be overwritten.
- **`needsAgentMerge`**: Shared base files you previously customized that differ from the new template — merge these deliberately rather than overwriting.

After you add a page, `src/routeTree.gen.ts` may still appear in `needsAgentMerge`. Keep your source routes in `src/routes/` and merge any changes there. From the project copy’s root, run `pnpm run typecheck` to regenerate the tree. Do not merge the generated file by hand.

For Commerce projects, upgrade `src/commerce/account-custom.types.ts` together with the account layout, overview, profile, security and billing routes. Copy the default `src/commerce/account-custom.tsx` only when the plan lists it in `newFiles`. Preserve an existing file byte for byte. Merge any local route edits manually and check that the exported `accountCustomization` still matches `AccountCustomization`. Skip these files in projects without Commerce.

Also verify `conflicts` is empty.
Apply `starterMetaPatch` (`starter.json` and `src/starter-meta.ts` target `version`) only after all file copies, merges, and migrations complete. Pass optional `--to <version>` to plan against a specific target version. If Commerce is installed, never mix older Commerce runtime code with newer numbered migrations (`commerce/migrations/0001..0014`); upgrade the full matched Commerce release set together.

### Check an existing Commerce database before applying any migrations

**Recheck before migrating.** The old standalone script exited 0 without querying the database. Rerun with the checker from v1.5.0 or later before this migration. With no arguments it prints usage and exits nonzero. That only identifies the new interface.

Follow the plan to stage `commerce/preflight.mjs`, its dependencies in `scripts/` and `media/`, the applicable migration directories and matching code. Preserve customizations and historical SQL. Leave the running service and version metadata unchanged. In the generated project copy’s root, run `pnpm install --frozen-lockfile`.

Choose **one** read-only check there. Set `ORIGIN` to the bound site origin. Both origin and mode must match `starter_environment` exactly. Replace the example `test` or `live` with the recorded mode regardless of location. For Commerce alone use the command as shown. If Media shares the database, append `--media` to either command. Exclude the separate Owner ledger.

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

```sh
node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test
```

**Remote** — Set `DB_ID` to the exact D1 UUID and `PROFILE` to the authorized Cloudflare profile.

Use the [migration and recovery procedure](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce). For remote D1, save a verified recovery point before the check. For `production` storage, run `pnpm exec cf d1 time-travel get-bookmark "$DB_ID" --profile "$PROFILE"` and save the bookmark, UUID and UTC time privately. [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) retains 7 days on Workers Free and 30 days on Workers Paid. A restore overwrites the database. Check all later writes, plan reconciliation and get separate approval.

```sh
node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live
```

- Require exit 0 and a report for the intended database, origin and mode. Check applied and pending files against `d1_migrations` and, with Media, `starter_media_migrations`. A passing check can still have pending SQL.
- Stop on silence, failure or a mismatch. Check the path or UUID, profile and read permissions. Never initialize a missing target. Investigate schema or history gaps on a copy and reconcile conflicting migration numbers, duplicate owners or overlapping charges manually. Rerun after correction.
- If shared Media is detected without `--media`, expect a nonzero exit. Review the suggested command and rerun with `--media`. For a missing table or trigger, compare `sqlite_schema` with the recorded history on a copy. Resolve conflicting migration numbers without changing published SQL or recorded history.
- For compatible sites on v1.3.0 or later with Commerce through `0012`, consider a low-traffic online upgrade. Record a recovery point and check the target. Run the migration command once per history with pending files. Each command applies all pending files in order. Run only one migration command at a time per database. Recheck before deploying. Requests can wait or fail, including D1 `overloaded` errors when its queue fills. For earlier histories use a low-traffic window and switch promptly after verification. On v1.1.4, email-link sign-in on the old service may briefly fail after migration.
- After a forced interruption, wait about 10 seconds before checking. A migration may still commit. The exit code, one old read or elapsed time cannot authorize a retry. Confirm the original operation ended and no other migration is running. Reconcile the ledger and repeatedly compare migration histories with `sqlite_schema` until they are stable and consistent. If anything changes or remains uncertain, wait and investigate. Only after ruling out partial changes and passing preflight again, resume verified pending files with approval. Never paste SQL to replay it. Recheck for zero pending files and verify balances and file access before switching service and version metadata.

## 3. Apply `UPGRADING.md` Entries in Version Order

Read every entry in `a7s-builder/UPGRADING.md` strictly greater than `starter.json.version` up to the target version, executing them from oldest to newest:
- Follow every **`Action required`** step and keep **`Files that move together`** synchronized.
- Update `starter.json` and `src/starter-meta.ts` only after all steps and merges for the target version are complete.

## 4. Run Full Verification Gates

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
node .agents/skills/security-scan/scripts/scan.mjs
```

Run installed module suites (`test:commerce`, `test:marketing`, `test:media`, `test:sandbox`) and `pnpm run deploy:check`.

## 5. Emit the Human Handoff Checklist

Finish with a crisp handoff section listing **exact** manual actions the site owner must run or approve (never guess or fabricate IDs):
- The checked database, origin, mode, applied and pending files per history, approved migration commands and recheck result. Report missing evidence and leave unverified steps open.
- Exact new environment variable or secret names required in `.dev.vars` or deployment `--secrets-file`.
- Any new Cloudflare binding or permission checks required before running `pnpm run deploy`.
