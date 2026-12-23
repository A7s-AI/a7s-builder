---
name: upgrade-a7s
description: Plan and apply upstream A7s Builder template upgrades cleanly using starter.json version metadata, pnpm upgrade:starter --plan, structured UPGRADING.md entries, and full verification gates.
---

# Upgrade A7s Builder — Structured Project Upgrade Workflow

Use this skill when bringing an existing generated project up to a newer release of **A7s Builder** while protecting user customizations and D1 financial ledger invariants.

## Upgrade an existing site

Use the [owner guide](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#upgrade-an-existing-site) in the site source root with Node 24, Git and pnpm. A Git repository and a separate Builder checkout are optional. Get approval for file changes first.

1. Copy **Review and apply safe files** from `/admin/updates` or use the [direct entry](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#first-command-for-older-sites) for old sites. `--apply-safe` includes a plan. An optional read-only `--plan` makes four commands in total. Never append flags to an old preview. Keep the download and each [external file recovery command](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#file-backups-and-recovery).
2. Stop on conflicts or [manual proposals](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#owner-files-and-merge-proposals). Otherwise copy `Next:` with `--migrate --remote-config` for the deployed site or `--local` for a stopped preview. Check the target, histories, write restrictions and recovery plan. Pause affected writers for `0015`. Require owner authorization before typing `yes` or using non-interactive `--yes`. Pending SQL requires a verified recovery point.
3. Copy the next `--verify` command for the same target. Exit codes: **`0`** = complete, **`3`** = not checked yet (run the printed `--verify --install` command to install locked dependencies and run `pnpm run typecheck`), **`1`** = failed or missing changes. **Only deploy after `--verify` reports complete (`verified: true`, exit code `0`)** and no pending files. Report any extra steps separately, including manual merges, project checks and deployment. Without a database follow the direct verification prompt. Keep standalone Owner Studio separate.

## 1. Manual upgrade plan

For a pinned release or a manual investigation, work on a copy. Run this command from the root of the new A7s Builder checkout. Replace `/path/to/project-copy` with the absolute path to an isolated copy of your project. Quote the path if it contains spaces.

```sh
pnpm upgrade:starter --target /path/to/project-copy --plan
```

## 2. Inspect the Baseline and Plan

1. Read `starter.json` in this project to record:
   - `version` (current template baseline, e.g., `1.1.3`)
   - `name` (Cloudflare Worker name — never change implicitly)
   - `source` (upstream commit SHA)
2. Check installed modules under `src/features/installed/` and whether `src/commerce/entry.ts` exists.
3. If the project uses Git, check `git status` and preserve all uncommitted work before proceeding. Otherwise keep a separate recovery copy.

Review the emitted file categories and metadata carefully:
- **`autoUpgrade`**: Unmodified stock base files and pure new files safe to write without touching user customizations.
- **`newFiles`** and **`migrationsToApply`** list file additions. The database can still have pending SQL already on disk. For example, a Commerce database through `0008` needs `0009..0015` in `d1_migrations`. Never edit the numbered Commerce files `0001..0015`. For Media, plan `0002_job_indexes.sql` after `0001_media_jobs.sql` using `starter_media_migrations`.
- **Binary assets (`.woff2` fonts, images)**: apply by direct byte-for-byte shell copy (`cp`) or Node `copyFileSync` from the upstream checkout (and copy their license files); never use text editors or text merge on binary files. List `src/assets/fonts/` and its styles together so font URLs never outrun binaries.
- **`userOwned`**: Project-owned files (`src/routes/index.tsx`, `site.config.json`, bespoke styles/routes) that must never be overwritten.
- **`needsAgentMerge`**: Shared base files you previously customized that differ from the new template — merge these deliberately rather than overwriting.

After you add a page, `src/routeTree.gen.ts` may still appear in `needsAgentMerge`. Keep your source routes in `src/routes/` and merge any changes there. From the project copy’s root, run `pnpm run typecheck` to regenerate the tree. Do not merge the generated file by hand.

For Commerce projects, upgrade `src/commerce/account-custom.types.ts` together with the account layout, overview, profile, security and billing routes. Copy the default `src/commerce/account-custom.tsx` only when the plan lists it in `newFiles`. Preserve an existing file byte for byte. Merge any local route edits manually and check that the exported `accountCustomization` still matches `AccountCustomization`. Skip these files in projects without Commerce.

Also verify `conflicts` is empty.
Apply `starterMetaPatch` (`starter.json` and `src/starter-meta.ts` target `version`) only after all file copies, merges, and migrations complete. Pass optional `--to <version>` to plan against a specific target version. If Commerce is installed, never mix older Commerce runtime code with newer numbered migrations (`commerce/migrations/0001..0015`); upgrade the full matched Commerce release set together.

### Check an existing Commerce database before applying any migrations

Before v1.5.0 the standalone script did not query the database. [Obtain the current CLI](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight) and recheck. For a stopped preview, add `--local-port` and the port when needed, plus `--media` for shared Media.

```sh
node commerce/preflight.mjs --local-preview
```

Follow the [migration and recovery procedure](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce) for custom targets, interrupted work and maintenance. Use the actual histories and pending SQL. Keep historical decisions disabled until all old writers have drained and ownership is verified.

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
