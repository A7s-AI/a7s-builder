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

## 整体流程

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

克隆开源仓库，先预演再生成项目，然后用官方 Cloudflare `cf` CLI 启动 `pnpm dev`：

```sh
git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder
git rev-parse HEAD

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
  "wouldWrite": 361,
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
