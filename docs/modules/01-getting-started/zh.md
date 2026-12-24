---
slug: getting-started
order: 10
group: start
since: v1.0.0
updated: v1.4.2
install: "pnpm create:starter --target ../my-product --preset launch-assistant"
verify: "pnpm run test:core"
routes: [/, /studio, /api/version]
env_vars: [DEMO_MODE, MEDIA_LIVE]
commands: [create:starter, dev, build, test:core, deploy:check]
hero_image: /docs/assets/docs/getting-started/hero-en-light.webp
hero_dark_image: /docs/assets/docs/getting-started/hero-en-dark.webp
diagram: /docs/diagrams/getting-started.svg
start_anchor: "#5-step-1-and-2-docker-free-local-preview-cli-reference-and-two-layer-modularity"
prev: null
next: themes-design-md
title: "快速上手：从一句话到本地预览"
nav_label: "快速上手"
summary: "无需 Docker、无需密钥，先用假数据在本地跑通 $0 预览，再用 --add 安全追加模块并用 cf CLI 做部署前检查。"
hero_alt: "本地 /studio 预览中的产品描述输入框和三个示例。"
---

用 **A7s Builder** 做产品，第一步永远是在自己电脑上跑通免费的本地预览，不用急着开云资源、买模型额度或接支付商户号。

## 整体流程与费用

```mermaid
flowchart LR
  A["产品想法 + start.md"] --> B["--plan 预演"]
  B --> C["$0 本地预览"]
  C --> D["--add 追加模块"]
  D --> E["deploy:check (cf CLI)"]
  E --> F["确认后部署"]
```

| 阶段 | 命令 | 费用 | 作用 |
| --- | --- | --- | --- |
| 预演 | `pnpm create:starter --target ../my-product --preset launch-assistant --plan` | $0 | 输出 JSON 文件清单与冲突检查，不往磁盘写文件 |
| 预览 | `pnpm dev` | $0 | 启动 Vite 与本地 Worker，按 `DEMO_MODE='true'` 返回示例产物 |
| 扩容 | `pnpm create:starter --target ../my-product --add marketing,commerce --plan` | $0 | 追加模块，自动保留你改好的 `src/routes/index.tsx` |
| 自检 | `pnpm run deploy:check --profile default` | $0 | 离线校验 `cf build`、绑定名和所需密钥名 |

正式上线后 Cloudflare Workers Paid 每月 5 美元起（含基础额度），AI 模型 API 用量及超出包含额度的部分按实际用量另付。

> [!TIP]
> 每次写文件前都先加 `--plan`。确认返回的 JSON 里没有 `conflicts` 字段，再去掉 `--plan` 正式执行。

## 环境准备

确认本地已安装 **Node.js 24 LTS+**（兼容 Node 26 LTS）和 **pnpm 10.34.5**。

如果没有 Corepack（例如使用 Node.js 26），请用 `npm install -g pnpm@10.34.5` 替代下方的 Corepack 命令。

```sh
node -v
corepack enable && corepack prepare pnpm@10.34.5 --activate
pnpm -v
```

跑本地预览**不需要** Docker、模型 API Key 或收款账号。

## 跑通 $0 本地预览

下载开源代码，先预演再生成项目，然后用官方 Cloudflare `cf` CLI 启动 `pnpm dev`。第一条命令下载的内容和公开标签是同一份，只有一个小文件。只想从 GitHub 拿，就只运行 `||` 后面那句：

```sh
curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz && tar -xzf a7s-builder.tgz || git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder

pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant

cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

文件数量会随版本变化。 `--plan` 返回的 JSON 大致长这样：

```json
{
  "project": "my-product-aaed0f92e8c9",
  "source": "5a730e5a1f97175a0a49532f26df26dd74dfa660",
  "modules": ["launch-assistant", "image", "video", "tts", "agent-api", "media", "a7s"],
  "wouldWrite": 388,
  "kept": 0
}
```

> [!NOTE]
> `DEMO_MODE` 由构建脚本根据已装模块和 `site.config.json` 自动推导，不要往 `site.config.json` 里手写 `demoMode` 字段。只有装上 `media`、启用 Commerce 或独立 Owner 模式、并把 `media.enabled` 设为 `true` 后，才会发出 `MEDIA_LIVE='true'` 进入真实生成。

打开终端打印的本地地址，点 **Use an example → Preview sample**，就能试看 15 秒示例成片、海报、旁白、字幕和 ZIP 导出包。如果不希望 Worker 名末尾带 12 位随机十六进制后缀，建项目时加上 `--name my-product`。

## 用 --add 追加模块，不冲掉自定义首页

**A7s Builder** 把十个物理模块和 `commerce` 内的功能开关分开管理：

| 模块 | 安装内容 |
| --- | --- |
| `launch-assistant` | 完整短片示例工作台与 7 个本地示例文件 |
| `image`、`video`、`tts` | 单个生成模式与对应示例文件 |
| `agent-api` | `/agent.md`、REST `/api/v1/media/*` 与流式 HTTP `POST /mcp` |
| `media` | 真实 AI 生成流水线、`/media` 页面、D1 队列账本与私有 R2 |
| `sandbox` | 调用方 `SandboxExecutor`（本地 `$0` 干跑，线上对接 `@cloudflare/sandbox`） |
| `marketing` | 8 语言 `/landing`、`/pricing`、`/blog`、`/changelog` 与 `/waitlist` |
| `a7s` | **A7s Analytics** 预览页（`/analytics-preview`）与只读 `/admin` 接入引导 |
| `commerce` | 账号、积分账本、**Waffo Pancake → Dodo Payments → Stripe** 收款与 `/account` |

后续想加模块时，回到 `a7s-builder` 目录先跑 `--plan` 再应用：

```sh
pnpm create:starter --target ../my-product --add marketing,commerce --plan
pnpm create:starter --target ../my-product --add marketing,commerce
cd ../my-product
pnpm install --frozen-lockfile
```

> [!WARNING]
> 如果你手里已经有一个**不是**用 A7s Builder 生成的老网站，只运行 `--plan` 查看计划，千万别直接覆盖原有框架目录。

给已有 A7s Builder 项目追加模块时，`scripts/create.mjs` 会保留你改过的 `src/routes/index.tsx`，并通过 `scripts/base-upgrade.mjs` 检查 Commerce 迁移链是否配对。

## 本地门禁与离线部署检查

正式部署到 Cloudflare 之前，先在生成项目里跑完这五条检查：

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:core
pnpm run deploy:check --profile default
```

`deploy:check` 通过 `cf@1.0.0`（`cloudflare.config.ts`）在本地离线检查绑定名和所需环境变量名，不会改动你的 Cloudflare 账号。上线确认后，请求 `GET /api/version` 核对当前运行版本。

## 服务商默认推荐（随时可换，不锁死）

离开 `$0` 本地预览、准备接真实服务时，你指定的服务商永远优先；如果还没选好，可以按下面这套默认组合起步：

- **文本模型**：BF16.ai（赞助商，免审查文本模型），也可选内置的 OpenRouter。
- **多媒体模型**：EvoLink（赞助商，更便宜的多媒体模型），也可在 `ProviderRegistry` 接入自定义适配器。
- **收款渠道**（按推荐顺序）：**Waffo Pancake**（赞助商，个人可收 · AIGC 友好）→ **Dodo Payments**（赞助商，海外公司 · 费率最低）→ **Stripe**。
- **行为分析**：准备看漏斗、AI 爬虫与付费归因时，用 **A7s Analytics** 分析用户行为，知道下一步该改哪里。

## 上线到你的 Cloudflare

本地预览与质量门禁全部通过后，使用绑定单个账号的官方 `cf` CLI（`cf@1.0.0`）登录核验，先跑只读远端检查，确认资源名与费用后再正式上线：

```sh
pnpm exec cf auth login --profile default
pnpm exec cf auth whoami --profile default --json
node scripts/deploy.mjs --profile default --discover-url
pnpm run deploy --profile default --remote-check --url "$ORIGIN" --secrets-file "$SECRET_FILE"
pnpm run deploy --profile default --url "$ORIGIN" --secrets-file "$SECRET_FILE"
```

把运行密钥放在项目目录外权限为 `0600` 的 JSON 文件里；只有首次开通数据库或真实媒体流水线、核对完名称与 SQL 后，才在正式部署命令里额外加上 `--create-missing --apply-migrations`。上线后请求 `GET /api/version` 核对版本，完整说明见 [template/cloudflare.md](https://github.com/A7s-AI/a7s-builder/blob/main/template/cloudflare.md) 和 [docs/INSTALLATION.zh-CN.md](https://github.com/A7s-AI/a7s-builder/blob/main/docs/INSTALLATION.zh-CN.md)。

## 绑定自己的域名

Worker 上线后，只要你的域名已接入同一个 Cloudflare 账号（由 Cloudflare 托管 DNS），就能直接在 [Cloudflare Dashboard](https://dash.cloudflare.com/) 绑定自定义域名，不用手写解析记录：

1. 进入 **Workers & Pages**，点开已部署的 Worker，打开 **Settings** → **Domains & Routes**。
2. 点击 **+ Add**，选择 **Custom Domain**，输入完整域名（例如 `app.example.com`）并点击 **Add Custom Domain**。如果目标主机名已有 `CNAME` 记录则无法添加；迁移旧站前请先确认切换时机与旧记录用途，再移除冲突的 `CNAME` 记录。
3. Cloudflare 会自动创建 DNS 记录并签发 SSL/TLS 证书，证书签发需要一点时间，完成后即可通过 HTTPS 访问（详见 [Cloudflare Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)）。
4. 如果开启了 Commerce 收款或真实媒体回调，记得把 `STARTER_COMMERCE_ORIGIN` 与 `seo.siteUrl` 同步改成新的 `https://` 域名并复核 `GET /api/version`。

## 部署报错与网站打不开排查

遇到安装失败、部署报错或上线后网站打不开时，按下面三步自查最省时间：

- **安装或本地构建报错（`pnpm install`、`cf build`）**：先看 `node -v` 是否为 Node.js 24+、`pnpm -v` 是否为 `10.34.5`，再运行 `pnpm run deploy:check --profile default` 查看具体缺少哪个绑定名或环境变量名。
- **远端部署失败或 Cloudflare 登录不上**：运行 `pnpm exec cf auth whoami --profile default --json` 核对登录账号，先重跑 `--remote-check`，并查看终端原始报错行与 Cloudflare 控制台的 **Workers & Pages → Logs**。
- **网站上线后打不开**：先访问 `GET /api/version` 确认 Worker 已响应，再检查 **Domains & Routes** 中的证书状态或是否存在冲突 `CNAME` 记录，并核对 `STARTER_COMMERCE_ORIGIN` 与必填运行密钥是否与线上地址一致。
- **端口占用（`EADDRINUSE`）与数据表不存在（`no such table`）**：本地预览报 `EADDRINUSE` 可用 `pnpm dev -- --port <空闲端口>` 换端口（9229 调试端口冲突会自动换调试端口并保留原本地库）；报 `no such table` 请确认迁移已执行（`commerce` 站启动 `pnpm dev` 自动迁本地库；无 `commerce` 基础站使用 `APP_DB` 时手动运行 `CI=true pnpm exec cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --dir app-migrations --table app_migrations`；线上部署加 `--apply-migrations`）。
- **查看线上 Workers 日志**：实时日志在 **Workers & Pages → 选择 Worker → Logs → Live**，不用改配置。想保存并搜索历史日志，再把 `cloudflare.config.ts` 里的 `observability` 改为 `enabled: true` 并重新部署。

## 升级已有项目

要给已生成的 **A7s Builder** 项目安全合并新版本改动（无论手动操作，还是交给 Claude Code 搭配 Claude Opus 5.6、Codex 或 Orca 执行），在站点源码根目录准备好 Node 24、Git 和 pnpm，按 [UPGRADING.md](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#upgrade-an-existing-site) 的三条命令流程先展示计划并安全写入文件：

```sh
pnpm upgrade:starter --target /path/to/project-copy --apply-safe
```

如需只读预览可先跑 `--plan`。后续按终端输出的 `Next:` 命令依次执行：涉及数据库变更时先核对 [Commerce 只读预检](https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#commerce-migration-preflight) 且绝不修改 `0001..0015`，线上用 `--migrate --remote-config`（已停写的本地预览才用 `--local`），再运行 `--verify` 确认 `verified: true` 且无待办后再部署。`userOwned` 文件永不覆盖，`src/routeTree.gen.ts` 由 `pnpm run typecheck` 自动生成。
