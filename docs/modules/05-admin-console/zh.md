---
slug: admin-console
order: 50
group: core
since: v1.2.0
updated: v1.3.0
install: "pnpm create:starter --target ../my-product --add marketing,commerce --plan"
verify: "pnpm run test:core"
routes: [/admin, /admin/analytics, /admin/users, /admin/roles, /admin/permissions, /admin/orders, /admin/redeem, /admin/settings, /admin/audit, /admin/agents, /admin/updates]
env_vars: [BRAND_NAME, THEME_PRESET, SUPPORT_EMAIL]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/admin-console/view-as-readonly-banner.webp
hero_dark_image: null
diagram: /docs/diagrams/admin-console.svg
start_anchor: "#152-bilingual-admin-console-admin-and-white-label-settings"
prev: commerce
next: agent-mcp
title: "双语后台、RBAC 权限与 15 分钟只读代看"
nav_label: "管理后台"
summary: "19 个分组 /admin 页面、中英双语、RBAC 天花板与最后站长触发器、10 组加密动态配置（20 秒 TTL）以及 15 分钟只读代看四层锁。"
hero_alt: "A7s Builder 15 分钟只读代看横幅，在排障时锁定全部写操作。"
---

中英双语 `/admin` 后台内置 **19 个侧栏页面**（另加 `/admin/users/$id` 用户详情页），通过 RBAC 权限矩阵、最后站长 SQLite 触发器、**10 组加密动态配置**和 **15 分钟只读代看**守住运营安全底线。

## 权限与配置架构

```mermaid
flowchart LR
  A["人类会话"] --> B["RBAC 天花板"]
  B --> C["最后站长触发器"]
  C --> D["10 组配置 (20s TTL)"]
  B --> E["15m 只读代看 (403 写锁)"]
```

| 分组 | 路由 | 职责 |
| --- | --- | --- |
| 洞察（2） | `/admin`、`/admin/analytics` | 指标总览、漏斗与 **A7s Analytics** 状态 |
| 用户（3） | `/admin/users`、`/admin/roles`、`/admin/permissions` | 用户档案、角色矩阵、权限码清单 |
| 账务（5） | `/admin/orders`、`/admin/subscriptions`、`/admin/credits`、`/admin/redeem`、`/admin/reviews` | 订单退款、积分流水、兑换码、异常复核 |
| 内容（5） | `/admin/posts`、`/admin/categories`、`/admin/waitlist`、`/admin/tickets`、`/admin/media-jobs` | 双源博客、候补名单、客服工单、渲染队列 |
| 系统（4） | `/admin/agents`、`/admin/audit`、`/admin/settings`、`/admin/updates` | Agent 密钥、审计日志、动态配置、版本检查 |

语言优先级：`?lang=` → `a7s_admin_locale` Cookie → 站点 `defaultLocale` → `Accept-Language` → `en`。

## RBAC 权限矩阵与最后站长保护

![A7s Builder 折叠侧栏下的英文 RBAC 角色与权限矩阵](/docs/assets/docs/admin-console/admin-roles-en.webp)

后台内置 **38 条权限码**（含通配符 `*`、敏感导出 `admin.redeem.export` 与仅限人类的 `admin.users.view_as`）。

- **仅限人类操作**：角色分配、高危审批和只读代看拒绝 Agent Bearer 密钥，且写操作必带 `X-Owner-Confirm-Token`（缺失直接 fail-closed）。
- **最后站长不变量**：删除、禁用或降权最后一个活跃站长会返回 HTTP `409`，同时受服务层与 `0009`、`0012` 中 5 个 SQLite 触发器双重拦截。
- **搜索防注入**：模糊检索经 `escapeSqlLike` 转义 `\`、`%` 与 `_`，并显式声明 `ESCAPE '\'`。

## 10 组加密动态配置（20 秒 TTL）

`/admin/settings` 把非密钥动态配置加密存入 `starter_runtime_config`，按请求经 `resolveEffectiveRuntimeEnv` 覆盖到 `effectiveEnv`（`20` 秒 TTL `WeakMap` 缓存，写节点即时失效）：

| 分组 ID | 管理范围 |
| --- | --- |
| `general` | `BRAND_NAME`、`SUPPORT_EMAIL`、默认语言 |
| `appearance` | `THEME_PRESET`、明暗模式、侧栏默认态 |
| `analytics` | **A7s Analytics** 站点标识与追踪参数 |
| `auth` | Turnstile Site Key、别名归一化、新人积分 |
| `payments` | 支付渠道开关与商品目录配置 |
| `mail` | Cloudflare Email（绑定/REST）、Resend、SMTP 中继 |
| `storage_ai` | R2 与非受保护模型接入地址 |
| `support_widget` | Crisp / Tawk 客服组件配置 |
| `ops_notify` | Telegram、飞书、企微、Discord、签名 Webhook |
| `custom_kv` | 业务开关与自定义键值 |

受保护密钥及 Cloudflare 资源绑定（D1、R2、Queue、DO）永不可被覆盖；密文损坏时自动回退 `rawEnv` 并在 `corruptedKeys` 中告警，不会拖垮站点。

## 15 分钟只读代看（四层熔断锁）

拥有 `admin.users.view_as` 的人类管理员可开启 **900 秒（15 分钟）**只读排障视角查看客户 `/account/*` 页面，受四层独立锁保护：

1. **HMAC Cookie + D1 会话**：`starter_admin_view_as_sessions` 记录可吊销状态并校验签名 `HttpOnly` Cookie。
2. **绑定管理员主会话**：关联 `admin_session_hash`，管理员登出、被封禁或降权时立即失效。
3. **逐请求权限复核**：每次请求实时检查 `admin.users.view_as`。
4. **硬写锁与客服签名抑制**：任何写入直接返回 `403 view_as_read_only`（30 秒内去重记录 `view_as_write_blocked`），并拦截 `CRISP_IDENTITY_SECRET` / `TAWK_API_KEY` 身份签名。

> [!WARNING]
> `/admin` 强制输出 `X-Frame-Options: DENY` 与 `robots: noindex, nofollow`，切勿将管理后台嵌入任何 `iframe`。
