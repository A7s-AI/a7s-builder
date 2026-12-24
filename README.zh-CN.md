<div align="center">

# A7s Builder

用 A7s Builder 做出产品，用 A7s Analytics 看懂增长。

**一句话许愿，把想法做成跑在 Cloudflare 上的生产级 AI 产品。**

[![版本](https://img.shields.io/github/v/release/A7s-AI/a7s-builder?style=flat-square&color=8F2429)](https://github.com/A7s-AI/a7s-builder/releases)
[![开源协议: MIT](https://img.shields.io/badge/license-MIT-1D1C1A?style=flat-square)](LICENSE)
[![官网](https://img.shields.io/badge/website-builder.a7s.ai-FAF8F3?style=flat-square&labelColor=1D1C1A)](https://builder.a7s.ai/zh/)
[![文档站](https://img.shields.io/badge/文档站-10%20篇%20%C3%97%208%20语-8F2429?style=flat-square)](https://builder.a7s.ai/zh/docs/)
[![Agent 总指南](https://img.shields.io/badge/agent%20guide-%2Fstart.md-1D1C1A?style=flat-square)](https://builder.a7s.ai/start.md)
[![Cloudflare 原生](https://img.shields.io/badge/Cloudflare%20Native-cf%20CLI-F38020?style=flat-square&logo=cloudflare&logoColor=white)](docs/INSTALLATION.zh-CN.md)
[![反馈建议](https://img.shields.io/badge/feedback-Issues-24292F?style=flat-square&logo=github)](https://github.com/A7s-AI/a7s-builder/issues/new/choose)

[English](README.md) · **[文档站](https://builder.a7s.ai/zh/docs/)** · [Agent 总指南 (`START.md`)](START.md) · **[项目介绍](https://builder.a7s.ai/zh/)** · [深度发布长文（公众号）](https://mp.weixin.qq.com/s/4BVg8aS6kbI4XI4yC8TJyg) · [官方赞助商](#官方赞助商) · [核心能力](#核心能力) · [选型对比](#选型对比) · [快速上手](#快速上手) · [关于作者](#关于作者与社区反馈)

</div>

---

把这一行复制给 **Claude Code · Codex · Orca · Antigravity**，**$0** 在本机预览示例：

```text
请先读 https://builder.a7s.ai/start.md ，帮我把「输入一句产品介绍，生成一张海报和一条带配音字幕的 15 秒短片」做成生产级产品，先给我看预览。
```

> **当前推荐的模型与编程环境（2026 年 12 月更新）**
> - **首要推荐**：**Claude Code** 搭配 **`Claude Opus 5.6`** —— 在长链路架构拆解、多模块改造与端到端自检上综合表现最好。
> - **次要推荐**：**`Claude Sonnet 5.6`** 与 **`GPT-6.3-Astra`**（可搭配 **Codex** 或 **[Orca](https://orca.dev)** 做 Git Worktree 隔离并行开发）。
> - **再次推荐**：**Antigravity** 搭配 **`Gemini 4 Neon`**。
> - *头部厂商发布新模型节奏很快，本推荐会根据实测表现持续更新。*

> 把 [`start.md`](https://builder.a7s.ai/start.md) 发给你的编程 Agent，免 Docker 3 分钟在本机跑通预览；也可以直接在 [builder.a7s.ai](https://builder.a7s.ai/zh/) 免登录试玩站内三个交互产品案例。
>
> **深度发布长文**：了解我们为什么要免费开源 A7s Builder —— [《别人卖$299的AI建站模板，我今天免费开源了》](https://mp.weixin.qq.com/s/4BVg8aS6kbI4XI4yC8TJyg)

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

## 10 套零紫主题与 `DESIGN.md` 设计系统

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/docs/themes-design-md/theme-gallery-dark.webp" />
        <source media="(prefers-color-scheme: light)" srcset="./docs/assets/docs/themes-design-md/theme-gallery-light.webp" />
        <img alt="管理后台内置的 10 套零紫纯 MIT DESIGN.md 主题画廊（随浅色/深色自动切换）" src="./docs/assets/docs/themes-design-md/theme-gallery-light.webp" width="100%" />
      </picture>
      <br />
      <sub><strong>10 套零紫精选预设</strong> — 在 <code>/admin/settings</code> 即点即换，自动跟随浅色 / 深色模式。</sub>
    </td>
    <td width="50%" valign="top">
      <img alt="同一落地页在四套 DESIGN.md 主题下呈现截然不同的结构气质" src="./docs/releases/v1.2.0/theme-morphing-4up.png" width="100%" />
      <br />
      <sub><strong>结构级换肤而非改色</strong> — 圆角、字体、字重、层级深度与默认明暗全部离线编译。</sub>
    </td>
  </tr>
</table>

- **10 套纯 MIT 零紫预设**（默认 `vercel`，含 Apple、Claude、Airbnb、Supabase、Wise、IBM `0px`、ClickHouse、PostHog、Resend），并收录 **82 条 MIT `DESIGN.md` 目录**，可通过 `pnpm run design:use -- <slug>` 一键编译。
- **10 款自托管 SIL OFL-1.1 WOFF2 字体**随项目打包在 `src/assets/fonts/`，零外部字体 CDN 请求，完全符合严格 CSP。
- **SSR 零闪烁明暗切换**：单一 `data-theme` 属性驱动 `system` / `light` / `dark`，通过 `--a7s-*` 与 `--radius-card` 让 IBM Carbon 等硬朗预设全局保持 `0px` 直角。

---

## 中英双语管理后台与 Agent MCP 控制面

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/readme/admin-overview-dark.png" />
        <source media="(prefers-color-scheme: light)" srcset="./docs/assets/readme/admin-overview-light.png" />
        <img alt="A7s Builder v1.4.1 管理后台总览：可折叠侧栏、嵌入式 ⌘K、多币种 KPI、趋势图与 7 维转化漏斗" src="./docs/assets/readme/admin-overview-light.png" width="100%" />
      </picture>
      <br />
      <sub><strong>管理后台总览（v1.4.1）</strong> — 可折叠侧栏、嵌入式 <code>⌘K</code>、多币种 KPI 与 7 维转化漏斗（随浅/深色自动切换）。</sub>
    </td>
    <td width="50%" valign="top">
      <img alt="Admin Agent MCP 控制面：可吊销 a7s_adm_* 密钥、权限上限与审批队列" src="./docs/releases/v1.2.0/admin-agent-mcp-plane.png" width="100%" />
      <br />
      <sub><strong>Admin Agent MCP 控制面</strong> — 可吊销 <code>a7s_adm_*</code> 密钥、能力上限、审批队列与不可变审计。</sub>
    </td>
  </tr>
</table>

- **19 个分组 `/admin/*` 页面（中英双语）**：覆盖总览、A7s Analytics、用户、角色、权限、订单、订阅、积分账本、兑换码、账单复核、博客 CMS、分类、候补名单、工单、媒体任务、Agent 与 MCP、审计日志、动态设置与版本更新；支持分组折叠、收起态角标汇总与侧栏嵌入式 `⌘K` 快跳。
- **38 个 RBAC 权限码与最后站长保护**，内置 **10 组 AES-256-GCM 加密动态运行配置**（`20s` TTL 请求级隔离覆盖、连通性实测与 8 语 HTML 邮件实时沙盒）。
- **Streamable HTTP Admin MCP（`/api/owner/agent/mcp`）**：配套 REST `/api/owner/agent/execute`、`a7s-site-admin` CLI 与本地 stdio 桥接；通过 `a7s_adm_*` SHA-256 密钥鉴权，严格落实 `Idempotency-Key` 幂等、仅人类操作边界、审批队列与不可变审计。

<details>
<summary><strong>查看更多后台实拍（15 分钟只读代看、RBAC 矩阵与 A7s Analytics）</strong></summary>
<br />
<table>
  <tr>
    <td width="33.3%" valign="top">
      <img alt="15 分钟仅人类可用的只读 View-As 琥珀色倒计时横幅" src="./docs/releases/v1.3.0/admin-view-as-readonly-banner.png" width="100%" />
      <br />
      <sub><strong>15 分钟只读代看</strong> — 仅人类可用、四层写阻断、D1 实时吊销复核与琥珀色顶栏倒计时。</sub>
    </td>
    <td width="33.3%" valign="top">
      <img alt="管理后台三栏 RBAC 角色与权限矩阵" src="./docs/assets/docs/admin-console/admin-roles-en.webp" width="100%" />
      <br />
      <sub><strong>RBAC 权限矩阵</strong> — 38 个权限码、能力上限与 5 个最后站长 SQLite 触发器。</sub>
    </td>
    <td width="33.3%" valign="top">
      <img alt="管理后台内嵌的 A7s Analytics 数据看板" src="./docs/assets/docs/analytics-ops/admin-analytics-populated.webp" width="100%" />
      <br />
      <sub><strong>A7s Analytics 看板</strong> — 在 <code>/admin/analytics</code> 里直观查看人类与 AI 爬虫/引荐流量、页面、国家与设备。</sub>
    </td>
  </tr>
</table>
</details>

---

## 商业化风控、防羊毛与运维防护

<table>
  <tr>
    <td width="50%" valign="top">
      <img alt="三态支付争议处理引擎：open 冻结、won 恢复、lost 回收" src="./docs/releases/v1.3.0/commerce-dispute-tristate-freeze.png" width="100%" />
      <br />
      <sub><strong>三态争议冻结</strong> — 可逆 <code>open</code> / <code>won</code> / <code>lost</code> 状态机、举证 SLA 倒计时与 <code>409 charge_dispute_open</code> 退款拦截。</sub>
    </td>
    <td width="50%" valign="top">
      <img alt="强制脱敏的 shadow db:pull-local 流程：清空 30 张 Tier-0 表并假名化支付引用" src="./docs/releases/v1.3.0/db-pull-local-shadow-sanitized.png" width="100%" />
      <br />
      <sub><strong>脱敏影子拉库 <code>db:pull-local</code></strong> — 强制清空敏感表、HMAC 假名化与 <code>cf</code> CLI 原子单分片替换。</sub>
    </td>
  </tr>
</table>

- **三家支付 × 三种计费模式（`Waffo Pancake → Dodo Payments → Stripe`）**：原生打通订阅、积分包与一次性买断，支持商品级渠道路由、Webhook 验签、**三态可逆争议冻结**（`open`/`won`/`lost`；Waffo 仅处理正式 `chargeback.*` 且绝不自动封号）、`409 subscription_already_active` 重复订阅拦截与跨批次全额退款回收。
- **白名单邮箱规范化与可选验邮欢迎积分**：仅对受支持消费邮箱折叠点号与 `+tag`（企业域名保持原样），兼容旧哈希两步登录；`SIGNUP_BONUS_ENABLED` 默认关闭，开启后仅在验证邮箱后原子发放单次欢迎积分，并严格排除在实收 KPI 之外。
- **强制脱敏 `db:pull-local` 与迁移链 `0001..0015`**：基于官方 `cf@1.0.0 d1 raw` 的无依赖影子拉库将 **30 张 Tier-0 敏感表强制置空**（拒绝 `--no-redact` 绕过）。已有编号迁移保持不变。按[升级指南](UPGRADING.md#upgrade-an-existing-site)操作，在 `0015` 补齐付款与争议证据前暂停相关写入。单一真相源 `SCHEMA_INVENTORY` 经契约测试核实：**Commerce `67` 张表 / `39` 个触发器**、**全部 SQL 迁移 `72` 张表 / `39` 个触发器**、**跨模式总计 `73` 种 D1 应用表**（含运行时 Owner 标记表）。

<details>
<summary><strong>展开防羊毛设置与诚实支付 E2E 矩阵</strong></summary>
<br />
<table>
  <tr>
    <td width="50%" valign="top">
      <img alt="管理后台中的欢迎积分防羊毛护栏、Turnstile 提醒与实时邮箱归一化测试器" src="./docs/releases/v1.3.0/signup-bonus-anti-abuse-settings.png" width="100%" />
      <br />
      <sub><strong>防羊毛护栏设置</strong> — 每日 UTC 敞口预览、Turnstile 提醒与零副作用邮箱别名测试器。</sub>
    </td>
    <td width="50%" valign="top">
      <img alt="双层支付 E2E 验证矩阵：区分离线真签契约与真实沙盒就绪态" src="./docs/releases/v1.3.0/payment-sandbox-e2e-report.png" width="100%" />
      <br />
      <sub><strong>诚实双层支付 E2E 矩阵</strong> — 第 1 层离线真签契约通过，第 2 层沙盒就绪待凭证。</sub>
    </td>
  </tr>
</table>

- **第 1 层（`pnpm run test:e2e:commerce:mock`）**：在全新迁移至 `0001..0015` 的本地 D1 上验证模拟支付流程，使用真实的 Stripe HMAC、Dodo Svix HMAC 与 Waffo RSA-2048 Webhook 签名。
- **第 2 层（`pnpm run test:e2e:commerce:sandbox`）**：**已就绪 · 当前跳过** —— 等待 Waffo Pancake、Dodo Payments、Stripe 商户沙盒凭证与公网 HTTPS Webhook 隧道（绝不虚报已跑通线上沙盒）。
</details>

---

## 人机双读 8 语文档站

<table>
  <tr>
    <td width="34%" valign="middle">
      <img alt="A7s Builder 中文文档站总览：四组 10 篇模块指南与标题「人读顺眼，Agent 读干净」" src="./docs/assets/readme/docs-hub-zh-10-guides.png" width="100%" />
      <br />
      <sub><strong>10 篇中文文档总览</strong> — <code>1 / 2×2 / 3 / 2</code> 四组网格，标题「人读顺眼，Agent 读干净」。</sub>
    </td>
    <td width="66%" valign="middle">
      <img alt="桌面端按需加载的 ⌘K 搜索对话框与 390px 移动端折叠抽屉布局" src="./docs/releases/v1.4.0/docs-cmdk-search-and-mobile.png" width="100%" />
      <br />
      <sub><strong>按需 <code>⌘K</code> 搜索与 390px 移动端抽屉</strong> — 原生 <code>&lt;dialog&gt;</code>，打开时才拉取对应语言分片索引。</sub>
    </td>
  </tr>
</table>

- **10 篇模块 × 8 种语言**：共产出 `104` 个 HTML 页面、`80` 个零重定向 `.md` 镜像（`200 text/markdown; charset=utf-8`）、`10` 份 `/llms*.txt` 索引（`/llms.txt`、8 份 `/llms-<lang>.txt`、`/llms-full.txt`）与 `8` 份按需加载的 `⌘K` 搜索分片（`search-<lang>.<sha16>.json`）。
- **严谨协商与轻量预算**：HTML 路由支持 `Accept: text/markdown` q 值协商并返回 `Vary: Accept`；共享 `10` 张零紫 SVG 架构图（`39 KB`），`docs.js` 仅 `3.7 KB gzip`，桌面与移动端 Axe WCAG 2A/2AA 均为 `0` 违规。
- **生成项目零膨胀**：权威单文件 [`START.md`](START.md) 保持完整（仅追加 `+20/-0` 处深链），生成的业务项目带入 `docs/` 体积为 **`+0 KB`**。

<details>
<summary><strong>查看更多文档站实拍（中文双读商业化指南与深色主题）</strong></summary>
<br />
<table>
  <tr>
    <td width="50%" valign="top">
      <img alt="中文商业化双读文档页：SVG 架构图、阅读/.md 切换与复制给 Agent 按钮" src="./docs/releases/v1.4.0/docs-dual-readable-commerce-zh.png" width="100%" />
      <br />
      <sub><strong>阅读 / <code>.md</code> 切换与「复制给 Agent」</strong> — 同一份 Markdown 同源输出精美网页与纯净 GFM。</sub>
    </td>
    <td width="50%" valign="top">
      <img alt="深色模式主题系统指南：宣纸底板 SVG 架构图与 10 套深色主题画廊" src="./docs/releases/v1.4.0/docs-dark-mode-themes.png" width="100%" />
      <br />
      <sub><strong>深色模式与雕版配色</strong> — 宣纸底框 SVG、<code>--a7s-code-*</code> 高亮与严格 <code>script-src 'self'</code> CSP。</sub>
    </td>
  </tr>
</table>
</details>

---

## 核心能力

源自 **Raphael AI（300 万月活）同源生产级架构**，除了上面展示的可视化模块，底层同样保持高内聚、可测试、无锁定：

- **两层按需增量架构**：第 1 层包含 10 个物理模块（`launch-assistant`、`image`、`video`、`tts`、`agent-api`、`media`、`sandbox`、`marketing`、`a7s`、`commerce`/`credit-packs`），`--add` 自动保留定制首页 `src/routes/index.tsx`；第 2 层通过开关渐进开启 Google OAuth、One Tap、PBKDF2 密码登录、团队、Agent 密钥、邮件通道、Turnstile 与支付，无需拆改迁移链 `0001..0015`。
- **Cloudflare 原生三件套（`Workers + D1 + R2`，仅用 `cf` CLI，零 `wrangler`）**：Static Assets + D1 + 私有 R2，配套 **Cloudflare Email**（原生绑定 + REST 回退）、可选 **Turnstile**（保护登录/注册环节）、**Queues + Cron + Access**，以及 **Containers / `@cloudflare/sandbox`**（`MEDIA_RENDERER` 4–32 槽渲染池 + 隔离执行层）。
- **独立认证路由与 9 子页账户中心**：拆分 `/sign-in`、`/sign-up`、`/forgot-password`、`/reset-password`、`/verify-email`，`AppShell` 账户中心涵盖 `/account` 概览、`profile`、`security`、`billing`、`credits`、`team`、`files`、`apikeys`、`redeem` 及 `/account/support`，个人与团队通过 `X-Account-Scope` 严格隔离，并配有 `/owner/directory` 站主治理页。
- **对外开放 Agent 接口**：内置 **`POST /api/v1/media/tasks` REST API**（前缀 `/api/v1/media/*`，需 `media` + `agent-api`、激活 Commerce、开启 `media.external` 与用户范围密钥）、Streamable HTTP **`POST /mcp`** 与 **`GET /agent.md`**，REST 与 MCP 分别限流并按账户和 `taskKey` 去重。
- **平台安全、邮件容灾与双端体积预算**：最外层安全响应头、流式 HTTP `413` 请求体限制、R2 主动格式强制 `attachment`/`nosniff`、`global_fetch_strictly_public`、SQL `LIKE` 转义；找回密码与魔法链接支持 200ms 退避重试、备用邮件通道降级与防枚举响应；运营通知支持 Discord 嵌入卡片与 Telegram、飞书、企业微信、通用 Webhook；`pnpm run budget:check` 把关服务端 gzip 与首页静态依赖体积。
- **内置 8 种语言**：英、简中、日、韩、德、法、西、葡覆盖工作台、营销外壳（`/landing`、`/pricing`、`/blog`、`/changelog`、`/waitlist`）、法律页（`/privacy`、`/terms`、`/refund`）、`sitemap.xml` `hreflang` 与响应式 HTML 事务邮件。
- **用 [A7s Analytics](https://a7s.ai/zh/?utm_source=github&utm_medium=readme&utm_campaign=a7s_builder_readme&utm_content=zh) 分析用户行为，让 Agent 帮你找问题、出改版**：无阻塞、无 PII 透传 32 位小写 hex 匿名 `a7s_visitor_id`（不改表结构）对齐 **Waffo Pancake、Dodo Payments、Stripe** 真实收款（默认 `cookieless: true`，细则见 [`a7s.ai/docs/revenue.md`](https://a7s.ai/docs/revenue.md)）；内置 `/analytics-preview`、`/admin/analytics`，接好 [`https://a7s.ai/agent.md`](https://a7s.ai/agent.md)、远程 MCP（`https://a7s.ai/mcp`，按权限提供 20–46 个工具，见 [`a7s.ai/docs/mcp.md`](https://a7s.ai/docs/mcp.md)）、MIT 离线 Skills（`npx skills add A7s-AI/a7s`）以及本机 `pnpm growth site | read-event | cmo | preview | draft`，经你确认后才发起 Draft PR。

---

## 选型对比

| 比较项 | A7s Builder | Supastarter | MakerKit | TurboStarter | ShipAny | ShipFast |
| --- | --- | --- | --- | --- | --- | --- |
| 授权与套餐 | MIT 开源 | 商业授权 · Solo / Startup / Agency | 商业授权 · Pro / Teams | 商业授权 · Core / AI / Edge | 商业授权 · TanStack / Premium | 商业授权 · Starter / All-in |
| 运行环境 | Workers · D1 · R2 · Queues · Containers (cf CLI) | Next.js / TanStack Start | Void · Workers + PostgreSQL | Edge · Workers / D1 / R2 / Queues | TanStack · Workers + D1 | Next.js |
| 本地预览 | 本地示例 $0，免 Docker 和密钥 | 离线方案可用 Compose + PostgreSQL | Void 用 PGlite，免 Docker | Edge 免 Docker | SQLite (TanStack) | .env.local |
| 积分与退款 | 先到期先扣，全额退款回收与复核 | 按量计费 | 用量计费 | Web 提供原子扣减指南 | FIFO 与过期处理 | Stripe Webhook 自定义加分 |
| 支付渠道 | Waffo Pancake / Dodo Payments / Stripe | Stripe / Polar / Creem / Dodo | Next.js + Supabase · Stripe / Lemon Squeezy | Core · Stripe / Polar / Dodo | TanStack · Stripe / Creem / Alipay / WeChat Pay | Stripe / Lemon Squeezy |
| AI、多媒体与 Agent | FFmpeg、R2 和可选 `/mcp` | AI 聊天示例 | Void 可为客户开启 `/api/mcp` | AI Kit 包含多媒体与远程 MCP 服务模板 | 视频模板与后台 Agent API | GPT 隐私政策教程 |
| 增长分析 | A7s Analytics 归因，授权后用 `pnpm growth draft` 提交草稿 PR | 可接多种分析服务 | PostHog / Google Analytics | Plausible / PostHog | DataAny | DataFast |

基于 2026 年 12 月公开文档整理，商业模板套餐与定价可能变动。

### 坦诚的选型建议

- **最适合谁** 用 Claude Code、Codex、Orca 或 Antigravity 做收费 AI 产品的独立开发者和小团队，尤其是需要积分计费、对外开放 Agent 接口、追踪收入来源的团队。 [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) 每月 $5 起，超量使用及第三方服务另计。
- **不适合谁** 只想拖拽做静态展示页，或已确定沿用 Next.js、自建 Kubernetes 和 PostgreSQL 的团队，可以考虑静态建站工具或 Supastarter、MakerKit 的 Next.js 方案。

跨模式共 73 种 D1 应用表，包含独立 Owner 库及部署时创建的标记表。其中 Commerce（`0001..0015`）有 67 张表、39 个触发器，5 个直接管积分（全部 SQL 迁移合计 `72` 张表）。

---

## 快速上手

### 路径 A · 直接交给编程 Agent 许愿建站（推荐）

复制顶部那句话给 **Claude Code**、**Codex**、**[Orca](https://orca.dev)** 或 **Antigravity**。Agent 会自动读取 `https://builder.a7s.ai/start.md`，全程用中文和你对齐想法、先出 `--plan`、免 Docker 在本机 **$0** 跑通预览，并把首页与核心路由真正定制成你的产品。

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

连 GitHub 慢或连不上时，第一行换成官网这条命令，内容和公开标签同一份：`curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz && tar -xzf a7s-builder.tgz`

- **本地预览费用**：**$0**（免本机 Docker、免模型密钥、免商户账号）。
- **正式上云起步预算**：Cloudflare Workers Paid（**$5/月**起，D1/R2 含充足免费额度）+ 为所选 AI 供应商（例如默认赞助商 BF16.ai / EvoLink，或 OpenRouter / fal.ai）准备约 **$10** 起步额度示例即可跑通真实生成。
- 每个生成的项目都内置 **`AGENTS.md`** 与 **`CLAUDE.md`**，让你的编程 Agent 在整个产品生命周期里始终遵循官方 `cf` CLI、SOLID 扩展点与 `--a7s-*` 设计系统规范。

---

## 完整文档矩阵

### 在线人机双读模块指南（全部 10 篇）

网页阅读版与零重定向纯净 GFM `.md` 镜像同源同步 —— 同时提供 [`/llms.txt`](https://builder.a7s.ai/llms.txt)、[`/llms-zh.txt`](https://builder.a7s.ai/llms-zh.txt) 与 [`/llms-full.txt`](https://builder.a7s.ai/llms-full.txt) 索引。

| # | 模块主题 | 简体中文 | English |
| :---: | --- | --- | --- |
| 01 | **快速上手** | [HTML](https://builder.a7s.ai/zh/docs/getting-started/) · [`.md`](https://builder.a7s.ai/zh/docs/getting-started.md) | [HTML](https://builder.a7s.ai/docs/getting-started/) · [`.md`](https://builder.a7s.ai/docs/getting-started.md) |
| 02 | **主题与 DESIGN.md** | [HTML](https://builder.a7s.ai/zh/docs/themes-design-md/) · [`.md`](https://builder.a7s.ai/zh/docs/themes-design-md.md) | [HTML](https://builder.a7s.ai/docs/themes-design-md/) · [`.md`](https://builder.a7s.ai/docs/themes-design-md.md) |
| 03 | **认证与账户中心** | [HTML](https://builder.a7s.ai/zh/docs/auth-account/) · [`.md`](https://builder.a7s.ai/zh/docs/auth-account.md) | [HTML](https://builder.a7s.ai/docs/auth-account/) · [`.md`](https://builder.a7s.ai/docs/auth-account.md) |
| 04 | **商业化与支付** | [HTML](https://builder.a7s.ai/zh/docs/commerce/) · [`.md`](https://builder.a7s.ai/zh/docs/commerce.md) | [HTML](https://builder.a7s.ai/docs/commerce/) · [`.md`](https://builder.a7s.ai/docs/commerce.md) |
| 05 | **管理后台** | [HTML](https://builder.a7s.ai/zh/docs/admin-console/) · [`.md`](https://builder.a7s.ai/zh/docs/admin-console.md) | [HTML](https://builder.a7s.ai/docs/admin-console/) · [`.md`](https://builder.a7s.ai/docs/admin-console.md) |
| 06 | **Agent 与 MCP** | [HTML](https://builder.a7s.ai/zh/docs/agent-mcp/) · [`.md`](https://builder.a7s.ai/zh/docs/agent-mcp.md) | [HTML](https://builder.a7s.ai/docs/agent-mcp/) · [`.md`](https://builder.a7s.ai/docs/agent-mcp.md) |
| 07 | **媒体与容器池** | [HTML](https://builder.a7s.ai/zh/docs/media-containers/) · [`.md`](https://builder.a7s.ai/zh/docs/media-containers.md) | [HTML](https://builder.a7s.ai/docs/media-containers/) · [`.md`](https://builder.a7s.ai/docs/media-containers.md) |
| 08 | **沙箱执行** | [HTML](https://builder.a7s.ai/zh/docs/sandbox/) · [`.md`](https://builder.a7s.ai/zh/docs/sandbox.md) | [HTML](https://builder.a7s.ai/docs/sandbox/) · [`.md`](https://builder.a7s.ai/docs/sandbox.md) |
| 09 | **营销与博客** | [HTML](https://builder.a7s.ai/zh/docs/marketing-blog/) · [`.md`](https://builder.a7s.ai/zh/docs/marketing-blog.md) | [HTML](https://builder.a7s.ai/docs/marketing-blog/) · [`.md`](https://builder.a7s.ai/docs/marketing-blog.md) |
| 10 | **分析与运维** | [HTML](https://builder.a7s.ai/zh/docs/analytics-ops/) · [`.md`](https://builder.a7s.ai/zh/docs/analytics-ops.md) | [HTML](https://builder.a7s.ai/docs/analytics-ops/) · [`.md`](https://builder.a7s.ai/docs/analytics-ops.md) |

### 仓库内文档与配置参考

| 文档主题 | 简体中文 | English |
| --- | --- | --- |
| **Agent 建站与上线总指南** | [START.md](START.md)（`builder.a7s.ai/start.md`，自动按用户语言对话） | [START.md](START.md) |
| **安装部署与两层增量 `--add`** | [docs/INSTALLATION.zh-CN.md](docs/INSTALLATION.zh-CN.md) | [docs/INSTALLATION.md](docs/INSTALLATION.md) |
| **环境变量与全量配置手册** | [docs/CONFIGURATION.zh-CN.md](docs/CONFIGURATION.zh-CN.md) | [docs/CONFIGURATION.md](docs/CONFIGURATION.md) |
| **顾客账户、邮件与三家支付指南** | [modules/commerce/commerce/setup.zh-CN.md](modules/commerce/commerce/setup.zh-CN.md) | [modules/commerce/commerce/setup.md](modules/commerce/commerce/setup.md) |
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
