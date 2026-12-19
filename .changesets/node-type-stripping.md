---
type: fix
bump: patch
upgrade:
  action: Before switching to Node.js 26, update the test commands and media constructors together, or stay on Node.js 24 LTS until you can merge both changes.
  files:
    - package.json
    - src/media/contracts.ts
    - src/media/renderer.ts
    - src/media/service.ts
    - src/media/store.ts
  handoff:
    - Remove `--experimental-transform-types` from `test:core`, `test:media`, `test:marketing` and `test:sandbox` where present. Even core tests import media code. Removing the flag alone can leave both suites unable to load.
    - Compare the four files with the new template. Replace constructor parameter properties with explicit fields and assignments, keeping field order and visibility. Merge customizations by hand. The v1.2.0 store already uses an explicit field.
    - Preview with `pnpm create:starter --target <project> --add <module> --plan`. Only when adding a missing default `test:media` command or restoring a missing manifest does the generator migrate exact stock matches from v1.0.2 through v1.2.0. It preserves existing scripts and compatible edits and reports incompatible media edits before writing. Older bases must still meet the runtime prerequisites.
    - Run `pnpm run test:core` and `pnpm run test:media`, then `pnpm test` and `pnpm run deploy:check`. To cover Commerce, set `STARTER_COMMERCE_FIXTURE` to a project containing Commerce for the media run.
---

A7s Builder now runs its test suites on Node.js 24 and 26 using native TypeScript stripping.

- Before switching an existing project to Node.js 26, remove `--experimental-transform-types` from `test:core`, `test:media`, `test:marketing` and `test:sandbox` where present. Core and media tests can still fail to load after that edit alone. In `src/media/`, compare `contracts.ts`, `renderer.ts`, `service.ts` and `store.ts` with the new template and replace constructor parameter properties with explicit fields and assignments. The v1.2.0 store already uses an explicit field. Merge customized files by hand or stay on Node.js 24 LTS until both changes are ready.

- Only an incremental install that supplies a missing default `test:media` command or restores a missing `package.json` migrates exact stock matches from v1.0.2 through v1.2.0. Existing scripts and compatible customizations stay intact. Preview with `--plan` to see any incompatible media edits before writing. Older projects must still meet the base runtime requirements.

- Verify with `pnpm run test:core`, `pnpm run test:media`, `pnpm test` and `pnpm run deploy:check`. For Commerce coverage, point `STARTER_COMMERCE_FIXTURE` at a project containing Commerce when running the media suite.

Thanks to @jgsliu7, @CyrusJun and @dao1oad.
