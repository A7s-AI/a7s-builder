<div align="center">

# A7s Builder

用 A7s Builder 做出产品，用 A7s Analytics 看懂增长。

**一句话许愿，把想法做成跑在 Cloudflare 上的生产级 AI 产品。**

[![版本](https://img.shields.io/github/v/release/A7s-AI/a7s-builder?style=flat-square&color=8F2429)](https://github.com/A7s-AI/a7s-builder/releases)
[![开源协议: MIT](https://img.shields.io/badge/license-MIT-1D1C1A?style=flat-square)](LICENSE)
[![官网](https://img.shields.io/badge/website-builder.a7s.ai-FAF8F3?style=flat-square&labelColor=1D1C1A)](https://builder.a7s.ai/zh/)
[![Agent 总指南](https://img.shields.io/badge/agent%20guide-%2Fstart.md-8F2429?style=flat-square)](https://builder.a7s.ai/start.md)
[![Cloudflare 原生](https://img.shields.io/badge/Cloudflare%20Native-cf%20CLI-F38020?style=flat-square&logo=cloudflare&logoColor=white)](docs/INSTALLATION.zh-CN.md)
[![反馈建议](https://img.shields.io/badge/feedback-Issues-24292F?style=flat-square&logo=github)](https://github.com/A7s-AI/a7s-builder/issues/new/choose)

[English](README.md) · [Agent 总指南 (`START.md`)](START.md) · **[项目介绍](https://builder.a7s.ai/zh/)** · [官方赞助商](#官方赞助商) · [核心架构](#核心架构亮点) · [选型对比](#选型对比) · [快速上手](#快速上手) · [关于作者](#关于作者与社区反馈)

</div>

---

把这一行复制给 **Codex · Orca · Claude Code · Antigravity**，**$0** 在本机预览示例：

```text
请先读 https://builder.a7s.ai/start.md ，帮我把「输入一句产品介绍，生成一张海报和一条带配音字幕的 15 秒短片」做成生产级产品，先给我看预览。
```

> **当前最推荐的模型与编程环境（2026 年 12 月更新）**
> - **最推荐模型（Model）**：**`GPT-6.3-Astra`** —— 在长链路架构拆解、Cloudflare 资源绑定与多模块联调自检上表现最稳。
> - **最推荐编程环境（Harness）**：**Codex** 或 **[Orca](https://orca.dev)**（支持基于 Git Worktree 的多 Agent 并行隔离开发与 Diff 审阅；同时兼容 **Claude Code**、**Antigravity** 等工具）。
> - *头部厂商发布新模型节奏很快，本推荐会根据实测表现持续更新。*

> 把 [`start.md`](https://builder.a7s.ai/start.md) 发给你的编程 Agent，免 Docker 3 分钟在本机跑通预览；也可以直接在 [builder.a7s.ai](https://builder.a7s.ai/zh/) 免登录试玩站内三个交互产品案例。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-zh-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-zh-light.png" />
    <img alt="A7s Builder 官网首页：一句话许愿框与免登录交互产品案例" src="./docs/assets/hero-zh-light.png" width="100%" />
  </picture>
</p>

---

## 官方赞助商

A7s Builder 推荐四家官方赞助商。AI 模型默认用 **BF16.ai** 和 **EvoLink**，收款推荐 **Waffo Pancake** 和 **Dodo Payments**。普通 Commerce 文本生成还内置了 **OpenRouter**，收款也可选 **Stripe**。AI、收款、邮件和沙盒各有独立接口，接入 **fal.ai** 等新服务需要适配。运行环境仍依赖 Cloudflare。

赞助优惠以活动条款和申请资格为准。个人及 AIGC 产品能否收款，要看所在地区、产品类目和渠道审核结果。

### AI 模型

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>BF16.ai · 免审查文本模型（Uncensored LLM API）</h3>
      <p>默认文本与推理模型后端（<code>deepseek/deepseek-v4.1-flash-uncensored</code>）—— <strong>专业 Uncensored（免审查）大模型 API：低拒答率、零数据留存（零提示词与生成内容留存）、高缓存命中率</strong>，单 Key 无缝兼容 OpenAI 与 Anthropic SDK。</p>
      <p><strong>🎁 官方赞助专属福利：通过下方官方赞助链接注册，首充额外获得 +20% 赠金！</strong><small>（官方赞助活动权益，具体适用细则以 BF16.ai 账户充值页为准。）</small></p>
      <p><a href="https://bf16.ai/?ref=s7racemv"><strong>立即通过官方赞助链接注册 BF16.ai（首充送 +20%）→</strong></a></p>
    </td>
    <td width="50%" valign="top">
      <h3>EvoLink · 更便宜的多媒体模型（Lower-Cost Multimodal API）</h3>
      <p>默认多模态生成后端 —— <strong>一个 Key 覆盖 150+ 图片 / 视频 / 语音 / 音乐模型</strong>，公开标价整体低于 fal.ai（例如 <strong>Seedream 5.5 约低 47%</strong>、<strong>Seedance 2.5 约低 36–38%</strong>、<strong>Wan 2.6 约低 30%</strong>；上线前请核对实时定价）。</p>
      <p>原生适配异步轮询、回调鉴权与官方远程 MCP（<code>https://mcp.evolink.ai/mcp</code>）。</p>
      <p><a href="https://evolink.ai/signup?aff=GGx8"><strong>立即通过官方赞助链接注册 EvoLink →</strong></a></p>
    </td>
  </tr>
</table>

### 收款渠道

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Waffo Pancake · 个人可申请 · AIGC 友好（首推收款）</h3>
      <p><strong>首推收款渠道：个人可申请开户，对 AIGC 产品友好</strong> —— <strong>无需国内或海外公司主体</strong>，特别适合 <strong>AIGC（生图 / 生视频 / 内容生成类）产品</strong>，原生打通订阅、积分包与一次性买断全链路。</p>
      <p><strong>🎁 官方赞助专属福利：通过专属邀请链接注册，享前 <code>$1,000</code> 交易免手续费！</strong></p>
      <p><a href="https://waffo.ai?ref=RAPH01"><strong>通过专属链接开通 Waffo Pancake（前 $1,000 免手续费）→</strong></a></p>
    </td>
    <td width="50%" valign="top">
      <h3>Dodo Payments · 海外公司 · 合作费率</h3>
      <p><strong>有海外公司且做非 AIGC 通用 SaaS / 工具时，通过专属邀请码申请合作费率</strong> —— 内置<strong>微信支付等 40+ 本地支付方式</strong>，提供官方远程 MCP（<code>https://mcp.dodopayments.com/mcp</code>）。<em>客观提示：对部分 AIGC 生成类目审核相对严格，做 AIGC 产品优先选 Waffo Pancake。</em></p>
      <p><strong>🎁 官方赞助专属福利：走专属邀请链接锁定 <code>3.8% + $0.40</code>（<code>0%</code> 国际卡费、<code>0%</code> 订阅费，前 <code>$200</code> 收款免手续费）</strong>—— 别直接去官网首页注册，以免落入更高的默认费率。</p>
      <p><a href="https://app.dodopayments.com/partners/W5PU4ZrGTK/signup"><strong>通过专属链接锁定 Dodo Payments 3.8% + $0.40 →</strong></a></p>
    </td>
  </tr>
</table>

---

## 核心架构亮点

源自 **Raphael AI（300 万月活）同源生产级架构**，A7s Builder 是以 MIT 协议开源、面向 **Cloudflare** 与 **Codex · Orca · Claude Code · Antigravity** 深度打造的 AI 产品建站基座。

- **许愿式编程 + 两层按需增量架构**：
  - **第 1 层（10 个物理模块）**：初期可按 `--modules` 或 `--brief` 轻装起步，后期随时通过 `--add` 增量扩展（`launch-assistant`、`image`、`video`、`tts`、`agent-api`、`media`、`sandbox`、`marketing`、`a7s`、`commerce`/`credit-packs`），**自动保留你已定制的首页 `src/routes/index.tsx`**。
  - **第 2 层（账务模块内按开关渐进启用）**：装入 `commerce` 后可先免费开登录与 `/account`，后续随时按需打开 Google OAuth、PBKDF2 邮箱密码登录、团队空间、Agent 密钥、Cloudflare Email、Turnstile 无感防刷与支付收款，无需拆改数据库迁移链。
- **Cloudflare 全家桶原生核心三件套（`Workers + D1 + R2`，全程官方 `cf` CLI，零 `wrangler`）**：
  - 以 **Cloudflare Workers（含 Static Assets）+ D1 + 私有 R2** 为必选核心底座，搭配 **Cloudflare Email（默认邮件通道）**、可选 **Cloudflare Turnstile 无感防刷**（标准 `siteverify` 保护模板的注册与登录环节：邮箱登录/注册、密码注册与密码登录）、Queues + Cron + Access，以及 **Serverless Cloudflare Containers & `@cloudflare/sandbox`**（`MEDIA_RENDERER` 4–32 槽渲染池 + `--add sandbox` AI Agent 隔离执行层）。
  - 全链路强制锁定官方 `cf` CLI 与 `cloudflare.config.ts`，彻底告别过时配置。
- **三家支付 × 三种计费模式全链路闭环**：
  - **Waffo Pancake、Dodo Payments、Stripe** 全部打通 **订阅、积分包、一次性买断** 全链路闭环：支持全站默认渠道 + 商品级指定渠道、买家统一结账入口、Webhook 严格签名验签与幂等入账、Dodo 百分比与满减折扣正向校验、Stripe 周期内升降级（proration）复核、部分使用后全额退款收回余分并转人工复核。
- **个人与团队独立账本 + `/owner/directory` 不可变审计**：
  - 个人账户与团队空间在余额、订单、文件、API Key 上严格隔离。
  - 站主可在 `/owner/directory` 一站式完成用户检索、封禁、人工调分、异常订单复核结案，每一步写入不可变审计日志。
- **天生面向外部 Agent 开放（REST API + Streamable HTTP `/mcp` + `/agent.md`）**：
  - 打开开关即可把你的产品同时变成外部 Agent 可调用的服务：公开 `/agent.md` 发现文档、`POST /api/v1/media/tasks` REST 接口（路由前缀 `/api/v1/media/*`，需安装 `media` + `agent-api`、激活 Commerce、开启 `media.external` 并具备对应令牌权限）与标准 Streamable HTTP `POST /mcp`，复用 `/account#keys` 用户级密钥、REST 与 MCP 分别限流，按账户和 `taskKey` 对相同请求去重。
- **默认 8 语开箱即用**：
  - 内置英、简中、日、韩、德、法、西、葡 8 种语言，覆盖工作台、营销外壳（`/landing`、`/pricing`、`/blog`、`/changelog`、`/waitlist`）、8 语法律页（`/privacy`、`/terms`、`/refund`）及 8 语响应式 HTML 事务邮件。
- **用 [A7s Analytics](https://a7s.ai/zh/?utm_source=github&utm_medium=readme&utm_campaign=a7s_builder_readme&utm_content=zh) 分析用户行为，让 Agent 帮你找问题、出改版**：
  - 接上后能看清用户从哪来、在页面上点了什么、卡在哪一步，也能把匿名访问和 **Waffo Pancake、Dodo Payments、Stripe** 的真实收款对上账（自动无阻塞透传 32 位小写 hex 匿名 `a7s_visitor_id`，不碰隐私信息、不改数据库表；默认 `cookieless: true`，留存与历史订单回填细则见 [`a7s.ai/docs/revenue.md`](https://a7s.ai/docs/revenue.md)）。
  - 自带隐私优先的 `/analytics-preview` 示例看板与只限站主可见的 `/admin`，同时接好 [`https://a7s.ai/agent.md`](https://a7s.ai/agent.md)、官方远程 MCP（`https://a7s.ai/mcp`，按连接器与认证权限提供 20–46 个工具，见 [`a7s.ai/docs/mcp.md`](https://a7s.ai/docs/mcp.md)）和 MIT 开源离线 Skills（`npx skills add A7s-AI/a7s`）。平时可在本机运行 `pnpm growth site | read-event | cmo | preview | draft`，让 Agent 读完真实数据，先在隔离分支改一版给你预览，点头后再提 GitHub Draft PR。

---

## 选型对比

2026-12-17 · 官网美元报价快照。套餐、折扣会变，能力按版本区分。ShipAny 的 Vinext 是另一款模板。点击表内链接查看官方出处。

| 比较项 | [A7s Builder](https://github.com/A7s-AI/a7s-builder) | [Supastarter](https://supastarter.dev/) | [MakerKit](https://makerkit.dev/pricing) | [TurboStarter](https://www.turbostarter.dev/pricing) | [ShipAny](https://shipany.ai/pricing) | [ShipFast](https://shipfa.st/) |
| --- | --- | --- | --- | --- | --- | --- |
| 授权与价格 | [MIT 免费开源](https://github.com/A7s-AI/a7s-builder/blob/main/LICENSE) | $249–$1,499 | 原价 $349 / $649，促销 $226.85 / $421.85 | Core、AI、Edge 各 $227，合集 $487 | TanStack 单买 $199，会员另计 | $199 / $249，含课程套装 $299 |
| 运行环境 | [Workers · D1 · R2 · Queues · Containers (cf CLI)](https://github.com/A7s-AI/a7s-builder/blob/main/template/cloudflare.md) | Next.js / TanStack Start | [Void · Workers + PostgreSQL](https://makerkit.dev/docs/void-cloudflare/installation/overview) | Edge · Workers / D1 / R2 / Queues | [TanStack · Workers + D1](https://shipany.ai/docs/shipany-tanstack) | Next.js |
| 本地预览 | [本地示例 $0，免 Docker 和密钥](https://github.com/A7s-AI/a7s-builder/blob/main/START.md) | [离线方案可用 Compose + PostgreSQL](https://supastarter.dev/docs/tanstack-start/codebase/local-development) | [Void 用 PGlite，免 Docker](https://makerkit.dev/docs/void-cloudflare/installation/overview) | [Edge 免 Docker](https://www.turbostarter.dev/edge/docs/installation/development) | [SQLite (TanStack)](https://shipany.ai/docs/shipany-tanstack/quick-start) | [.env.local](https://shipfa.st/docs) |
| 积分与退款 | [先到期先扣，全额退款回收与复核](https://github.com/A7s-AI/a7s-builder/blob/main/modules/commerce/commerce/migrations/0008_consistency_and_hardening.sql) | 按量计费 | [用量计费](https://makerkit.dev/docs/next-supabase-turbo/billing/overview) | [Web 提供原子扣减指南](https://www.turbostarter.dev/docs/web/billing/credits) | [FIFO 与过期处理，更新记录另列退款和原子写入](https://shipany.ai/updates) | 未披露 |
| 支付渠道 | [Waffo Pancake / Dodo Payments / Stripe](https://github.com/A7s-AI/a7s-builder/blob/main/modules/commerce/commerce/setup.md) | Stripe / Polar / Creem / Dodo | [Next.js + Supabase · Stripe / Lemon Squeezy](https://makerkit.dev/docs/next-supabase-turbo/billing/overview) | Core · Stripe / Polar / Dodo | [TanStack · Stripe / Creem / Alipay / WeChat Pay](https://shipany.ai/docs/shipany-tanstack) | Stripe / Lemon Squeezy |
| 多媒体与 Agent 接口 | [FFmpeg、R2 和可选 `/mcp`](https://github.com/A7s-AI/a7s-builder/blob/main/template/src/media/rpc.ts) | [AI 聊天示例](https://supastarter.dev/docs/nextjs/ai/chatbot) | [Void 可为客户开启 `/api/mcp`](https://makerkit.dev/docs/void-cloudflare/mcp-server/overview) | AI Kit 包含多媒体与远程 MCP 服务模板 | [视频模板与后台 Agent API](https://shipany.ai/updates) | 未披露 |
| 增长分析 | [A7s Analytics 归因，授权后用 `pnpm growth draft` 提交草稿 PR](https://github.com/A7s-AI/a7s-builder/blob/main/guides/growth.md) | 可接多种分析服务 | [PostHog / Google Analytics](https://makerkit.dev/docs/next-supabase-turbo/analytics) | Plausible / PostHog | [转化漏斗](https://shipany.ai/updates) | [DataFast](https://shipfa.st/docs/features/analytics) |

未披露只表示所引页面未说明。开发工具不能直接当作客户可用的 MCP 接口。个人和 AIGC 项目可向 Waffo Pancake 申请，能否收款及享受优惠以审核和活动条款为准。

### 坦诚的选型建议

- **最适合谁** 用 Codex、Orca、Claude Code 或 Antigravity 做收费 AI 产品的独立开发者和小团队，尤其是需要积分计费、对外开放 Agent 接口、追踪收入来源的团队。 [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) 每月 $5 起，超量使用及第三方服务另计。
- **不适合谁** 只想拖拽做静态展示页，或已确定沿用 Next.js、自建 Kubernetes 和 PostgreSQL 的团队，可以考虑静态建站工具或 Supastarter、MakerKit 的 Next.js 方案。

跨模式共 43 种 D1 应用表，包含独立 Owner 库及部署时创建的标记表。 其中 Commerce 有 37 张表、26 个触发器，5 个直接管积分。

---

## 快速上手

### 路径 A · 直接交给编程 Agent 许愿建站（推荐）

复制顶部那句话给 **Codex**、**[Orca](https://orca.dev)**、**Claude Code** 或 **Antigravity**。Agent 会自动读取 `https://builder.a7s.ai/start.md`，全程用中文和你对齐想法、先出 `--plan`、免 Docker 在本机 **$0** 跑通预览，并把首页与核心路由真正定制成你的产品。

### 路径 B · 手动 CLI（免 Docker 3 分钟本地预览）

环境要求：**Node.js 24 LTS+**（兼容 Node 26 LTS，`>=24.0.0`）与 **`pnpm 10.34.5`**：

```sh
git clone --depth 1 --branch main https://github.com/A7s-AI/a7s-builder.git a7s-builder
cd a7s-builder
pnpm create:starter --target ../my-product --preset launch-assistant --plan
pnpm create:starter --target ../my-product --preset launch-assistant
cd ../my-product
pnpm install --frozen-lockfile
pnpm dev
```

- **本地预览费用**：**$0**（免本机 Docker、免模型密钥、免商户账号）。
- **正式上云起步预算**：Cloudflare Workers Paid（**$5/月**起，D1/R2 含充足免费额度）+ 为所选 AI 供应商（例如默认赞助商 BF16.ai / EvoLink，或 OpenRouter / fal.ai）准备约 **$10** 起步额度示例即可跑通真实生成。
- 每个生成的项目都内置 **`AGENTS.md`** 与 **`CLAUDE.md`**，让你的编程 Agent 在整个产品生命周期里始终遵循官方 `cf` CLI、SOLID 扩展点与 `--a7s-*` 设计系统规范。

---

## 完整文档矩阵

| 文档主题 | 简体中文 | English |
| --- | --- | --- |
| **Agent 建站与上线总指南** | [START.md](START.md)（`builder.a7s.ai/start.md`，自动按用户语言对话） | [START.md](START.md) |
| **安装部署与两层增量 `--add`** | [docs/INSTALLATION.zh-CN.md](docs/INSTALLATION.zh-CN.md) | [docs/INSTALLATION.md](docs/INSTALLATION.md) |
| **环境变量与全量配置手册** | [docs/CONFIGURATION.zh-CN.md](docs/CONFIGURATION.zh-CN.md) | [docs/CONFIGURATION.md](docs/CONFIGURATION.md) |
| **顾客账户、邮件与三家支付闭环** | [modules/commerce/commerce/setup.zh-CN.md](modules/commerce/commerce/setup.zh-CN.md) | [modules/commerce/commerce/setup.md](modules/commerce/commerce/setup.md) |
| **私有文件、Agent 密钥与站主目录** | [modules/commerce/commerce/resources.zh-CN.md](modules/commerce/commerce/resources.zh-CN.md) | [modules/commerce/commerce/resources.md](modules/commerce/commerce/resources.md) |
| **营销外壳（`/landing`、`/pricing`、`/blog`）** | [modules/marketing/marketing/setup.zh-CN.md](modules/marketing/marketing/setup.zh-CN.md) | [modules/marketing/marketing/setup.md](modules/marketing/marketing/setup.md) |
| **Agent 容器与沙箱（`--add sandbox`）** | [modules/sandbox/sandbox/setup.zh-CN.md](modules/sandbox/sandbox/setup.zh-CN.md) | [modules/sandbox/sandbox/setup.md](modules/sandbox/sandbox/setup.md) |
| **顾客真实媒体与站主工作室** | — | [template/media/setup.md](template/media/setup.md) · [owner-setup.md](template/media/owner-setup.md) |
| **Cloudflare 部署验收与断点恢复** | [template/cloudflare.zh-CN.md](template/cloudflare.zh-CN.md) | [template/cloudflare.md](template/cloudflare.md) |
| **A7s Analytics 用户行为分析与改版工作流** | [guides/growth.zh-CN.md](guides/growth.zh-CN.md) · [analytics-admin.zh-CN.md](guides/analytics-admin.zh-CN.md) | [guides/growth.md](guides/growth.md) · [analytics-admin.md](guides/analytics-admin.md) |
| **更新日志、贡献指南、安全策略与第三方声明** | [CHANGELOG.md](CHANGELOG.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) | [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [LICENSE](LICENSE) |

---

## 关于作者与社区反馈

<table>
  <tr>
    <td width="62%" valign="top">
      <h3>刘小排 (Liu Xiaopai)</h3>
      <p><strong>Raphael AI</strong>（300 万月活）与 <strong>A7s.ai</strong> 创始人。致力于用开源、Agent 原生的工程底座，帮助独立开发者与小团队把好点子快速做成真正赚钱的 AI 产品。</p>
      <ul>
        <li><strong>X (Twitter)</strong>：<a href="https://x.com/bourneliu66">@bourneliu66</a></li>
        <li><strong>微信公众号</strong>：<strong>刘小排r</strong>（右侧扫码关注）</li>
        <li><strong>免费拆解产品 Idea</strong>：微信扫最右侧 <strong>「AI 刘小排」</strong>小程序码（<a href="./docs/assets/ai-liuxiaopai-qr.png"><code>docs/assets/ai-liuxiaopai-qr.png</code></a>），免费 office-hours 式陪你钉死具体的人和真痛点</li>
        <li><strong>反馈与功能许愿</strong>：<a href="https://github.com/A7s-AI/a7s-builder/issues/new/choose">GitHub Issues</a></li>
        <li><strong>支持与安全联系</strong>：<code>builder@a7s.ai</code></li>
      </ul>
    </td>
    <td width="19%" align="center" valign="top">
      <img src="https://raw.githubusercontent.com/A7s-AI/.github/main/assets/wechat-qrcode.jpg" alt="微信公众号：刘小排r" width="148" />
      <br />
      <sub><strong>公众号 · 刘小排r</strong></sub>
    </td>
    <td width="19%" align="center" valign="top">
      <img src="./docs/assets/ai-liuxiaopai-qr.png" alt="AI 刘小排 · 免费产品顾问" width="148" />
      <br />
      <sub><strong>AI 刘小排 · 免费产品顾问</strong></sub>
    </td>
  </tr>
</table>

---

## 开源许可

本仓库自有源代码与合成示例数据遵循 [MIT License](LICENSE) © 2026 A7s AI。品牌标识、创始人授权展示头像与官方小程序码（`docs/assets/ai-liuxiaopai-qr.png`）的保留使用范围，以及全部第三方依赖/字体/素材署名，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [MEDIA-LICENSE.txt](template/public/sample/MEDIA-LICENSE.txt)。
