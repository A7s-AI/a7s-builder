---
slug: commerce
order: 40
group: core
since: v1.0.0
updated: v1.5.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:e2e:commerce:mock"
routes: [/account/billing, /account/credits, /account/redeem, /admin/orders, /admin/subscriptions, /admin/credits, /admin/redeem, /admin/reviews, /api/commerce/webhooks/waffo, /api/commerce/webhooks/dodo, /api/commerce/webhooks/stripe]
env_vars: [COMMERCE_CATALOG, COMMERCE_REDEEM_ENABLED, SIGNUP_BONUS_ENABLED, SIGNUP_BONUS_CREDITS, SIGNUP_BONUS_EXPIRY_DAYS, SIGNUP_BONUS_DAILY_CAP]
commands: [create:starter, upgrade:starter, test:e2e:commerce:mock, test:e2e:commerce:sandbox, test:e2e:commerce:cleanup, deploy:check]
hero_image: /docs/assets/docs/commerce/dispute-tristate-freeze.webp
hero_dark_image: null
diagram: /docs/diagrams/commerce.svg
start_anchor: "#154-commerce-ledger-migrations-00010014-redeem-codes-and-direct-grants"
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

按 `SCHEMA_INVENTORY` 权威口径，`commerce` 迁移 `0001..0014` 共包含 **63 张表、1 个视图（`starter_batch_balance`）与 37 个触发器**。叠加可选模块后，全仓 **19 个 SQL 文件共定义 68 张表与 37 个触发器**；算上运行期创建的 `starter_owner_environment`，共 **69 个 D1 表名**。

- **禁止 `db.transaction()`**：全部账务变更走 `db.batch()`、SQLite 触发器与 `chunkByD1Params`（单条语句 `<= 80` 个绑定参数）。
- **防重复订阅**：同一分组已有生效中订阅时，再次结账直接返回 `409 subscription_already_active`。
- **兑换码防冲突**：设 `COMMERCE_REDEEM_ENABLED=true` 开启；撞上活跃付费订阅返回 `409 redeem_paid_subscription_conflict`，撤销兑换会联动顺移权益周期。
- **迁移只增不改**：`0001..0014` 不可改动，自定义业务表请放独立目录或追加在 `0014` 之后。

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
> 在未接入真实沙箱凭证和 HTTPS 隧道之前，切勿对外声称 Tier 2 真实沙箱已经跑通。

## Commerce 迁移前的只读预检

旧脚本单独运行时会退出并返回 0，实际并未查库。本次迁移前请用 v1.5.0 或更新版本重查。新版无参数时显示用法并以非零状态退出，这只能确认入口已更新。

在新版 A7s Builder 仓库运行 `pnpm upgrade:starter --target /path/to/project-copy --plan`，目标为隔离的项目副本。按计划在副本备齐 `commerce/preflight.mjs`、`scripts/` 和 `media/` 下的依赖、适用的迁移目录及配套代码。保留定制和历史 SQL，暂不切换服务或更新版本元数据。在生成项目副本根目录运行 `pnpm install --frozen-lockfile`。

在该根目录选一条命令。`ORIGIN` 是绑定站点的 origin。它和 `--mode` 都要与 `starter_environment` 完全一致。`test` 和 `live` 仅为示例，不能按本地或远端推断。仅有 Commerce 时按原样运行，同库含 Media 时本地、远端命令都要追加 `--media`。独立 Owner 账本不适用。

**定位本地库。** 在站点原配置中自行核对 `STARTER_COMMERCE_DB_ID`、`STARTER_COMMERCE_ORIGIN` 和 `STARTER_COMMERCE_MODE`。默认 Commerce 预览使用 `http://127.0.0.1:5173`（换成实际端口）和 `test`。站点标记中的 `test` 或 `live` 与 `cf` 配置模式相互独立。不要发送密钥或预览状态文件。默认预览的库 ID 只需在本机查看 `.cloudflare/commerce-preview-<port>.json` 的 `database` 字段。

先停止本地写入。在项目根目录，将 `ORIGIN` 和 `MODE` 设为预期的站点来源和 Commerce 模式。用 Node 24 在 POSIX shell 中运行下方命令（`cf` 1.0.0）。它只查询私有临时副本，复制数据库时会带上已有的 `-wal`。用过 `--persist-to` 时，将 `$PWD/.cloudflare/state` 替换为当时的状态目录。

```sh
node --input-type=module -e '
import { copyFileSync, lstatSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
const [origin, mode, state] = process.argv.slice(1)
const dir = resolve(state, "v3/d1/miniflare-D1DatabaseObject")
const scratch = mkdtempSync(join(tmpdir(), "d1-"))
try {
  if (!origin || !["test", "live"].includes(mode)) throw Error()
  const matches = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".sqlite") || name === "metadata.sqlite") continue
    const file = join(dir, name), copy = join(scratch, name)
    if (lstatSync(file + "-journal", { throwIfNoEntry: false })) throw Error()
    for (const suffix of ["", "-wal"]) {
      const info = lstatSync(file + suffix, { throwIfNoEntry: false })
      if (!info && suffix) continue
      if (!info?.isFile()) throw Error()
      copyFileSync(file + suffix, copy + suffix)
    }
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type=? AND name=?").get("table", "starter_environment")) continue
      const rows = db.prepare("SELECT origin, mode FROM starter_environment WHERE slot=1").all()
      if (rows.length > 1) throw Error()
      if (rows[0]?.origin === origin && rows[0].mode === mode) matches.push(file)
    } finally { db.close() }
  }
  if (matches.length !== 1) throw Error()
  console.log(matches[0])
} catch {
  console.error("Stop. Check the state directory, database ID, expected origin and mode.")
  process.exitCode = 1
} finally { rmSync(scratch, { recursive: true }) }
' "$ORIGIN" "$MODE" "$PWD/.cloudflare/state"
```

只有唯一匹配时才输出路径。将 `SQLITE_FILE` 设为该绝对路径。不要默认取第一个文件，也不要选 `metadata.sqlite`。缺少标记、指向别站或无法唯一确定时，停下核对库 ID 和状态目录。确认库无误后，只改填错的参数。`--origin` 保留协议和端口，不带路径或末尾斜杠，`--mode` 与库内记录一致。切勿为通过预检而修改标记或初始化数据库。

```sh
node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test
```

**远端** `DB_ID` 填目标 D1 的 UUID，`PROFILE` 填有权限的 Cloudflare 配置名。

按[迁移和恢复步骤](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce)操作。兼容的 v1.3.0 及以后站点，若 Commerce 实际已到 `0012`，可考虑在低峰在线升级。记录恢复点并预检。逐一检查各模块的迁移历史。若有待迁移文件，为该历史运行一次对应的命令即可。命令会按顺序执行所有待迁移文件。同一数据库一次只运行一个迁移命令。复查通过后再部署。业务请求可能等待或失败，D1 队列满时可能返回 `overloaded`。进度早于 `0012` 的站点选低峰操作，复查后尽快切换。v1.1.4 旧服务在迁移后用邮件链接登录可能短暂失败。

```sh
node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live
```

- 须退出码为 0，且报告中的库、origin 和 mode 与目标一致。按 `d1_migrations` 和适用的 `starter_media_migrations` 核对已执行及待执行（pending）的文件。预检通过仍可能有待执行项。
- 无输出、失败或信息不符都要停下。查不到库或无权限时核对路径、UUID、profile 和读取权限，不要初始化。结构或历史异常先在副本排查，编号冲突、重复 Owner 或重叠收费需人工核实，处理后重查。
- 检测到同库 Media 却漏传 `--media` 时应非零退出。核对提示的命令，补上 `--media` 重查。缺表或触发器时，在副本比对 `sqlite_schema` 和迁移历史。自定义迁移占号时先解决冲突，保留已发布的 SQL 和历史记录。
- 强制中断后迁移仍可能生效。约等 10 秒再开始检查，不能凭退出码、一次旧读或等待时长重跑。确认原操作已结束、没有其他迁移在执行，多次核对账本、迁移历史和 `sqlite_schema`。结果变化或存疑就继续等待并排查。只有状态稳定一致、没有部分执行的残留且重新预检通过后，才可经批准续跑待执行项（pending）。切勿手工重贴 SQL。
