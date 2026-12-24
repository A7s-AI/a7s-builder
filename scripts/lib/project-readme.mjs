import { DEFAULT_PRODUCT } from './product-config.mjs'
import { needsStudioRoute } from './studio-route.mjs'

const MODULE_LABELS = {
  en: {
    'launch-assistant': 'Interactive launch workspace (poster, 15s captioned film, voiceover, and ZIP export)',
    image: 'Image generation preview workflow',
    video: 'Video generation preview workflow with captions',
    tts: 'Voiceover & audio preview workflow',
    'agent-api': 'Demo REST API and Streamable HTTP MCP endpoint (`/mcp` and `/agent.md`)',
    media: 'Live AI media pipeline (configured separately when you are ready)',
    marketing: '8-language storefront (`/landing`, `/pricing`, `/changelog`, `/waitlist`, plus draft `/blog`)',
    commerce: 'User sign-in, 9-page `/account` center, credits ledger, teams, and multi-gateway billing',
    'credit-packs': 'User sign-in, `/account` center, credit packs ledger, and billing',
    sandbox: 'Isolated sandbox executor (local dry-run at $0; container runner optional)',
    a7s: 'Privacy-first A7s Analytics preview (`/analytics-preview`) and `/admin` insights',
  },
  zh: {
    'launch-assistant': '交互式发布工作台（海报、15 秒配音字幕短片与一键导出素材包）',
    image: '图片预览与生成工作流',
    video: '短视频与字幕预览工作流',
    tts: '配音与语音预览工作流',
    'agent-api': 'REST API 与 Streamable HTTP MCP 接口（`/mcp` 与 `/agent.md`）',
    media: '真实 AI 媒体生成管线（按需启用）',
    marketing: '8 种语言公开营销页（`/landing`、`/pricing`、`/changelog`、`/waitlist` 及草稿 `/blog`）',
    commerce: '用户登录注册、`/account` 账户中心、积分账本、团队协作与多通道收款',
    'credit-packs': '用户登录注册、`/account` 账户中心、按需积分包与收款能力',
    sandbox: '隔离代码沙箱执行器（本地 $0 演练，按需接入容器）',
    a7s: 'A7s Analytics 行为分析预览（`/analytics-preview`）与 `/admin` 后台洞察',
  },
}

function summarizeInstalled(modules, lang) {
  const dict = MODULE_LABELS[lang]
  const seen = new Set()
  const items = []
  for (const mod of modules) {
    const key = mod === 'credit-packs' && modules.includes('commerce') ? null : mod
    if (!key || seen.has(key) || !dict[key]) continue
    seen.add(key)
    items.push(`- ${dict[key]}`)
  }
  if (items.length === 0) {
    items.push(
      lang === 'zh'
        ? '- 轻量级全栈 Web 应用基础骨架（Cloudflare Workers + 8 语框架 + 明暗主题 + `/admin` 管理壳）'
        : '- Lightweight full-stack web application foundation (Cloudflare Workers, 8-language shell, light/dark themes, and `/admin`)',
    )
  }
  items.push(
    lang === 'zh'
      ? '- 单一产品数据源 `product.config.json`、自动品牌图标 `public/favicon.svg` 与首稿检查 `pnpm run first-draft:check`'
      : '- Single-source product config (`product.config.json`), automatic `public/favicon.svg`, and `pnpm run first-draft:check`',
  )
  return items.join('\n')
}

// Suggest a look the project does not have yet, and only mention example cards that exist.
function styleSuggestion(product, lang) {
  const theme = product?.theme ?? DEFAULT_PRODUCT.theme
  const [first, second] = ['apple', 'claude', 'airbnb'].filter(preset => preset !== theme.preset)
  const examples = product?.examples ?? DEFAULT_PRODUCT.examples
  const sample = examples[0]?.title === DEFAULT_PRODUCT.examples[0].title
  if (lang === 'zh') {
    const cards = !examples.length ? '' : sample ? '，并同步更新 `product.config.json` 里的三个示例卡片' : '，并看看 `product.config.json` 里的示例卡片要不要跟着改'
    return `把主题换成 \`${first}\` 或 \`${second}\`（或${theme.colorMode === 'dark' ? '亮色' : '暗色'}模式）${cards}。`
  }
  const cards = !examples.length ? '' : sample ? ' and refine the three examples in `product.config.json`' : ' and check whether the examples in `product.config.json` still fit'
  return `Switch the theme preset to \`${first}\` or \`${second}\` (or ${theme.colorMode === 'dark' ? 'light' : 'dark'} mode)${cards}.`
}

export function renderProjectReadme({ product = DEFAULT_PRODUCT, modules = [], lang = 'en' } = {}) {
  const name = product?.name?.trim() || DEFAULT_PRODUCT.name
  const tagline = product?.tagline?.trim() || DEFAULT_PRODUCT.tagline
  const hasMarketing = modules.includes('marketing')
  const hasCommerce = modules.includes('commerce') || modules.includes('credit-packs')
  const hasMedia = modules.includes('media')
  const hasA7s = modules.includes('a7s')
  const hasStudioRoute = needsStudioRoute(modules)

  if (lang === 'zh') {
    const featureList = summarizeInstalled(modules, 'zh')
    const agentPrompts = [
      hasStudioRoute
        ? `1. **打磨首页与专属功能**：「把 \`src/routes/index.tsx\` 改造成「${name}」的真实核心功能界面，并按需要替换或删除示例 \`src/routes/studio.tsx\`。」`
        : `1. **打磨首页与专属功能**：「把 \`src/routes/index.tsx\` 改造成「${name}」的真实核心功能界面，并在 \`site.config.json\` 里填好法律页要用的生效日期、适用地区和客服邮箱（收费站还有退款天数）。」`,
      `2. **切换整体视觉风格**：「${styleSuggestion(product, 'zh')}」`,
      hasMarketing
        ? '3. **发布你的第一篇公开内容**：「更新 `src/marketing/content/changelog.md`，并在 `src/marketing/content/blog/` 新建一篇正式文章（不设 `draft: true`）让导航自动显示博客入口。」'
        : '3. **补充落地页与定价页**：「给这个项目增装 `marketing` 模块，生成 8 语落地页、定价页与候补名单。」',
      hasCommerce
        ? '4. **配置登录与收款上线**：「帮我检查 `commerce/setup.zh-CN.md`，先跑 `node commerce/local.mjs` 本地核对账户与积分，再按我选的支付通道配置上线。」'
        : '4. **上线前体检与部署**：「运行 `pnpm run first-draft:check` 和 `pnpm test` 确认 0 残留且全部通过，再执行 `pnpm run deploy:check --profile default` 检查部署。」',
    ]

    const advancedSections = [
      '## 进阶配置与按需查阅',
      '',
      '- **检查首稿残留**：运行 `pnpm run first-draft:check`，确认全站没有未替换的样例名称或文案。',
      '- **运行完整自检**：首次运行前安装一次浏览器 `pnpm exec playwright install chromium`，再运行 `pnpm test`。',
      '- **Cloudflare 部署核对**：先执行 `pnpm typecheck` 与 `pnpm run deploy:check --profile default`，详见 [部署清单](cloudflare.zh-CN.md)。',
      hasCommerce
        ? '- **账户、积分与支付密钥**：先用 `node commerce/local.mjs` 本地演练，密钥与配置步骤见 `commerce/setup.zh-CN.md` 和 `commerce/resources.zh-CN.md`。'
        : null,
      hasMedia
        ? '- **真实 AI 生成与站主工作室**：详见 [站主启用说明](media/owner-setup.md) 与 [顾客媒体服务](media/setup.md)。密钥请仅保存在仓库外权限为 `0600` 的私密文件中。'
        : null,
      hasA7s
        ? '- **A7s Analytics 行为分析**：本地可查看 `/analytics-preview?lang=zh`，正式启用见 [A7s Analytics 接入指南](https://a7s.ai/agent.md)。'
        : null,
      '- **许可证与归属**：本项目基于 A7s Builder（[MIT 许可证](LICENSE)）生成。',
    ].filter(Boolean)

    return [
      `# ${name}`,
      '',
      `> ${tagline}`,
      '',
      '[English](README.md)',
      '',
      '## 现在有什么',
      '',
      featureList,
      '',
      '## 怎么打开',
      '',
      '确保本机已安装 Node 24 LTS+（`>=24.0.0`）和 pnpm 10.34.5，在项目根目录执行：',
      '',
      '```sh',
      'pnpm install --frozen-lockfile',
      'pnpm dev',
      '```',
      '',
      '打开终端打印的本机地址即可立即预览，整个过程无需任何 API 密钥或第三方账号。',
      '',
      '## 交给别人怎么跑',
      '',
      '对方下载代码后，在项目根目录敲上面同样两条命令即可。第一次 `pnpm dev` 会自动准备本机随机密钥和本机数据表，不用向你要 `.dev.vars`。',
      '',
      '线上的密钥、已有数据和 Cloudflare 账号权限不在代码里，要另外交接；不要把密钥发进聊天或提交到 git。',
      '',
      '## 接下来对 Agent 说什么',
      '',
      '你可以直接把下面任意一句发给你的编程 Agent 继续定制产品：',
      '',
      ...agentPrompts,
      '',
      '---',
      '',
      ...advancedSections,
      '',
    ].join('\n')
  }

  const featureList = summarizeInstalled(modules, 'en')
  const agentPrompts = [
    hasStudioRoute
      ? `1. **Build your real core UI**: "Customize \`src/routes/index.tsx\` into the real workflow for ${name}, and replace or delete the sample \`src/routes/studio.tsx\` if we do not need it."`
      : `1. **Build your real core UI**: "Customize \`src/routes/index.tsx\` into the real workflow for ${name}, and fill in the effective date, jurisdiction, support email, and (on paid sites) refund days for the legal pages in \`site.config.json\`."`,
    `2. **Tune visual style & examples**: "${styleSuggestion(product, 'en')}"`,
    hasMarketing
      ? '3. **Publish your first content**: "Update `src/marketing/content/changelog.md` and publish our first non-draft article in `src/marketing/content/blog/` so Blog appears in navigation."'
      : '3. **Add landing & pricing pages**: "Add the `marketing` module to get an 8-language landing page, pricing page, changelog, and waitlist."',
    hasCommerce
      ? '4. **Configure sign-in & billing**: "Walk me through `commerce/setup.md`, start `node commerce/local.mjs` for a $0 preview, and wire my chosen payment provider."'
      : '4. **Run pre-launch checks**: "Run `pnpm run first-draft:check`, `pnpm test`, and `pnpm run deploy:check --profile default` before we approve deployment."',
  ]

  const advancedSections = [
    '## Advanced configuration & deployment reference',
    '',
    '- **Check for sample residue**: Run `pnpm run first-draft:check` to confirm no placeholder names or copy remain.',
    '- **Run full verification**: Install Chromium once with `pnpm exec playwright install chromium`, then run `pnpm test`.',
    '- **Cloudflare deployment preflight**: Run `pnpm typecheck` and `pnpm run deploy:check --profile default`. See the [deployment checklist](cloudflare.md).',
    hasCommerce
      ? '- **Accounts, credits & payment keys**: Run `node commerce/local.mjs` for local simulation. See `commerce/setup.md` and `commerce/resources.md` when ready to connect live providers.'
      : null,
    hasMedia
      ? '- **Live AI media & Owner Studio**: See [owner studio guide](media/owner-setup.md) and [customer media guide](media/setup.md). Keep provider keys in a `0600` file outside the repository.'
      : null,
    hasA7s
      ? '- **A7s Analytics**: Preview locally at `/analytics-preview?lang=en`; see the [A7s Analytics setup guide](https://a7s.ai/agent.md) when connecting a live domain.'
      : null,
    '- **License**: Generated with A7s Builder under the [MIT license](LICENSE).',
  ].filter(Boolean)

  return [
    `# ${name}`,
    '',
    `> ${tagline}`,
    '',
    '[简体中文](README.zh-CN.md)',
    '',
    '## What you have right now',
    '',
    featureList,
    '',
    '## How to open it locally',
    '',
    'Requires Node 24 LTS+ (`>=24.0.0`) and pnpm 10.34.5. Run:',
    '',
    '```sh',
    'pnpm install --frozen-lockfile',
    'pnpm dev',
    '```',
    '',
    'Open the local URL printed in your terminal. No API keys, merchant accounts, or Docker are needed to preview.',
    '',
    '## Handing the code to someone else',
    '',
    'After downloading the code, they run the same two commands in the project root. The first `pnpm dev` prepares random local secrets and local tables, so they do not need your `.dev.vars`.',
    '',
    'Live secrets, existing data, and Cloudflare account access are not in the code. Hand them over separately, and never paste secrets into a chat or commit them to git.',
    '',
    '## What to tell your Agent next',
    '',
    'Copy any of these prompts into your coding agent to customize your product:',
    '',
    ...agentPrompts,
    '',
    '---',
    '',
    ...advancedSections,
    '',
  ].join('\n')
}
