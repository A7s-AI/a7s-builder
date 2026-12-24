---
slug: auth-account
order: 30
group: core
since: v1.0.0
updated: v1.5.0
install: "pnpm create:starter --target ../my-product --add commerce --plan"
verify: "pnpm run test:core"
routes: [/sign-in, /sign-up, /forgot-password, /reset-password, /verify-email, /account, /account/profile, /account/security, /account/redeem, /account/support]
env_vars: [EMAIL_ALIAS_NORMALIZATION_ENABLED, TURNSTILE_SECRET_KEY, TURNSTILE_HOSTNAMES, SIGNUP_BONUS_ENABLED]
commands: [create:starter, build, test:core, deploy:check]
hero_image: /docs/assets/docs/auth-account/auth-sign-in-en.webp
hero_dark_image: null
diagram: /docs/diagrams/auth-account.svg
start_anchor: "#155-standalone-auth-routes-account-center-and-dual-source-localized-blogs"
prev: themes-design-md
next: commerce
title: "认证路由、邮箱规范化与个人中心"
nav_label: "认证与账户中心"
summary: "提供 5 个独立认证页面、PBKDF2-SHA256、魔法链、Google OAuth、Turnstile、白名单邮箱别名归一化与 X-Account-Scope 空间隔离。"
hero_alt: "A7s Builder 独立登录页，支持邮箱魔法链、密码登录与 Google OAuth。"
---

`commerce` 模块内置 5 个独立认证页面、9 个个人中心核心子页与工单中心，同时提供邮箱别名防薅归一化和严格的个人/团队空间隔离。

## 认证与隔离链路

```mermaid
flowchart LR
  A["5 个独立认证页"] --> B["email-normalize"]
  B --> C["Session / OAuth"]
  C --> D["X-Account-Scope"]
  D --> E["/account/* AppShell"]
```

| 路由 | 作用 |
| --- | --- |
| `/sign-in` | 密码登录、魔法链登录或 Google OAuth（支持 One Tap） |
| `/sign-up` | 新用户注册，内置 60 秒跨标签页重发冷却与 Turnstile |
| `/forgot-password` | 找回密码发信，返回体防邮箱枚举 |
| `/reset-password` | 校验令牌并以 PBKDF2-SHA256 更新密码 |
| `/verify-email` | 邮箱验证门禁，并在原子事务内发放验邮后单次体验积分 |

旧的锚点链接（`/account#login=...`、`#reset=...`、`#verify-email=...`、`#invite=...`、`#orders`）会自动跳转到对应独立路由，`returnTo` 会做白名单校验防止开放重定向。

## 账户中心与空间隔离

![A7s Builder 个人资料页，支持 R2 头像上传与个人或团队空间切换](/docs/assets/docs/auth-account/account-profile-en.webp)

`/account/*` 共用 `AppShell`，包含 **9 个核心子页**（`/account`、`profile`、`security`、`billing`、`credits`、`team`、`files`、`apikeys`、`redeem`）及 `/account/support` 工单页。每个私有请求都会带上 `X-Account-Scope` 与 `X-Account-Session`：

- 在另一个标签页切换个人/团队空间后，旧请求返回 `409 scope_changed`，避免写错账户。
- 切换身份、会话过期（`401`）或跨标签退出时，前端先 `cancelQueries()` 再 `removeQueries()` 清空私有缓存。
- 头像从 R2 读取并返回 `X-Content-Type-Options: nosniff` 与 `ETag`/`304`；SVG、HTML 与 XML 强制以附件下载。

![A7s Builder 账户安全页，展示会话过期时间、Google 绑定与删号拦截提示](/docs/assets/docs/auth-account/account-security-en.webp)

### 自定义账户中心

安装 Commerce 后，在 `src/commerce/account-custom.tsx` 中编辑 `accountCustomization`，即可添加导航、操作按钮或卡片。升级计划仅在文件缺失时补齐，已有定制会保留。请一起更新 `src/commerce/account-custom.types.ts` 和账户路由。

请使用 `/account/billing?sku=pro` 这样的可信站内路径。侧栏导航保留查询参数和当前语言。自定义品牌链接和返回链接时，请自行带上 `lang`。小屏幕会隐藏返回链接。如需使用 React Hooks，请在回调返回的组件内调用。只有工作空间所有者能看到 `billingNotice`，筛选商品不会改变权限。

## 邮箱规范化与验邮后单次体验积分

`src/commerce/email-normalize.ts` 仅用于计算规范化 HMAC 指纹，绝不改写老用户的 `starter_users.login_hash`：

- **Gmail 折叠**：`gmail.com` 与 `googlemail.com` 会移除点号与 `+tag` 后缀用于防重。
- **白名单 `+tag` 折叠**：`outlook.com`、`hotmail.com`、`live.com`、`icloud.com`、`me.com`、`mac.com`、`fastmail.com`、`proton.me` 与 `protonmail.com` 仅去掉 `+tag`、保留点号。
- **临时邮箱黑名单**：命中一次性邮箱域名时只拦截**免费体验积分**，绝不阻止用户正常付费结账。

> [!NOTE]
> `SIGNUP_BONUS_ENABLED` 默认关闭。显式开启后，验邮成功的账号将在验证原子批次内获得 `20` 积分（`30` 天过期），默认每日 UTC 上限 `200` 份（`SIGNUP_BONUS_DAILY_CAP`）。

## Turnstile 与邮件投递兜底

配置 `TURNSTILE_SITE_KEY`、`TURNSTILE_SECRET_KEY` 与 `TURNSTILE_HOSTNAMES`（精确线上域名）即可在登录与注册流程启用 Turnstile 校验。

密码重置、魔法链与验证邮件走 `sendMailWithFallback`：主通道失败后重试 2 次（间隔 200 ms），再自动切换备用通道（默认 Cloudflare Email，支持 Resend 与 HTTPS SMTP 中继）。若全部失败，后端会删除未投递的令牌哈希、输出脱敏告警，并返回与未知邮箱完全相同的成功响应，杜绝 `503` 邮箱探测漏洞。

![A7s Builder 账户中心兑换码核销页面](/docs/assets/docs/auth-account/account-redeem-en.webp)

> [!TIP]
> 开放公测前，先到 `/admin/settings` 的**认证与访问**分组确认 `EMAIL_ALIAS_NORMALIZATION_ENABLED` 与 Turnstile 绑定状态。
