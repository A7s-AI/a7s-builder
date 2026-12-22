# 安装指南与两层按需扩展

[English](INSTALLATION.md) · [Agent 总指南 (`START.md`)](../START.md) · [环境变量与配置手册](CONFIGURATION.zh-CN.md)

本文涵盖环境要求、许愿式建站与手动 CLI 两种路径、两层按需增量扩展（`--add`）、免本机 Docker 主路径与 Cloudflare Containers / Sandbox 机制、`$10` 起步预算指引以及部署验收与断点排错表。

---

## 环境前置要求

- **Node.js 24 LTS+**（兼容 Node 26 LTS，`engines.node: ">=24.0.0"`）
- **pnpm 10.34.5**（可通过 `corepack enable && corepack prepare pnpm@10.34.5 --activate` 激活）。如果没有 Corepack（例如使用 Node.js 26），请改用 `npm install -g pnpm@10.34.5`。
- **Cloudflare 官方 `cf` CLI**（每个生成项目均内置锁定 `cf@1.0.0`，通过 `pnpm exec cf` 或内置脚本调用）
  - **严禁**安装或调用 `wrangler` / `npx wrangler`，**严禁**创建 `wrangler.toml` 或 `wrangler.jsonc`。
- **Docker**：本地预览、通用 Web/SaaS 应用、AI 文案/生图/语音工具、Commerce 账务、Marketing 营销页、对外 `/mcp` 服务**均完全不需要本机 Docker**。仅当启用 FFmpeg 短片成片渲染器（`media/Dockerfile`）且在本机进行首次镜像构建或修改 `media/Dockerfile` 时才需要本机 Docker Buildx（`linux/amd64`）；云端 CI 构建与同次构建中断后使用 `--resume-image-tag` 续跑无需本机重编。

---

## 路径 A · 交给编程 Agent 许愿建站（推荐）

**首要推荐** · **Claude Code** 搭配 **`Claude Opus 5.6`**。**次要推荐** · **`Claude Sonnet 5.6`** 与 **`GPT-6.3-Astra`**（搭配 **Codex** 或 **[Orca](https://orca.dev)**）。**再次推荐** · **Antigravity** 搭配 **`Gemini 4 Neon`**。其他模型仍兼容。

把下面这句话发给它，尖括号里换成你的想法：
```text
请先读 https://builder.a7s.ai/start.md ，帮我把「<写下你的产品想法>」做成生产级产品，先给我看预览。
```

编程 Agent 会自动：
1. 全程使用你的语言与你对齐目标人群、具体真痛点、首个核心交互动作与首发模块。
2. 写入代码前先运行 `--plan` 校验计划。
3. 免 Docker、**$0** 在本机启动 `pnpm dev`（`cf dev`）并把预览交给你确认。
4. 真正定制 `src/routes/index.tsx` 与核心路由，同时随项目附带 `AGENTS.md` 与 `CLAUDE.md` 终身工程守则。

---

## 路径 B · 手动 CLI 生成与本地预览

### 1. 克隆开源仓库

```sh
git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder
git rev-parse HEAD
```

### 2. 预演计划并生成项目

务必先加 `--plan` 检查 `modules`、`wouldWrite` 与 `conflicts`：

```sh
# 完整发布助手预设（包含 launch-assistant, image, video, tts, agent-api, media, a7s）
pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

# 或按需挑选免 Docker 模块组合（例如：AI 生图工具 + 8 语营销壳 + 账户积分账务）
pnpm create:starter --target ../my-product --modules image,marketing,commerce --plan
pnpm create:starter --target ../my-product --modules image,marketing,commerce

# 或用脱敏后的自然语言需求文档自动推断模块
pnpm create:starter --target ../my-product --brief ../brief.md --plan
pnpm create:starter --target ../my-product --brief ../brief.md
```

### 3. 安装依赖并启动 $0 本地预览

```sh
cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

打开终端打印的本机地址。Demo Mode 使用预制样例素材，无需模型密钥、无需 Docker、无需商户账号，成本 **$0**。

---

## 两层按需增量架构（`--add`）

### 第 1 层：增量追加物理模块

回到 `a7s-builder` 目录，指向原目标目录执行 `--add`。**你已定制的首页 `src/routes/index.tsx` 会被自动完整保留。**

```sh
cd /path/to/a7s-builder
pnpm create:starter --target ../my-product --add marketing,credit-packs --plan
pnpm create:starter --target ../my-product --add marketing,credit-packs
cd ../my-product
pnpm install --frozen-lockfile
```

全部 10 个可选模块：`launch-assistant`、`image`、`video`、`tts`、`agent-api`、`media`、`sandbox`、`marketing`、`a7s`、`commerce`（别名 `credit-packs`）。

> **已有非 Builder 项目**：只运行 `--plan`（如 `pnpm create:starter --target ../existing-site --modules image --plan`），生成器会输出诊断计划且绝不覆盖已有框架代码。

### 第 2 层：`commerce` 内部按开关渐进启用

安装 `commerce` / `credit-packs` 后，你可以先只开放免费登录和 `/account` 用户中心（关闭结账）；后续随时通过环境变量开关渐进开启 **Cloudflare Email（默认，支持原生绑定与 REST API 回退）**、**Google OAuth**、**PBKDF2 邮箱密码登录**、**团队空间**、**Agent API 密钥**、**兑换码**、**验邮新人积分礼遇** 以及 **Stripe / Dodo Payments / Waffo Pancake** 收款，无需拆改 `0001..0014` D1 迁移链（`0009..0011` 新增管理后台、Admin Agent/MCP 控制面与兑换码/发票收据表；`0012` 新增支付争议、邮箱别名归一化、迎新积分防刷台账、只读排障 View-As 会话与 Last-Owner 加固触发器；`0013` 增加读取索引，`0014` 让余额查询按账户读取。请保留已有迁移原文）。详见[环境变量与配置手册](CONFIGURATION.zh-CN.md)。

---

## 免本机 Docker 主路径 vs. Cloudflare Containers / Sandbox

- **绝大多数产品全程免 Docker**：普通 Web/SaaS、LLM 文本应用、生图/语音工具、营销站、账户积分、支付与 `/mcp` 均直接跑在 Cloudflare Workers + D1 + R2 上。
- **Serverless FFmpeg 短片渲染（`MEDIA_RENDERER`）**：基于 **Cloudflare Containers** + SQLite Durable Object 容器池（默认 `rendererPoolSize = 4`，最高 `32` 槽），生产运行 100% Serverless，无需额外租用 VPS 或常驻渲染机。
  - **首次构建 vs. CI 构建 vs. 中断恢复**：默认 `media/config.ts` 使用 `media/Dockerfile` 构建镜像（本机或云端 CI 需 `linux/amd64` Docker Buildx）；`--resume-image-tag <TAG>` 仅用于恢复**同一次未完成构建的已上传镜像**（要求同一 `--profile`、本地 `.cloudflare/starter-resources.json` 收据存在，且恢复时不重传新的 `--secrets-file`，不可在首次部署时把任意外部标签当恢复参数）。
- **动态代码 / Python / Shell Agent 沙箱（`--add sandbox`）**：执行 `--add sandbox` 在应用内安装调用侧 `SandboxExecutor` 接口、支持 UTF-8 字节截断与鉴权的 `HttpSandboxExecutor` / `CloudflareContainerSandboxExecutor`、本地 `$0` `DryRunSandboxExecutor` 以及 `@cloudflare/sandbox` Durable Object 执行端桥接参考模板（`sandbox/runner-do.example.ts`）。模块本身不暴露公开执行路由（宿主 API 须自行鉴权）；生产真实隔离执行需配套部署 `@cloudflare/sandbox` DO 执行端或自建 `POST /exec` Runner。详见 `modules/sandbox/sandbox/setup.zh-CN.md`。

---

## $10 起步预算护栏

| 阶段 | 预计成本 | 说明 |
| --- | --- | --- |
| 本机预览（`pnpm dev` / `node commerce/local.mjs`） | **$0** | 预制样例 + 本机 D1 模拟，零云端开销 |
| Cloudflare 生产底座 | **$5/月 起** | Workers Paid 套餐；D1 / R2 含充足免费额度 |
| 真实 AI 生成与冷启动验收 | **约 $10 合计** | 按需分配给 [BF16.ai](https://bf16.ai/?ref=s7racemv)（**官方赞助首充多送 20%**，官方赞助活动权益，具体适用细则以 BF16.ai 账户充值页为准）与 [EvoLink](https://evolink.ai/signup?aff=GGx8) |

---

## 升级已有 Commerce 数据库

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

在备好新版文件的生成项目中，按[只读预检步骤](../UPGRADING.md#commerce-migration-preflight)检查已确认的本地文件或远端 UUID 和 profile。同库使用 Media 时追加 `--media`。

强制中断后约等 10 秒再按[中断复查步骤](../UPGRADING.md#migrate-and-verify-commerce)核实原操作结束且没有其他迁移正在执行。不要凭退出码、一次读数或等待时长重跑。反复核对账本、历史及结构，存疑就等待排查。稳定一致、无残留且预检通过才续跑待执行项，切勿手工重贴 SQL。

## 部署验收与断点续跑排错表

在生成项目目录内执行质检：

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
pnpm run deploy:check --profile default
```

确认云资源名称、SQL 迁移与费用后，按数据库实际状态选择对应路径：

- **路径 A（推荐首选：受控自动创建）**：
  1. 先运行 `pnpm run deploy:check --profile default`（仅校验本地构建与绑定清单）。注意：在首次建库前运行 `--remote-check` 会因云端 D1/R2 尚缺而正常返回非零退出。
  2. 经用户明确批准费用与远端变更后，直接由受控部署脚本自动建库、打标（`starter_environment` / `starter_owner_environment`）并迁移：
     ```sh
     pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE" --create-missing --apply-migrations
     ```
  3. 之后若需独立限流库（`RATE_LIMIT_DB`，绑定 `STARTER_RATE_LIMIT_DB_ID`）或独立候补名单库（`WAITLIST_DB`，`/waitlist` 优先读 `WAITLIST_DB`，未设时回退已初始化的 `COMMERCE_DB`），再单独建库迁移。**切勿在首次初始化前把无关表塞入未标记主库，也切勿把 Owner 与 Commerce 混入同一库。**
- **路径 B（手工新建且已确认专用的空 D1 / R2）**：
  - 手工新建的空库尚无标记表，直接跑 `--remote-check` 或普通 `--apply-migrations` 会报 `D1 is unmarked`。务必先将手建空库的 UUID 绑定到 `STARTER_COMMERCE_DB_ID`（或 `STARTER_MEDIA_OWNER_DB_ID`），取得用户明确授权确认该空库专属于本项目，且**不可与 `--remote-check` 同传（严禁对未知、已填充或标记不符的库执行 `--init-empty`）**：
  - **仅 D1 项目（未安装 `media`）**：无需创建 R2 桶，手建空库并绑定 UUID 后直接初始化：
    ```sh
    pnpm exec cf d1 create --name my-product-db --profile default
    pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE" --init-empty --apply-migrations
    ```
  - **含 `media` 且已手建 `<worker>-media` 私有桶与确认专用空库的项目**：媒体 R2 桶名必须匹配 `template/media/config.ts` 的真实生成名 `<worker-name>-media`（如 Worker 名为 `my-product` 时桶名为 **`my-product-media`**；`--reuse-media` 只能复用同名桶，不能改名）并绑定手建 D1 的 UUID。由于 `deploy.mjs` 会先于 D1 分支执行媒体资源预检，若尚无本地回执且只手建了私有桶（尚缺 Queue 等资源），请在核实同名桶归属并获授权补建其余缺失媒体资源后传入 **`--init-empty --apply-migrations --reuse-media --create-missing`**（若已有完整 `.cloudflare/starter-resources.json` 回执或全部媒体资源均已存在，按实际情况省略 `--create-missing`）：
    ```sh
    pnpm exec cf d1 create --name my-product-db --profile default
    pnpm exec cf r2 buckets create --name my-product-media --profile default
    pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE" --init-empty --apply-migrations --reuse-media --create-missing
    ```
- **路径 C（接管已有且已带匹配标记的数据库）**：
  - 已有 Commerce 库先按[只读预检与迁移步骤](../UPGRADING.md#commerce-migration-preflight)指定本地文件或远端 UUID 和 profile。同库含 Media 时加 `--media`。旧独立脚本未查库，请先记录恢复点，用新版重查，获批后只迁移待执行项，再复查。独立 Owner 库按其单独流程处理。
  - 绑定同一 UUID（`STARTER_COMMERCE_DB_ID` 或 `STARTER_MEDIA_OWNER_DB_ID`），沿用已核实的 profile（示例为 `default`）。若部署检查报 `migrations pending` 或其他错误，停止部署并复核。
    ```sh
    pnpm run deploy --profile default --remote-check --url "$ORIGIN" --secrets-file "$SECRET_FILE"
    ```
  - 检查通过且获批后部署配套版本。
    ```sh
    pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE"
    ```

| 常见问题 | 恢复与排查方式 |
| --- | --- |
| 部署中途网络中断 | 保留 `.cloudflare/starter-resources.json` 收据，先执行 `--remote-check`；密钥已上传后省略 `--secrets-file`，沿用原 profile / Worker 名 / origin 重跑。 |
| 容器镜像已上传但部署中断 | 针对同一待完成构建且本地收据存在时，用 `pnpm exec cf containers images list --profile default --filter '^YOUR-WORKER-media$'` 核对精确标签后，沿用同一 profile 传 `--resume-image-tag "$TAG"` 续跑（且不同时传入新 `--secrets-file`）。 |
| 本地收据缺失但云端已有 R2/Queue | 确认资源归属后追加 `--reuse-media` 接管。 |
| 已发布版本缺少 Queue 或 Cron 触发器 | 核对触发器清单后追加 `--repair-triggers`。 |
| Commerce 迁移预检失败或无报告 | 按[预检指南](../UPGRADING.md#commerce-migration-preflight)核对库和读取权限。结构或历史异常先在副本排查，人工核实重复 Owner 或重叠收费，处理后重查。 |

完整部署与恢复手册见 [Cloudflare 部署与恢复](../template/cloudflare.zh-CN.md)。
