import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { extractFaviconGlyph, renderFaviconSvg } from './lib/favicon.mjs'
import { checkFirstDraft } from '../template/scripts/first-draft-check.mjs'
import { renderProductVisualSvg, selectProductMotif } from '../template/src/product-config.ts'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@tanstack/react-start' || specifier === '@tanstack/react-start/server') {
      return { url: `stub:${specifier}`, shortCircuit: true }
    }
    try {
      return nextResolve(specifier, context)
    } catch (err) {
      if (!specifier.startsWith('.') && !specifier.startsWith('/')) throw err
      const parentPath = context.parentURL ? fileURLToPath(context.parentURL) : process.cwd()
      const basePath = resolve(dirname(parentPath), specifier)
      for (const cand of [basePath, `${basePath}.ts`, join(basePath, 'index.ts')]) {
        if (existsSync(cand) && statSync(cand).isFile()) {
          return { url: pathToFileURL(cand).href, shortCircuit: true }
        }
      }
      throw err
    }
  },
  load(url, context, nextLoad) {
    if (url === 'stub:@tanstack/react-start') {
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export const createIsomorphicFn = () => { const fn = () => "en"; fn.server = () => fn; fn.client = () => fn; return fn; };',
      }
    }
    if (url === 'stub:@tanstack/react-start/server') {
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export const getRequest = () => new Request("https://example.test/");',
      }
    }
    return nextLoad(url, context)
  },
})

const { buildPageTitle, PAGE_TITLE_KEYS, PAGE_TITLES } = await import('../template/src/page-titles.ts')
const { marketingCopy } = await import('../modules/marketing/src/marketing/i18n.ts')
const { getLegalDocument } = await import('../template/src/legal/content.ts')

const root = fileURLToPath(new URL('../', import.meta.url))
const createScript = fileURLToPath(new URL('./create.mjs', import.meta.url))
const LOCALES = ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']

function runCreate(target, ...args) {
  return execFileSync(process.execPath, [createScript, '--target', target, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

test('UI-13 & ON-16: three distinct product wishes yield distinct configs, dark mode, visuals, owner READMEs, and 0 first-draft residues', async t => {
  const base = await mkdtemp(join(tmpdir(), 'a7s-wish-three-wishes-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  const wishes = [
    {
      slug: 'cafe-poster',
      wish: '咖啡馆海报工具，需要图片海报和营销页',
      config: {
        name: '豆香海报坊',
        tagline: '输入今日特调与活动信息，三秒排出高质感独立咖啡馆海报。',
        audience: '独立咖啡馆主理人',
        primaryAction: '生成今日海报',
        layout: 'studio',
        theme: { preset: 'claude', colorMode: 'light' },
        examples: [
          { tag: '季节限定', title: '桂花燕麦拿铁上新', prompt: '秋季桂花燕麦拿铁回归，手工糖浆配浅烘拼配，杯杯现货 28 元。' },
          { tag: '周末活动', title: '手冲分享会', prompt: '周六下午三点埃塞水洗豆手冲体验，限额 12 位，含伴手礼挂耳包。' },
          { tag: '开业优惠', title: '早安双杯半价', prompt: '工作日早八点至十点美式与拿铁第二杯半价，自带杯再减 5 元。' },
        ],
      },
    },
    {
      slug: 'dev-video-dark',
      wish: '开发者视频工具 dark，需要视频剪辑预览和营销页',
      config: {
        name: 'ClipForge Dev',
        tagline: 'Turn release notes and terminal recordings into crisp dark-mode product demos.',
        audience: 'Developer tools teams',
        primaryAction: 'Render Demo',
        layout: 'studio',
        examples: [
          { tag: 'CLI Release', title: 'v2.4 Streaming Logs', prompt: 'Showcase zero-config log tailing and sub-second search in a 15-second dark demo.' },
          { tag: 'API Launch', title: 'Edge Webhook Replay', prompt: 'Walk through inspecting and replaying failed webhook deliveries from the dashboard.' },
          { tag: 'SDK Update', title: 'Type-Safe Client', prompt: 'Highlight autocomplete, inline docs, and instant local testing for our TypeScript SDK.' },
        ],
      },
    },
    {
      slug: 'kids-storybook',
      wish: '儿童绘本创作与亲子共读工具，免费不用登录',
      config: {
        name: '小星绘本屋',
        tagline: '陪孩子把睡前奇思妙想变成一页页温暖插画故事书。',
        audience: '3-8 岁亲子家庭',
        primaryAction: '翻开新故事',
        layout: 'showcase',
        theme: { preset: 'apple', colorMode: 'light' },
        examples: [
          { tag: '睡前童话', title: '云朵邮差小熊', prompt: '一只背着彩虹邮包的小熊，每晚给森林里的小动物送去晚安信。' },
          { tag: '自然科普', title: '雨滴去旅行', prompt: '跟着一颗小雨滴从大海出发，变成白云、落进花园再回到小溪。' },
          { tag: '习惯养成', title: '刷牙小卫士', prompt: '泡泡骑士和牙刷队长一起打跑藏在甜点里的蛀牙怪兽。' },
        ],
      },
    },
  ]

  const names = new Set()
  const titles = new Set()
  const visuals = new Set()
  const favicons = new Set()

  for (const item of wishes) {
    const dir = join(base, item.slug)
    const briefFile = join(base, `${item.slug}.md`)
    const cfgFile = join(base, `${item.slug}.product.json`)
    await writeFile(briefFile, item.wish)
    await writeFile(cfgFile, JSON.stringify(item.config, null, 2))

    runCreate(dir, '--brief', briefFile, '--product-config', cfgFile)

    const product = JSON.parse(await readFile(join(dir, 'product.config.json'), 'utf8'))
    const site = JSON.parse(await readFile(join(dir, 'site.config.json'), 'utf8'))
    const readmeEn = await readFile(join(dir, 'README.md'), 'utf8')
    const readmeZh = await readFile(join(dir, 'README.zh-CN.md'), 'utf8')
    const favicon = await readFile(join(dir, 'public/favicon.svg'), 'utf8')

    assert.equal(product.name, item.config.name)
    assert.equal(site.seo.siteName, item.config.name)
    assert.equal(site.seo.title, item.config.name)
    assert.equal(site.seo.description, item.config.tagline)

    if (item.slug === 'dev-video-dark') {
      assert.equal(product.theme.colorMode, 'dark', 'dark wish must propagate into product.config.json')
      assert.equal(site.theme.mode, 'dark', 'dark wish must propagate into site.config.json')
    }

    // Owner-oriented README starts with product name, what you have, how to open, and agent prompts
    assert.equal(readmeEn.split('\n')[0], `# ${item.config.name}`)
    assert.match(readmeEn, /## What you have right now/)
    assert.match(readmeEn, /## How to open it locally/)
    assert.match(readmeEn, /## What to tell your Agent next/)
    assert.equal(readmeZh.split('\n')[0], `# ${item.config.name}`)
    assert.match(readmeZh, /## 现在有什么/)
    assert.match(readmeZh, /## 怎么打开/)
    assert.match(readmeZh, /## 接下来对 Agent 说什么/)
    // Keys/deployment must appear after the three opening sections
    assert.ok(readmeZh.indexOf('## 接下来对 Agent 说什么') < readmeZh.indexOf('## 进阶配置与按需查阅'))

    // Zero purple hues in generated favicon
    assert.doesNotMatch(favicon, /purple|violet|indigo|magenta/i)

    const svg = renderProductVisualSvg(product)
    assert.ok(svg.includes(item.config.name))
    assert.doesNotMatch(svg, /purple|violet|indigo|magenta|#[0-9a-f]{6}/i, 'hero visual SVG must use CSS theme vars only')

    names.add(product.name)
    titles.add(site.seo.title)
    visuals.add(svg)
    favicons.add(favicon)

    // Unedited starter homepage MUST fail first-draft:check; unfilled shared legal config is surfaced as a warning until deploy:check
    const beforeEdit = checkFirstDraft(dir)
    assert.equal(beforeEdit.ok, false)
    assert.ok(beforeEdit.issues.some(issue => issue.file === 'src/routes/index.tsx' && issue.location === 'homepage'))
    assert.ok(beforeEdit.warnings.some(issue => issue.file === 'site.config.json' && issue.location === 'legal-config'))

    // After replacing homepage with real product UI, removing unused /studio, and filling shared legal config -> passes with 0 residues
    await writeFile(
      join(dir, 'src/routes/index.tsx'),
      `import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({ component: () => <main><h1>${item.config.name}</h1></main> })\n`,
    )
    if (existsSync(join(dir, 'src/routes/studio.tsx'))) {
      await rm(join(dir, 'src/routes/studio.tsx'))
    }
    const updatedSite = {
      ...site,
      supportEmail: `support@${item.slug}.app`,
      legal: {
        effectiveDate: '2026-12-01',
        operatorName: item.config.name,
        governingJurisdiction: 'Singapore',
      },
    }
    await writeFile(join(dir, 'site.config.json'), JSON.stringify(updatedSite, null, 2) + '\n')

    const report = checkFirstDraft(dir)
    assert.equal(report.ok, true, `${item.slug} unexpected residues: ${JSON.stringify(report.issues)}`)
    assert.equal(report.remaining, 0)
    assert.equal(report.warnings.length, 0)

    const cli = spawnSync(process.execPath, [join(dir, 'scripts/first-draft-check.mjs'), '--json'], {
      cwd: dir,
      encoding: 'utf8',
    })
    assert.equal(cli.status, 0, cli.stderr)
    assert.equal(JSON.parse(cli.stdout).remaining, 0)
  }

  assert.equal(names.size, 3)
  assert.equal(titles.size, 3)
  assert.equal(visuals.size, 3)
  assert.equal(favicons.size, 3)
  assert.ok(typeof selectProductMotif(wishes[0].config) === 'number')
})

test('UI-13: stock unmodified project is flagged by first-draft:check until customized', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-wish-stock-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  runCreate(dir, '--modules', 'image,marketing')
  const report = checkFirstDraft(dir)
  assert.equal(report.ok, false)
  assert.ok(report.remaining > 0)
  assert.ok(report.issues.some(issue => issue.file === 'product.config.json' && issue.location === 'name'))
})

test('UI-19: sample blog posts default to draft: true and changelog contains zero developer jargon across all 8 locales', () => {
  const blogDir = join(root, 'modules/marketing/src/marketing/content/blog')
  const files = readdirSync(blogDir).filter(file => file.endsWith('.md'))
  assert.ok(files.length >= 3)
  for (const file of files) {
    const raw = readFileSync(join(blogDir, file), 'utf8')
    assert.match(raw, /^draft:\s*true\s*$/m, `${file} must default to draft: true`)
  }

  const changelogMd = readFileSync(join(root, 'modules/marketing/src/marketing/content/changelog.md'), 'utf8')
  assert.doesNotMatch(changelogMd, /--add|Cloudflare Workers|TextProvider|pooled container|starter/i)
  assert.equal(changelogMd.match(/^## /gm)?.length, 1, 'changelog.md should keep exactly 1 neutral sample entry')

  for (const locale of LOCALES) {
    const copy = marketingCopy(locale)
    assert.ok(copy.changelog.defaultEntryHeading.length > 0, locale)
    assert.equal(copy.changelog.defaultEntryItems.length, 2, locale)
    const combined = [copy.changelog.title, copy.changelog.subtitle, copy.changelog.defaultEntryHeading, ...copy.changelog.defaultEntryItems].join('\n')
    assert.doesNotMatch(combined, /--add|Cloudflare Workers|TextProvider|starter/i, `${locale} changelog leak`)
  }
  // Chinese changelog renders Chinese, not English
  const zhChangelog = marketingCopy('zh').changelog
  assert.match(zhChangelog.defaultEntryHeading, /[\p{Script=Han}]/u)
  assert.match(zhChangelog.defaultEntryItems.join(''), /[\p{Script=Han}]/u)
})

test('UI-12: favicon generator handles Latin/CJK safely with zero purple, and all routes have unique localized 8-language titles', () => {
  assert.equal(extractFaviconGlyph('咖啡馆海报'), '咖')
  assert.equal(extractFaviconGlyph('clipforge'), 'C')
  assert.equal(extractFaviconGlyph('   '), 'A')
  const zhSvg = renderFaviconSvg({ name: '咖啡馆海报', preset: 'claude', colorMode: 'light' })
  assert.match(zhSvg, />咖<\/text>/)
  assert.doesNotMatch(zhSvg, /purple|violet|indigo|magenta/i)
  assert.ok(existsSync(join(root, 'template/public/favicon.svg')))

  const brand = 'Acme Studio'
  for (const locale of LOCALES) {
    const titles = new Map()
    const register = (routeId, title) => {
      assert.ok(title && title.trim().length > 0, `${locale} ${routeId} empty title`)
      assert.ok(title.includes(brand), `${locale} ${routeId} missing brand suffix: ${title}`)
      assert.notEqual(title, brand, `${locale} ${routeId} must be distinct from homepage title`)
      assert.ok(!titles.has(title), `${locale} duplicate title "${title}" between ${titles.get(title)} and ${routeId}`)
      titles.set(title, routeId)
    }

    // Core + Auth + Account + Admin pages
    for (const key of PAGE_TITLE_KEYS) {
      assert.ok(PAGE_TITLES[locale][key].trim().length > 0)
      register(key, buildPageTitle(key, locale, brand))
    }
    // Marketing pages
    const mkt = marketingCopy(locale)
    register('/landing', `${mkt.nav.landing} · ${brand}`)
    register('/pricing', `${mkt.nav.pricing} · ${brand}`)
    register('/blog', `${mkt.blog.title} · ${brand}`)
    register('/changelog', `${mkt.changelog.title} · ${brand}`)
    register('/waitlist', `${mkt.nav.waitlist} · ${brand}`)
    // Legal pages
    for (const kind of ['privacy', 'terms', 'refund']) {
      register(`/${kind}`, `${getLegalDocument(locale, kind).title} · ${brand}`)
    }
  }
})
