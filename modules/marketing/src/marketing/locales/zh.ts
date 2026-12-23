import type { MarketingCopy } from '../types'

export const zh: MarketingCopy = {
  "nav": {
    "landing": "产品概览",
    "pricing": "定价方案",
    "blog": "博客",
    "changelog": "更新日志",
    "waitlist": "候补名单",
    "studio": "打开工作台",
    "account": "账户与账务"
  },
  "hero": {
    "eyebrow": "清晰克制的现代产品体验",
    "title": "把核心服务打磨到简单、清晰、开箱即用",
    "subtitle": "原生支持 8 种语言与浅色/深色主题自适应，让每一位访客顺畅完成核心操作。",
    "primaryCta": "立即开始",
    "secondaryCta": "查看定价"
  },
  "featuresTitle": "克制、高效、开箱即用的产品体验",
  "featuresSubtitle": "围绕真实用户需求打磨每一步细节，去掉冗余与干扰。",
  "features": [
    {
      "title": "原生支持 8 种语言",
      "description": "界面与产品表达顺滑切换 8 门主流语言，轻松面向全球用户讲述你的产品故事。"
    },
    {
      "title": "灵活透明的方案选择",
      "description": "按产品实际需要自由配置免费开放、按次付费、周期订阅或一次性解锁方案。"
    },
    {
      "title": "聚焦核心使用流程",
      "description": "简洁明快的多端界面设计，帮助访客快速理解价值并顺畅完成核心操作。"
    },
    {
      "title": "安全与隐私守护",
      "description": "用户数据与操作记录清晰隔离，配套透明的多语言隐私与服务条款。"
    }
  ],
  "workflowTitle": "三步轻松完成核心体验",
  "workflowSubtitle": "流程透明直观，把精力留给真正重要的事。",
  "workflow": [
    {
      "step": "01",
      "title": "明确你的需求",
      "description": "选择适合的选项或填写简短信息，几秒即可开始。"
    },
    {
      "step": "02",
      "title": "核对关键细节",
      "description": "在同一屏幕清晰确认各项信息与预期结果，一目了然。"
    },
    {
      "step": "03",
      "title": "顺利完成并随时回看",
      "description": "一键完成操作，并可随时回到页面查看最新状态与历史记录。"
    }
  ],
  "faqTitle": "常见问题",
  "faq": [
    {
      "q": "购买前可以先体验工作台效果吗？",
      "a": "可以。你随时可以打开交互式工作台体验完整创作流程并预览样例作品，满意后再按需充值积分或订阅套餐。"
    },
    {
      "q": "如果生成任务意外失败，积分会白白扣除吗？",
      "a": "不会。任务运行期间仅预占积分；一旦生成失败或主动取消，预占积分会自动全额退回你的账户余额。"
    },
    {
      "q": "订阅后可以随时取消或查看发票收据吗？",
      "a": "可以。前往账户中心即可随时管理订阅状态、下载历史订单收据，以及逐条核对积分变动明细。"
    }
  ],
  "ctaBanner": {
    "title": "准备好把你的产品推向全球用户了吗？",
    "subtitle": "加入候补名单获取最新动态，或立即进入交互式工作台体验核心能力。",
    "primary": "加入候补名单",
    "secondary": "体验工作台"
  },
  "pricing": {
    "title": "清晰透明的定价方案",
    "subtitle": "自由选择周期订阅、按需积分包或一次性功能解锁。",
    "subtitleVariants": {
      "subscriptionAndCredits": "自由选择周期订阅或按需积分包。",
      "subscriptionAndFeature": "自由选择周期订阅或一次性功能解锁。",
      "creditsAndFeature": "自由选择按需积分包或一次性功能解锁。",
      "subscriptionOnly": "选择清晰稳定的周期积分订阅方案。",
      "creditsOnly": "选择随用随充的按需积分包，无需按月绑定。",
      "featureOnly": "单次付费永久解锁所需功能，无周期扣费。",
      "empty": "当前暂无可购方案，请稍后查看或联系站主。"
    },
    "sampleBadge": "示例价格",
    "sampleNotice": "当前展示示例方案价格；正式收款开启后即可直接选择方案完成安全结账。",
    "monthly": "按月付费",
    "yearly": "按年付费",
    "saveBadge": "省 {percent}%",
    "perMonth": "/ 月",
    "perWeek": "/ 周",
    "perQuarter": "/ 季",
    "perYear": "/ 年",
    "billedYearly": "按年结算",
    "oneTime": "一次性买断",
    "creditsLabel": "{units} 积分 · 长期有效",
    "commerceReadyNote": "清晰透明结账：选择心仪方案后即可前往账户中心确认详情并完成安全支付。",
    "commercePendingNote": "当前为示例价格预览，正式购买即将开放，欢迎先加入候补名单获取抢先通知。",
    "subscriptionName": "专业版订阅",
    "subscriptionTag": "周期订阅",
    "subscriptionDesc": "适合高频使用的创作者与持续产出场景，按周期获得稳定积分额度。",
    "subscriptionFeatures": [
      "每计费周期自动发放 {units} 通用积分",
      "支持可撤销 Agent API 密钥与 REST / MCP 接口",
      "支持共享团队空间与成员权限管理",
      "随时在 /account 管理或取消订阅"
    ],
    "subscriptionCta": "选择专业版",
    "creditsName": "{units} 积分包",
    "creditsTag": "灵活充值",
    "creditsDesc": "无需按月绑定，随用随充，适合阶段性创作与按量体验。",
    "creditsFeatures": [
      "含 {units} 通用积分，永不过期",
      "任务失败或取消自动释放预占积分",
      "网页工作台、REST API 与 MCP 通用",
      "随时在 /account 查看余额与流水"
    ],
    "creditsCta": "选择积分包",
    "featureName": "去水印功能解锁",
    "featureTag": "一次性买断",
    "featureDesc": "一次购买永久生效，适合需要纯净导出素材的个人创作者。",
    "featureFeatures": [
      "单次付费，无周期性平台费用",
      "直接绑定至当前账户权益",
      "可在 /account 随时核对订单与权益状态",
      "配套完整多语法律条款与退款说明"
    ],
    "featureCta": "解锁去水印",
    "sampleWaitlistCta": "加入候补名单（示例）"
  },
  "blog": {
    "title": "博客文章",
    "subtitle": "分享产品动态、使用指南与客户实践。",
    "readMore": "阅读全文",
    "backToList": "返回文章列表",
    "notFound": "未找到对应文章。",
    "emptyNotice": "暂无已发布的文章。",
    "languageLabel": "文章语言",
    "sampleLanguageHint": "部分文章以其原始语言呈现。"
  },
  "changelog": {
    "title": "更新日志",
    "subtitle": "记录产品迭代、体验优化与重要里程碑。",
    "defaultEntryHeading": "2026-12-12 · 首个公开版本",
    "defaultEntryItems": [
      "上线核心产品体验，支持多语言切换以及浅色与深色主题自适应。",
      "开放清晰透明的方案说明、产品更新日志与候补名单订阅。"
    ]
  },
  "waitlist": {
    "title": "加入候补名单与产品通讯",
    "subtitle": "第一时间获取版本发布、抢先体验邀请与实用构建指南，绝不发送垃圾邮件。",
    "emailLabel": "你的常用邮箱",
    "emailPlaceholder": "you@example.com",
    "submit": "立即加入",
    "submitting": "正在提交…",
    "success": "加入成功，感谢你的关注！",
    "memoryPreviewNotice": "当前处于预览演示环境，你的邮箱已在本次演示会话中登记。",
    "duplicate": "该邮箱已在候补名单中，无需重复提交。",
    "invalidEmail": "请输入有效的邮箱地址。",
    "rateLimited": "提交过于频繁，请稍后再试。",
    "storageUnconfigured": "当前部署尚未配置候补名单数据库，暂时无法接收登记。",
    "storageUnavailable": "候补名单存储服务暂时不可用，请稍后重试。",
    "genericError": "暂时无法完成登记，请稍后重试。",
    "privacyLead": "我们严格保护你的邮箱隐私，绝不对外出售。详见",
    "privacyLink": "隐私政策"
  },
  "footer": {
    "tagline": "清晰、克制、多语言自适应的现代产品体验。",
    "privacy": "隐私政策",
    "terms": "服务条款",
    "refund": "退款政策"
  }
}
