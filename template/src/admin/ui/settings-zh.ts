import type { SettingFieldSchema, AdminTestSpec } from '../../kernel/contracts'
import type { AdminLocale } from './i18n'

export const SETTING_FIELD_LABEL_ZH: Readonly<Record<string, string>> = {
  "SITE_TITLE": "站点标题",
  "SITE_SUBTITLE": "站点副标题",
  "BRAND_NAME": "品牌名称",
  "BRAND_LOGO_URL": "品牌 Logo 图片地址",
  "DEFAULT_LOCALE": "默认语言",
  "SUPPORT_EMAIL": "对外客服邮箱",
  "THEME_PRESET": "当前设计语言主题",
  "THEME_MODE": "色彩明暗模式",
  "ADMIN_SIDEBAR_DEFAULT": "后台侧边栏默认状态",
  "A7S_ENABLED": "启用 A7s 行为统计采集",
  "A7S_SITE_KEY": "A7s 公开站点密钥",
  "A7S_COOKIELESS": "无 Cookie 隐私统计模式",
  "A7S_DOMAIN": "已登记的站点域名",
  "A7S_SITE_ID": "A7s 站点 ID",
  "A7S_STATS_API_KEY": "A7s Stats 只读 API 密钥",
  "A7S_LIVE_VERIFIED_FROM": "正式数据生效起始日期（YYYY-MM-DD）",
  "GA4_MEASUREMENT_ID": "可选 GA4 衡量 ID",
  "COMMERCE_PASSWORD_AUTH": "启用邮箱密码登录",
  "COMMERCE_GOOGLE_ID": "Google OAuth 客户端 ID",
  "COMMERCE_GOOGLE_SECRET": "Google OAuth 客户端密钥",
  "COMMERCE_GOOGLE_ONE_TAP": "启用 Google One Tap 一键登录",
  "COMMERCE_TEAMS": "启用团队工作区",
  "COMMERCE_AGENT": "启用终端用户 API / MCP 令牌",
  "INITIAL_USER_ROLE": "新用户注册默认角色（仅限非管理员角色）",
  "TURNSTILE_SITE_KEY": "Turnstile 站点密钥（Site Key）",
  "WAFFO_ENABLED": "启用 Waffo Pancake 收款",
  "WAFFO_KEEP_EXISTING": "保留现有 Waffo 订阅继续生效",
  "WAFFO_MERCHANT_ID": "Waffo 商户 ID",
  "WAFFO_STORE_ID": "Waffo 店铺 ID",
  "WAFFO_PRIVATE_KEY": "Waffo 商户私钥",
  "WAFFO_WEBHOOK_PUBLIC_KEY": "Waffo Webhook 验签公钥",
  "DODO_ENABLED": "启用 Dodo Payments 收款",
  "DODO_KEEP_EXISTING": "保留现有 Dodo 订阅继续生效",
  "DODO_BUSINESS_ID": "Dodo 商户主体 ID",
  "DODO_API_KEY": "Dodo API 密钥",
  "DODO_WEBHOOK_SECRET": "Dodo Webhook 签名密钥",
  "STRIPE_ENABLED": "启用 Stripe 收款",
  "STRIPE_KEEP_EXISTING": "保留现有 Stripe 订阅继续生效",
  "STRIPE_SECRET_KEY": "Stripe 私钥（Secret Key）",
  "STRIPE_WEBHOOK_SECRET": "Stripe Webhook 签名密钥",
  "COMMERCE_REDEEM_ENABLED": "启用兑换码模块",
  "COMMERCE_CATALOG": "商品目录配置（JSON）",
  "COMMERCE_MAIL_PROVIDER": "事务邮件发送渠道",
  "COMMERCE_EMAIL_FROM": "发件人地址（From）",
  "COMMERCE_RESEND_API_KEY": "Resend API 密钥",
  "COMMERCE_SMTP_RELAY_URL": "HTTPS SMTP 中继地址",
  "COMMERCE_SMTP_RELAY_TOKEN": "SMTP 中继 Bearer 令牌",
  "MEDIA_LIVE": "启用在线 AI 媒体生成",
  "MEDIA_TEXT_PROVIDER": "文本推理 Provider",
  "BF16_BASE_URL": "BF16 接口地址（Base URL）",
  "BF16_API_KEY": "BF16 API 密钥",
  "BF16_MODEL": "BF16 模型名称",
  "OPENROUTER_API_KEY": "OpenRouter API 密钥",
  "OPENROUTER_MODEL": "OpenRouter 模型名称",
  "EVOLINK_BASE_URL": "EvoLink 接口地址（Base URL）",
  "EVOLINK_API_KEY": "EvoLink API 密钥",
  "MEDIA_OUTPUT_HOSTS": "允许的媒体产物下载域名",
  "SUPPORT_TICKETS_ENABLED": "启用站内客服工单",
  "SUPPORT_EMAIL_NOTIFY": "管理员回复工单时发送邮件通知用户",
  "SUPPORT_CHAT_PROVIDER": "悬浮客服浮窗 Provider",
  "CRISP_WEBSITE_ID": "Crisp 站点 ID（UUID）",
  "TAWK_PROPERTY_ID": "Tawk.to 属性 / 组件 ID",
  "OPS_NOTIFY_ENABLED": "启用运营通知机器人",
  "OPS_NOTIFY_TELEGRAM_BOT_TOKEN": "Telegram 机器人 Token",
  "OPS_NOTIFY_TELEGRAM_CHAT_ID": "Telegram 会话 Chat ID",
  "OPS_NOTIFY_FEISHU_WEBHOOK_URL": "飞书机器人 Webhook 地址",
  "OPS_NOTIFY_FEISHU_SECRET": "飞书机器人签名密钥",
  "OPS_NOTIFY_WECOM_WEBHOOK_URL": "企业微信机器人 Webhook 地址",
  "OPS_NOTIFY_WEBHOOK_URL": "通用 JSON Webhook 地址",
  "OPS_NOTIFY_WEBHOOK_SECRET": "通用 Webhook HMAC 签名密钥",
  "OPS_NOTIFY_ON_PAYMENT": "支付成功时推送通知",
  "OPS_NOTIFY_ON_REFUND": "发生退款时推送通知",
  "OPS_NOTIFY_ON_REVIEW": "出现账单复核或冲突时推送通知",
  "OPS_NOTIFY_ON_TICKET": "收到新客服工单时推送通知",
  "OPS_NOTIFY_ON_APPROVAL": "收到 Admin Agent 审批请求时推送通知",
  "OPS_NOTIFY_ON_WAITLIST": "候补名单达到里程碑时推送通知",
  "OPS_NOTIFY_DISCORD_WEBHOOK_URL": "Discord 机器人 Webhook 地址"
}

export const SETTING_FIELD_DESC_ZH: Readonly<Record<string, string>> = {
  "BRAND_NAME": "用于事务邮件、公开页顶栏与页脚的品牌展示名称。",
  "BRAND_LOGO_URL": "HTTPS 位图 PNG/WebP 图片地址（邮件模板会自动过滤 SVG）。",
  "A7S_SITE_KEY": "公开站点密钥，需符合 `s_...` 白名单格式。",
  "GA4_MEASUREMENT_ID": "可选 GA4 衡量 ID，需符合 `G-XXXXXXXXXX` 格式。",
  "INITIAL_USER_ROLE": "可选：分配给新注册用户的自定义非特权角色。含 `*` 或 `admin.*` 的角色会被严格拒绝。",
  "TURNSTILE_SITE_KEY": "需同时在环境绑定中配置 TURNSTILE_SECRET_KEY 与 TURNSTILE_HOSTNAMES 才会启用校验。",
  "COMMERCE_SMTP_RELAY_URL": "安全护栏：修改此中继地址时需同步明文重填配对的 Bearer 令牌。",
  "OPS_NOTIFY_DISCORD_WEBHOOK_URL": "Discord 频道 Webhook 地址（加密存储），以嵌入卡片发送运营告警"
}

export const SETTING_GROUP_ZH: Readonly<Record<string, { label: string; desc: string }>> = {
  "general": {
    "label": "常规与品牌",
    "desc": "站点标识、品牌 Logo、默认语言与对外客服联系方式。"
  },
  "appearance": {
    "label": "外观与 DESIGN.md",
    "desc": "实时预览并持久化 0 紫色纯 MIT 精选设计语言与色彩明暗模式。"
  },
  "analytics": {
    "label": "A7s 统计接入",
    "desc": "第一方人类与 AI 访客统计、无 Cookie 隐私模式与可选 GA4 标签。"
  },
  "auth": {
    "label": "认证与访问",
    "desc": "密码登录、Google OAuth / One Tap、团队空间与新用户默认角色。"
  },
  "payments": {
    "label": "支付与商品目录",
    "desc": "支付网关优先级：Waffo Pancake → Dodo Payments → Stripe，支持兑换码功能开关。"
  },
  "mail": {
    "label": "事务邮件",
    "desc": "Cloudflare 原生邮件绑定（免第三方 OAuth 中转）、Resend 或 HTTPS SMTP 中继。"
  },
  "storage_ai": {
    "label": "R2 存储与 AI 模型",
    "desc": "Cloudflare R2 原生绑定状态与 BF16 / OpenRouter / EvoLink 模型接入。"
  },
  "support_widget": {
    "label": "客服与浮窗",
    "desc": "站内工单开关、回复邮件通知与 Crisp / Tawk.to 客服浮窗接入。"
  },
  "ops_notify": {
    "label": "运营通知机器人",
    "desc": "Telegram、飞书、企业微信或通用 Webhook 事件通知（零额外依赖）。"
  },
  "custom_kv": {
    "label": "自定义 KV 与绑定",
    "desc": "Cloudflare 绑定只读状态与 `custom.*` 非机密运行时开关。"
  }
}

const GENERIC_OPTION_ZH: Readonly<Record<string, string>> = {
  "system": "跟随系统",
  "light": "浅色",
  "dark": "深色",
  "expanded": "展开",
  "collapsed": "收起",
  "none": "关闭",
  "cloudflare": "Cloudflare Email Binding（原生绑定）",
  "resend": "Resend API",
  "smtp_relay": "HTTPS SMTP Relay",
  "bf16": "BF16（默认推荐）"
}

const TEST_SPEC_ZH: Readonly<Record<string, { title: string; description: string; fields: Record<string, string> }>> = {
  "test.a7s": {
    "title": "测试 A7s 统计连接",
    "description": "使用当前未保存的表单值请求 A7s 接口，核验 API 密钥、域名与 Site ID 归属是否匹配。",
    "fields": {}
  },
  "test.google_oidc": {
    "title": "测试 Google OAuth 配置",
    "description": "验证 Google OIDC 发现文档可达性与 Client ID 结构，不修改任何登录状态。",
    "fields": {}
  },
  "test.payments": {
    "title": "测试支付网关凭据",
    "description": "对 Waffo Pancake、Dodo Payments 或 Stripe 执行只读凭据校验，不创建任何订单。",
    "fields": {
      "provider": "支付网关"
    }
  },
  "test.mail": {
    "title": "发送测试邮件",
    "description": "使用当前未保存的邮件渠道配置发送一封验证邮件。",
    "fields": {
      "to": "收件人邮箱地址"
    }
  },
  "test.storage_ai": {
    "title": "测试 R2 存储或 AI Provider",
    "description": "验证 Cloudflare R2 读写删除闭环，或探测所选 AI Provider 端点连通性。",
    "fields": {
      "target": "测试目标"
    }
  },
  "test.widget": {
    "title": "校验客服浮窗 ID",
    "description": "按照严格 XSS 白名单规则校验 Crisp 或 Tawk.to 嵌入标识符。",
    "fields": {}
  },
  "test.ops_notify": {
    "title": "发送运营通知测试消息",
    "description": "使用当前未保存的通知渠道配置发送一条测试消息。",
    "fields": {
      "channel": "通知渠道",
      "message": "可选测试消息内容"
    }
  }
}

const TEST_OPTION_ZH: Readonly<Record<string, Record<string, string>>> = {
  "target": {
    "r2": "Cloudflare R2 存储桶绑定",
    "ai_text": "文本推理模型（BF16 / OpenRouter）",
    "evolink": "EvoLink 多模态 API"
  },
  "channel": {
    "telegram": "Telegram 机器人",
    "feishu": "飞书 Webhook",
    "wecom": "企业微信机器人",
    "discord": "Discord Webhook",
    "webhook": "通用 JSON Webhook"
  }
}

export function localizeSettingField(field: SettingFieldSchema, locale: AdminLocale): SettingFieldSchema {
  if (locale === 'en') return field
  const label = SETTING_FIELD_LABEL_ZH[field.key] ?? field.label
  const description = field.description
    ? (SETTING_FIELD_DESC_ZH[field.key] ?? field.description)
    : undefined
  const options = field.options?.map(opt => {
    if (field.key === 'DEFAULT_LOCALE' || field.key === 'THEME_PRESET') return opt
    const localized =
      (field.key === 'MEDIA_TEXT_PROVIDER' && opt.value === 'bf16' ? 'BF16（默认推荐）' : undefined) ??
      GENERIC_OPTION_ZH[opt.value] ??
      (field.key === 'THEME_MODE' ? GENERIC_OPTION_ZH[opt.value] : undefined)
    return localized ? { ...opt, label: localized } : opt
  })
  return { ...field, label, ...(description ? { description } : {}), ...(options ? { options } : {}) }
}

export function localizeSettingGroupLabel(groupId: string, fallback: string, locale: AdminLocale): string {
  return locale === 'zh' ? (SETTING_GROUP_ZH[groupId]?.label ?? fallback) : fallback
}

export function localizeSettingGroupDesc(groupId: string, fallback: string | undefined, locale: AdminLocale): string | undefined {
  if (!fallback) return undefined
  return locale === 'zh' ? (SETTING_GROUP_ZH[groupId]?.desc ?? fallback) : fallback
}

export function localizeTestSpec(spec: AdminTestSpec, locale: AdminLocale): AdminTestSpec {
  if (locale === 'en') return spec
  const zh = TEST_SPEC_ZH[spec.id]
  if (!zh) return spec
  return {
    ...spec,
    title: zh.title,
    description: zh.description,
    fields: spec.fields.map(field => ({
      ...field,
      label: zh.fields[field.name] ?? field.label,
      options: field.options?.map(opt => {
        if (field.name === 'provider') return opt
        const localized = TEST_OPTION_ZH[field.name]?.[opt.value]
        return localized ? { ...opt, label: localized } : opt
      }),
    })),
  }
}

export function localizeProbeText(text: string, locale: AdminLocale): string {
  if (locale === 'en') return text
  const map: Record<string, string> = {
    '(unset)': '未设置',
    Domain: '域名',
    'Site ID': 'Site ID',
    Provider: 'Provider',
    From: '发件人',
    'Text LLM': '文本模型',
    'R2 Binding': 'R2 绑定',
    'Client ID': 'Client ID',
    Connected: '已连接',
    Unbound: '未绑定',
  }
  return map[text] ?? text
}
