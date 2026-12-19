---
slug: analytics-ops
order: 100
group: ops
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add a7s --plan"
verify: "pnpm run deploy:check -- --profile default"
routes: [/analytics-preview, /admin/analytics, /api/version]
env_vars: [A7S_SITE_KEY, A7S_STATS_API_KEY, A7S_SECRET_KEY]
commands: [growth, db:pull-local, deploy:check, deploy, budget:check]
hero_image: /docs/assets/docs/analytics-ops/admin-analytics-populated.webp
hero_dark_image: null
diagram: /docs/diagrams/analytics-ops.svg
start_anchor: "#13-deep-a7sai-growth-engine-revenue-attribution-official-mcp-and-automated-cmo"
prev: sandbox
next: null
title: "A7s Analytics、脱敏拉库与 Cloudflare 运维"
nav_label: "分析与运维"
summary: "用 A7s Analytics 分析用户行为（a7s_visitor_id 归因与 pnpm growth CMO），配合一键脱敏拉取线上库、Cloudflare Email 双模与 cf deploy。"
hero_alt: "A7s Builder /admin/analytics 看板，展示人类访客、AI 爬虫、AI 引荐与 7 天趋势。"
---

**用 A7s Analytics 分析用户行为**（`a7s.ai`），把流量来源、AI 爬虫、漏斗转化与收入归因打通，同时用**一键脱敏拉取线上库**（`db:pull-local`）和官方 Cloudflare **`cf` CLI** 稳妥运维。

## 归因与运维流程

```mermaid
flowchart LR
  A["a7s_visitor_id"] --> B["A7s Analytics (a7s.ai)"]
  B --> C["pnpm growth cmo"]
  D["线上 D1"] --> E["db:pull-local (30 张 Tier-0 置空)"]
  E --> F["本地预览与排障"]
  F --> G["cf deploy (cf@1.0.0)"]
```

| 流程 | 命令 | 安全契约 |
| --- | --- | --- |
| 埋点诊断 | `pnpm growth site --target ../my-product` | 识别全部 4 个官方 `a7s.ai` 脚本 |
| 增长简报 | `pnpm growth cmo --config /private/cmo.json` | 仅用只读 `A7S_STATS_API_KEY`（绝不填 `a7s_sk_*`） |
| 草稿分支 | `pnpm growth draft --config /private/cmo.json` | 未授权 `"draft": "authorized"` 时安全跳过 |
| 脱敏拉库 | `pnpm run db:pull-local` | 30 张 Tier-0 表置空，禁用 `--no-redact` |
| 体积门禁 | `pnpm run budget:check` | 检查 Worker 与公开首页 JS gzip 闭包 |
| 生产发布 | `pnpm run deploy -- --profile default` | 仅使用 `cf@1.0.0`（`cloudflare.config.ts`） |

## 零代码收入归因（`a7s_visitor_id`）

发起 `POST /api/commerce/checkout` 前，前端在 `try/catch` 中同步读取 `window.a7s?.('visitor')`。服务端严格校验 `/^[a-f0-9]{32}$/`（非法或 PII 值静默剔除），再透传到 **Waffo Pancake**、**Dodo Payments** 与 **Stripe** metadata，无需改表。

（注：`analytics.cookieless` 默认开启，未获站长同意关闭前 `window.a7s('visitor')` 返回 `undefined`，不阻断支付。）

## 一键脱敏拉取线上库（`db:pull-local`）

![A7s Builder 脱敏影子拉库流程，展示 Tier-0 空表与一致性伪名化](/docs/assets/docs/analytics-ops/db-pull-local-shadow.webp)

`scripts/db-pull-local.mjs` 通过 `cf d1 raw` + `quote(col)` 游标分页拉进 `0o700` 影子分片：

- 保持 **30 张 Tier-0** 凭证、密钥、会话、审计与只读代看表完全为空（零外键报错）。
- 一致伪名化 `payment_ref`、`subscription_ref`、`dispute_ref` 与 `redeem_codes`，并把 `starter_environment` 改为 `test`。
- 拒绝 `--no-redact`、`--skip-redact`、`--allow-raw-pii` 等绕过参数。
- 通过 `integrity_check`、`foreign_key_check` 与脱敏复扫后，经 `swap-journal.json` 原子替换目标分片。

## Cloudflare Email 双模与 `cf deploy`

事务邮件默认走原生 `COMMERCE_EMAIL` 绑定，也支持 `cloudflare_rest`（仅需最小权限 `Email Sending: Edit` Token）。发布前确认单账号 `cf` profile（`pnpm exec cf auth whoami --profile default --json`），先跑 `pnpm run deploy:check -- --profile default`，上线后请求 `GET /api/version` 核对版本元数据。

> [!TIP]
> **A7s Analytics** 永久免费支持最多 5 个站点、每月 10 万人类 PV，AI 爬虫与机器人流量不计入额度。
