# Launch Studio

> Turn a short product description into a poster, narrated 15-second film, and shareable launch kit.

[简体中文](README.zh-CN.md)

## What you have right now

- Interactive preview workspace and modular routes built with A7s Builder
- Single-source product config (`product.config.json`), automatic `public/favicon.svg`, and `pnpm run first-draft:check`
- 8-language UI shell, light/dark themes, and built-in quality checks (`pnpm test`)

## How to open it locally

Requires Node 24 LTS+ (`>=24.0.0`, compatible with Node 26 LTS) and pnpm 10.34.5. Run:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed in your terminal. No API keys, merchant accounts, or Docker are needed to preview.

## What to tell your Agent next

Copy any of these prompts into your coding agent to customize your product:

1. **Build your real core UI**: "Customize `src/routes/index.tsx` into my real product workflow, and replace or delete the sample `src/routes/studio.tsx` if I do not need it."
2. **Tune visual style & examples**: "Switch the theme preset to `apple` or `claude` (or dark mode) and update `product.config.json` with my brand name, tagline, and three examples."
3. **Add landing & pricing pages**: "Add the `marketing` module to get an 8-language landing page, pricing page, changelog, and waitlist."
4. **Run pre-launch checks**: "Run `pnpm run first-draft:check`, `pnpm test`, and `pnpm run deploy:check --profile default` before we approve deployment."

---

## Advanced configuration & deployment reference

- **Check for sample residue**: Run `pnpm run first-draft:check` to confirm no placeholder names or copy remain.
- **Run full verification**: Install Chromium once with `pnpm exec playwright install chromium`, then run `pnpm test`.
- **Cloudflare deployment preflight**: Run `pnpm typecheck` and `pnpm run deploy:check --profile default`. See the [deployment checklist](cloudflare.md).
- **Owner studio & live media**: See [owner studio guide](media/owner-setup.md) and [customer media guide](media/setup.md). Keep provider keys in a `0600` file outside the repository.
- **A7s Analytics**: Preview locally at `/analytics-preview?lang=en`; see the [A7s Analytics setup guide](https://a7s.ai/agent.md) when connecting a live domain.
- **License & media credits**: Generated with A7s Builder under the [MIT license](LICENSE) and [sample media credits](https://github.com/A7s-AI/a7s-builder/blob/main/template/public/sample/MEDIA-LICENSE.txt).
