---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010012-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "商业化收款、三渠道支付与积分账本"
nav_label: "商业化与支付"
summary: "内置 Waffo Pancake → Dodo Payments → Stripe 三渠道收款、63 张核心表与 37 个触发器、快过期先扣积分账本、拒付三态冻结与双层 E2E。"
hero_alt: "A7s Builder 拒付三态可逆冻结流程：展示 open、won 与 lost 三种状态下的积分原子保护。"
---

`commerce` 模块直接跑在 D1 上，自带订阅、积分包、兑换码、直发套餐与**积分账本（快过期的先扣）**，默认按 **Waffo Pancake → Dodo Payments → Stripe** 顺序接入三家支付渠道。

## 支付与拒付链路

```mermaid
flowchart LR
  A["Waffo / Dodo / Stripe"] --> B["签名校验"]
  B --> C["db.batch() 账本"]
  C --> D["拒付 open/won/lost"]
  D --> E["积分与收据"]
```

![脱敏后的支付配置界面，展示 Waffo Pancake、Dodo Payments 与 Stripe 三渠道](/docs/assets/docs/commerce/admin-settings-payments-sanitized.webp)

| 顺序 | 渠道 | 适用场景 | Webhook 与验签 |
| --- | --- | --- | --- |
| 1（默认） | **Waffo Pancake**（赞助商） | 个人可收、AIGC 友好 | RSA-SHA256（`/api/commerce/webhooks/waffo`） |
| 2 | **Dodo Payments**（赞助商） | 海外公司、费率最低（`3.8% + $0.40`） | Standard Webhooks（`/api/commerce/webhooks/dodo`） |
| 3 | **Stripe**（内置） | 已有老商户账号 | HMAC（`/api/commerce/webhooks/stripe`） |

发起结账时，前端非阻塞读取 `window.a7s?.('visitor')`，仅将符合 `/^[a-f0-9]{32}$/` 的 `a7s_visitor_id` 写入三家渠道 metadata，不影响支付主流程。

## 表结构与原子账本不变量

按 `SCHEMA_INVENTORY` 权威口径，`commerce` 迁移 `0001..0012` 共包含 **63 张表、1 个视图（`starter_batch_balance`）与 37 个触发器**。叠加可选模块后，全仓 **16 个 SQL 文件共定义 68 张表与 37 个触发器**；算上运行期创建的 `starter_owner_environment`，共 **69 个 D1 表名**。

- **禁止 `db.transaction()`**：全部账务变更走 `db.batch()`、SQLite 触发器与 `chunkByD1Params`（单条语句 `<= 80` 个绑定参数）。
- **防重复订阅**：同一分组已有生效中订阅时，再次结账直接返回 `409 subscription_already_active`。
- **兑换码防冲突**：设 `COMMERCE_REDEEM_ENABLED=true` 开启；撞上活跃付费订阅返回 `409 redeem_paid_subscription_conflict`，撤销兑换会联动顺移权益周期。
- **迁移只增不改**：`0001..0012` 不可改动，自定义业务表请放独立目录或追加在 `0012` 之后。

![A7s Builder 账户账单页，展示积分包、订阅与已支付订单记录](/docs/assets/docs/commerce/account-billing-en.webp)

## 拒付三态可逆冻结与验邮后单次体验积分

`src/commerce/billing/dispute.ts` 基于单调递增 `upstream_at_ms` 与不可逆 `reclaim_applied` 锁实现**拒付三态可逆冻结**：

- **`open`**：在 `starter_dispute_freezes` 中冻结争议积分。
- **`won`**：解冻并恢复可用余额。
- **`lost`**：原子回收一次；即便后续又来退款回调也不会双扣。

![验邮后单次体验积分防薅设置面板，展示每日 UTC 上限与临时邮箱黑名单](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

验邮后单次体验积分（`SIGNUP_BONUS_ENABLED`）**默认关闭**。开启后默认发放 **`20` 积分**（**`30` 天**过期），UTC 每日上限 **`200` 份**（`SIGNUP_BONUS_DAILY_CAP`）。一次性邮箱域名只拦截免费体验积分，不阻断付费购买。

## 双层支付 E2E 验收

![双层支付 E2E 报告，区分 Tier 1 签名契约测试与 Tier 2 真实沙箱套件](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| 层级 | 命令 | 当前状态 |
| --- | --- | --- |
| Tier 1（签名契约） | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`**（零凭证，跑通真实 Stripe HMAC、Dodo Standard Webhooks、Waffo RSA-SHA256） |
| Tier 2（真实沙箱） | `pnpm run test:e2e:commerce:sandbox` | 套件已就绪，**等待真实沙箱凭证与 HTTPS 隧道**（缺凭证时诚实跳过） |
| 清理脚本 | `pnpm run test:e2e:commerce:cleanup` | 幂等清理，强制拒绝 `livemode === true` 资源 |

> [!CAUTION]
> 线上变更前必须通过 `node commerce/preflight.mjs`。在未接入真实沙箱凭证和 HTTPS 隧道之前，切勿对外声称 Tier 2 真实沙箱已经跑通。
