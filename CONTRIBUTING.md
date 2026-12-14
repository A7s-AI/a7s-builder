# Contributing to a7S Builder · 参与贡献指南

Thank you for helping make **a7S Builder** better! · 感谢你为 **a7S Builder** 贡献代码、文档与反馈！

---

## English

### What We Welcome

- Bug fixes, regression tests, and edge-case hardening across `scripts/`, `template/`, `modules/`, and `website/`.
- New AI model providers (`ProviderRegistry`), payment providers (`registerPaymentProvider` / `registerProviderPolicy`), and transactional mail providers (`MailProvider`).
- Documentation improvements, translations (8 built-in locales), and developer experience enhancements.

### Architectural & Engineering Rules

1. **SOLID Strategy Extensions**: Add new AI, payment, or mail providers via the built-in registries (`template/src/media/ai/registry.ts`, `modules/commerce/src/commerce/providers/`, `modules/commerce/src/commerce/mail/`) rather than hardcoding vendor conditionals into core orchestration.
2. **Official Cloudflare `cf` CLI Only — Zero `wrangler`**:
   - All tooling, templates, tests, and scripts must use the pinned official **`cf` CLI** (`cf@1.0.0`) and `cloudflare.config.ts`.
   - **Never** add `wrangler` to dependencies, lockfiles, scripts, or generated output, and **never** commit `wrangler.toml` or `wrangler.jsonc`.
3. **Runtime Version**: Target **Node.js 24 LTS+** (`>=24.0.0`, compatible with Node 26 LTS) and `pnpm 10.34.5`.
4. **Design Tokens (`--a7s-*`)**: Keep all CSS custom properties strictly under the `--a7s-*` namespace and preserve both Light (warm rice paper `#FAF8F3` + vermilion seal `#8F2429`) and Dark (obsidian inkstone `#141311` + `#C94A4E`) themes.
5. **Protect Existing Commerce Migrations**: Never rewrite existing numbered SQL files in `modules/commerce/commerce/migrations/0001..0008`.
6. **Secret & Privacy Hygiene**: Never commit API keys, webhook secrets, personal local paths, real cloud resource IDs, or unstripped image EXIF/XMP metadata.

### Local Quality Gates (Run Before Opening a PR)

```sh
set -e

# 1. Root tests (generator, docs & anchor checks, runtime hardening)
pnpm test

# 2. Website build, unit tests, and E2E (subshell keeps repo root cwd intact)
(cd website && pnpm install --frozen-lockfile && pnpm test && pnpm build && pnpm test:e2e)

# 3. Generated full-module smoke test (outside the repo; set -e / && stops immediately on any failure)
pnpm create:starter --target /tmp/a7s-pr-check --preset launch-assistant --add marketing,media,credit-packs,sandbox
(
  set -e
  cd /tmp/a7s-pr-check
  pnpm install --frozen-lockfile &&
  pnpm run lint && pnpm typecheck && pnpm build &&
  pnpm run test:core && pnpm run test:commerce && pnpm run test:marketing && pnpm run test:sandbox &&
  STARTER_COMMERCE_FIXTURE="$PWD" pnpm run test:media &&
  pnpm run deploy:check
)
```

---

## 简体中文

### 欢迎贡献的方向

- `scripts/`、`template/`、`modules/` 与 `website/` 的缺陷修复、回归单测与健壮性加固。
- 基于内置策略注册表的新 AI 模型网关（`ProviderRegistry`）、新支付渠道（`registerPaymentProvider` / `registerProviderPolicy`）与新邮件通道（`MailProvider`）。
- 文档完善、8 语种翻译优化与开发者体验改进。

### 工程与架构红线

1. **遵循 SOLID 策略扩展**：新增模型、支付或邮件服务商时，请通过内置注册表扩展，不要把供应商分支硬编码到核心账本或任务编排逻辑中。
2. **仅使用官方 Cloudflare `cf` CLI，严禁引入 `wrangler`**：
   - 全仓统一使用锁定版本官方 `cf` CLI（`cf@1.0.0`）与 `cloudflare.config.ts`。
   - **严禁**在依赖、lockfile、脚本或生成产物中引入 `wrangler`，也不要提交 `wrangler.toml` / `wrangler.jsonc`。
3. **运行时要求**：**Node.js 24 LTS+**（兼容 Node 26 LTS，`>=24.0.0`）与 `pnpm 10.34.5`。
4. **设计令牌规范（`--a7s-*`）**：所有 CSS 变量统一使用 `--a7s-*` 命名空间，保持浅色暖白宣纸（`#FAF8F3` + `#8F2429`）与深色黑曜研墨（`#141311` + `#C94A4E`）双主题一致。
5. **保护账本迁移链**：切勿改写既有编号迁移 `modules/commerce/commerce/migrations/0001..0008`。
6. **密钥与隐私红线**：切勿在代码、Issue 或 PR 中粘贴真实 API Key、Webhook 密钥、本机个人路径、真实云端资源 ID 或带 EXIF/XMP 元数据的图片。

### 提交 PR 前必跑质检

请在提交前完整运行上方英文段列出的 `pnpm test`、`website/` 测试与生成项目全量 `lint` / `typecheck` / `build` / `test:*` / `deploy:check`。

Need help or reporting a security issue? See [SECURITY.md](SECURITY.md) or email `builder@a7s.ai`.
