---
type: fix
bump: patch
---

Generated projects can now run `pnpm test` with the standalone pnpm build, not only with npm or corepack installs.

If you customized scripts/test.mjs, merge only the change that selects how to run pnpm. Otherwise, copy template/scripts/test.mjs into your project as scripts/test.mjs. Thanks @dao1oad (#18).
