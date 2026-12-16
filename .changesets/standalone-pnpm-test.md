---
type: fix
bump: patch
---

Generated projects can now run `pnpm test` with the standalone pnpm build, not only with npm or corepack installs.

Existing projects keep their `scripts/test.mjs` on `--add`; copy `template/scripts/test.mjs` over it to get the fix.
