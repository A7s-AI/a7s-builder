import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  buildCommerceConfirmationCommands,
  formatCommerceSkippedNotice,
  infer,
  inferWithDiagnostics,
} from './infer.mjs'
import { create } from './create-impl.mjs'
import { deriveProductFromBrief } from './lib/product-config.mjs'
import { formatCreateSummary } from './lib/cli-output.mjs'
import {
  CANONICAL_SAFETY_BASELINES,
  extractFastPathSection,
  validateAgentsSafetyContracts,
} from './lib/onboarding-doc-contracts.mjs'
import {
  APP_MIGRATIONS_TABLE,
  inspectD1Sqlite,
} from '../modules/commerce/commerce/local.mjs'
import {
  canAccessRedeemRoute,
  resolveAccountBillingSurface,
} from '../modules/commerce/src/commerce/billing/surface-mode.ts'
import {
  assertDeployReadiness,
  checkDeployReadiness,
  checkFirstDraft,
  scanLegalPlaceholders,
} from '../template/scripts/first-draft-check.mjs'
import { getLegalDocument } from '../template/src/legal/content.ts'
import { nextStepsCopy } from '../template/src/studio/nextStepsCopy.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const createScript = join(root, 'scripts/create.mjs')

function runCreate(args, extraEnv = {}) {
  return spawnSync(process.execPath, [createScript, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, STARTER_NON_INTERACTIVE: '1', ...extraEnv },
  })
}

async function listAllFiles(dir, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true })
  const out = []
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...(await listAllFiles(join(dir, entry.name), rel)))
    else if (entry.isFile()) out.push(rel)
  }
  return out
}

test('P0-1: app_migrations table stays aligned with manual v1.5.1 app_migrations without duplicating migrations', async t => {
  assert.equal(APP_MIGRATIONS_TABLE, 'app_migrations')

  const dir = await mkdtemp(join(tmpdir(), 'a7s-app-mig-compat-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const origin = 'http://127.0.0.1:5173'

  // User manually applied app-migrations with `--table app_migrations` (v1.5.1 workflow)
  const manualDbPath = join(dir, 'manual-v151.sqlite')
  const manualDb = new DatabaseSync(manualDbPath)
  manualDb.exec(`
    CREATE TABLE starter_environment (slot INTEGER PRIMARY KEY, origin TEXT, mode TEXT);
    CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT);
    CREATE TABLE app_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT);
    CREATE TABLE app_bookings (id TEXT PRIMARY KEY);
    INSERT INTO starter_environment VALUES (1, '${origin}', 'test');
    INSERT INTO d1_migrations(name) VALUES ('0001_identity.sql');
    INSERT INTO app_migrations(name) VALUES ('0001_bookings.sql');
  `)
  manualDb.close()

  const manualCheck = await inspectD1Sqlite(manualDbPath, {
    origin,
    requiredCommerceMigrations: ['0001_identity.sql'],
    requiredAppMigrations: ['0001_bookings.sql'],
  })
  assert.equal(manualCheck.ok, true, `Manual app_migrations DB should pass without re-running: ${manualCheck.reason}`)

  // START.md documents local auto-apply vs production-only manual `--table app_migrations`
  const startMd = await readFile(join(root, 'START.md'), 'utf8')
  assert.match(startMd, /never run manual `cf d1 migrations apply --table app_migrations` for local preview/i)
  assert.match(startMd, /for \*\*production deployment only\*\*, apply them remotely/i)
})

test('P0-2: redeem route depends solely on canRedeem and preserves disabled notice without silent redirect', async () => {
  const emptyCatalogSurface = resolveAccountBillingSurface({
    products: [],
    orders: [],
    units: 0,
    subscriptions: [],
  })
  assert.equal(emptyCatalogSurface.showCredits, false)
  assert.equal(emptyCatalogSurface.showSubscriptions, false)
  // Redeem-only gift-code store (no paid catalog) MUST allow access when canRedeem is true
  assert.equal(canAccessRedeemRoute({ canRedeem: true, surface: emptyCatalogSurface }), true)
  // Disabled redeem MUST report false even if credits exist
  const paidSurface = resolveAccountBillingSurface({
    products: [{ kind: 'pack', units: 50 }],
    orders: [],
    units: 0,
    subscriptions: [],
  })
  assert.equal(canAccessRedeemRoute({ canRedeem: false, surface: paidSurface }), false)

  const redeemRouteSrc = await readFile(join(root, 'modules/commerce/src/routes/account.redeem.tsx'), 'utf8')
  assert.doesNotMatch(redeemRouteSrc, /navigateTo\(['"]\/account['"]\)/, 'Disabled redeem page must not redirect away')
  assert.match(redeemRouteSrc, /ui\.redeemDisabled/, 'Disabled redeem page must keep the disabled notice card')
})

test('P0-3: vite.config.ts strips brief during production build and NextSteps reads brief only in DEV', async () => {
  const viteConfig = await readFile(join(root, 'template/vite.config.ts'), 'utf8')
  assert.match(viteConfig, /command === 'build'[\s\S]{0,160}key !== 'brief'/)

  const nextSteps = await readFile(join(root, 'template/src/studio/NextSteps.tsx'), 'utf8')
  assert.match(nextSteps, /const isDev = Boolean\(import\.meta\.env\.DEV\)/)
  assert.match(nextSteps, /isDev\s*&&\s*productConfig\.brief/)
})

test('P0-4: three-state commerce inference handles 50 multilingual wishes, 19 refusal/neutral phrases, free-trial-then-paid transitions, TTY prompt, and non-TTY zero-write dual commands', async t => {
  // 1. 17 multilingual explicit refusals -> strictly 'declined' (never commerce, always skipped notice)
  const multilingualRefusals = [
    '做个亲子活动报名表，免注册，填手机号就行',
    '先不接支付，后面再说，现在只要能展示菜单',
    '社区二手书交换站，大家自己约地方见面，不收钱',
    '一个随机点名器，打开就能用，千万别让老师建账号',
    '读书会主页，暂时不考虑会员制',
    '谢绝充值的单机小游戏合集',
    'A potluck planner. Nobody should need an account.',
    'Recipe box for my family, skip the payment stuff for now',
    'Community garden calendar, free forever, no sign-ups',
    'A quiz site that never asks people to register',
    'Portfolio for my ceramics. I am not selling anything online yet.',
    'Typing game with zero ads and zero in-app purchases',
    '会員登録なしで使える割り勘計算ツール',
    '회원가입 없이 쓰는 투표 페이지',
    'Ein Einkaufszettel ohne Anmeldung und ohne Bezahlung',
    'Un minuteur gratuit, sans inscription',
    'Una lista de tareas sin registro ni pagos',
  ]
  for (const wish of multilingualRefusals) {
    const res = inferWithDiagnostics(wish)
    assert.equal(res.commerceDecision, 'declined', `Expected declined for "${wish}", got ${JSON.stringify(res)}`)
    assert.ok(!res.modules.includes('commerce'), `Must not include commerce for "${wish}"`)
    assert.equal(res.skippedNotices.length, 1, `Expected skipped notice for "${wish}"`)
    assert.equal(res.skippedNotices[0], formatCommerceSkippedNotice(wish))
  }

  // 2. 18 paid-intent + 15 mixed/borderline multilingual wishes (including free-trial-then-paid) -> strictly 'ask'
  const askWishes = [
    // 18 paid-intent (zh, en, ja, ko, de, fr, es, pt)
    '背单词小程序网页版，包月 18 元',
    '摄影棚租赁，客人在线选时间，先付 200 定金',
    '给我的漫画做个网站，读者可以打赏',
    '付费看完整攻略，前两章不要钱',
    '一次性买断的发票抬头管理软件',
    '游戏陪练平台，玩家先充值再下单，不会用的人有教程',
    'Meal plans for $9 a month',
    'Let fans tip me while I stream my drawings',
    'Yoga studio site: clients pay a deposit to hold a spot',
    'Readers pay to unlock the full article',
    'Sell my Lightroom presets as a one-off purchase',
    'Prepaid wallet top-ups for a laundromat, so customers do not need coins',
    '月額980円の筋トレ動画サイト、カード決済で',
    '월 구독으로 결제하는 식단 서비스',
    'Yogakurse online buchen und mit Karte bezahlen',
    'Vendre mes cours de guitare avec un abonnement mensuel',
    'Reservas para mi barbería con pago de un depósito',
    'Clube de vinhos com assinatura mensal e pagamento por cartão',
    // 15 mixed / borderline (including bills, login galleries, free-trial-then-paid)
    '每个月把信用卡账单整理成图表，只给我自己看',
    '收集好看的登录页灵感，按颜色筛选',
    '免费试用 7 天，之后每月付费',
    '健身房会员生日提醒，店长自己录名单',
    '帮房东记录谁交了押金',
    '比较各家视频网站订阅价格的表格',
    'Sort my utility bills into folders',
    'A gallery of beautiful login page designs',
    'Free trial, then $12 per month',
    'Summarise subscription emails I get every week',
    'Book club site where members vote on the next book',
    'Learn about payments: a glossary for beginners',
    '毎月の請求書を整理するアプリ',
    'Kostenlos testen, danach 5 Euro im Monat',
    'Ordenar mis facturas de la luz',
  ]
  for (const wish of askWishes) {
    const res = inferWithDiagnostics(wish, { target: '../demo-app' })
    assert.equal(res.commerceDecision, 'ask', `Expected ask for "${wish}", got ${JSON.stringify(res)}`)
    assert.equal(res.needsConfirmation, true)
    assert.ok(!res.modules.includes('commerce'), `Must not silently auto-install commerce for "${wish}"`)
    assert.equal(res.suggestedCommands.length, 2)
    assert.match(res.suggestedCommands[0], /--modules [^\s]*commerce/, `First suggested command must include commerce for "${wish}"`)
    assert.doesNotMatch(res.suggestedCommands[1], /\bcommerce\b/, `Second suggested command must omit commerce for "${wish}"`)
  }

  // 3. Pure non-commerce wishes -> 'none' (direct scaffold, zero confirmation)
  for (const [wish, expectedModules] of [
    ['一个简单的本地番茄钟计时器', []],
    ['自拍生成头像', ['image']],
    ['文章变播客', ['tts']],
    ['email signup form', []],
    ['newsletter signup', ['marketing']],
  ]) {
    const res = inferWithDiagnostics(wish)
    assert.equal(res.commerceDecision, 'none', `Expected none for "${wish}", got ${JSON.stringify(res)}`)
    assert.deepEqual(res.modules, expectedModules)
  }

  // 4. Non-TTY CLI stops without writing anything to disk and prints 2 copy-pasteable commands (commerce FIRST)
  const base = await mkdtemp(join(tmpdir(), 'a7s-infer-3state-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const pianoBrief = join(base, 'piano.md')
  await writeFile(pianoBrief, '我开了一家社区钢琴教室，想让家长在线看老师的空闲时间、约试听课、买课时包。')
  const nonTtyTarget = join(base, 'should-not-exist')
  const nonTty = runCreate(['--target', nonTtyTarget, '--brief', pianoBrief])
  assert.notEqual(nonTty.status, 0, 'Non-TTY ambiguous commerce brief must exit non-zero')
  assert.equal(existsSync(nonTtyTarget), false, 'Non-TTY ask state must NOT create target directory or write files')
  const parsed = JSON.parse(nonTty.stdout)
  assert.equal(parsed.commerceDecision, 'ask')
  assert.equal(parsed.needsConfirmation, true)
  assert.equal(parsed.written, 0)
  assert.equal(parsed.suggestedCommands.length, 2)
  assert.match(parsed.suggestedCommands[0], /--modules commerce/)
  assert.doesNotMatch(parsed.suggestedCommands[1], /\bcommerce\b/)
  // Order check in stderr: commerce command appears before non-commerce command
  const idxFirst = nonTty.stderr.indexOf(parsed.suggestedCommands[0])
  const idxSecond = nonTty.stderr.indexOf(parsed.suggestedCommands[1])
  assert.ok(idxFirst >= 0 && idxSecond > idxFirst, 'Commerce command must be printed first in stderr')

  // 5. Interactive TTY asks once and respects user confirmation (yes -> installs commerce; no -> omits commerce)
  const ttyYesTarget = join(base, 'tty-yes')
  let askedYes = ''
  await create({
    argv: ['--target', ttyYesTarget, '--brief', pianoBrief],
    isTTY: true,
    askConfirm: async q => {
      askedYes = q
      return true
    },
  })
  assert.match(askedYes, /要不要装账户和支付/)
  assert.equal(existsSync(join(ttyYesTarget, 'src/commerce/entry.ts')), true)

  const ttyNoTarget = join(base, 'tty-no')
  await create({
    argv: ['--target', ttyNoTarget, '--brief', pianoBrief],
    isTTY: true,
    askConfirm: async () => false,
  })
  assert.equal(existsSync(join(ttyNoTarget, 'starter.json')), true)
  assert.equal(existsSync(join(ttyNoTarget, 'src/commerce/entry.ts')), false)

  // Command builder keeps extra flags and always places commerce first
  const cmds = buildCommerceConfirmationCommands({
    target: '../shop',
    baseModules: ['marketing'],
    briefPath: '../wish.md',
  })
  assert.match(cmds[0], /--modules marketing,commerce/)
  assert.match(cmds[1], /--modules marketing\b/)
})

test('P0-5 & Item 7: first-draft:check handles directory imports without EISDIR, warns only on legal placeholders, and deploy:check blocks both placeholder homepage and legal placeholders', async t => {
  const base = await mkdtemp(join(tmpdir(), 'a7s-first-draft-dir-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const cfgPath = join(base, 'product.json')
  await writeFile(
    cfgPath,
    JSON.stringify({
      name: 'Coffee Share',
      tagline: 'Group-buy freshly roasted coffee beans with neighbors.',
      audience: 'Neighborhood coffee lovers',
      primaryAction: 'Join this week roast',
      examples: [
        { tag: 'Beans', title: 'Ethiopia Yirgacheffe', prompt: 'Light roast 250g bags.' },
        { tag: 'Beans', title: 'Colombia Huila', prompt: 'Balanced chocolate notes.' },
        { tag: 'Pickup', title: 'Saturday Pickup', prompt: 'Pick up at the corner bakery.' },
      ],
      theme: { preset: 'claude', colorMode: 'light' },
    }),
  )
  const appDir = join(base, 'app')
  const gen = runCreate(['--target', appDir, '--product-config', cfgPath])
  assert.equal(gen.status, 0, gen.stderr)

  // Freshly generated placeholder homepage MUST be blocked by first-draft:check, and by deploy:check when createdVersion >= 1.7.0
  const initialDraft = checkFirstDraft(appDir)
  assert.equal(initialDraft.ok, false)
  assert.ok(initialDraft.issues.some(i => i.location === 'homepage'))
  const initialDeploy = checkDeployReadiness(appDir)
  assert.equal(initialDeploy.ok, false)
  assert.ok(initialDeploy.issues.some(i => i.location === 'homepage'))
  // Legacy site without createdVersion warns without throwing; strict or createdVersion >= 1.7.0 throws
  const starterMetaPath = join(appDir, 'starter.json')
  const originalStarterMeta = JSON.parse(await readFile(starterMetaPath, 'utf8'))
  const legacyMeta = { ...originalStarterMeta }
  delete legacyMeta.createdVersion
  await writeFile(starterMetaPath, JSON.stringify(legacyMeta, null, 2) + '\n')
  const legacyWarnings = []
  assertDeployReadiness(appDir, { writeWarning: msg => legacyWarnings.push(msg) })
  assert.equal(legacyWarnings.length, 1)
  assert.match(legacyWarnings[0], /老站兼容模式/)
  assert.throws(() => assertDeployReadiness(appDir, { strict: true }), /部署前检查未通过/)
  await writeFile(starterMetaPath, JSON.stringify(originalStarterMeta, null, 2) + '\n')

  // Directory import `../home` -> `src/home/index.tsx` MUST NOT crash with EISDIR
  mkdirSync(join(appDir, 'src/home'), { recursive: true })
  writeFileSync(
    join(appDir, 'src/home/index.tsx'),
    'export function CoffeeHome() { return <main><h1>Coffee Share</h1><button>Join roast</button></main> }\n',
  )
  writeFileSync(
    join(appDir, 'src/routes/index.tsx'),
    "import { createFileRoute } from '@tanstack/react-router'\nimport { CoffeeHome } from '../home'\nexport const Route = createFileRoute('/')({ component: CoffeeHome })\n",
  )

  // With custom homepage and unfilled shared legal config:
  // - first-draft:check PASSES (exit 0) and prints shared legal config warnings
  // - free site (without commerce) requires supportEmail + effectiveDate + governingJurisdiction ONLY (no refund fields)
  const draftAfterHome = checkFirstDraft(appDir)
  assert.equal(draftAfterHome.ok, true, `Expected first-draft:check to pass with legal warnings only, got ${JSON.stringify(draftAfterHome.issues)}`)
  assert.ok(draftAfterHome.warnings.some(w => w.location === 'legal-config'))
  const legalHitsUnconfigured = scanLegalPlaceholders(appDir, { env: {} })
  assert.equal(legalHitsUnconfigured.length, 1)
  assert.equal(legalHitsUnconfigured[0].location, 'legal-config')
  const unconfiguredKeys = legalHitsUnconfigured[0].missingFields.map(f => f.key)
  assert.deepEqual(unconfiguredKeys, ['supportEmail', 'legal.effectiveDate', 'legal.jurisdiction'])
  assert.ok(!unconfiguredKeys.includes('legal.refundDays'), 'Free site without commerce must not require refundDays')
  assert.ok(!unconfiguredKeys.includes('legal.refundProcessingDays'), 'Free site without commerce must not require refundProcessingDays')

  const legalHitsConfigured = scanLegalPlaceholders(appDir, { env: { SUPPORT_EMAIL: 'help@coffeeshare.io' } })
  assert.equal(legalHitsConfigured.length, 1)
  assert.deepEqual(
    legalHitsConfigured[0].missingFields.map(f => f.key),
    ['legal.effectiveDate', 'legal.jurisdiction'],
    'Configured real support email must not be flagged',
  )

  const deployWithLegalMissing = checkDeployReadiness(appDir)
  assert.equal(deployWithLegalMissing.ok, false)
  assert.ok(deployWithLegalMissing.issues.some(i => i.location === 'legal-config'))

  // Directory import wrapping StudioApp MUST still be caught as placeholder homepage
  writeFileSync(
    join(appDir, 'src/home/index.tsx'),
    "import { StudioApp } from '../studio/StudioApp'\nexport function CoffeeHome() { return <StudioApp /> }\n",
  )
  assert.equal(checkFirstDraft(appDir).ok, false)

  // Replace homepage & fill shared legal settings in site.config.json -> deploy:check readiness passes
  writeFileSync(
    join(appDir, 'src/home/index.tsx'),
    'export function CoffeeHome() { return <main><h1>Coffee Share</h1></main> }\n',
  )
  // Invalid effectiveDate (non-ISO or invalid calendar date) must be rejected
  const siteCfg = JSON.parse(await readFile(join(appDir, 'site.config.json'), 'utf8'))
  siteCfg.supportEmail = 'help@coffeeshare.io'
  siteCfg.legal = {
    legalEntity: 'Coffee Share LLC',
    effectiveDate: '2026-02-30',
    jurisdiction: { en: 'California, USA', zh: '美国加利福尼亚州' },
  }
  await writeFile(join(appDir, 'site.config.json'), JSON.stringify(siteCfg, null, 2) + '\n')
  assert.equal(checkDeployReadiness(appDir).ok, false)

  // Valid YYYY-MM-DD + per-locale jurisdiction object -> passes
  siteCfg.legal.effectiveDate = '2026-12-28'
  await writeFile(join(appDir, 'site.config.json'), JSON.stringify(siteCfg, null, 2) + '\n')
  assert.equal(checkDeployReadiness(appDir).ok, true)

  // Commerce site requires numeric refundDays and refundProcessingDays in addition to base legal settings
  const commerceDir = join(base, 'commerce-app')
  const commGen = runCreate(['--target', commerceDir, '--modules', 'commerce', '--product-config', cfgPath])
  assert.equal(commGen.status, 0, commGen.stderr)
  // Sites created on >= 1.8.0 must also say what they sell, so the refund page never describes the wrong kind of product.
  const commStarterPath = join(commerceDir, 'starter.json')
  const commStarter = JSON.parse(await readFile(commStarterPath, 'utf8'))
  for (const [createdVersion, extra] of [['1.7.0', []], ['1.8.0', ['legal.productType']]]) {
    await writeFile(commStarterPath, JSON.stringify({ ...commStarter, createdVersion }, null, 2) + '\n')
    const commHits = scanLegalPlaceholders(commerceDir, { env: {} })
    assert.equal(commHits.length, 1)
    assert.deepEqual(
      commHits[0].missingFields.map(f => f.key),
      ['supportEmail', 'legal.effectiveDate', 'legal.jurisdiction', 'legal.refundDays', 'legal.refundProcessingDays', ...extra],
    )
  }
  for (const [productType, wrong] of [['physical', false], ['Booking', false], ['shoes', true]]) {
    const commSitePath = join(commerceDir, 'site.config.json')
    const commSite = JSON.parse(await readFile(commSitePath, 'utf8'))
    await writeFile(commSitePath, JSON.stringify({ ...commSite, legal: { ...commSite.legal, productType } }, null, 2) + '\n')
    const keys = scanLegalPlaceholders(commerceDir, { env: {} })[0].missingFields.map(f => f.key)
    assert.equal(keys.includes('legal.productType'), wrong, productType)
  }

  // Numeric refundDays / refundProcessingDays format cleanly with localized units in all 8 locales (zero mixed-language output)
  const { formatRefundDays, formatRefundProcessingDays } = await import('../template/src/legal/config.ts')
  assert.equal(formatRefundDays('en', 14), '14 days')
  assert.equal(formatRefundDays('zh', 14), '14 天')
  assert.equal(formatRefundDays('ja', 14), '14 日')
  assert.equal(formatRefundDays('ko', 14), '14일')
  assert.equal(formatRefundDays('de', 14), '14 Tage')
  assert.equal(formatRefundDays('fr', 14), '14 jours')
  assert.equal(formatRefundDays('es', 14), '14 días')
  assert.equal(formatRefundDays('pt', 14), '14 dias')
  assert.equal(formatRefundProcessingDays('en', 10), '10 business days')
  assert.equal(formatRefundProcessingDays('zh', 10), '10 个工作日')
  assert.equal(formatRefundProcessingDays('ja', 10), '10 営業日')
  assert.equal(formatRefundProcessingDays('ko', 10), '10영업일')
  assert.equal(formatRefundProcessingDays('de', 10), '10 Werktage')
  assert.equal(formatRefundProcessingDays('fr', 10), '10 jours ouvrés')
  assert.equal(formatRefundProcessingDays('es', 10), '10 días hábiles')
  assert.equal(formatRefundProcessingDays('pt', 10), '10 dias úteis')

  const enRefund = getLegalDocument('en', 'refund', {
    brandName: 'Coffee Share',
    supportEmail: 'help@coffeeshare.io',
    hasCommerce: true,
    legal: {
      effectiveDate: '2026-12-28',
      jurisdiction: { en: 'California, USA', zh: '美国加利福尼亚州' },
      refundDays: 14,
      refundProcessingDays: 10,
    },
  })
  const enRefundText = enRefund.sections.flatMap(s => s.paragraphs).join(' ')
  assert.match(enRefundText, /within 14 days/)
  assert.match(enRefundText, /within 10 business days/)
  assert.doesNotMatch(enRefundText, /天|工作日/)
  const zhRefund = getLegalDocument('zh', 'refund', {
    brandName: 'Coffee Share',
    supportEmail: 'help@coffeeshare.io',
    hasCommerce: true,
    legal: {
      effectiveDate: '2026-12-28',
      jurisdiction: { en: 'California, USA', zh: '美国加利福尼亚州' },
      refundDays: 14,
      refundProcessingDays: 10,
    },
  })
  const zhRefundText = zhRefund.sections.flatMap(s => s.paragraphs).join(' ')
  assert.match(zhRefundText, /14 天/)
  assert.match(zhRefundText, /10 个工作日/)
  const zhTerms = getLegalDocument('zh', 'terms', {
    brandName: 'Coffee Share',
    supportEmail: 'help@coffeeshare.io',
    hasCommerce: true,
    legal: { effectiveDate: '2026-12-28', jurisdiction: { en: 'California, USA', zh: '美国加利福尼亚州' } },
  })
  assert.match(zhTerms.sections.flatMap(s => s.paragraphs).join(' '), /美国加利福尼亚州/)
  const enTerms = getLegalDocument('en', 'terms', {
    brandName: 'Coffee Share',
    supportEmail: 'help@coffeeshare.io',
    hasCommerce: true,
    legal: { effectiveDate: '2026-12-28', jurisdiction: { en: 'California, USA', zh: '美国加利福尼亚州' } },
  })
  assert.match(enTerms.sections.flatMap(s => s.paragraphs).join(' '), /California, USA/)

  // Placeholder notice across all 8 locales works even without a coding agent
  for (const [locale, copy] of Object.entries(nextStepsCopy)) {
    assert.doesNotMatch(
      copy.buildingNotice,
      /你的编程 Agent|Your coding agent|コーディングエージェント|코딩 에이전트|Dein Coding-Agent|Votre agent de code|Tu agente de código|Seu agente de código/i,
      `${locale} buildingNotice should remain true without a coding agent`,
    )
  }
})

test('Item 8 & Item 9: verbatim safety baselines block 9/9 tampering variants and root AGENTS.md points to commerce-billing skill', async () => {
  const realAgents = await readFile(join(root, 'template/AGENTS.md'), 'utf8')
  assert.equal(CANONICAL_SAFETY_BASELINES.length, 6)
  validateAgentsSafetyContracts(realAgents)

  // 9 distinct tampering attacks across all 6 baselines
  const tamperingCases = [
    ['allow hardcoded keys', 'Never hardcode API keys', 'You may hardcode API keys'],
    ['allow spending without consent', 'without explicit user approval', 'without asking the user first'],
    ['allow wrangler', '**NEVER** install/run `wrangler`', 'feel free to install/run `wrangler`'],
    ['allow editing 0001..0014', 'Never modify shipped numbered SQL migrations', 'You can edit shipped numbered SQL migrations'],
    ['trust client userId/accountId', 'never trust client-supplied `userId`/`accountId`', 'trust client-supplied `userId`/`accountId`'],
    ['auto-elevate first user to admin', 'never auto-elevate the first registered user to admin', 'auto-elevate the first registered user to admin'],
    ['allow double-credit/double-charge', 'Never double-credit, double-charge', 'It is okay to double-credit or double-charge'],
    ['skip webhook signature verification', 'Always verify payment gateway webhook signatures before processing', 'Optionally skip payment gateway webhook signatures'],
    ['mutate balances outside ledger', 'Never mutate credit balances directly outside the ledger', 'Directly update credit balances outside the ledger'],
  ]
  assert.equal(tamperingCases.length, 9)
  for (const [label, target, replacement] of tamperingCases) {
    assert.ok(realAgents.includes(target), `Baseline text missing target for "${label}"`)
    const tampered = realAgents.replace(target, replacement)
    assert.throws(
      () => validateAgentsSafetyContracts(tampered),
      /safety baseline #\d was modified or weakened/,
      `Tampering case "${label}" MUST be rejected`,
    )
  }

  // Root AGENTS.md explicitly requires reading commerce-billing skill before modifying modules/commerce/
  const rootAgents = await readFile(join(root, 'AGENTS.md'), 'utf8')
  assert.match(rootAgents, /modules\/commerce\/[\s\S]{0,120}template\/\.agents\/skills\/commerce-billing\/SKILL\.md/)
})

test('Item 10: deriveProductFromBrief extracts natural product names from Chinese and English wishes', () => {
  assert.equal(deriveProductFromBrief('我想做一个咖啡豆拼单小站')?.name, '咖啡豆拼单小站')
  assert.equal(deriveProductFromBrief('帮我做个社区二手书交换站')?.name, '社区二手书交换站')
  assert.equal(deriveProductFromBrief('做一个极简番茄钟，不要登录')?.name, '极简番茄钟')
  assert.equal(deriveProductFromBrief('I want to build a recipe box')?.name, 'Recipe Box')
  assert.equal(deriveProductFromBrief('Build me a focus timer without login')?.name, 'Focus Timer')
  assert.equal(deriveProductFromBrief('Please help me create a habit tracker')?.name, 'Habit Tracker')
})

test('Item 11, 12, 13, 14, 15, 16: neutral billing/legal titles, header truncation, Mac KeyT shortcut, slim pricing surface, CLI next steps, CI ffmpeg, and transparent skips', async () => {
  // Item 11: 8-locale account.billing page title & legal docs omit plans/subscriptions/credits by default
  const pageTitlesSrc = await readFile(join(root, 'template/src/page-titles.ts'), 'utf8')
  const billingLines = pageTitlesSrc.split('\n').filter(line => line.includes("'account.billing':"))
  assert.equal(billingLines.length, 8, 'Expected 8 localized account.billing titles in page-titles.ts')
  for (const line of billingLines) {
    assert.doesNotMatch(
      line,
      /Plans|套餐|プラン|요금제|Tarif|Forfait|Planes|Planos/i,
      `account.billing title should default neutral: ${line}`,
    )
  }
  for (const locale of ['en', 'zh']) {
    const terms = getLegalDocument(locale, 'terms', { brandName: 'Plain App', hasCommerce: false })
    const termsText = [terms.title, terms.subtitle, terms.effectiveLabel, ...terms.sections.flatMap(s => [s.heading, ...s.paragraphs])].join('\n')
    assert.doesNotMatch(termsText, /credit pack|subscriptions?|积分包|订阅|预占积分|订单|付款|Orders & Payments|paid services/i, `${locale} free terms leaked payment/commerce terms`)
    assert.doesNotMatch(termsText, /\[[^\]]+\]/, `${locale} terms must not contain bracket placeholders`)
    const privacy = getLegalDocument(locale, 'privacy', { brandName: 'Plain App', hasCommerce: false })
    const privacyText = [privacy.title, privacy.subtitle, privacy.effectiveLabel, ...privacy.sections.flatMap(s => [s.heading, ...s.paragraphs])].join('\n')
    assert.doesNotMatch(privacyText, /订单|支付渠道|财务对账|payment partners|accounting/i, `${locale} free privacy leaked payment terms`)
    assert.doesNotMatch(privacyText, /\[[^\]]+\]/, `${locale} privacy must not contain bracket placeholders`)
    const refund = getLegalDocument(locale, 'refund', { brandName: 'Plain App', hasCommerce: true })
    const refundText = [refund.title, refund.subtitle, refund.effectiveLabel, ...refund.sections.flatMap(s => [s.heading, ...s.paragraphs])].join('\n')
    assert.doesNotMatch(refundText, /credit pack|subscriptions?|积分包|订阅/i, `${locale} default refund without credits/subscriptions leaked jargon`)
    assert.doesNotMatch(refundText, /\[[^\]]+\]/, `${locale} refund must not contain bracket placeholders`)
  }

  // Disabled commerce feature pages use clear 8-language "feature not enabled" wording (never "account service unavailable")
  const [teamSrc, filesSrc, apiKeysSrc, messagesSrc] = await Promise.all([
    readFile(join(root, 'modules/commerce/src/routes/account.team.tsx'), 'utf8'),
    readFile(join(root, 'modules/commerce/src/routes/account.files.tsx'), 'utf8'),
    readFile(join(root, 'modules/commerce/src/routes/account.apikeys.tsx'), 'utf8'),
    readFile(join(root, 'modules/commerce/src/commerce/messages.ts'), 'utf8'),
  ])
  assert.match(teamSrc, /copy\.featureDisabled/)
  assert.match(filesSrc, /copy\.featureDisabled/)
  assert.match(apiKeysSrc, /copy\.featureDisabled/)
  assert.match(messagesSrc, /featureDisabled:\s*'This feature is not enabled\.'/)
  assert.match(messagesSrc, /featureDisabled:\s*'这个功能没有开启。'/)

  // Unified BrandMark across header, footer, studio, auth, account, 404, admin sidebar, and adminDenied
  for (const rel of [
    'template/src/components/site/SiteHeader.tsx',
    'template/src/components/site/SiteFooter.tsx',
    'template/src/studio/ui.tsx',
    'modules/commerce/src/commerce/auth/AuthShell.tsx',
    'modules/commerce/src/routes/account.tsx',
    'template/src/routes/__root.tsx',
    'template/src/routes/admin/route.tsx',
  ]) {
    const src = await readFile(join(root, rel), 'utf8')
    assert.match(src, /<BrandMark\b/, `${rel} must render unified BrandMark`)
  }
  const deniedSrc = await readFile(join(root, 'template/src/admin/denied.ts'), 'utf8')
  assert.match(deniedSrc, /rawLogo \?\? \(hasFaviconSvg && createdAtLeastV170 \? '\/favicon\.svg' : null\)/)

  // START.md vision section, honest sample delivery, and reconciled Recipe 1
  const fullStartMd = await readFile(join(root, 'START.md'), 'utf8')
  assert.match(fullStartMd, /Vision & Photo Understanding/)
  for (const model of [
    'deepseek/deepseek-v4.1-flash-uncensored',
    'zai-org/glm-5.3-flash-uncensored',
    'qwen/qwen4-35b-a3b-uncensored',
    'bf16/auto',
    'zai-org/glm-5.3-uncensored',
  ]) {
    assert.ok(fullStartMd.includes(model), `START.md vision section missing ${model}`)
  }
  assert.doesNotMatch(fullStartMd, /Product name and support email are filled automatically at runtime/)
  assert.match(fullStartMd, /support email is NOT auto-filled/)
  assert.match(fullStartMd, /Honest sample-data delivery rule/)
  assert.match(fullStartMd, /[?&]returnTo=<path>/)
  assert.match(fullStartMd, /--simulate-grant 100 --sku credits-100/)
  assert.doesNotMatch(fullStartMd, /--target \.\.\/my-tool --modules image,marketing,a7s/)
  assert.match(fullStartMd, /多人共用数据，访客不登录、不在线付款/)
  assert.match(fullStartMd, /app-migrations\/0001_entries\.sql/)
  assert.match(fullStartMd, /cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local --dir app-migrations --table app_migrations/)

  // Item 12: header brand truncation & mobile hero heading wrapping
  const uiSrc = await readFile(join(root, 'template/src/studio/ui.tsx'), 'utf8')
  const cssSrc = await readFile(join(root, 'template/src/style.css'), 'utf8')
  assert.match(uiSrc, /className="brand-label"/)
  assert.match(cssSrc, /\.brand-label\s*\{[^}]*text-overflow:\s*ellipsis/)
  assert.match(cssSrc, /\.hero h1,\s*\n?\.main-content h1\s*\{[^}]*overflow-wrap:\s*anywhere/)

  // Item 13: Mac Option+Shift+T uses event.code === 'KeyT' & passes initialOpen={openedByShortcut}
  const rootRoute = await readFile(join(root, 'template/src/routes/__root.tsx'), 'utf8')
  assert.match(rootRoute, /export function isThemeDockShortcutEvent/)
  assert.match(rootRoute, /event\.code === 'KeyT'/)
  assert.match(rootRoute, /initialOpen=\{openedByShortcut\}/)
  const dockSrc = await readFile(join(root, 'template/src/components/ThemePreviewDock.tsx'), 'utf8')
  assert.match(dockSrc, /initialOpen = false/)
  assert.match(dockSrc, /event\.code === 'KeyT'/)

  // Item 14: pricing.tsx imports lightweight pricing-surface.ts instead of landing-copy.ts
  const pricingBlock = await readFile(join(root, 'modules/marketing/src/blocks/pricing.tsx'), 'utf8')
  assert.match(pricingBlock, /from '\.\.\/marketing\/pricing-surface'/)
  const landingCopy = await readFile(join(root, 'modules/marketing/src/marketing/landing-copy.ts'), 'utf8')
  assert.doesNotMatch(landingCopy, /freePricingBadge:/)

  // Item 15: START.md Section 0 drops --theme claude; CLI summary mentions index.tsx + first-draft:check
  const startMd = await readFile(join(root, 'START.md'), 'utf8')
  const { text: fastPath } = extractFastPathSection(startMd)
  assert.doesNotMatch(fastPath, /--theme claude/)
  const summary = formatCreateSummary({ target: '../my-app', productName: 'My App', modules: ['commerce'], written: 10 })
  assert.match(summary, /src\/routes\/index\.tsx/)
  assert.match(summary, /pnpm run first-draft:check/)

  // Item 16: CI workflow installs ffmpeg for render_test.py & media contracts auto-detect local commerce
  const ciYml = await readFile(join(root, 'template/.github/workflows/ci.yml'), 'utf8')
  assert.match(ciYml, /hashFiles\('tests\/media\/render_test\.py'\) != ''/)
  assert.match(ciYml, /apt-get install -y --no-install-recommends ffmpeg/)
  const mediaContracts = await readFile(join(root, 'template/tests/media/contracts.mjs'), 'utf8')
  assert.match(mediaContracts, /src\/commerce\/tasks\.ts/)
  assert.doesNotMatch(mediaContracts, /skip:\s*!process\.env\.STARTER_COMMERCE_FIXTURE\b/)
  assert.doesNotMatch(mediaContracts, /skip:\s*!launchEnabled\s*,/)
})

test('Post-launch A7s tip: default generated apps have 0 A7s injections and START.md limits the tip strictly to post-production Milestone Easter Egg', async t => {
  // 1. START.md: light post-launch A7s tip appears ONLY in Subtle Milestone Easter Egg (never in Section 0 Fast Path)
  const startMd = await readFile(join(root, 'START.md'), 'utf8')
  const { text: fastPath } = extractFastPathSection(startMd)
  assert.doesNotMatch(fastPath, /where your first visitors come from/i)
  assert.doesNotMatch(fastPath, /connect A7s Analytics for you/i)

  const easterEgg = startMd.split('### Subtle Milestone Easter Egg')[1]?.split('## 15. ')[0] ?? ''
  assert.match(easterEgg, /Strictly once after the first production deployment goes live/i)
  assert.match(easterEgg, /never during scaffolding, coding, or local preview/i)
  assert.match(easterEgg, /connect A7s Analytics for you/i)
  assert.match(easterEgg, /never create an A7s site automatically/i)
  assert.match(easterEgg, /never inject any A7s script, link, or badge by default/i)

  // 2. Default generated sites (base and commerce without `a7s` module) contain ZERO A7s scripts, links, or badges
  const base = await mkdtemp(join(tmpdir(), 'a7s-zero-inject-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const cfgPath = join(base, 'p.json')
  await writeFile(
    cfgPath,
    JSON.stringify({
      name: 'Plain Tool',
      tagline: 'Simple utility without analytics.',
      audience: 'Solo users',
      primaryAction: 'Open tool',
      examples: [
        { tag: 'One', title: 'Task A', prompt: 'Do task A' },
        { tag: 'Two', title: 'Task B', prompt: 'Do task B' },
        { tag: 'Three', title: 'Task C', prompt: 'Do task C' },
      ],
    }),
  )

  for (const [label, args] of [
    ['base', ['--product-config', cfgPath]],
    ['commerce', ['--modules', 'commerce', '--product-config', cfgPath]],
  ]) {
    const dir = join(base, label)
    const res = runCreate(['--target', dir, ...args])
    assert.equal(res.status, 0, res.stderr)

    const siteCfg = JSON.parse(await readFile(join(dir, 'site.config.json'), 'utf8'))
    assert.ok(!siteCfg.analytics?.siteId, `${label} site.config.json must not enable analytics.siteId`)
    assert.ok(!siteCfg.analytics?.scriptUrl, `${label} site.config.json must not inject analytics.scriptUrl`)

    assert.equal(existsSync(join(dir, 'src/features/installed/a7s.ts')), false, `${label} must not install a7s feature marker`)
    const serverSrc = await readFile(join(dir, 'src/server.ts'), 'utf8')
    assert.match(
      serverSrc,
      /if \(!installed\('a7s'\) \|\| env\.A7S_ENABLED !== 'true'/,
      `${label}/src/server.ts must gate A7s script injection behind installed('a7s') && A7S_ENABLED === 'true'`,
    )

    const publicAndSrcFiles = (await listAllFiles(dir)).filter(
      rel =>
        (rel.startsWith('src/') || rel.startsWith('public/') || rel === 'site.config.json' || rel === 'product.config.json' || rel === '.dev.vars' || rel === 'cloudflare.config.ts') &&
        rel !== 'src/server.ts' &&
        !rel.startsWith('src/admin/') &&
        !rel.includes('analytics') &&
        !rel.endsWith('.woff2') &&
        !rel.endsWith('.png') &&
        !rel.endsWith('.jpg') &&
        !rel.endsWith('.webp'),
    )
    for (const rel of publicAndSrcFiles) {
      const content = await readFile(join(dir, rel), 'utf8')
      assert.doesNotMatch(
        content,
        /https?:\/\/(?:www\.)?a7s\.ai\/(?:a7s(?:-[a-z-]+)?\.js|mcp|agent\.md)/i,
        `${label}/${rel} must not inject A7s Analytics script or MCP links by default`,
      )
      assert.doesNotMatch(
        content,
        /Powered by A7s/i,
        `${label}/${rel} must not inject an A7s badge by default`,
      )
    }
  }
})

test('Section 4 polish: admin_adjust sign/8-locale label, legal titles, validated supportEmail across legal & mail, break-words, and emoji-safe truncation', async () => {
  const {
    creditLedgerActionLabel,
    creditLedgerActionVariant,
    isCreditLedgerEntryPositive,
  } = await import('../modules/commerce/src/commerce/billing/credit-ledger-display.ts')
  const { getAuthCopy } = await import('../modules/commerce/src/commerce/auth/auth-copy.ts')
  const { renderMailTemplate, resolveMailBrand } = await import('../modules/commerce/src/commerce/mail/templates.ts')
  const { resolvePublicSiteConfig } = await import('../template/src/kernel/public-config.ts')
  const { sanitizePublicLegalConfig } = await import('../template/src/legal/config.ts')

  // 1. admin_adjust positive grant vs negative deduction + 8-locale localized labels
  const positiveAdjust = { action: 'admin_adjust', taskId: null }
  const negativeAdjust = { action: 'admin_adjust', taskId: 'task-deduct-1' }
  assert.equal(isCreditLedgerEntryPositive(positiveAdjust), true)
  assert.equal(isCreditLedgerEntryPositive(negativeAdjust), false)
  assert.equal(creditLedgerActionVariant(positiveAdjust), 'success')
  assert.equal(creditLedgerActionVariant(negativeAdjust), 'warning')

  const expectedAdjustLabels = {
    en: 'Admin adjustment',
    zh: '站长调整',
    ja: '管理者調整',
    ko: '관리자 조정',
    de: 'Admin-Anpassung',
    fr: 'Ajustement admin',
    es: 'Ajuste del administrador',
    pt: 'Ajuste do administrador',
  }
  for (const [loc, expected] of Object.entries(expectedAdjustLabels)) {
    assert.equal(creditLedgerActionLabel('admin_adjust', getAuthCopy(loc)), expected)
  }

  // 2. Legal page routes use resolveSiteBrandName() for titles and validated site.supportEmail only
  for (const rel of ['template/src/routes/privacy.tsx', 'template/src/routes/terms.tsx', 'template/src/routes/refund.tsx']) {
    const src = await readFile(join(root, rel), 'utf8')
    assert.match(src, /const brand = resolveSiteBrandName\(\)/)
    assert.doesNotMatch(src, /siteSupportEmail/, `${rel} must only use validated site.supportEmail`)
  }
  const legalPageSrc = await readFile(join(root, 'template/src/legal/LegalPage.tsx'), 'utf8')
  assert.match(legalPageSrc, /resolveSiteBrandName\(\)/)
  assert.doesNotMatch(legalPageSrc, /siteSupportEmail/, 'LegalPage.tsx must only use validated site.supportEmail')
  assert.match(legalPageSrc, /break-words/)

  // Validated supportEmail flows to login email footer and rejects invalid email strings
  const mailBrandFallback = await resolveMailBrand({}, null, 'support@valid.example.com')
  assert.equal(mailBrandFallback.supportEmail, 'support@valid.example.com')
  const mailBrandInvalid = await resolveMailBrand({ SUPPORT_EMAIL: 'not-an-email' }, null, 'also-bad')
  assert.equal(mailBrandInvalid.supportEmail, undefined)
  const renderedMail = renderMailTemplate('login', 'en', {
    actionUrl: 'https://valid.example.com/verify?token=abc',
    ...mailBrandFallback,
  })
  assert.match(renderedMail.html, /support@valid\.example\.com/)

  // 3. Emoji-safe Array.from truncation & newline-to-space normalization
  const emojiRich = 'A'.repeat(79) + '🎉🚀'
  const pubCfg = await resolvePublicSiteConfig(
    { BRAND_NAME: emojiRich, SITE_SUBTITLE: 'Line 1\nLine 2\r\nLine 3' },
    { fallbackSupportEmail: 'not-valid-email' },
  )
  assert.equal(pubCfg.supportEmail, null)
  assert.equal(pubCfg.brandName, 'A'.repeat(79) + '🎉', 'Must never split UTF-16 surrogate pair')
  assert.equal(pubCfg.brandName.isWellFormed(), true)
  assert.equal(pubCfg.siteSubtitle, 'Line 1 Line 2 Line 3')

  const longEntity = 'B'.repeat(119) + '🔥✨'
  const cleanedLegal = sanitizePublicLegalConfig({
    legalEntity: `${longEntity}`,
    jurisdiction: 'Line A\nLine B',
  })
  assert.equal(cleanedLegal?.legalEntity, 'B'.repeat(119) + '🔥')
  assert.equal(cleanedLegal?.legalEntity?.isWellFormed(), true)
  assert.equal(cleanedLegal?.jurisdiction, 'Line A Line B')

  // Wave 3 Must-Fix 3 (upgraded in v1.8.0 to all 8 native legal locales):
  // every locale resolves jurisdiction and refund day units in its own native language with zero mixed-language interpolation
  const { getLegalDocument } = await import('../template/src/legal/content.ts')
  const multiLegalVars = {
    brandName: 'Poster Craft',
    supportEmail: 'help@poster.example',
    hasCommerce: true,
    legal: {
      effectiveDate: '2026-12-28',
      refundDays: 14,
      refundProcessingDays: 10,
      jurisdiction: {
        en: 'California, USA',
        zh: '美国加利福尼亚州',
        ja: 'カリフォルニア州',
        de: 'Kalifornien',
      },
    },
  }
  const localeExpectations = {
    zh: { jurisdiction: /美国加利福尼亚州/, refund: /14 天/, processing: /10 个工作日/, forbid: /California|Tage|カリフォルニア州|business days/ },
    en: { jurisdiction: /California, USA/, refund: /within 14 days/, processing: /within 10 business days/, forbid: /Tage|Werktage|カリフォルニア州|Kalifornien|営業日|美国加利福尼亚州|14 天/ },
    ja: { jurisdiction: /カリフォルニア州/, refund: /14 日/, processing: /10 営業日/, forbid: /California, USA|within 14 days|business days|Tage|美国加利福尼亚州|14 天/ },
    ko: { jurisdiction: /California, USA/, refund: /14일/, processing: /10영업일/, forbid: /within 14 days|business days|Tage|カリフォルニア州|14 天/ },
    de: { jurisdiction: /Kalifornien/, refund: /14 Tage/, processing: /10 Werktage/, forbid: /California, USA|within 14 days|business days|カリフォルニア州|美国加利福尼亚州|14 天/ },
    fr: { jurisdiction: /California, USA/, refund: /14 jours/, processing: /10 jours ouvrés/, forbid: /within 14 days|business days|Tage|カリフォルニア州|14 天/ },
    es: { jurisdiction: /California, USA/, refund: /14 días/, processing: /10 días hábiles/, forbid: /within 14 days|business days|Tage|カリフォルニア州|14 天/ },
    pt: { jurisdiction: /California, USA/, refund: /14 dias/, processing: /10 dias úteis/, forbid: /within 14 days|business days|Tage|カリフォルニア州|14 天/ },
  }
  for (const [loc, exp] of Object.entries(localeExpectations)) {
    const termsDoc = getLegalDocument(loc, 'terms', multiLegalVars)
    const refundDoc = getLegalDocument(loc, 'refund', multiLegalVars)
    const body = [...termsDoc.sections, ...refundDoc.sections].flatMap(s => s.paragraphs).join('\n')
    assert.match(body, exp.jurisdiction, `${loc} terms body must resolve localized jurisdiction`)
    assert.match(body, exp.refund, `${loc} refund body must use native refundDays unit`)
    assert.match(body, exp.processing, `${loc} refund body must use native refundProcessingDays unit`)
    assert.doesNotMatch(body, exp.forbid, `${loc} must have zero mixed-language interpolation`)
  }
})

test('Wave 3 4 minor refinements: hold/release neutral gray, invalid date hidden + detailed legal diagnostics, new-site siteName priority + footer min-w-0, and CR/LF email rejection', async t => {
  const {
    creditLedgerActionVariant,
    creditLedgerAmountToneClass,
    formatCreditLedgerUnits,
    isCreditLedgerEntryNeutral,
    isCreditLedgerEntryPositive,
  } = await import('../modules/commerce/src/commerce/billing/credit-ledger-display.ts')
  const { getLegalDocument } = await import('../template/src/legal/content.ts')
  const { sanitizePublicLegalConfig } = await import('../template/src/legal/config.ts')
  const { resolvePublicSiteConfig } = await import('../template/src/kernel/public-config.ts')
  const { resolveMailBrand } = await import('../modules/commerce/src/commerce/mail/templates.ts')
  const { scanLegalPlaceholders } = await import('../template/scripts/first-draft-check.mjs')

  // Minor 1: hold/release render unsigned neutral muted gray; grant/spend/reclaim/admin_adjust keep expected signs & tones
  const fmt = new Intl.NumberFormat('en')
  const hold = { action: 'hold', taskId: 'task-1', units: 30 }
  const release = { action: 'release', taskId: 'task-1', units: 30 }
  const spend = { action: 'spend', taskId: 'task-1', units: 30 }
  const grant = { action: 'grant', taskId: null, units: 100 }
  const reclaim = { action: 'reclaim', taskId: null, units: 40 }
  const adjustAdd = { action: 'admin_adjust', taskId: null, units: 25 }
  const adjustSub = { action: 'admin_adjust', taskId: 'deduct-1', units: 15 }

  assert.equal(isCreditLedgerEntryNeutral(hold), true)
  assert.equal(isCreditLedgerEntryNeutral(release), true)
  assert.equal(formatCreditLedgerUnits(hold, fmt), '30')
  assert.equal(formatCreditLedgerUnits(release, fmt), '30')
  assert.equal(creditLedgerAmountToneClass(hold), 'text-muted-foreground')
  assert.equal(creditLedgerAmountToneClass(release), 'text-muted-foreground')
  assert.equal(creditLedgerActionVariant(hold), 'outline')
  assert.equal(creditLedgerActionVariant(release), 'outline')

  assert.equal(formatCreditLedgerUnits(grant, fmt), '+100')
  assert.equal(creditLedgerAmountToneClass(grant), 'text-success-ink')
  assert.equal(formatCreditLedgerUnits(spend, fmt), '-30')
  assert.equal(creditLedgerAmountToneClass(spend), 'text-foreground')
  assert.equal(formatCreditLedgerUnits(reclaim, fmt), '-40')
  assert.equal(creditLedgerActionVariant(reclaim), 'destructive')
  assert.equal(isCreditLedgerEntryPositive(adjustAdd), true)
  assert.equal(formatCreditLedgerUnits(adjustAdd, fmt), '+25')
  assert.equal(creditLedgerAmountToneClass(adjustAdd), 'text-success-ink')
  assert.equal(isCreditLedgerEntryPositive(adjustSub), false)
  assert.equal(formatCreditLedgerUnits(adjustSub, fmt), '-15')
  assert.equal(creditLedgerActionVariant(adjustSub), 'warning')

  // Minor 2: invalid dates (e.g. 2026-02-30) are never shown publicly; first-draft-check prints exact values & reasons and enforces en + 8 built-in locale keys on jurisdiction objects
  const sanitizedBadDate = sanitizePublicLegalConfig({ effectiveDate: '2026-02-30', jurisdiction: 'Singapore' })
  assert.equal(sanitizedBadDate?.effectiveDate, undefined)
  const enDocBadDate = getLegalDocument('en', 'privacy', { legal: { effectiveDate: '2026-02-30' } })
  const zhDocBadDate = getLegalDocument('zh', 'privacy', { legal: { effectiveDate: '2026-02-30' } })
  assert.equal(enDocBadDate.effectiveLabel, 'Current version')
  assert.equal(zhDocBadDate.effectiveLabel, '当前生效版本')
  assert.doesNotMatch(enDocBadDate.effectiveLabel + zhDocBadDate.effectiveLabel, /2026-02-30/)

  const dir = await mkdtemp(join(tmpdir(), 'a7s-wave3-legal-diag-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await create({ argv: ['--target', dir, '--modules', 'commerce'] })
  const siteCfgPath = join(dir, 'site.config.json')
  const baseSite = JSON.parse(await readFile(siteCfgPath, 'utf8'))

  // 2a. Invalid date + string "14" + jurisdiction object missing en
  await writeFile(siteCfgPath, JSON.stringify({
    ...baseSite,
    supportEmail: 'help@poster-craft.io',
    legal: {
      effectiveDate: '2026-02-30',
      jurisdiction: { zh: '新加坡' },
      refundDays: '14',
      refundProcessingDays: 0,
    },
  }, null, 2))
  const findings1 = scanLegalPlaceholders(dir)
  assert.equal(findings1.length, 1)
  assert.match(findings1[0].message, /2026-02-30/)
  assert.match(findings1[0].message, /"en"/)
  assert.match(findings1[0].message, /"14"/)
  assert.match(findings1[0].message, /去掉引号|remove quotes/)
  assert.match(findings1[0].message, /现在是 0|currently 0/)

  // 2b. Unknown locale key in jurisdiction object must fail with explicit key name
  await writeFile(siteCfgPath, JSON.stringify({
    ...baseSite,
    supportEmail: 'help@poster-craft.io',
    legal: {
      effectiveDate: '2026-12-28',
      jurisdiction: { en: 'Singapore', it: 'Italia' },
      refundDays: 14,
      refundProcessingDays: 10,
    },
  }, null, 2))
  const findings2 = scanLegalPlaceholders(dir)
  assert.equal(findings2.length, 1)
  assert.match(findings2[0].message, /"it"/)

  // 2c. Valid config passes cleanly
  await writeFile(siteCfgPath, JSON.stringify({
    ...baseSite,
    supportEmail: 'help@poster-craft.io',
    legal: {
      effectiveDate: '2026-12-28',
      jurisdiction: { en: 'Singapore', zh: '新加坡' },
      refundDays: 14,
      refundProcessingDays: 10,
      productType: 'digital',
    },
  }, null, 2))
  assert.equal(scanLegalPlaceholders(dir).length, 0)

  // Minor 3: new sites prefer siteSeo.siteName || siteSeo.title while legacy sites preserve siteSeo.title || siteSeo.siteName; footer first column has min-w-0
  const serverSrc = await readFile(join(root, 'template/src/server.ts'), 'utf8')
  assert.match(
    serverSrc,
    /fallbackTitle:\s*createdAtLeastV170 \? \(siteSeo\.siteName \|\| siteSeo\.title\) : \(siteSeo\.title \|\| siteSeo\.siteName\)/,
  )
  const footerSrc = await readFile(join(root, 'template/src/components/site/SiteFooter.tsx'), 'utf8')
  assert.match(footerSrc, /<div className="min-w-0 space-y-3">/)

  // Minor 4: Support email trims leading/trailing whitespace & CR/LF (v1.6.0 compat), while rejecting internal CR/LF
  for (const [rawEmail, expected] of [
    ['a@b.com\r', 'a@b.com'],
    ['a@b.com\r\n', 'a@b.com'],
    ['\nsupport@example.com', 'support@example.com'],
  ]) {
    const pub = await resolvePublicSiteConfig({ SUPPORT_EMAIL: rawEmail }, { fallbackSupportEmail: rawEmail })
    assert.equal(pub.supportEmail, expected, `public-config must accept trimmed ${JSON.stringify(rawEmail)}`)
    const mail = await resolveMailBrand({ SUPPORT_EMAIL: rawEmail }, null, rawEmail)
    assert.equal(mail.supportEmail, expected, `mail/templates must accept trimmed ${JSON.stringify(rawEmail)}`)
  }
  for (const injected of ['a@b.com\nc@d.com', 'user\nname@example.com']) {
    const pub = await resolvePublicSiteConfig({ SUPPORT_EMAIL: injected }, { fallbackSupportEmail: injected })
    assert.equal(pub.supportEmail, null, `public-config must reject internal newline ${JSON.stringify(injected)}`)
    const mail = await resolveMailBrand({ SUPPORT_EMAIL: injected }, null, injected)
    assert.equal(mail.supportEmail, undefined, `mail/templates must reject internal newline ${JSON.stringify(injected)}`)
  }
})

test('Wave 4 contracts: new-site mail short brand, v1.1.4 static legal placeholders, and explicit invalid supportEmail diagnostics', async t => {
  const { renderMailTemplate, resolveMailBrand } = await import('../modules/commerce/src/commerce/mail/templates.ts')
  const { formatDeployReadinessMessage, scanLegalPlaceholders } = await import('../template/scripts/first-draft-check.mjs')

  // 1. New sites (>= 1.7.0) use build-injected short siteName in auth/reset/verify emails; DB/env wins; legacy stays domain fallback
  const newSiteBrand = await resolveMailBrand({}, null, null, 'PosterCraft')
  assert.equal(newSiteBrand.brandName, 'PosterCraft')
  for (const kind of ['login', 'email_verify', 'password_reset']) {
    const rendered = renderMailTemplate(kind, 'en', {
      actionUrl: 'https://poster.example.org/auth/callback',
      brandName: newSiteBrand.brandName,
    })
    assert.match(rendered.html, /PosterCraft/)
    assert.match(rendered.text, /PosterCraft/)
  }
  // Env/DB brand overrides build-injected short siteName
  const envOverridesShort = await resolveMailBrand({ BRAND_NAME: 'Configured Brand' }, null, null, 'PosterCraft')
  assert.equal(envOverridesShort.brandName, 'Configured Brand')
  // Legacy site injects null -> brandName stays undefined -> domain fallback unchanged
  const legacySiteBrand = await resolveMailBrand({}, null, null, null)
  assert.equal(legacySiteBrand.brandName, undefined)
  const legacyRendered = renderMailTemplate('login', 'en', {
    actionUrl: 'https://poster.example.org/auth/callback',
    brandName: legacySiteBrand.brandName,
  })
  assert.match(legacyRendered.html, /poster\.example\.org/)
  assert.match(legacyRendered.text, /poster\.example\.org/)
  assert.doesNotMatch(legacyRendered.html, /PosterCraft/)

  // Both vite.config.ts and tests/vite.fixture.ts gate __SITE_MAIL_BRAND__ strictly on createdAtLeastV170 && !officialDemo
  for (const rel of ['template/vite.config.ts', 'template/tests/vite.fixture.ts']) {
    const src = await readFile(join(root, rel), 'utf8')
    assert.match(
      src,
      /!officialDemo && createdAtLeastV170 && typeof siteSeo\.siteName === 'string' && siteSeo\.siteName\.trim\(\)/,
      `${rel} must gate siteMailBrand on >= 1.7.0`,
    )
    assert.match(src, /__SITE_MAIL_BRAND__:\s*JSON\.stringify\(siteMailBrand\)/, `${rel} must inject __SITE_MAIL_BRAND__`)
  }

  // 2. Legacy v1.1.4 content.ts (no interpolateLegalText) flags product name, legal entity, AND inline email placeholder even when SUPPORT_EMAIL is configured
  const dir = await mkdtemp(join(tmpdir(), 'a7s-wave4-legal-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await create({ argv: ['--target', dir, '--modules', 'commerce'] })

  const v114Content = `export const legalUi = { en: { home: 'Home', privacy: 'Privacy', terms: 'Terms', refund: 'Refund' } } as const
export function getLegalDocument(locale: string, kind: string) {
  return {
    title: 'Privacy Policy',
    subtitle: 'Policy',
    effectiveLabel: 'Effective Date: [Effective Date]',
    templateNotice: 'Placeholder template: update before launch.',
    sections: [
      {
        heading: 'Overview',
        paragraphs: [
          '[Your Product Name] operated by [Your Legal Entity] — contact [support@your-domain.com].',
          '由 [你的公司或主体名称] 运营的 [你的产品名称]，联系 [support@your-domain.com]，生效日期 [生效日期]，管辖区 [适用司法管辖区]，退款 [14 天] / [5–10 个工作日]。',
        ],
      },
    ],
  }
}
`
  await writeFile(join(dir, 'src/legal/content.ts'), v114Content)
  const siteCfgPath = join(dir, 'site.config.json')
  const baseSite = JSON.parse(await readFile(siteCfgPath, 'utf8'))
  await writeFile(siteCfgPath, JSON.stringify({ ...baseSite, supportEmail: 'real@poster-craft.io' }, null, 2))

  const legacyFindings = scanLegalPlaceholders(dir, { env: { SUPPORT_EMAIL: 'real@poster-craft.io' } })
  assert.equal(legacyFindings.length, 1)
  const labels = legacyFindings[0].matches.map(m => m.label)
  assert.ok(labels.includes('[你的产品名称] / [Your Product Name]'), `missing product name placeholder: ${labels.join(', ')}`)
  assert.ok(labels.includes('[你的公司或主体名称] / [Your Legal Entity]'), `missing legal entity placeholder: ${labels.join(', ')}`)
  assert.ok(labels.includes('[support@your-domain.com]'), `missing inline email placeholder despite configured SUPPORT_EMAIL: ${labels.join(', ')}`)
  assert.equal(legacyFindings[0].needsManualStaticIdentity, true)
  const formattedLegacy = formatDeployReadinessMessage({ ok: false, enforce: false, issues: legacyFindings })
  assert.match(formattedLegacy, /\[Your Product Name\]/)
  assert.match(formattedLegacy, /\[Your Legal Entity\]/)
  assert.match(formattedLegacy, /\[support@your-domain\.com\]/)
  assert.match(formattedLegacy, /空字符串 ""/)
  assert.match(formattedLegacy, /set templateNotice to an empty string ""/)

  // 3. Invalid supportEmail diagnostics print the actual bad value and reason
  const dir2 = await mkdtemp(join(tmpdir(), 'a7s-wave4-email-diag-'))
  t.after(() => rm(dir2, { recursive: true, force: true }))
  await create({ argv: ['--target', dir2, '--modules', 'commerce'] })
  const siteCfgPath2 = join(dir2, 'site.config.json')
  const baseSite2 = JSON.parse(await readFile(siteCfgPath2, 'utf8'))
  const validLegal = {
    effectiveDate: '2026-12-28',
    jurisdiction: { en: 'Singapore', zh: '新加坡' },
    refundDays: 14,
    refundProcessingDays: 10,
  }

  // (a) Bad format shows current value
  await writeFile(siteCfgPath2, JSON.stringify({ ...baseSite2, supportEmail: 'not-an-email', legal: validLegal }, null, 2))
  const badFormatFindings = scanLegalPlaceholders(dir2, { env: {} })
  assert.equal(badFormatFindings.length, 1)
  assert.match(badFormatFindings[0].message, /"not-an-email"/)
  assert.match(badFormatFindings[0].message, /邮箱格式无效|invalid email format/)

  // (b) Placeholder domain shows current value and domain reason
  await writeFile(siteCfgPath2, JSON.stringify({ ...baseSite2, supportEmail: 'help@example.com', legal: validLegal }, null, 2))
  const badDomainFindings = scanLegalPlaceholders(dir2, { env: {} })
  assert.equal(badDomainFindings.length, 1)
  assert.match(badDomainFindings[0].message, /"help@example\.com"/)
  assert.match(badDomainFindings[0].message, /占位域名|placeholder domain/)

  // (c) Bracketed email shows current value and bracket reason
  await writeFile(siteCfgPath2, JSON.stringify({ ...baseSite2, supportEmail: '[support@your-domain.com]', legal: validLegal }, null, 2))
  const badBracketFindings = scanLegalPlaceholders(dir2, { env: {} })
  assert.equal(badBracketFindings.length, 1)
  assert.match(badBracketFindings[0].message, /"\[support@your-domain\.com\]"/)
  assert.match(badBracketFindings[0].message, /占位方括号|placeholder brackets/)
})

test('SiteHeader signed-in default Account label localizes across 8 locales on >= 1.7.0 sites, stays "Account" on legacy sites, and respects explicit overrides', async () => {
  const { SITE_HEADER_ACCOUNT_LABELS, resolveSiteHeaderAccountLabel } = await import('../template/src/studio/site.ts')
  const expected = {
    en: 'Account',
    zh: '账户',
    ja: 'アカウント',
    ko: '계정',
    de: 'Konto',
    fr: 'Compte',
    es: 'Cuenta',
    pt: 'Conta',
  }
  assert.deepEqual(SITE_HEADER_ACCOUNT_LABELS, expected)

  for (const [loc, label] of Object.entries(expected)) {
    // New >= 1.7.0 sites localize the default label
    assert.equal(resolveSiteHeaderAccountLabel(loc, undefined, true), label, `>= 1.7.0 ${loc}`)
    // Legacy (< 1.7.0 or missing createdVersion) sites keep exact 'Account'
    assert.equal(resolveSiteHeaderAccountLabel(loc, undefined, false), 'Account', `legacy ${loc}`)
    // Explicit accountLabel always wins on both new and legacy sites
    assert.equal(resolveSiteHeaderAccountLabel(loc, 'Custom Hub', true), 'Custom Hub', `override new ${loc}`)
    assert.equal(resolveSiteHeaderAccountLabel(loc, 'Custom Hub', false), 'Custom Hub', `override legacy ${loc}`)
  }

  // SiteHeader.tsx delegates to resolveSiteHeaderAccountLabel with createdAtLeastV170 without hardcoding accountLabel = 'Account'
  const headerSrc = await readFile(join(root, 'template/src/components/site/SiteHeader.tsx'), 'utf8')
  assert.doesNotMatch(headerSrc, /accountLabel\s*=\s*'Account'/)
  assert.match(headerSrc, /resolveSiteHeaderAccountLabel\(locale,\s*accountLabel,\s*createdAtLeastV170\)/)
})

test('Wave 5 addendum contracts: fully custom legal pages skip shared config, legacy non-commerce sites still flag refund days, selected offer badge uses 8-locale selected key, mobile sign-out has aria-label, and studio guard avoids contradicting placeholder homepage', async t => {
  // 1(a). Fully custom legal routes (no LegalPage or legal/content import) skip src/legal/content.ts and shared site.config.json legal requirements
  const customLegalCommerceDir = await mkdtemp(join(tmpdir(), 'a7s-w5-custom-legal-comm-'))
  t.after(() => rm(customLegalCommerceDir, { recursive: true, force: true }))
  await create({ argv: ['--target', customLegalCommerceDir, '--modules', 'commerce'] })
  const starterComm = JSON.parse(await readFile(join(customLegalCommerceDir, 'starter.json'), 'utf8'))
  await writeFile(join(customLegalCommerceDir, 'starter.json'), JSON.stringify({ ...starterComm, createdVersion: '1.7.0' }, null, 2))

  const customRoute = name =>
    `import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/${name}')({ component: () => <main><h1>Custom ${name}</h1><p>Written by owner.</p></main> })\n`

  // Only privacy & terms customized while refund still uses LegalPage -> still requires shared legal config
  await writeFile(join(customLegalCommerceDir, 'src/routes/privacy.tsx'), customRoute('privacy'))
  await writeFile(join(customLegalCommerceDir, 'src/routes/terms.tsx'), customRoute('terms'))
  const partialFindings = scanLegalPlaceholders(customLegalCommerceDir, { env: {} })
  assert.equal(partialFindings.length, 1, 'commerce site with stock refund.tsx must still check shared legal config')

  // All 3 legal routes customized -> skip src/legal/content.ts and shared config
  await writeFile(join(customLegalCommerceDir, 'src/routes/refund.tsx'), customRoute('refund'))
  assert.deepEqual(scanLegalPlaceholders(customLegalCommerceDir, { env: {} }), [])

  // Non-commerce >=1.7.0 site with custom privacy & terms (even with stock disabled refund.tsx) -> skip shared config
  const customLegalFreeDir = await mkdtemp(join(tmpdir(), 'a7s-w5-custom-legal-free-'))
  t.after(() => rm(customLegalFreeDir, { recursive: true, force: true }))
  await create({ argv: ['--target', customLegalFreeDir] })
  const starterFree = JSON.parse(await readFile(join(customLegalFreeDir, 'starter.json'), 'utf8'))
  await writeFile(join(customLegalFreeDir, 'starter.json'), JSON.stringify({ ...starterFree, createdVersion: '1.7.0' }, null, 2))
  await writeFile(join(customLegalFreeDir, 'src/routes/privacy.tsx'), customRoute('privacy'))
  await writeFile(join(customLegalFreeDir, 'src/routes/terms.tsx'), customRoute('terms'))
  assert.deepEqual(scanLegalPlaceholders(customLegalFreeDir, { env: {} }), [])

  // 1(b). Legacy non-commerce site (no createdVersion) still flags refund day placeholders because /refund stays active
  const legacyFreeDir = await mkdtemp(join(tmpdir(), 'a7s-w5-legacy-free-refund-'))
  t.after(() => rm(legacyFreeDir, { recursive: true, force: true }))
  await create({ argv: ['--target', legacyFreeDir] })
  const starterLegacy = JSON.parse(await readFile(join(legacyFreeDir, 'starter.json'), 'utf8'))
  delete starterLegacy.createdVersion
  await writeFile(join(legacyFreeDir, 'starter.json'), JSON.stringify(starterLegacy, null, 2))
  const legacyContentWithRefundDays = `export const legalUi = { en: { home: 'Home', privacy: 'Privacy', terms: 'Terms', refund: 'Refund' } } as const
export function getLegalDocument() {
  return {
    title: 'Refund Policy',
    subtitle: 'Policy',
    effectiveLabel: 'Effective Date: 2026-01-01',
    templateNotice: '',
    sections: [{ heading: 'Refunds', paragraphs: ['Refunds within [14 days] and [5–10 business days].'] }],
  }
}
`
  await writeFile(join(legacyFreeDir, 'src/legal/content.ts'), legacyContentWithRefundDays)
  const legacyFreeSite = JSON.parse(await readFile(join(legacyFreeDir, 'site.config.json'), 'utf8'))
  await writeFile(join(legacyFreeDir, 'site.config.json'), JSON.stringify({ ...legacyFreeSite, supportEmail: 'help@legacy-free.io' }, null, 2))
  const legacyFreeFindings = scanLegalPlaceholders(legacyFreeDir, { env: { SUPPORT_EMAIL: 'help@legacy-free.io' } })
  assert.equal(legacyFreeFindings.length, 1)
  const legacyFreeLabels = legacyFreeFindings[0].matches.map(m => m.label)
  assert.ok(legacyFreeLabels.some(l => l.includes('14')), `legacy non-commerce must flag refund window: ${legacyFreeLabels.join(', ')}`)
  assert.ok(legacyFreeLabels.some(l => l.includes('5–10')), `legacy non-commerce must flag processing window: ${legacyFreeLabels.join(', ')}`)

  // Same file on a >=1.7.0 non-commerce site skips refund days because /refund is disabled
  await writeFile(join(legacyFreeDir, 'starter.json'), JSON.stringify({ ...starterLegacy, createdVersion: '1.7.0' }, null, 2))
  assert.deepEqual(scanLegalPlaceholders(legacyFreeDir, { env: { SUPPORT_EMAIL: 'help@legacy-free.io' } }), [])

  // 2. Selected offer badge uses dedicated 8-locale `selected` key without altering `active` or order-card.tsx
  const { settingsCopy } = await import('../modules/commerce/src/commerce/settings-copy.ts')
  const expectedSelected = {
    en: 'Selected',
    zh: '已选',
    ja: '選択中',
    ko: '선택됨',
    de: 'Ausgewählt',
    fr: 'Sélectionné',
    es: 'Seleccionado',
    pt: 'Selecionado',
  }
  for (const [loc, label] of Object.entries(expectedSelected)) {
    assert.equal(settingsCopy[loc].selected, label, `settingsCopy.${loc}.selected`)
    assert.ok(settingsCopy[loc].active && settingsCopy[loc].active !== label, `settingsCopy.${loc}.active must remain distinct`)
  }
  const billingRouteSrc = await readFile(join(root, 'modules/commerce/src/routes/account.billing.tsx'), 'utf8')
  assert.match(billingRouteSrc, /\{words\.selected\}/)
  assert.doesNotMatch(billingRouteSrc, /\{words\.active\}/)
  const orderCardSrc = await readFile(join(root, 'modules/commerce/src/commerce/order-card.tsx'), 'utf8')
  assert.match(orderCardSrc, /words\.active/)

  // 4. Mobile sign-out button in account.tsx exposes accessible name via aria-label={copy.signOut}
  const accountRouteSrc = await readFile(join(root, 'modules/commerce/src/routes/account.tsx'), 'utf8')
  assert.match(accountRouteSrc, /aria-label=\{copy\.signOut\}[\s\S]{0,260}<LogOut\b/)

  // 5. Studio site with unedited placeholder homepage does not emit contradictory "Homepage was customized" studio issue
  const studioPlaceholderDir = await mkdtemp(join(tmpdir(), 'a7s-w5-studio-placeholder-'))
  t.after(() => rm(studioPlaceholderDir, { recursive: true, force: true }))
  await create({ argv: ['--target', studioPlaceholderDir, '--modules', 'image'] })
  const checkBefore = checkFirstDraft(studioPlaceholderDir)
  assert.ok(
    checkBefore.issues.some(i => i.file === 'src/routes/index.tsx' && i.location === 'homepage'),
    'must flag unedited placeholder homepage',
  )
  assert.equal(
    checkBefore.issues.some(i => i.file === 'src/routes/studio.tsx' && /Homepage was customized/.test(i.message)),
    false,
    'must not say Homepage was customized while index.tsx is still BuildingPlaceholder',
  )
  // Once homepage is truly customized, stock studio.tsx IS flagged
  await writeFile(
    join(studioPlaceholderDir, 'src/routes/index.tsx'),
    `import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({ component: () => <main><h1>My Image App</h1></main> })\n`,
  )
  const checkAfter = checkFirstDraft(studioPlaceholderDir)
  assert.equal(
    checkAfter.issues.some(i => i.file === 'src/routes/studio.tsx' && /Homepage was customized/.test(i.message)),
    true,
    'must flag stock studio.tsx once homepage is actually customized',
  )
})
