---
type: fix
bump: patch
---

Marketing SSR tests now run cleanly on standard Windows shells without Developer Mode or administrator privileges.

Directory symlink fixtures use NTFS junctions on Windows, and file-symlink blog probes gracefully skip only the file-symlink assertions when Windows returns `EPERM` or `EACCES`. Existing projects keep their `tests/marketing/ssr-contracts.mjs` on `--add`; merge the changes from `modules/marketing/tests/marketing/ssr-contracts.mjs` to adopt the fix.
