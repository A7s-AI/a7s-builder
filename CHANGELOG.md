# Changelog

All notable user-visible changes to **A7s Builder** are documented in this file.

Format: [Semantic Versioning](https://semver.org/) · Release notes are generated from `.changesets/` cards via `pnpm release:prepare`.

## v1.8.0

Released 2026-12-24 · [Compare with v1.7.1](https://github.com/A7s-AI/a7s-builder/compare/v1.7.1...v1.8.0)

### Features

- Turn a finished first version into a wish card with `pnpm wish:card`: one wide picture, one tall picture, and two ready-to-paste captions. The card shows the user's own sentence next to a photo of the running preview. It is drawn on their computer, and nothing is uploaded or posted. The start guide asks agents to offer it once.
- Someone who receives your code now needs only `pnpm install` and `pnpm dev`: missing local secrets and `APP_DB` tables are prepared automatically.

  - It happens only in the local preview, never in builds, deployments, or CI, and an existing `.dev.vars` or `.env` file is never changed.
  - The generated README explains how to hand a project over, and `START.md` shows how to give the last seat to exactly one person.
- On computers set to a mainland China time zone, the generator now prints an install command that downloads from the faster npm mirror.

  - The lockfile stays the same and pnpm still checks every package against it. Other time zones and anyone who already chose a registry see the usual command.
- On sites with accounts, `/sign-up` now leads to `/sign-in` when password sign-in is off.

  - The password recovery pages then explain that password sign-in is off, and the account theme button has a label in all eight languages.
  - Without an email service, the sign-in page no longer offers "Forgot password", because no reset email could be sent.
  - These changes also reach sites created before v1.8.0 once they upgrade.
- The first `pnpm dev` after installing is faster on sites with accounts and payments: about 12 seconds until you can click, down from about 19 in our tests.

  - Running `pnpm dev` again in the same folder shows the preview that is already open instead of starting a second copy.
- On new sites, the customer account area no longer shows words that only the owner understands.

  - Sites without teams leave out role labels and the avatar storage notice, and "Orders" appears only once.
  - The Chinese menu now says 联系客服 (contact support) instead of 客服工单 (support tickets).
- On new sites, the refund page and terms match what you sell: digital content, shipped goods, bookings, or credits.

  - Set `legal.productType` in `site.config.json`. `deploy:check` asks for it on new paid sites.
  - Legal pages are fully written in all eight languages, and `first-draft:check` finds brackets left in your own legal pages and names the file and line.
  - A support address that was saved in a wrong format no longer hides the correct one, on pages and in emails.
- On new sites, a homepage written only in Chinese is served as Chinese from the start, whatever language the visitor's browser uses.
- The guides now say which payment providers accept shipped goods and in-person services, how to sell video courses, and how to let AI read photos.

### Bug Fixes

- A first start that was interrupted no longer blocks its port: the next `pnpm dev` finishes the local database, and a database that already holds data is never replaced.

  - A failed migration names the SQL file, and projects older than v1.1.4 are told right away how to move.
  - Visitors of existing sites see the same pages, wording, and language as before, apart from the sign-in changes listed above.
- The generated README no longer suggests a theme you already chose, and `--plan` no longer shows a random project suffix that the real run would change.
- Documentation search stays closed when you close it on a slow connection, and a failed load now offers a "Try again" button.

## v1.7.1

Released 2026-12-24 · [Compare with v1.7.0](https://github.com/A7s-AI/a7s-builder/compare/v1.7.0...v1.7.1)

### Bug Fixes

- Starting a project downloads about 3 MB from builder.a7s.ai in one request, instead of about 33 MB from GitHub.

  - Every release builds the archive from its public tag. The setup command falls back to `git clone` when the download fails, and both create the same project.
  - Large sample films are fetched only when the `video` or `launch-assistant` feature is chosen.

## v1.7.0

Released 2026-12-24 · [Compare with v1.6.0](https://github.com/A7s-AI/a7s-builder/compare/v1.6.0...v1.7.0)

### Features

- A new project opens on your own product: name, icon, titles, sharing text, legal pages, and README all match your wish.

  - `pnpm run first-draft:check` stops leftovers of the starter page before a preview is handed over.
  - The start guide adds a first-screen checklist, theme suggestions by audience, and a 390 px phone check.
- `pnpm dev` now opens a working preview with one command, including the local database, sign-in secrets, and a free port.

  - It never touches a deployed database.
  - A freshly opened preview reacts to clicks about 0.2 seconds after the page appears, down from about one second in our tests.
- Existing sites upgrade without a new database migration and keep their own pages, legal text, navigation, and sitemap.

  - New defaults apply only to projects created with v1.7.0 or later. A few small fixes also reach older sites: sign-in, sign-up, password, and account page titles include your site name, credit history is easier to read, and a plan you pick on the billing page is marked "Selected" instead of "Active".
  - Start with the [upgrade command for older sites](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#first-command-for-older-sites).
  - Sites still on v1.5.x or earlier also receive the v1.6.0 migration `0015_payment_settlement.sql`. Follow the v1.6.0 notes for its low-traffic window.
- The studio shows live progress while it works, lets you leave and come back, and keeps your unfinished text.

  - Drafts are kept separately for posters, videos, voice, and launch kits, and separately for each account.
- New sites fill in all legal pages from one place in `site.config.json`.

  - `pnpm run deploy:check` names each missing or invalid value, shows what it found, and stops a deployment until support email, effective date, and jurisdiction are real (plus refund days when `commerce` is installed).
- Customers keep their credit history after the balance reaches zero, with clear plus and minus signs.

  - Temporary holds and releases appear in neutral grey without a sign, so they no longer look like a second charge.
- Documentation search understands everyday questions in eight languages, and guide images open full size.

  - On phones, search opens full screen with a close button, and each guide has a collapsible contents list.
  - The home page folds its technical sections, explains the next step after you copy the prompt, and downloads less on phones.

### Bug Fixes

- Upgrades allow up to 15 minutes for installing packages and type checking, show progress, and say clearly when a step timed out.

### Documentation

- The start guide adds tested copy-paste recipes for the requests people make most.

  - Sell videos, courses, downloads, or pay-per-use inside your own page, with a simulated payment that exists only in the local preview.
  - Let AI read photos, with browser-side shrinking, clear errors, and honest samples when no key is connected.
  - Share data between visitors without sign-in, and keep private details in an owner-only list.
- After the first successful production launch, the start guide offers once to connect A7s Analytics, and nothing is installed unless you agree.
- Upgrade guides now say which versions can be restored from files alone, what to check after deployment, and never to deduct credits while a dispute is still open.

## v1.6.0

Released 2026-12-23 · [Compare with v1.5.1](https://github.com/A7s-AI/a7s-builder/compare/v1.5.1...v1.6.0)

### Features

- Commerce sites include a new database migration (0015_payment_settlement.sql) that requires a low-traffic write pause and a verified database backup before applying.

  - **Maintenance window & what to pause**: Applies to sites with the Commerce module installed. Schedule a low-traffic window starting before confirming `yes` on `commerce/migrations/0015_payment_settlement.sql` and lasting until the upgraded build is deployed and serving traffic (the migration itself usually takes only a few seconds). During this window, do not issue refunds, adjust credits, or process historical disputes in the admin console, do not run custom scripts that write directly to D1, and pause queue consumers and scheduled jobs (or stop local preview writers for local databases).
  - **Do not disable or delete payment webhook endpoints**: Keep webhook endpoints enabled in Stripe, Dodo Payments, and Waffo Pancake during maintenance — Stripe explicitly stops all further automatic retries for an event if its webhook endpoint is disabled or deleted when a retry runs.
  - **Check delivery logs and manually redeliver after deploy**: Once the upgraded site is deployed and reachable, check delivery logs at every active payment provider regardless of how long maintenance took and manually redeliver any failed events (**Stripe**: open the event in Stripe Dashboard and click **Resend**; **Dodo Payments**: open **Developer → Webhooks → Logs** and click **Replay**; **Waffo Pancake**: select failed records in the delivery log and click **Resend**). Automatic retry windows differ by provider: Stripe retries live-mode events for up to **3 days** with exponential backoff; Dodo Payments makes up to **8 delivery attempts total** (including the immediate initial attempt: immediate, 5s, 5m, 30m, 2h, 5h, 10h, 10h); **Waffo Pancake retries only up to 3 times after the initial attempt (4 attempts total, at ~12s, 2m 28s, and 30m 8s — finishing within roughly 33 minutes)**. For Waffo Pancake sites, aim to keep maintenance within roughly 30 minutes as a practical target (not a retry guarantee), and always check and resend failed deliveries afterward, especially if maintenance takes longer.
  - **Back up first & rollback notes**: Record a verified database recovery point before migrating (Cloudflare D1 Time Travel bookmark on `production` storage, or a consistent SQLite + WAL file copy for local preview; `--migrate` saves recovery automatically after confirmation). If you roll back after applying `0015`:
    - Upgrading from **v1.5.x**: restoring files alone is sufficient (`v1.5.x` code works with the upgraded database with zero ledger differences).
    - Upgrading from **earlier than v1.5.0**: you must restore the database backup together with the files.
    - **Warning**: restoring the database backup will lose any new orders and credits created after the upgrade — export any new orders and credits created since the upgrade before restoring the database backup, then reapply them manually afterward.
- Upgrade existing sites with verified safe file updates, resumable backups, honest verification, and step-by-step merge guidance.

  - **First command for existing sites** (from v1.5.x or earlier): open a terminal in your site source root containing `starter.json` (for example, `cd ../your-site`), run this command, and follow each `Next:` line printed by the terminal:

  ```sh
  node -e "const{mkdtempSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path'),{execFileSync}=require('node:child_process');const m=process.argv[1];if(process.argv.length===2&&['--plan','--apply-safe'].includes(m)){}else process.exit(2);const d=mkdtempSync(join(tmpdir(),'a7s-upg-')),win=process.platform==='win32',env={...process.env};for(const k of Object.keys(env))if(/^GIT_|^NODE_OPTIONS$/i.test(k))delete env[k];Object.assign(env,{GIT_CONFIG_GLOBAL:win?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0'});const run=(bin,args,cwd=d)=>execFileSync(bin,args,{cwd,env,stdio:'inherit'});try{run('git',['-c','http.followRedirects=false','-c','protocol.allow=never','-c','protocol.https.allow=always','clone','--no-tags','--depth','1','https://github.com/A7s-AI/a7s-builder',d]);if(m==='--apply-safe'){const a=['install','--frozen-lockfile','--ignore-scripts'];run(win?'cmd.exe':'pnpm',win?['/d','/c','pnpm',...a]:a,join(d,'template'))}run(process.execPath,[join(d,'scripts/upgrade.mjs'),'--target',process.cwd(),m])}catch(e){process.exitCode=e.status||1}finally{if(m==='--plan')rmSync(d,{recursive:true,force:true})}" -- --apply-safe
  ```

  - **Expected command count & approximate time**:
    - **Sites with no overlapping edits** (whether or not you installed your own dependencies): **3 commands** (usually within a few minutes).
    - **Sites with overlapping edits**: **about 5 commands** (the CLI guides you file by file through each merge; usually within a few minutes).
    - **Fresh clones without `node_modules`**: **4 commands** (usually within a few minutes).
  - **Verification gate**: `--verify` exits with `0` for complete, `3` for not checked yet (run the printed `--verify --install` command), and `1` for failures or missing release changes. **Only deploy after `--verify` reports complete (exit code `0`).**
- Warning: rolling back to an older version after deciding a legacy dispute causes subsequent webhook deliveries for that dispute to be rejected and repeatedly retried by payment providers. Keep historical (legacy) dispute decisions disabled until all old writers have drained and ownership is verified. If a site owner records or executes a legacy dispute decision on v1.6.0 and later rolls back to v1.5.x or earlier code, subsequent webhook deliveries for that dispute will be rejected and payment providers will keep retrying and redelivering those events.
- Back up a selected Commerce database before applying pending migrations and verify its history in a separate read-only step.
- Show read-only per-channel webhook health hints and 10-minute buyer return reminders in the admin orders console without calling payment gateways or modifying the billing ledger. Includes 8-language manual redelivery guidance for Stripe, Dodo Payments, and Waffo Pancake, along with an explicit Waffo Done-button visibility note. On low-volume sites, the reminder to check notification settings after seven days without a payment notification may simply mean nobody paid, does not by itself indicate a missed order or affect payments or credits, and clears when the next notification arrives.

### Bug Fixes

- Direct Stripe webhooks reject events from a different account or authorization context before looking up payments.
- Historical dispute decisions require a verified site owner session and stay disabled until the operator enables them after migration.
- Site owners can preview a historical dispute and record prior handling or reclaim the remaining credits on that payment once.
- The billing review page shows site owners the original payment and manual credit deductions before they choose how to handle a historical dispute.
- The profile page keeps unsaved edits when you switch browser tabs and asks before replacing a name saved elsewhere.
- Verified partial refunds now reclaim the remaining credits once they cover the original payment in its own currency.
- Keep verified site customizations through upgrades and review only unresolved release changes before migrating.
- Payment disputes now protect credits and subscription access even when a chargeback arrives before the payment or its service period. Apply the new Commerce migration before updating payment handlers. The migration records unmatched historical notices without debiting previous purchases.
- The generated security scan flags edits, deletions and renames of the tracked Commerce settlement migration.

### Documentation

- Sites without overlapping edits finish upgrading Commerce in three commands, while sites with overlapping edits receive step-by-step terminal merge instructions before migration and verification.
- Commerce guides explain credit access during pending refunds and formal disputes that arrive before payment confirmation.

## v1.5.1

Released 2026-12-22 · [Compare with v1.5.0](https://github.com/A7s-AI/a7s-builder/compare/v1.5.0...v1.5.1)

### Bug Fixes

- Upgrading from v1.5.0 to v1.5.1 requires no database steps. If you’re upgrading from an earlier version, follow the [v1.5.0 upgrade steps](https://github.com/A7s-AI/a7s-builder/blob/v1.5.0/UPGRADING.md#v150) to run the applicable preflight checks, apply pending migrations for your installed modules and verify the results before switching to v1.5.1.
- Admin pages on small screens now leave room for the retry notice above titles and buttons.
- Admin pages now hide cached content and show a retry button if a navigation check fails. In-flight admin writes continue to completion without exposing raw abort errors, while signing out or switching accounts/environments suppresses stale write outcomes and shows a single neutral notice without leaking prior account data.
- The admin console now shows when a ticket reply is queued offline and keeps the environment label visible during mobile retries.
- Queued ticket replies now wait through temporary connection errors and report how many replies were left unsent after an account change. While offline with a queued reply, switching pages is blocked with a localized notice so pending replies are not lost before reconnection.
- Admin pages can reuse recently verified rows while checking access in the background. Navigation still waits for verification after 55 seconds, during a session failure, or when the account changes.
- Generated projects can run the full test suite after you replace the sample homepage.
- Team owners now see when task details change and can retry if the check before cancellation takes longer than ten seconds. Slow task list refreshes no longer cancel themselves every four seconds, timing out after twenty seconds instead, while failed refreshes still stop pending team cancellations with a request failure notice.

### Documentation

- The setup guides explain how to send your idea to a coding agent and where to build your own interface while keeping Studio available.
- The upgrade guide now shows how to plan on a project copy, run migrations by history and regenerate the route tree after adding pages.

## v1.5.0

Released 2026-12-22 · [Compare with v1.4.3](https://github.com/A7s-AI/a7s-builder/compare/v1.4.3...v1.5.0)

### Upgrade required for Commerce and Media

**Existing sites with Commerce, credit packs or Media need a one-time database migration for the modules they use.** Prepare the v1.5.0 scripts, dependencies and SQL before switching the running service.

1. From the root of the new A7s Builder checkout, run `pnpm upgrade:starter --target /path/to/project-copy --plan`. Replace `/path/to/project-copy` with the absolute path to an isolated copy of your project. Review the plan before staging the matching scripts and SQL.
2. Record and verify a recovery point for each database. **The previous standalone command did not query the database.** Even if it reported success, rerun the [v1.5.0 Commerce preflight](https://github.com/A7s-AI/a7s-builder/blob/v1.5.0/UPGRADING.md#commerce-migration-preflight) against the intended database, origin and mode before migrating. Add `--media` only when Media shares the Commerce database.
3. Follow the [migration and verification steps](https://github.com/A7s-AI/a7s-builder/blob/v1.5.0/UPGRADING.md#migrate-and-verify-commerce). Run the migration command once per history with pending files. Each command applies all pending files in order. Run only one migration command at a time. For Commerce, apply `0013` then `0014` in `d1_migrations` after `0012`. For Media, apply `0002` after `0001` in `starter_media_migrations` on the database that holds the jobs. On a shared database, finish Commerce first. Keep the Owner history separate.
4. Recheck each applicable history for zero pending files. Verify personal and team balances and file access before switching the service and updating version metadata.

Compatible sites on v1.3.0 or later with the standard schema through Commerce `0012` and shared Media `0001` where installed can consider keeping traffic online during a quiet period if history and data checks pass. Requests may wait or fail. Check custom writers separately.

Schedule older sites for a low-traffic window and apply missing earlier migrations first. If the old service cannot safely write to the new schema, pause writes. On v1.1.4, email-link sign-in may briefly fail on the old service after migration. Verify the upgrade and switch promptly.

### Features

- Add a user-owned `src/commerce/account-custom.tsx` extension slot for customizing the `/account` workspace without editing generated route files.

  - Introduces `AccountCustomization` in `src/commerce/account-custom.types.ts` and a default empty `accountCustomization` export in `src/commerce/account-custom.tsx`.
  - Supports customizing the sidebar brand link, topbar return link (for example returning to `/` or a custom workspace route instead of `/studio`), extra topbar actions, extra sidebar navigation items/groups, custom cards on overview/profile/security routes, and billing offer filtering/notices.
  - Registers `src/commerce/account-custom.tsx` as a create-if-missing user-owned file in `upgrade:starter` so downstream customizations survive future upgrades cleanly.

  Thanks @netlogs (#37).

### Bug Fixes

- The standalone Commerce preflight now checks an explicitly selected database and reports pending migrations without changing the database.
- Credit balances now read only the requested account’s batches and holds.
- The admin access denied page now matches your site's name and sign-in theme.
- The admin user directory now totals credits and purchases only for the users on the requested page.
- The admin funnel now checks orders only for users who signed up in the selected period.
- Returning to an admin list keeps its rows and scroll position while the same account refreshes its data. The console checks access on navigation and periodically while open. Losing access clears the private workspace, while a single restricted action shows its own error.
- Administrators can open order links from another site and return to their filters after signing in.
- The Chinese admin console now explains when an action requires a permission that the current account lacks.
- The admin console now clears private rows and drafts when the active account or its permissions change. Upgrade the admin layout and API client together so that pending requests cannot restore data from a previous session.
- Switching browser tabs now keeps unsaved admin replies, post drafts and order filters while the console rechecks access on return. If that check temporarily fails, the open page keeps your work and shows a retry notice. A new page requires a verified session.
- The Commerce preflight now explains database and migration errors and shows the command to rerun when shared Media checks are missing.
- Admin funnels, order pages and credit history now use indexes that keep large stores responsive.
- Adding a module to an older project now defers the admin session test when its tab helpers or workspace support are missing. Use `pnpm upgrade:starter --target <project> --plan` to bring the admin layout, API client, test fixtures and session test up to date together while preserving local edits.
- The admin user directory now loads the first page faster while keeping exact totals and users without signup dates.
- Upgrade plans now list pending media files alongside Commerce migrations only when the corresponding module is installed.
- The submitter or the current team owner can cancel a media task under review while its credits are still on hold. The team review card and confirmation show the credits held for that task.
- Scheduled media jobs and pending file deletions now use dedicated indexes without slowing down personal file lists.
- OpenRouter jobs now back off on confirmed rate limits and keep interrupted responses for review without charging for partial output.
- Media tasks check for results sooner after a provider callback and verify every result before saving files or charging credits.
- Failed media tasks now explain what happened to your credits and let you retry or edit a description saved in the same tab. Signing out or changing workspaces also clears saved descriptions in other tabs listening for account changes.
- Media review cards now explain when you can cancel for an immediate credit return and refresh the balance across open tabs.
- Canceling a media task under review now releases its held credits immediately and repeated provider updates no longer send duplicate review alerts.
- Media jobs now retry confirmed rate-limit rejections, release unused credits after sustained throttling, and alert operators when a submission needs review.
- File cleanup now looks up personal jobs by deleted user and keeps team files intact.
- Upgrade plans now flag nondefault Commerce account customizations for manual review and explain how to add a missing export without replacing existing code.
- Email sign-in now reports delivery failures and shows how long to wait before requesting another link.
- Email sign-in shows waits longer than 90 seconds in rounded-up minutes.
- Upgrade plans now leave recognized generated route trees in place. After you add a page, `src/routeTree.gen.ts` may still appear in `needsAgentMerge`. Keep your source routes in `src/routes/` and merge any changes there. From the project copy’s root, run `pnpm run typecheck` to regenerate the tree. Do not merge the generated file by hand.

### Documentation

- The upgrade guide explains how to apply the new Commerce and Media migrations in the right order.

## v1.4.3

Released 2026-12-22 · [Compare with v1.4.2](https://github.com/A7s-AI/a7s-builder/compare/v1.4.2...v1.4.3)

### Bug Fixes

- Admin tables keep their rows visible during background refreshes. Rapid clicks and repeated Enter presses advance through pages, and a failed page stays selected so you can retry it.
- Updating a support ticket’s status or priority now refreshes both the list and the open ticket.
- The conversion funnel shows local counts while visitor statistics load. Retrying updates both views without losing keyboard focus. The dashboard distinguishes unavailable statistics from missing setup and empty results.
- The Builder homepage shows the demo cover before scripts load and restores it if playback fails. Seeking or switching formats while paused reveals the selected frame. The chapter label is back beside the product introduction, and the four storyboard images are smaller at the same resolution.
- Marketing pages put the play button below the poster and move keyboard focus to the player when playback starts.
- Upgrade plans recognize the official shallow clone used by the admin panel. Adding Marketing to a project with custom artwork no longer fills missing sizes with sample posters.

### Upgrading a marketing site

1. From the updated Builder checkout, run `pnpm upgrade:starter --target <project> --plan`. Review the plan before applying changes. With unchanged sample artwork, missing sample WebPs are listed in `newFiles` and `autoUpgrade`. The plan itself writes nothing.
2. If you ran `--add marketing` with v1.4.2, check `/landing` at mobile and desktop widths, including a high-density display. In DevTools, select the hero image and inspect the selected `img` element’s `currentSrc` property (for example, `$0.currentSrc` in the Console). Open the selected file and verify that each size shows your artwork. Existing sample WebPs can still take precedence over a custom JPEG.
3. Follow `needsAgentMerge` for `src/blocks/hero.tsx` and its navigation test. To use your own JPEG directly, set `src="/sample/poster.jpg"` and remove `srcSet` and `sizes`. For responsive images, export your own 640, 960 and 1280 pixel WebPs locally to a separate folder. Verify them, preserve existing files and point the hero only at your own images. Recheck `img.currentSrc` and the displayed image at each size.

### Documentation

- Generated skills, Commerce guides and contribution checklists identify all twelve released Commerce migrations as immutable.
- The README tables and machine-readable indexes list the ten guides in the same order as the documentation site.

## v1.4.2

Released 2026-12-22 · [Compare with v1.4.1](https://github.com/A7s-AI/a7s-builder/compare/v1.4.1...v1.4.2)

### Bug Fixes

- The admin dashboard now shows local results without waiting for A7s Analytics, compares the correct periods, and matches chart labels to the selected dates. Failed list requests offer a retry, and wide permission matrices and settings tabs scroll within their panels.
- Sign-in, registration, password recovery and email verification pages now show the requested language before JavaScript loads.
- The English homepage now keeps its private cache policy after a refresh so browsers can restore demo selections when visitors go back.
- New projects without Studio tools now show installed features and three prompts you can copy to your coding agent. Marketing pages load a responsive poster and show only available previews. New projects without image or launch tools leave the share image blank. Adding modules preserves existing site settings and custom home pages. For an existing marketing site, run `pnpm create:starter --target <project> --add marketing --plan` and review the missing samples before adding them. Update the hero and the protected preview file list together. If you use custom artwork, supply matching 640, 960 and 1280 pixel WebP files and check your share image separately. Thanks to @jgsliu7 for pointing out the missing share image in projects without image tools in [PR #3](https://github.com/A7s-AI/a7s-builder/pull/3).
- New Commerce and Marketing projects now pass their default browser tests. The release check generates and tests each project separately. Existing projects can merge the updated Playwright configuration and the affected account, checkout, One Tap and marketing navigation tests. Run the dedicated Commerce mock suite separately with `pnpm run test:e2e:commerce:mock`.
- Deployment checks now accept commands copied with or without the extra pnpm separator. The eight quick starts show the local Studio, the current file plan and how to install pnpm without Corepack. The upgrade guide now covers three missing releases and the planner shows the first action for nested instructions.
- The homepage loads faster on phones and plays smaller videos on narrow screens or when data saving is on. Downloads still use the full 1080p videos. The demo section number now sits above the tabs, and the English homepage can preserve demo state when visitors go back. Documentation links include localized social previews, and the sidebar groups Sandbox with AI and Marketing with growth.
- Local Commerce previews now prepare the waitlist table when Marketing is installed. Run `pnpm upgrade:starter --target <project> --plan` before merging updates. Keep custom files and rerun local Commerce setup to initialize the waitlist. This patch requires no new production migrations or secrets.
- Upgrade plans in shallow clones now check the original release before asking you to merge unchanged files. If the published release is unavailable, the plan gives a manual recovery command and keeps uncertain files in the review list.

## v1.4.1

Released 2026-12-19 · [Compare with v1.4.0](https://github.com/A7s-AI/a7s-builder/compare/v1.4.0...v1.4.1)

### Bug Fixes

- Fix recursive file-only static asset discovery in `website/verify.mjs` for nested `/assets/docs/` files and verify core dual-readable docs routes after deploy.

## v1.4.0

Released 2026-12-19 · [Compare with v1.3.0](https://github.com/A7s-AI/a7s-builder/compare/v1.3.0...v1.4.0)

**A7s Builder v1.4.0** introduces a zero-dependency, dual-readable documentation site across **all 10 modules and all 8 languages** (`en`, `zh`, `ja`, `ko`, `de`, `es`, `fr`, `pt`) — designed to be editorial and effortless for humans while emitting clean, zero-redirect Markdown twins for coding agents.

![A7s Builder documentation hub showing 10 guides across 4 balanced groups](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.4.0/docs/releases/v1.4.0/docs-hub-10-guides.png)

### Highlights

- **Same-Source Human HTML & Pure Agent Markdown**: Every guide ships both an editorial HTML reading view (`/docs/<slug>/`, `/:lang/docs/<slug>/`) and a clean GFM twin (`/docs/<slug>.md`, `/:lang/docs/<slug>.md`) topped by a 6-line semantic header (`Canonical`, `Raw Markdown`, `Back to Start`, `Applies To`, `Install`, `Verify`). Raw `.md` routes always return `200 text/markdown; charset=utf-8` with zero `Accept-Language` or Cookie redirects, and HTML routes support strict `Accept: text/markdown` q-value negotiation with `Vary: Accept`.
- **10 Complete Module Guides × 8 Locales (80 Docs + 8 Hubs)**:
  1. `getting-started` — Wish to `--plan`, `$0` local preview, incremental `--add`, and `cf deploy`
  2. `themes-design-md` — 10 curated zero-purple MIT presets, 82-entry catalog, SSR zero-FOUC polarity, and 10 self-hosted OFL WOFF2 fonts
  3. `auth-account` — 5 standalone auth routes, PBKDF2-SHA256, Turnstile, whitelist email normalization, and `X-Account-Scope` isolation
  4. `commerce` — **Waffo Pancake → Dodo Payments → Stripe**, 63 Commerce tables & 37 triggers (`68` SQL tables across 16 files / `69` total D1 table names), tri-state dispute freeze, and dual-tier E2E (Tier 1 signed contracts `9/9 PASS`; Tier 2 live sandboxes ready awaiting merchant credentials and HTTPS tunnel)
  5. `admin-console` — 19 grouped `/admin` pages, bilingual EN/ZH UI, 38 RBAC codes, Last-Owner triggers, 10 encrypted runtime config groups (`20s` TTL), and 15-minute 4-layer read-only View-As
  6. `agent-mcp` — External user `/mcp` & `/api/v1/media/tasks` separated from the `a7s_adm_*` admin control plane (`Idempotency-Key`, approvals, immutable audit)
  7. `marketing-blog` — 8-locale `/landing`, `/pricing`, `/blog`, `/changelog`, `/waitlist`, dual-source blog merge, `sitemap.xml`, `hreflang`, and `/llms.txt`
  8. `media-containers` — `MEDIA_QUEUE`, `MEDIA_RENDERER` DO container pool, private R2, atomic credit settlement, and sponsor-first `ProviderRegistry` (BF16.ai & EvoLink, plus built-in OpenRouter option)
  9. `sandbox` — Caller-side `SandboxExecutor`, `$0` `DryRunSandboxExecutor`, secret stripping, UTF-8 byte-capped output, and `@cloudflare/sandbox` DO runner bridge
  10. `analytics-ops` — Analyze user behavior with **A7s Analytics** (`a7s_visitor_id` attribution & `pnpm growth` CMO), redacted shadow `db:pull-local` (30 Tier-0 tables empty), dual-mode Cloudflare Email, and official Cloudflare `cf` CLI (`cf@1.0.0`)

![Dual-readable Chinese Commerce guide showing SVG architecture diagram, Read/.md toggle, and Copy for Agent](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.4.0/docs/releases/v1.4.0/docs-dual-readable-commerce-zh.png)

- **Zero Heavy Dependencies & Print-Shop Ink Aesthetic**: Powered by `scripts/lib/gfm-markdown.mjs` (GFM tables, native `> [!NOTE]`/`[!TIP]`/`[!WARNING]`/`[!CAUTION]` callouts, CJK-friendly slugs, balanced fence checks, print-shop ink highlighting via `--a7s-code-*` variables), 10 zero-purple editorial SVG diagrams under `docs/diagrams/`, 25 curated WebP screenshots under `docs/assets/docs/` (zero unreferenced files), and strict `script-src 'self'` CSP compliance.
- **Layered `llms*.txt` & Lazy `⌘K` Search**: Ships `/llms.txt`, 8 localized `/llms-<lang>.txt` indexes, `/llms-full.txt` (English bodies only), and 8 content-hashed `/docs/search-<lang>.<sha16>.json` shards loaded on demand inside a native `<dialog>`.

![Dark mode theme guide with paper-framed SVG diagram and 10-preset dark gallery](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.4.0/docs/releases/v1.4.0/docs-dark-mode-themes.png)

- **Accessibility, Routing & Drift-Prevention Gates**:
  - `scripts/check-docs-contracts.mjs` enforces 8-locale frontmatter parity, balanced code fences, brand/copy guards, `docs-ui` key symmetry, real `START.md` anchors, repo cross-checks, SVG palette/XML comment hygiene, size budgets, zero unreferenced assets, complete `prev`/`next` doubly-linked chain integrity, and zero `docs/` leakage into `scripts/create.mjs`.
  - Scrollable data tables and mobile metadata command blocks include keyboard focus (`tabindex="0"`), achieving `0` WCAG 2A/2AA Axe violations on both desktop (`1440×900`) and mobile (`390×844`).
  - Malformed `Accept` `q=` parameters are rejected cleanly instead of defaulting to `1`, and `308` normalization redirects preserve query strings.
  - `START.md` remains the complete single-file canonical entrypoint (`20` lines added, `0` lines removed) with one-line deep links appended to matching sections.

![Desktop lazy Cmd+K search dialog alongside 390px mobile view with collapsed navigation drawer](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.4.0/docs/releases/v1.4.0/docs-cmdk-search-and-mobile.png)

### Budgets & Verification

- `website/docs.js`: `3,783 B` gzip (limit `<= 4,096 B`)
- `/llms.txt`: `4,628 B` / `40` lines (limit `<= 6,144 B`, `< 80` lines)
- `/llms-full.txt`: `39,159 B` (`38.2 KiB`, limit `<= 180 KB`)
- `/docs/search-<lang>.<sha16>.json`: max `8,860 B` raw (`ja`) / `3,436 B` gzip (`zh`) (limit `<= 20 KB` raw / `<= 7 KB` gzip)
- Assets: `10` SVG diagrams (`39,213 B`) + `25` WebP screenshots (`2,802,620 B`, zero unreferenced files) + `4` release PNGs (`765,013 B`, zero metadata chunks)
- Static output: `104` HTML pages, `80` module `.md` twins, `10` `llms*.txt` indexes, `8` search shards (`cf` Worker bundle `35.19 KiB / 9.91 KiB` gzip)
- Zero edits to `modules/commerce/commerce/migrations/0001..0012*.sql`, zero Git symlinks, and zero new npm dependencies.

### Upgrade Notes

No breaking changes and no SQL migration changes from `v1.3.0`. Generated products created via `scripts/create.mjs` receive `+0 KB` of `docs/` bloat.

## v1.3.0

Released 2026-12-19 · [Compare with v1.2.1](https://github.com/A7s-AI/a7s-builder/compare/v1.2.1...v1.3.0)

**A7s Builder v1.3.0 hardens production billing, trust, and local developer workflows end to end — introducing tri-state payment dispute freezing and reclamation, verified email alias normalization with an opt-in single-claim welcome bonus, human-only 15-minute read-only View-As sessions, a zero-dependency sanitized shadow `db:pull-local` CLI, dual-tier Commerce Playwright E2E suites, refined collapsible sidebar primitives, and single-source verified schema metrics.**

> **Quick Upgrade Snapshot (v1.2.x → v1.3.0)**: Run `pnpm upgrade:starter --target <dir> --plan`, keep published migrations `0001..0011` untouched, back up D1 and apply the purely additive `0012_disputes_signup_bonus_and_view_as.sql` alongside the updated Commerce runtime, and verify with `pnpm run test:e2e:commerce:mock` and `pnpm run deploy:check`. Powered exclusively by Cloudflare's official `cf@1.0.0` CLI.

---

### 1. Tri-State Payment Dispute Engine & Reversible Credit Freezing

![A7s Builder v1.3.0 — Tri-State Payment Disputes & Batch Freeze Accounting](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.3.0/docs/releases/v1.3.0/commerce-dispute-tristate-freeze.png)

Chargebacks and payment disputes now follow a strict, webhook-authoritative tri-state machine (`open` → `won` or `lost`) across **Waffo Pancake**, **Dodo Payments**, and **Stripe**, backed by the new additive Commerce migration `0012_disputes_signup_bonus_and_view_as.sql` with **zero changes to historical migrations `0001..0011`**.

| Dispute State | Accounting & Entitlement Behavior | Operator & Customer Visibility |
| :--- | :--- | :--- |
| **`open` (Amber · Frozen)** | Formal disputes record a lock in `starter_dispute_freezes` and hold linked credit batches and service windows without mutating balances. Proactive refunds are blocked with **`409 charge_dispute_open`**. | Tiered `evidenceDueAt` SLA countdown badges (`<=48h` crimson, `<=5d` amber), live tab counts (`Disputes` / `Refunds & Exceptions` / `All`), and an amber held-credits notice inside `/account/credits`. |
| **`won` (Emerald · Restored)** | Removes the freeze lock and restores the original credit batch and service window status seamlessly with zero credit leakage. | Read-only upstream status projection with full audit note history. |
| **`lost` (Crimson · Reclaimed)** | Sets an irreversible `reclaim_applied` latch and delegates full-loss reclamation to the existing `starter_reclaim_batch` trigger. Subsequent refund events converge without double debit. | Case detail drawer surfaces batch units, pre-dispute spent credits, reclaimed vs. shortfall credits, and links directly to the user's 360° profile without auto-banning. |

- **Webhook Scope Discipline**: Waffo Pancake ingestion handles formal `chargeback.filed` and `chargeback.updated` events only (customer complaint tickets are ignored). Partial losses and post-reclaim reversals route cleanly to manual review rather than guessing ledger adjustments.
- **Unified Subscription Conflict Guard**: Checkout, redeem codes, and direct grants share one conflict guard returning **`409 subscription_already_active`** for duplicate active or open subscriptions while supporting optional catalog `subscriptionGroup` coexistence.
- **Sensitive Permission Split & Last-Owner Guards**: Plaintext redeem CSV export (`redeem.codes.export_csv`) now requires `admin.redeem.export`, View-As requires `admin.users.view_as`, and five SQLite triggers in `0012` prevent concurrent bans, soft-deletes, role deactivations, or wildcard removals from leaving zero active owners.

---

### 2. Verified Signup Bonus, Email Alias Normalization & Semantic Status Dots

![A7s Builder v1.3.0 — Verified Signup Bonus & Email Anti-Abuse Guardrails](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.3.0/docs/releases/v1.3.0/signup-bonus-anti-abuse-settings.png)

Acquire and activate genuine users safely without bloating revenue metrics or opening automated farming vectors.

| Capability | What Ships in v1.3.0 |
| :--- | :--- |
| **Zero-Dependency Email Normalization** | Whitelist-only Gmail/Googlemail dot and `+tag` folding plus `+tag` stripping on supported consumer providers; corporate domains and Yahoo `-` suffixes stay untouched. Legacy logins resolve via a two-step lookup without rewriting `starter_users.login_hash`. |
| **Opt-In Single-Claim Welcome Bonus** | `SIGNUP_BONUS_ENABLED` defaults **off**. When enabled, verified accounts atomically receive a `provider='bonus'` batch (default `20` credits, `30`-day expiry, `200`/day UTC cap) locked permanently in `starter_benefit_claims` and **strictly excluded from paid revenue KPIs**. |
| **Risk Guardrail Health Card & Live Tester** | `/admin/settings?group=auth` calculates max daily UTC credit exposure from unsaved drafts, warns when public bonuses are enabled without Cloudflare Turnstile, and includes a zero-side-effect live email normalizer (`A.lice+promo@googlemail.com` → `alice@gmail.com`). |
| **6px Semantic Settings Status Dots** | Integration groups display instant emerald (`Configured`), amber (`Needs attention`), and neutral (`Optional / unconfigured`) 6px status dots in the left settings rail. |
| **Customer Credit Transparency** | `/account/credits` distinguishes `Welcome Bonus` grants with an emerald badge and clearly separates available spendable balance from temporarily held dispute credits. |

---

### 3. Human-Only 15-Minute Read-Only View-As Mode

![A7s Builder v1.3.0 — Human-Only 15-Minute Read-Only View-As Session](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.3.0/docs/releases/v1.3.0/admin-view-as-readonly-banner.png)

Debug customer billing and credit states without password impersonation, credential sharing, or accidental writes.

- **Four-Layer Read-Only Enforcement**: View-As sessions (`/api/admin/view-as/start`, `/exit`, `/status`) are strictly human-only (Admin Agents are rejected), capped at **15 non-renewable minutes**, audited on start/stop with a mandatory reason, and protected by server-side HTTP 403 mutation blocking, live D1 revocation/demotion re-checks, and `scopeGuard` zero-row write rules.
- **Zero-Trust Customer Surface**: During View-As, the `/api/commerce/billing` endpoint forces `available: false` on catalog offers and `canManage: false` on orders, sign-out controls disable cleanly, sensitive emails/tokens are redacted, and Support Chat HMAC signing is suppressed so third-party widgets never impersonate the customer.
- **Zero-FOUC Sticky Amber Chrome**: The sticky amber banner (`Read-Only View-As · MM:SS remaining · Mutations disabled · Exit View-As`) shifts headers and sidebars smoothly using `--top-banner-h` with zero overlap, paired with a compact available-credit meter card above the sidebar footer.

---

### 4. Sanitized Shadow `db:pull-local` CLI (`cf@1.0.0` Only)

![A7s Builder v1.3.0 — Sanitized Shadow db:pull-local Pipeline](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.3.0/docs/releases/v1.3.0/db-pull-local-shadow-sanitized.png)

Reproduce production bugs locally without risking live customer PII, gateway keys, or sibling local storage.

| Safety Layer | Guarantee |
| :--- | :--- |
| **Mandatory Tier-0 Stripping** | **30 Tier-0 sensitive tables** (sessions, agent keys, password credentials, encrypted runtime config, audit trails, approvals, View-As sessions, email aliases) are forced to **`0 rows`** before fetch. Bypass flags such as `--no-redact` are permanently rejected. |
| **Consistent Pseudonymization** | Linked `payment_ref`, `dispute_ref`, `dispute_payment_ref`, `subscription_ref`, and `redeem_code` values map consistently via per-run HMAC (`local-pay-...`, `local-dsp-...`, `local-sub-...`, `LOCAL-...`) while clearing free-text PII fields such as `dispute.admin_note`. |
| **Same-Volume Shadow Swap** | Loads rows trigger-free into `.cloudflare/v3/d1/.pull-staging-<runId>`, restores indexes/views/triggers, verifies `PRAGMA foreign_key_check = 0`, rebinds `starter_environment` to `http://127.0.0.1:5173` (`test`), and atomically swaps only the target SQLite shard with `swap-journal.json` crash recovery (`--recover`). Adjacent `v3/r2/` buckets and sibling D1 databases stay untouched. |
| **Official CLI Only** | Built strictly on `cf@1.0.0 d1 raw` with zero `wrangler` dependency. Preview safely anytime with `node scripts/db-pull-local.mjs --plan --from-db <uuid> --profile <profile>`. |

*Snapshot notice: paginated D1 reads are non-atomic point-in-time snapshots intended for local debugging only, never financial reconciliation.*

---

### 5. Dual-Tier Commerce Payment E2E & Orphan-Free Cleanup

![A7s Builder v1.3.0 — Commerce Payment E2E Contract & Sandbox Matrix](https://raw.githubusercontent.com/A7s-AI/a7s-builder/v1.3.0/docs/releases/v1.3.0/payment-sandbox-e2e-report.png)

Commerce-enabled starters now ship `playwright.commerce.config.ts` with both offline real-signature contract verification and opt-in live sandbox specs.

| Tier | Command | Live Verification Status for v1.3.0 |
| :--- | :--- | :--- |
| **Tier 1 · Mock Contract Suite** | `pnpm run test:e2e:commerce:mock` | **9/9 PASS (`12.6s`)** against a freshly migrated `0001..0012` local D1 database using genuine Stripe HMAC, Dodo Svix HMAC, and Waffo RSA-2048 webhook signatures. Covers failed/expired checkouts, pack checkout on all 3 gateways, tri-state dispute + `lost → refund` convergence, redeem email-verification gate & revocation, partial/full refund review, parallel subscription `409` guard, and webhook idempotency replay. |
| **Tier 2 · Live Provider Sandboxes** | `pnpm run test:e2e:commerce:sandbox` | **Ready · Skipped** (awaiting sandbox credentials and a public HTTPS webhook tunnel for Stripe, Dodo Payments, and Waffo Pancake — zero fabricated passes). |
| **Orphan-Free Cleanup** | `pnpm run test:e2e:commerce:cleanup` | Idempotent CLI tracking created sandbox artifacts and owner-marked Miniflare persist directories so failed runs leave no residue. |

---

### 6. Collapsible Sidebar Polish, Cloudflare Email REST & Single-Source Schema Metrics

- **Sidebar & Design Primitives**: Shared `AppShell` and `sidebar.tsx` primitives add collapsible groups with active-route auto-expansion and collapsed badge aggregation, an embedded `⌘K` command-palette trigger keeping `Updates` visible inside a `1440×900` viewport, a compact account credit meter card, `11px` minimum micro-labels, and `--radius-card` alignment so `IBM Carbon` (`0px`) keeps razor-sharp corners across Admin Agent cards.
- **Cloudflare Email Sending REST & Security Hardening**: Adds Cloudflare Email Sending REST API transport fallback alongside the native `COMMERCE_EMAIL` binding, fixes browser avatar loading scope & ETag 304, hardens `RUNTIME_CONFIG_MASTER_KEY` deployment validation, strips FQDN trailing dots and IPv4-mapped IPv6 ranges in SSRF guards, removes lingering agent tokens on password reset, and fixes Windows `cf-bin.mjs` path handling.
- **Single-Source Verified Schema Inventory (`SCHEMA_INVENTORY`)**: Website, READMEs, `START.md`, and docs now share one contract-tested constant (`scripts/schema-inventory.test.mjs`):
  - **Commerce schema (`0001..0012`)**: **`63` tables / `37` triggers** (`5` core credit triggers, `1` balance view)
  - **All SQL migrations combined**: **`68` tables / `37` triggers** (with **`0` foreign-key errors**)
  - **Total distinct D1 tables across all modes**: **`69` tables** (`68` SQL migration tables + `1` runtime-created `starter_owner_environment` marker table)

---

### Features

- Adds tri-state payment dispute handling with credit and entitlement freezing, verified email alias normalization with an opt-in single-claim signup bonus, and human-only 15-minute read-only View-As sessions.
  - Purely additive Commerce migration `0012_disputes_signup_bonus_and_view_as.sql` (`0001..0011` immutable) adding dispute/freeze tables, canonical email aliases, irreversible signup benefit locks, scoped View-As session storage, `admin.redeem.export` and `admin.users.view_as` permissions, and five Last-Owner concurrency guard triggers covering bans and soft-deletes.
  - Waffo Pancake (`chargeback.filed` / `chargeback.updated` only), Dodo Payments, and Stripe dispute webhook projection with LWW ordering, `reclaim_applied` latch, `starter_reclaim_batch` delegation, manual review routing for partial losses/reversals, and `409 charge_dispute_open` refund blocking.
  - Unified `409 subscription_already_active` conflict guard across checkout, redeem, and direct grant with optional `subscriptionGroup` coexistence.
  - Zero-dependency whitelist email normalization, legacy-safe two-step lookup without mutating `starter_users.login_hash`, and opt-in post-verification signup bonus batches (`SIGNUP_BONUS_ENABLED=false` default, `20` credits, `30`-day expiry, `200`/day UTC cap) excluded from paid revenue KPIs.
  - Scoped View-As endpoints `/api/admin/view-as/start`, `/api/admin/view-as/exit`, and `/api/admin/view-as/status` with four-layer write blocking, live D1 revalidation, `scopeGuard` zero-row enforcement, email/token redaction, and Support Chat HMAC suppression.
  - Exported `REQUIRED_0012_SCHEMA_CONTRACT` from `commerce/preflight.mjs` separate from the `0008` contract.
- Adds sanitized shadow `db:pull-local`, dual-tier Commerce Playwright E2E with orphan-free cleanup, collapsible sidebar polish, Cloudflare Email REST fallback, and single-source `SCHEMA_INVENTORY` metrics (`63/37` Commerce, `68/37` SQL migrations, `69` total across all modes).
- Resolves avatar `GET` scope headers and ETag 304, password-reset agent token revocation, SSRF FQDN trailing-dot and relay host checks, `RUNTIME_CONFIG_MASTER_KEY` deployment validation, Windows `cf-bin.mjs` invocation, cross-version upgrader hashes, GFM blockquote radius, theme mode preservation, floating dock placement, and `SupportChatWidget` fail-closed handling.

### Upgrading from v1.2.x

1. **Plan your non-destructive upgrade** from an up-to-date `a7s-builder` checkout:
   ```sh
   pnpm upgrade:starter --target /path/to/your-project --plan
   ```
2. **Back up D1 and apply additive migration `0012`**: Never edit published historical migrations `0001..0011`. Run `node commerce/preflight.mjs` and apply `commerce/migrations/0012_disputes_signup_bonus_and_view_as.sql` together with the updated Commerce runtime.
3. **Sync shared UI & operational scripts** if adopting the new sidebar, `db:pull-local`, or dual-tier E2E runner:
   - `scripts/db-pull-local.mjs` and `scripts/db-pull/{source-d1,redactor,shadow-builder,sql-lexer}.mjs`
   - `playwright.commerce.config.ts` and `tests/e2e-commerce/`
   - `src/components/ui/sidebar.tsx`, `src/components/shell/AppShell.tsx`, `src/routes/admin/{route,settings,roles,reviews}.tsx`, `src/admin/ui/agents/AgentsTab.tsx`, and `src/routes/account.tsx`
4. **Optional new environment variables** (all safe defaults off):
   - `SIGNUP_BONUS_ENABLED=true`, `SIGNUP_BONUS_CREDITS=20`, `SIGNUP_BONUS_EXPIRY_DAYS=30`, `SIGNUP_BONUS_DAILY_CAP=200` (pair with Cloudflare Turnstile keys before enabling publicly)
   - `EMAIL_ALIAS_NORMALIZATION_ENABLED` (defaults on; set `false` only if you need raw exact-match lookups)
   - `AUTH_BLOCKED_EMAIL_DOMAINS` (comma-separated disposable domains blocked from welcome bonuses only)
   - `COMMERCE_MAIL_PROVIDER=cloudflare_rest`, `COMMERCE_CF_EMAIL_ACCOUNT_ID`, `COMMERCE_CF_EMAIL_API_TOKEN` (optional REST fallback for Cloudflare Email Sending)
5. **Run verification gates**:
   ```sh
   pnpm install --frozen-lockfile && pnpm run lint && pnpm run typecheck && pnpm run build && pnpm run test:core && pnpm run test:commerce && pnpm run test:e2e:commerce:mock && pnpm run deploy:check
   ```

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
