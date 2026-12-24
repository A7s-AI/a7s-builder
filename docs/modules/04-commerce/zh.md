---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.8.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010015-redeem-codes-and-direct-grants"
prev: auth-account
next: admin-console
title: "商业化收款、三渠道支付与积分账本"
nav_label: "商业化与支付"
summary: "内置 Waffo Pancake → Dodo Payments → Stripe 三渠道收款、67 张核心表与 39 个触发器、快过期先扣积分账本、拒付三态冻结与双层 E2E。"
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

- **先看卖的是什么**：Waffo Pancake 和 Dodo Payments 只支持数字交付。要寄的东西、到店或真人提供的服务（包括线上一对一），不要申请这两家；有 Stripe 支持地区的主体就用 Stripe，没有就先不接在线付款，网站只收订单或预约，定金线下收，站长在后台标记已付（[Waffo 规则](https://docs.waffo.ai/mor/prohibited-products.md)、[Dodo 规则](https://docs.dodopayments.com/miscellaneous/merchant-acceptance.md)）。
- **支付宝与微信支付**：默认首推的 **Waffo Pancake** 支持支付宝（Alipay）、微信支付（WeChat Pay）与主流银行卡，个人无需注册公司且对 AIGC 友好；其中支付宝与微信支付仅支持以 CNY 或 USD 标价的一次性付款、不支持订阅，微信支付单笔上限按币种区分（人民币 3,000 元、美元 420 美元，仅限微信支付，不适用于支付宝）；海外公司主体接入 **Dodo Payments** 也支持 40+ 本地支付方式（含微信支付）。
- **必填密钥配置表**：各支付渠道、Webhook 验签与认证所需密钥清单，详见 [docs/CONFIGURATION.zh-CN.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/CONFIGURATION.zh-CN.md#3-运行期-secrets--secrets-file文本绑定资源绑定与扩展变量分表)。

## 表结构与原子账本不变量

按 `SCHEMA_INVENTORY` 权威口径，`commerce` 迁移 `0001..0015` 共包含 **67 张表、1 个视图（`starter_batch_balance`）与 39 个触发器**。叠加可选模块后，全仓 **20 个 SQL 文件共定义 72 张表与 39 个触发器**；算上运行期创建的 `starter_owner_environment`，共 **73 个 D1 表名**。

- **禁止 `db.transaction()`**：全部账务变更走 `db.batch()`、SQLite 触发器与 `chunkByD1Params`（单条语句 `<= 80` 个绑定参数）。
- **防重复订阅**：同一分组已有生效中订阅时，再次结账直接返回 `409 subscription_already_active`。
- **兑换码防冲突**：设 `COMMERCE_REDEEM_ENABLED=true` 开启；撞上活跃付费订阅返回 `409 redeem_paid_subscription_conflict`，撤销兑换会联动顺移权益周期。
- **迁移只增不改**：`0001..0015` 不可改动，自定义业务表请放独立目录或追加在 `0015` 之后。

![A7s Builder 账户账单页，展示积分包、订阅与已支付订单记录](/docs/assets/docs/commerce/account-billing-en.webp)

## 拒付三态可逆冻结与验邮后单次体验积分

`src/commerce/billing/dispute.ts` 基于单调递增 `upstream_at_ms` 与不可逆 `reclaim_applied` 锁实现**拒付三态可逆冻结**：

- **`open`**：在 `starter_dispute_freezes` 中冻结争议积分。
- **`won`**：解冻并恢复可用余额。
- **`lost`**：原子回收一次；即便后续又来退款回调也不会双扣。

退款处理中或只退回部分款项时，未受其他限制的积分仍可使用。正式争议先于付款通知到达时，系统会在匹配付款后冻结对应权益，直到争议得到处理。

![验邮后单次体验积分防薅设置面板，展示每日 UTC 上限与临时邮箱黑名单](/docs/assets/docs/commerce/signup-bonus-anti-abuse.webp)

验邮后单次体验积分（`SIGNUP_BONUS_ENABLED`）**默认关闭**。开启后默认发放 **`20` 积分**（**`30` 天**过期），UTC 每日上限 **`200` 份**（`SIGNUP_BONUS_DAILY_CAP`）。一次性邮箱域名只拦截免费体验积分，不阻断付费购买。

## 给客户办理退款的步骤

1. 以管理员身份登录并打开 `/admin/orders`，按订单号、客户邮箱或支付渠道找到目标已支付订单。
2. 点开订单详情核对金额与对应积分批次，点击退款并填写原因，再点「确认全额退款」（后台目前仅支持全额退款）。
3. 后端向原支付渠道（Waffo Pancake、Dodo Payments 或 Stripe）发起退款，渠道 Webhook 回传后原子账本自动扣回未消耗积分并更新订单状态。

## 双层支付 E2E 验收

![双层支付 E2E 报告，区分 Tier 1 签名契约测试与 Tier 2 真实沙箱套件](/docs/assets/docs/commerce/payment-sandbox-e2e.webp)

| 层级 | 命令 | 当前状态 |
| --- | --- | --- |
| Tier 1（签名契约） | `pnpm run test:e2e:commerce:mock` | **`9/9 PASS`**（零凭证，跑通真实 Stripe HMAC、Dodo Standard Webhooks、Waffo RSA-SHA256） |
| Tier 2（真实沙箱） | `pnpm run test:e2e:commerce:sandbox` | 套件已就绪，**等待真实沙箱凭证与 HTTPS 隧道**（缺凭证时诚实跳过） |
| 清理脚本 | `pnpm run test:e2e:commerce:cleanup` | 幂等清理，强制拒绝 `livemode === true` 资源 |

> [!CAUTION]
> 在未接入真实沙箱凭证和 HTTPS 隧道之前，切勿对外声称 Tier 2 真实沙箱已经跑通。


## 怎么卖视频课

卖视频课、会员专属视频或付费下载时，只需安装 `--modules commerce`（**不要**装用于 AI 生成视频的 `video` 容器模块）。把原视频存放在私有 R2 存储桶（`PAID_FILES`，切勿放进 `public/`），通过服务端验权后的流式 `Range` 接口播放以防直链外泄。完整可复制配方见 [START.md 第 9 节](https://github.com/A7s-AI/a7s-builder/blob/main/START.md#sell-access-inside-your-own-page-paid-videos-courses-downloads-pay-per-use) 的「Sell Access Inside Your Own Page」。

## 用三条命令升级 Commerce

1. 在站点源码根目录打开终端，准备好 Node 24、Git 和 pnpm。
2. 运行 `/admin/updates` 的「查看并应用安全文件」命令（`--apply-safe`）或[旧站统一入口](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#first-command-for-older-sites)。这一步已显示计划。另跑 `--plan` 共 4 条。
3. 复制 `Next:` 后的整条命令。线上用 `--migrate --remote-config`，已停写的本地预览才用 `--local`。
4. 核对库、站点来源、模式和待办，按[工具结论](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce)安排切换。含 `0015` 时先暂停相关写入，维护期间保持支付通知地址开启（维护页返回 `503` 而非 `200`），再输入 `yes` 确认。
5. 复制 `Next:` 给出的 `--verify` 命令，只读复查同一目标。确认 `verified: true` 且无待办后，另行部署。

### Commerce 迁移前的只读预检

v1.5.0 之前的独立脚本未查库，请先[取得新版 CLI](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight)。本地预览停写后可单独检查。多端口加 `--local-port` 和端口号，Media 同库加 `--media`。

```sh
node commerce/preflight.mjs --local-preview
```
