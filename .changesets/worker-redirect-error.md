---
type: fix
bump: patch
---

Generated Workers can now send requests that reject redirects, including AI, reporting and payment requests.

For existing projects with a compatibility date before 2026-12-22, add `fetch_redirect_error` to the Worker’s `compatibilityFlags` in `cloudflare.config.ts`.
