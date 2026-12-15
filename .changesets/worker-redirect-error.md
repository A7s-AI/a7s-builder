---
type: fix
bump: patch
---

Generated Workers can now send requests that reject redirects, including AI, reporting and payment requests.

Includes a real Cloudflare `workerd` 302 regression test and a conservative exact-match upgrade for unmodified v1.0.0–v1.0.7 configurations (`guides/worker-redirect.md`). For customized projects with a compatibility date before 2026-12-22, add `fetch_redirect_error` to the Worker's `compatibilityFlags` in `cloudflare.config.ts`. Thanks @netlogs (#10).
