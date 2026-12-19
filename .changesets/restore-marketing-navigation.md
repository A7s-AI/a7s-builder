---
type: fix
bump: patch
upgrade:
  action: For Marketing sites using the v1.2.0 shared header and footer, merge the navigation updates and rerun the browser tests.
  files:
    - src/marketing/MarketingLayout.tsx
    - src/components/site/SiteHeader.tsx
    - src/components/site/SiteFooter.tsx
    - src/components/site/SiteLink.tsx
    - tests/marketing/navigation.spec.ts
  handoff:
    - Only Marketing sites with the shared v1.2.0 layout need this navigation update. Merge custom changes in these files together. Run `pnpm run test:e2e` and check that Back and Forward restore the language while Studio and account links open a new document.
---

Marketing links in the shared header and footer now keep visitors on the same document as they move between pages and return through browser history.

- Projects using the v1.2.0 Marketing layout should merge `src/marketing/MarketingLayout.tsx`, `src/components/site/SiteHeader.tsx`, `src/components/site/SiteFooter.tsx`, the new `src/components/site/SiteLink.tsx` and `tests/marketing/navigation.spec.ts` together. Existing customized files are preserved by `--add`. Core-only projects need no navigation changes.
- Run `pnpm run test:e2e` to verify language changes and browser history. Studio and account links still open a fresh document.
