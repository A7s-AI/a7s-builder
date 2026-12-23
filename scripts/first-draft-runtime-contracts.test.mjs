import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { infer, inferWithDiagnostics } from './infer.mjs'
import { deriveProductFromBrief } from './lib/product-config.mjs'
import { checkFirstDraft } from '../template/scripts/first-draft-check.mjs'
import { createSlowStepHeartbeat, findAvailablePort, resolveInspectorPort } from '../template/scripts/dev-ports.mjs'
import {
  canAccessCreditsRoute,
  canAccessRedeemRoute,
  getNeutralAccountCopy,
  resolveAccountBillingSurface,
} from '../modules/commerce/src/commerce/billing/surface-mode.ts'
import { authAccountCopy } from '../modules/commerce/src/commerce/auth/auth-copy.ts'
import { originsMatchForEnvironment } from '../modules/commerce/src/commerce/origin-match.ts'
import { getLegalDocument } from '../template/src/legal/content.ts'
import { resolveSyncedSiteSeo, resolveSyncedSiteTheme } from '../template/src/product-config.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const createScript = join(root, 'scripts/create.mjs')

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function runCreate(args) {
  return spawnSync(process.execPath, [createScript, ...args], {
    cwd: root,
    encoding: 'utf8',
  })
}

test('Intent inference: infer distinguishes member-only/viewing videos from AI video generation, maps deposits/bookings/pay-per-use to commerce, and flags ambiguous video wishes', async t => {
  // 1. Pet boarding booking + deposit -> ask with commerce first (never video)
  for (const wish of [
    '小区宠物寄养预约，宠主选入住和接回日期预约并付定金',
    'Neighborhood pet boarding booking site with 30% deposit',
    '律师合同审查工具，按次收费出具风险提示和修改建议',
    'Legal contract review tool with pay-per-use one-time payment',
    'A monthly sourdough baking subscription club with member-only videos and starter kits',
    '烘焙订阅俱乐部，含会员视频和每月材料包',
    '在线视频课程与录播课，会员付费观看',
  ]) {
    const diag = inferWithDiagnostics(wish)
    assert.equal(diag.commerceDecision, 'ask')
    assert.deepEqual(diag.modules, [])
    assert.ok(!diag.modules.includes('video'))
    assert.match(diag.suggestedCommands[0], /--modules commerce/)
  }

  // 4. Ambiguous generic video site wish -> does NOT guess `video`, returns 2 explicit options
  const zhAmbig = inferWithDiagnostics('我想做一个视频网站')
  assert.ok(!zhAmbig.modules.includes('video'), 'must not guess AI video generator for generic video site')
  assert.equal(zhAmbig.ambiguities.length, 1)
  assert.equal(zhAmbig.ambiguities[0].options.length, 2)
  assert.ok(zhAmbig.ambiguities[0].options.some(o => o.flag.includes('commerce')))
  assert.ok(zhAmbig.ambiguities[0].options.some(o => o.flag.includes('video')))

  const enAmbig = inferWithDiagnostics('Build a video platform for my community')
  assert.ok(!enAmbig.modules.includes('video'))
  assert.equal(enAmbig.ambiguities.length, 1)

  // Verify CLI emits ambiguity notice on stderr and structured ambiguities in JSON stdout
  const base = await mkdtemp(join(tmpdir(), 'a7s-first-draft-ambig-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const briefPath = join(base, 'wish.md')
  await writeFile(briefPath, '我想做一个视频网站')
  const planRes = runCreate(['--target', join(base, 'app'), '--brief', briefPath, '--plan'])
  assert.equal(planRes.status, 0, planRes.stderr)
  const plan = JSON.parse(planRes.stdout)
  assert.ok(Array.isArray(plan.ambiguities) && plan.ambiguities.length === 1)
  assert.match(planRes.stderr, /歧义提示/)
  assert.match(planRes.stderr, /--modules commerce/)
  assert.match(planRes.stderr, /--modules video/)
})

test('CLI brief-only generation: --brief-only generation embeds original wish, custom title/favicon, uses frozen-lockfile in next steps, and --add prints owner renamed product name', async t => {
  const base = await mkdtemp(join(tmpdir(), 'a7s-first-draft-brief-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  const briefPath = join(base, 'pet-wish.md')
  const wishText = '小区宠物寄养「邻里寄养」，宠主按日期预约家庭寄养并付三成定金。'
  await writeFile(briefPath, wishText)

  const derived = deriveProductFromBrief(wishText)
  assert.equal(derived.name, '邻里寄养')
  assert.ok(derived.brief.includes('付三成定金'))

  const dir = join(base, 'pet-app')
  const created = runCreate(['--target', dir, '--modules', 'commerce', '--brief', briefPath])
  assert.equal(created.status, 0, created.stderr)
  assert.match(created.stderr, /pnpm install --frozen-lockfile/)

  const product = JSON.parse(await readFile(join(dir, 'product.config.json'), 'utf8'))
  const site = JSON.parse(await readFile(join(dir, 'site.config.json'), 'utf8'))
  const favicon = await readFile(join(dir, 'public/favicon.svg'), 'utf8')
  assert.equal(product.name, '邻里寄养')
  assert.equal(product.brief, wishText)
  assert.equal(site.seo.title, '邻里寄养')
  assert.match(favicon, /<title>邻里寄养<\/title>/)
  assert.match(favicon, />邻<\/text>/)
  assert.doesNotMatch(favicon, /Launch Studio/)

  // Non-media commerce app omits src/routes/studio.tsx and strips it from routeTree.gen.ts
  assert.equal(existsSync(join(dir, 'src/routes/studio.tsx')), false)
  const routeTree = await readFile(join(dir, 'src/routeTree.gen.ts'), 'utf8')
  assert.doesNotMatch(routeTree, /routes\/studio/)

  // Owner renames product and adds marketing -> CLI prints renamed product name and keeps custom home + .dev.vars
  const customHome = "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({ component: () => <main>邻里寄养首页</main> })\n"
  await writeFile(join(dir, 'src/routes/index.tsx'), customHome)
  product.name = '暖爪邻里寄养'
  await writeFile(join(dir, 'product.config.json'), JSON.stringify(product, null, 2) + '\n')
  const devVarsHash = sha256(await readFile(join(dir, '.dev.vars')))

  const added = runCreate(['--target', dir, '--add', 'marketing'])
  assert.equal(added.status, 0, added.stderr)
  assert.match(added.stderr, /已更新项目：暖爪邻里寄养/)
  assert.doesNotMatch(added.stderr, /已更新项目：Launch Studio/)
  assert.equal(await readFile(join(dir, 'src/routes/index.tsx'), 'utf8'), customHome)
  assert.equal(sha256(await readFile(join(dir, '.dev.vars'))), devVarsHash)
})

test('First-draft check: first-draft:check catches stock dark-L favicon, leftover /studio, stale READMEs, and unlocalized 404, while non-media omits /studio and media marks /studio noindex', async t => {
  const base = await mkdtemp(join(tmpdir(), 'a7s-first-draft-check-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  // 1. Non-media commerce project omits /studio
  const nonMediaDir = join(base, 'non-media')
  assert.equal(runCreate(['--target', nonMediaDir, '--modules', 'commerce']).status, 0)
  assert.equal(existsSync(join(nonMediaDir, 'src/routes/studio.tsx')), false)

  // 2. Media project generates /studio with noindex: true and keeps /studio out of sitemap & llms.txt
  const mediaDir = join(base, 'media-app')
  const cfgPath = join(base, 'cfg.json')
  await writeFile(
    cfgPath,
    JSON.stringify({
      name: '条款镜',
      tagline: '上传合同文本，按次审查并标出风险条款与修改建议。',
      audience: '中小团队与法务顾问',
      primaryAction: '开始审查合同',
      examples: [
        { tag: '租赁合同', title: '商铺租约审查', prompt: '检查违约金与免责条款风险。' },
        { tag: '外包协议', title: '研发外包合同', prompt: '核对知识产权归属与验收标准。' },
        { tag: '保密协议', title: '双向 NDA', prompt: '排查竞业与违约赔偿上限。' },
      ],
      theme: { preset: 'ibm', colorMode: 'light' },
    }),
  )
  assert.equal(runCreate(['--target', mediaDir, '--modules', 'image', '--product-config', cfgPath]).status, 0)
  assert.equal(existsSync(join(mediaDir, 'src/routes/studio.tsx')), true)
  const studioRoute = await readFile(join(mediaDir, 'src/routes/studio.tsx'), 'utf8')
  assert.match(studioRoute, /noindex:\s*studioNoIndex/)
  const serverSource = await readFile(join(mediaDir, 'src/server.ts'), 'utf8')
  assert.match(serverSource, /\.\.\.\(!createdAtLeastV170 \? \[\{ path: '\/studio'/, 'server.ts must omit /studio from sitemap.xml on >= 1.7.0 sites while keeping legacy compatibility')
  assert.match(serverSource, /\.\.\.\(!createdAtLeastV170 \? \[\{ title: 'Studio', path: '\/studio'/, 'server.ts must omit /studio from llms.txt on >= 1.7.0 sites while keeping legacy compatibility')

  // Unedited starter homepage MUST be caught before shipping first draft; unfilled shared legal config is surfaced as warning until deploy:check
  const unedited = checkFirstDraft(mediaDir)
  assert.equal(unedited.ok, false)
  assert.ok(unedited.issues.some(i => i.file === 'src/routes/index.tsx' && i.location === 'homepage'))
  assert.ok(unedited.warnings.some(i => i.file === 'site.config.json' && i.location === 'legal-config'))

  // Replace legal placeholders and customize homepage while leaving stock /studio -> catches leftover /studio!
  await writeFile(
    join(mediaDir, 'src/legal/content.ts'),
    "export const legalUi = { zh: { privacy: '隐私政策', terms: '服务条款', refund: '退款政策' } }\nexport function getLegalDocument() { return { title: '条款', subtitle: '条款镜', templateNotice: '', effectiveLabel: '2026-12-01', sections: [] } }\n",
  )
  await writeFile(
    join(mediaDir, 'src/routes/index.tsx'),
    "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({ component: () => <main>条款镜首页</main> })\n",
  )
  const badStudio = checkFirstDraft(mediaDir)
  assert.ok(badStudio.issues.some(i => i.file === 'src/routes/studio.tsx'))

  // Removing unused /studio produces a clean 0-residue first draft
  await rm(join(mediaDir, 'src/routes/studio.tsx'))
  assert.equal(checkFirstDraft(mediaDir).ok, true)

  // Inject stock dark-L Launch Studio favicon -> MUST be caught (never false 0!)
  const stockFavicon = await readFile(join(root, 'template/public/favicon.svg'), 'utf8')
  await writeFile(join(mediaDir, 'public/favicon.svg'), stockFavicon)
  const badFav = checkFirstDraft(mediaDir)
  assert.equal(badFav.ok, false)
  assert.ok(badFav.issues.some(i => i.file === 'public/favicon.svg'))

  // Inject leftover Launch Studio in README.zh-CN.md -> MUST be caught!
  await writeFile(join(mediaDir, 'README.zh-CN.md'), '# 条款镜\n\n仍残留 Launch Studio 说明。\n')
  const badReadme = checkFirstDraft(mediaDir)
  assert.ok(badReadme.issues.some(i => i.file === 'README.zh-CN.md'))

  // Localized 404 page in template __root.tsx renders Chinese "页面未找到"
  const rootRoute = await readFile(join(mediaDir, 'src/routes/__root.tsx'), 'utf8')
  assert.match(rootRoute, /页面未找到/)
  assert.match(rootRoute, /返回首页/)

  // Non-media project README must NOT instruct users to edit nonexistent src/routes/studio.tsx
  const nonMediaReadmeEn = await readFile(join(nonMediaDir, 'README.md'), 'utf8')
  const nonMediaReadmeZh = await readFile(join(nonMediaDir, 'README.zh-CN.md'), 'utf8')
  assert.ok(!nonMediaReadmeEn.includes('src/routes/studio.tsx'))
  assert.ok(!nonMediaReadmeZh.includes('src/routes/studio.tsx'))
})

test('Account billing surface: account billing surface hides credits & subscriptions when unconfigured, and sign-in copy removes hardcoded credit jargon across all 8 locales', () => {
  // Booking / pay-per-use site with empty catalog and 0 credits -> hide both credits and subscriptions
  assert.deepEqual(
    resolveAccountBillingSurface({ products: [], orders: [], units: 0, subscriptions: [] }),
    { showCredits: false, showSubscriptions: false },
  )
  // One-time feature purchase only -> hide both credits and subscriptions
  assert.deepEqual(
    resolveAccountBillingSurface({ products: [{ kind: 'feature', units: 0 }], orders: [], units: 0, subscriptions: [] }),
    { showCredits: false, showSubscriptions: false },
  )
  // Subscription club without credit packs -> show subscriptions, hide credits
  assert.deepEqual(
    resolveAccountBillingSurface({ products: [{ kind: 'subscription', units: 0 }], orders: [], units: 0, subscriptions: [] }),
    { showCredits: false, showSubscriptions: true },
  )
  // Credit pack product or active positive balance -> show credits
  assert.deepEqual(
    resolveAccountBillingSurface({ products: [{ kind: 'pack', units: 100 }], orders: [], units: 0, subscriptions: [] }),
    { showCredits: true, showSubscriptions: false },
  )
  assert.deepEqual(
    resolveAccountBillingSurface({ products: [], orders: [], units: 42, subscriptions: [] }),
    { showCredits: true, showSubscriptions: false },
  )

  // Direct route guards: /account/credits follows surface; /account/redeem follows canRedeem alone
  const noCreditsSurface = resolveAccountBillingSurface({ products: [], orders: [], units: 0, subscriptions: [] })
  assert.equal(canAccessCreditsRoute(noCreditsSurface), false)
  assert.equal(canAccessRedeemRoute({ canRedeem: true, surface: noCreditsSurface }), true)
  const creditsSurface = resolveAccountBillingSurface({ products: [{ kind: 'pack', units: 50 }], orders: [], units: 0, subscriptions: [] })
  assert.equal(canAccessCreditsRoute(creditsSurface), true)
  assert.equal(canAccessRedeemRoute({ canRedeem: true, surface: creditsSurface }), true)
  assert.equal(canAccessRedeemRoute({ canRedeem: false, surface: creditsSurface }), false)

  // Neutral orders title across locales contains no "套餐" / "Plans"
  assert.equal(getNeutralAccountCopy('zh').navOrders, '订单记录')
  assert.equal(getNeutralAccountCopy('en').navOrders, 'Orders')

  // Sign-in subtitle across all 8 locales must not hardcode credits/积分余额
  for (const [lang, copy] of Object.entries(authAccountCopy)) {
    assert.doesNotMatch(copy.signInSubtitle, /credits|积分|クレジット|크레딧|crédits|créditos/i, `${lang} signInSubtitle leaked credits`)
  }
})

test('First-draft UI consistency: product/site sync, raw brief isolation, neutral non-commerce refund, and SiteHeader 360px truncation', async () => {
  // 1. Editing product.config.json updates runtime siteSeo even when site.config.json already held an older custom title
  const syncedSeo = resolveSyncedSiteSeo(
    { siteName: 'Old Name', title: 'Old Name', description: 'Old description' },
    { name: 'New Studio Name', tagline: 'Fresh tagline for customers' },
    false,
  )
  assert.equal(syncedSeo.siteName, 'New Studio Name')
  assert.equal(syncedSeo.title, 'New Studio Name')
  assert.equal(syncedSeo.description, 'Fresh tagline for customers')

  // Raw brief text is never copied into public SEO description
  const briefGuardedSeo = resolveSyncedSiteSeo(
    { siteName: 'PhotoDrop', title: 'PhotoDrop', description: 'Clean public description' },
    { name: 'PhotoDrop', tagline: '不要登录不要视频的看图工具', brief: '不要登录不要视频的看图工具' },
    false,
  )
  assert.equal(briefGuardedSeo.description, 'Clean public description')

  const syncedTheme = resolveSyncedSiteTheme(
    { preset: 'vercel', mode: 'system' },
    { theme: { preset: 'claude', colorMode: 'dark' } },
    false,
  )
  assert.equal(syncedTheme.preset, 'claude')
  assert.equal(syncedTheme.mode, 'dark')

  // 2. Neutral refund policy when commerce is NOT installed contains zero subscription/credit-pack wording
  for (const lang of ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']) {
    const doc = getLegalDocument(lang, 'refund', { brandName: 'Acme Tool', hasCommerce: false })
    const fullText = [doc.title, doc.subtitle, ...doc.sections.flatMap(s => [s.heading, ...s.paragraphs])].join('\n')
    assert.doesNotMatch(fullText, /credit pack|subscriptions?|积分包|订阅|预占积分/i, `${lang} neutral refund leaked commerce terms`)
    assert.ok(!doc.subtitle.includes('[Your Product Name]') && !doc.subtitle.includes('[你的产品名称]'))
  }

  // 3. SiteHeader enforces min-w-0 truncate on brand name to prevent 360px horizontal overflow
  const headerSrc = await readFile(join(root, 'template/src/components/site/SiteHeader.tsx'), 'utf8')
  assert.match(headerSrc, /min-w-0 truncate font-display/)
  assert.match(headerSrc, /max-w-\[calc\(100vw-8\.5rem\)\]/)
})

test('Dev port and heartbeat: inspector port resolver avoids occupied 9229 and slow-step heartbeat warns after silence threshold', async t => {
  // Occupy an ephemeral port to verify real TCP bind avoidance
  const blocker = createServer()
  await new Promise(resolve => blocker.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => blocker.close(resolve)))
  const occupiedPort = blocker.address().port

  const nextPort = await findAvailablePort({ startPort: occupiedPort, host: '127.0.0.1', maxAttempts: 10 })
  assert.notEqual(nextPort, occupiedPort)
  assert.ok(nextPort > occupiedPort)

  const resolved = await resolveInspectorPort({ env: {}, startPort: occupiedPort })
  assert.equal(resolved.port, nextPort)
  assert.equal(resolved.reassigned, true)

  // Verify slow-step heartbeat triggers clear bilingual warning on silence
  const warnings = []
  const hb = createSlowStepHeartbeat({
    label: 'Applying local D1 migrations',
    thresholdMs: 80,
    intervalMs: 80,
    onSlow: msg => warnings.push(msg),
  })
  await new Promise(resolve => setTimeout(resolve, 140))
  hb.stop()
  assert.ok(warnings.length >= 1, 'expected slow-step heartbeat warning')
  assert.match(warnings[0], /Applying local D1 migrations/)
  assert.match(warnings[0], /SQLite/)
})

test('Documentation alignment: START.md reconciles all documentation-vs-reality mismatches', async () => {
  const start = await readFile(join(root, 'START.md'), 'utf8')
  // Doc-1: CLI reference documents --product-config and --theme
  assert.match(start, /`--product-config <json\\?\|path>`/)
  assert.match(start, /`--theme <preset\\?\|mode>`/)
  // Doc-2 & Doc-3: Mandatory Product Customization Rule lists product.config.json, favicon, both READMEs, /studio, and first-draft:check
  const custSection = start.split('### Mandatory Product Customization Rule')[1]?.split('### Free Product Advisor')[0] ?? ''
  for (const token of ['product.config.json', 'public/favicon.svg', 'README.md', 'README.zh-CN.md', 'src/routes/studio.tsx', 'pnpm run first-draft:check']) {
    assert.ok(custSection.includes(token), `Mandatory Product Customization Rule missing ${token}`)
  }
  // Doc-5: Section 5 distinguishes base/commerce preview from launch-assistant/media sample buttons
  const sec5 = start.split('## 5. ')[1]?.split('## 6. ')[0] ?? ''
  assert.match(sec5, /Base or `commerce`-only apps/)
  assert.match(sec5, /`launch-assistant` \/ `media` preset apps/)
  // Doc-6: Checklist no longer contradicts Section 6 by demanding all generated app CSS vars start with --a7s-*
  assert.doesNotMatch(start, /All custom CSS variables start with `--a7s-\*`/)
  assert.match(start, /generated product styles are free to define their own semantic CSS variables/)
})

test('Local loopback origin matching: localhost and 127.0.0.1 match on the same port in local test mode only, never in live/https mode', () => {
  assert.equal(originsMatchForEnvironment('http://127.0.0.1:5173', 'http://127.0.0.1:5173', 'test'), true)
  assert.equal(originsMatchForEnvironment('http://127.0.0.1:5173', 'http://localhost:5173', 'test'), true)
  assert.equal(originsMatchForEnvironment('http://localhost:5173', 'http://127.0.0.1:5173', 'test'), true)
  // Different ports must NEVER match
  assert.equal(originsMatchForEnvironment('http://127.0.0.1:5173', 'http://localhost:5174', 'test'), false)
  // Live mode / HTTPS must stay strictly exact
  assert.equal(originsMatchForEnvironment('http://127.0.0.1:5173', 'http://localhost:5173', 'live'), false)
  assert.equal(originsMatchForEnvironment('https://example.com', 'https://other.example.com', 'live'), false)
  assert.equal(originsMatchForEnvironment('https://example.com', 'https://example.com', 'live'), true)
})
