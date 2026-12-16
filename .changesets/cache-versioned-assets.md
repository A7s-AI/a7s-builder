---
type: fix
bump: patch
---

New starters let browsers reuse fingerprinted JavaScript, stylesheets and web fonts for a year without revalidation.

A custom public/_headers file keeps full control of the policy. Existing starters can copy scripts/asset-headers.ts and add the assetHeaders plugin to their Vite configuration.
