import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  extractFastPathSection,
  validateAgentsSafetyContracts,
  validateClaudeEntrypoint,
  validateFastPathCreateOrder,
  validateFastPathFlags,
  validateStartMdSlices,
} from './lib/onboarding-doc-contracts.mjs'

const root = new URL('../', import.meta.url)
const read = path => readFile(new URL(path, root), 'utf8')

const repository = 'https://github.com/A7s-AI/a7s-builder'
const startGuide = 'https://builder.a7s.ai/start.md'
const advisorQrUrl = 'https://builder.a7s.ai/assets/ai-liuxiaopai-qr.png'

const readmeSpecs = [
  {
    file: 'README.md',
    zh: false,
    prompt: 'Please read https://builder.a7s.ai/start.md first, then turn “Create a poster and a narrated, captioned 15-second video from one product description” into a production-ready product. Show me a preview first.',
    site: 'https://builder.a7s.ai/',
    siteLabel: 'Project Overview',
    heroLight: './docs/assets/hero-en-light.png',
    heroDark: './docs/assets/hero-en-dark.png',
    phrases: ['Build in your own coding agent', 'Zero Data Retention', 'uncensored', 'login-free interactive product demos'],
  },
  {
    file: 'README.zh-CN.md',
    zh: true,
    prompt: '请先读 https://builder.a7s.ai/start.md ，帮我把「输入一句产品介绍，生成一张海报和一条带配音字幕的 15 秒短片」做成生产级产品，先给我看预览。',
    site: 'https://builder.a7s.ai/zh/',
    siteLabel: '项目介绍',
    heroLight: './docs/assets/hero-zh-light.png',
    heroDark: './docs/assets/hero-zh-dark.png',
    phrases: ['免 Docker 3 分钟在本机跑通预览', 'Uncensored', '零数据留存', '高缓存命中率', '免登录试玩站内三个交互产品案例'],
  },
]

function githubAnchor(title) {
  return title
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replaceAll(' ', '-')
}

function extractAnchors(markdown) {
  const seen = new Map()
  const anchors = []
  let inFence = false
  for (const line of markdown.split('\n')) {
    if (/^```/.test(line.trim())) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const match = line.match(/^#{1,6} (.+)$/)
    if (!match) continue
    const base = githubAnchor(match[1])
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    anchors.push(count === 0 ? base : `${base}-${count}`)
  }
  return anchors
}

for (const spec of readmeSpecs) {
  test(`${spec.file} opens with release badge, wish prompt, sponsors, hero, comparison, and author`, async () => {
    const entry = await read(spec.file)
    assert.ok(entry.includes('# A7s Builder'))
    assert.ok(entry.includes('https://img.shields.io/github/v/release/A7s-AI/a7s-builder'))
    assert.ok(entry.includes('](START.md)'))
    assert.ok(entry.includes(['```text', spec.prompt, '```'].join('\n')))
    assert.ok(entry.includes(startGuide))
    assert.ok(entry.includes('https://bf16.ai/?ref=s7racemv'))
    assert.ok(entry.includes('https://evolink.ai/signup?aff=GGx8'))
    assert.ok(entry.includes('https://waffo.ai?ref=RAPH01'))
    assert.ok(entry.includes('https://app.dodopayments.com/partners/W5PU4ZrGTK/signup'))
    assert.ok(entry.includes(spec.heroLight))
    assert.ok(entry.includes(spec.heroDark))
    assert.ok(entry.includes('./docs/assets/ai-liuxiaopai-qr.png'))
    assert.ok(entry.includes('https://x.com/bourneliu66'))
    assert.ok(entry.includes('Claude Opus 5.6'))
    assert.ok(entry.includes('Claude Sonnet 5.6'))
    assert.ok(entry.includes('GPT-6.3-Astra'))
    assert.ok(entry.includes('Gemini 4 Neon'))
    assert.ok(entry.includes('https://orca.dev'))
    assert.ok(entry.includes('Claude Code · Codex · Orca · Antigravity'))
    assert.ok(entry.includes('builder@a7s.ai'))
    assert.ok(entry.includes(`[${spec.siteLabel}](${spec.site})`))
    for (const phrase of spec.phrases) assert.ok(entry.includes(phrase), phrase)
    assert.doesNotMatch(entry, /\/compare\/|\/guide\/|launch\.a7s\.ai|private beta|私有内测|私有仓库|计划以 MIT 许可开源|\bCursor\b|AI Gateway/i)
  })
}

for (const file of ['START.md', 'docs/INSTALLATION.md', 'docs/INSTALLATION.zh-CN.md']) {
  test(`${file} ranks the recommended models with their coding agents and keeps alternatives open`, async () => {
    const zh = file.endsWith('.zh-CN.md')
    const doc = await read(file)
    const line = doc.split('\n').find(row => row.includes('GPT-6.3-Astra'))
    assert.ok(line?.includes('[Orca](https://orca.dev)'))
    const text = line.replaceAll('**', '').replaceAll('`', '').replace('[Orca](https://orca.dev)', 'Orca')
    const [top, alternatives, also, compatibility] = text.split(zh ? '。' : '. ')
    assert.match(top, /(?:Top Pick|首要推荐).*Claude Code.*Claude Opus 5\.6/)
    assert.match(alternatives, /(?:Strong Alternatives|次要推荐).*Claude Sonnet 5\.6.*GPT-6\.3-Astra.*Codex.*Orca/)
    assert.match(also, /(?:Also Recommended|再次推荐).*Antigravity.*Gemini 4 Neon/)
    assert.match(compatibility, zh ? /其他模型仍兼容/ : /Other models remain compatible/)
    if (file === 'START.md') {
      assert.ok(line.startsWith('- **Recommended Model & Harness (Updated Dec 2026)**: **Top Pick**'))
    } else {
      const intro = zh
        ? '把下面这句话发给它，尖括号里换成你的想法：'
        : 'Send this to your agent, replacing the text in angle brackets with your idea:'
      const idea = zh ? '<写下你的产品想法>' : '<your product idea>'
      const prompt = doc.split('```text\n')[1]?.split('\n```')[0]
      assert.ok(prompt?.includes(idea) && doc.includes([line, '', intro, '```text', prompt].join('\n')))
    }
  })
}

test('the interactive tool recipe lets owners replace or delete /studio freely', async () => {
  const doc = await read('START.md')
  const recipe = doc.split('#### Recipe 1 ·')[1]?.split('#### Recipe 2 ·')[0]
  assert.match(recipe, /`src\/routes\/index\.tsx` or (?:at )?a new (?:path|route)/)
  assert.match(recipe, /Replace or delete `src\/routes\/studio\.tsx` freely/i)
})

const downloadCommand = 'curl -fL --connect-timeout 15 -m 180 --retry 1 --retry-max-time 30 -o a7s-builder.tgz https://builder.a7s.ai/download/a7s-builder-latest.tar.gz' +
  ' && tar -xzf a7s-builder.tgz || git clone --depth 1 --branch main ' + repository + '.git a7s-builder'

test('every setup guide offers the same download first and git clone second', async () => {
  const guides = ['START.md', 'docs/INSTALLATION.md', 'docs/INSTALLATION.zh-CN.md',
    ...['de', 'en', 'es', 'fr', 'ja', 'ko', 'pt', 'zh'].map(lang => `docs/modules/01-getting-started/${lang}.md`)]
  for (const file of guides) {
    const lines = (await read(file)).split('\n').filter(line => line.includes('git clone --depth 1 --branch main'))
    assert.equal(lines.length, file === 'START.md' ? 2 : 1, file)
    for (const line of lines) assert.equal(line, downloadCommand, file)
  }
  const [archive, clone] = downloadCommand.split(' || ')
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const text = await read(file)
    assert.ok(text.includes('```sh\n' + clone + '\n'), file)
    assert.ok(text.includes('`' + archive + '`'), file)
  }
})

test('canonical START.md enforces agent rules, preview-first flow, owner deployment, and analytics access', async () => {
  const doc = await read('START.md')
  const lines = doc.split('\n')
  const fastPathLine = lines.findIndex(line => line.startsWith('## 0. First Preview Fast Path')) + 1
  const firstCreateLine = lines.findIndex(line => line.includes('pnpm create:starter')) + 1
  assert.ok(fastPathLine > 0 && fastPathLine <= 100, `Fast Path must start within first 100 lines, got ${fastPathLine}`)
  assert.ok(firstCreateLine > 0 && firstCreateLine <= 100, `First create:starter command must appear within first 100 lines, got ${firstCreateLine}`)
  for (let section = 1; section <= 15; section++) {
    assert.ok(
      lines.some(line => line.startsWith(`## ${section}. `)),
      `START.md missing required reference section ## ${section}.`,
    )
  }
  assert.doesNotMatch(doc, /\bCursor\b|AI Gateway/i)
  assert.doesNotMatch(doc, /"demoMode"\s*:\s*(?:true|false)/)
  const blocks = [...doc.matchAll(/^[ \t]*```sh\n([\s\S]*?)\n[ \t]*```$/gm)]
  assert.ok(blocks.length >= 3, 'expected fast-path preview, existing-site plan, and owner deployment shell blocks')

  const previewBlock = blocks[0][1]
  assert.doesNotMatch(previewBlock, /media:owner|deploy|--secrets-file/)
  for (const requiredCmd of [
    downloadCommand,
    'cd a7s-builder',
    '../product.json',
    '--product-config ../product.json',
    '--plan',
    'cd ../my-product',
    'pnpm install --frozen-lockfile',
    'pnpm dev',
  ]) {
    assert.ok(previewBlock.includes(requiredCmd), `Fast Path sh block missing command: ${requiredCmd}`)
  }
  validateFastPathCreateOrder(previewBlock)
  validateFastPathFlags(extractFastPathSection(doc).text)
  validateStartMdSlices(doc)

  const ownerCmd = 'pnpm media:owner --secrets-file /absolute/private/keys.json'
  const ownerBlock = blocks.find(block => block[1].trim() === ownerCmd)
  assert.ok(ownerBlock, 'expected exact owner studio command block')
  const preflight = doc.indexOf('pnpm media:owner --dry-run')
  assert.ok(preflight > blocks[0].index && preflight < ownerBlock.index)
  const setup = doc.slice(preflight, ownerBlock.index)
  for (const name of ['0600', 'EVOLINK_API_KEY', 'BF16_API_KEY']) assert.ok(setup.includes(name), name)

  for (const required of [
    'https://github.com/A7s-AI/a7s-builder',
    'https://builder.a7s.ai',
    'First-Reply Orientation Rule',
    'Search Live Docs',
    'https://developers.cloudflare.com/llms.txt',
    'https://developers.cloudflare.com/cf/llms.txt',
    'cf cli search',
    'cf schema',
    'https://orca.dev',
    'gh issue create --repo A7s-AI/a7s-builder',
    'https://challenges.cloudflare.com/turnstile/v0/siteverify',
    '--add sandbox',
    `![AI Liu Xiaopai — Free Product Advisor (WeChat Scan)](${advisorQrUrl})`,
    'Node.js 24 LTS+',
    'pnpm 10.34.5',
    'NEVER install or invoke `wrangler`',
    '$10',
    'https://bf16.ai/?ref=s7racemv',
    'https://api.bf16.ai/v1/models',
    'https://bf16.ai/llms.txt',
    'npx -y bf16-mcp-server',
    'https://evolink.ai/signup?aff=GGx8',
    'https://mcp.evolink.ai/mcp',
    'npx -y @evolinkai/mcp',
    'https://evolink.ai/llms.txt',
    'https://evolink.ai/docs/llms.txt',
    'https://direct.evolink.ai/v1/models',
    'https://waffo.ai?ref=RAPH01',
    'https://docs.waffo.ai/llms.txt',
    '@waffo/pancake-cli',
    'https://app.dodopayments.com/partners/W5PU4ZrGTK/signup',
    'https://mcp.dodopayments.com/mcp',
    'https://docs.dodopayments.com/llms.txt',
    'Payment Provider Selection Flow',
    '@cloudflare/sandbox',
    'STARTER_COMMERCE_EMAIL=true',
    'node commerce/local.mjs',
    '--rotate',
    '/media',
    '/analytics-preview?lang=en',
    '/admin?lang=en',
    'analyticsAdmin.read',
    'A7S_STATS_API_KEY',
    'https://a7s.ai/agent.md',
    'https://a7s.ai/mcp',
    'https://a7s.ai/docs/mcp.md',
    'npx skills add A7s-AI/a7s',
    'a7s_visitor_id',
    'a7s-privacy.js',
    'a7s-quality-privacy.js',
    'pnpm growth',
    '@bourneliu66',
    'builder@a7s.ai',
  ]) {
    assert.ok(doc.includes(required), `START.md missing required token: ${required}`)
  }

  const repoBlob = repository + '/blob/main/'
  for (const guide of [
    'docs/INSTALLATION.md',
    'docs/CONFIGURATION.md',
    'guides/analytics-admin.md',
    'guides/growth.md',
    'modules/commerce/commerce/setup.md',
    'modules/commerce/commerce/google-one-tap.md',
    'modules/commerce/commerce/google-one-tap.zh-CN.md',
    'modules/commerce/commerce/resources.md',
    'modules/marketing/marketing/setup.md',
    'modules/sandbox/sandbox/setup.md',
    'template/cloudflare.md',
    'template/media/owner-setup.md',
    'template/media/setup.md',
  ]) {
    assert.ok(doc.includes('](' + repoBlob + guide), `START.md missing repo link: ${guide}`)
  }
  const agents = await read('template/AGENTS.md')
  validateAgentsSafetyContracts(agents)
  validateClaudeEntrypoint(await read('template/CLAUDE.md'), 'template/CLAUDE.md')
  validateClaudeEntrypoint(await read('CLAUDE.md'), 'CLAUDE.md')
  const commerceSkill = await read('template/.agents/skills/commerce-billing/SKILL.md')
  for (const suffix of ['.md', '.zh-CN.md']) {
    const guide = 'google-one-tap' + suffix
    assert.ok(commerceSkill.includes('commerce/' + guide))
    const setup = await read('modules/commerce/commerce/setup' + suffix)
    assert.ok(setup.includes('](' + guide + ')'))
  }
  const account = await read('modules/commerce/commerce/setup.md')
  assert.ok(account.includes('](resources.md)'))
  const resources = await read('modules/commerce/commerce/resources.md')
  for (const route of ['/account#files', '/account#keys', '/owner/directory']) {
    assert.ok(resources.includes(route), route)
  }
  assert.equal(JSON.parse(await read('template/package.json')).scripts['media:owner'], 'node media/owner-setup.mjs')
})

test('P1-6: public English and Chinese docs match real /api/v1/media/* HTTP routes in template/src/media/http.ts', async () => {
  const httpSource = await read('template/src/media/http.ts')
  assert.ok(httpSource.includes("path === '/tasks'"), 'expected POST /api/v1/media/tasks route in http.ts')
  assert.ok(httpSource.includes("path === '/usage'"), 'expected GET /api/v1/media/usage route in http.ts')
  assert.ok(httpSource.includes('cancel|assets\\/([a-z]+)'), 'expected GET/HEAD /api/v1/media/tasks/:id/assets/:asset route in http.ts')

  const publicDocs = [
    'README.md',
    'README.zh-CN.md',
    'START.md',
    'docs/CONFIGURATION.md',
    'docs/CONFIGURATION.zh-CN.md',
    'docs/INSTALLATION.md',
    'docs/INSTALLATION.zh-CN.md',
  ]
  const idSeg = '(?::[a-zA-Z0-9_-]+|\\{[a-zA-Z0-9_-]+\\}|[a-zA-Z0-9_-]+)'
  const allowedByMethod = {
    POST: [
      /^\/api\/v1\/media\/tasks$/,
      new RegExp(`^/api/v1/media/tasks/${idSeg}/cancel$`),
    ],
    GET: [
      /^\/api\/v1\/media\/usage$/,
      /^\/api\/v1\/media\/tasks$/,
      new RegExp(`^/api/v1/media/tasks/${idSeg}$`),
      new RegExp(`^/api/v1/media/tasks/${idSeg}/assets/${idSeg}$`),
    ],
    HEAD: [
      new RegExp(`^/api/v1/media/tasks/${idSeg}/assets/${idSeg}$`),
    ],
  }
  for (const file of publicDocs) {
    const doc = await read(file)
    // Forbid stale `POST /api/v1/media` without `/tasks`
    assert.doesNotMatch(
      doc,
      /POST\s+\/api\/v1\/media(?![/a-zA-Z0-9_-])/,
      `${file} must use POST /api/v1/media/tasks instead of POST /api/v1/media`,
    )
    for (const [, method, route] of doc.matchAll(/\b(GET|POST|HEAD)\s+(\/api\/v1\/media[^\s`)"',。，；]*)/g)) {
      const patterns = allowedByMethod[method] ?? []
      assert.ok(
        patterns.some(pat => pat.test(route)),
        `${file} has invalid ${method} media route: ${method} ${route}`,
      )
    }
  }
})

test('repository, docs, templates, and module guides link to existing files and headings', async () => {
  const prefix = repository + '/blob/main/'
  const folders = [
    '',
    'docs/',
    'guides/',
    'modules/commerce/commerce/',
    'modules/marketing/marketing/',
    'modules/sandbox/sandbox/',
    'template/',
    'template/media/',
  ]
  for (const folder of folders) {
    for (const file of await readdir(new URL(folder, root))) {
      if (!file.endsWith('.md')) continue
      const source = new URL(folder + file, root)
      const doc = await readFile(source, 'utf8')
      for (const [, link] of doc.matchAll(/\]\(([^)]+)\)/g)) {
        if (link === repository || (/^https?:/.test(link) && !link.startsWith(prefix))) continue
        const target = link.startsWith(prefix) ? new URL(link.slice(prefix.length), root) : new URL(link, source)
        const heading = decodeURIComponent(target.hash.slice(1))
        target.hash = ''
        const body = await readFile(target, 'utf8')
        if (heading) {
          const anchors = extractAnchors(body)
          assert.ok(anchors.includes(heading), `${folder + file} → ${link} (missing #${heading})`)
        }
      }
    }
  }
})

test('Builder and Analytics names stay distinct from machine identifiers and generated projects exclude comparisons', async () => {
  for (const path of ['START.md', 'README.md', 'README.zh-CN.md', 'template/AGENTS.md', 'template/README.md',
    'template/src/routes/__root.tsx', 'template/src/routes/index.tsx', 'template/src/routes/studio.tsx',
    'template/src/studio/ui.tsx', 'template/src/media/http.ts', 'modules/commerce/src/commerce/directory.js',
    'scripts/create.mjs', '.github/workflows/release.yml']) {
    const text = await read(path)
    assert.ok(text.includes('A7s Builder'), path)
    assert.doesNotMatch(text, /a7S\b/, path)
    if (path.startsWith('template/') || path.startsWith('modules/')) {
      assert.doesNotMatch(text, /Supastarter|MakerKit|TurboStarter|ShipAny|ShipFast/i, path)
    }
  }
  for (const path of ['template/src/admin/copy.ts', 'template/src/server.ts', 'template/src/i18n/en.ts', 'scripts/growth/tags.mjs']) {
    assert.ok((await read(path)).includes('A7s Analytics'), path)
  }
  assert.equal(JSON.parse(await read('package.json')).name, '@a7s-ai/a7s-builder')
  assert.equal((await read('.github/workflows/release.yml')).match(/--title "A7s Builder \$TAG"/g)?.length, 6)
})

test('START.md says that the vite line printed by cf dev is expected', async () => {
  const line = (await read('START.md')).split('\n').find(text => text.startsWith('- **Without `commerce` installed**'))
  assert.match(line, /`cf dev`, which prints `Delegating to vite dev`; that is normal/)
})
