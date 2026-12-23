import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import {
  attachCleanShutdown,
  detectCustomCommerceDbId,
  parseDevArgs,
  resolveDevCommand,
  runDevProcessWithPortRetry,
} from '../template/scripts/dev-impl.mjs'
import {
  classifyPortConflict,
  createSlowStepHeartbeat,
  findAvailablePort,
  formatPortDbNotice,
  isPortFree,
  listAppMigrationFiles,
} from '../template/scripts/dev-ports.mjs'
import {
  computeLocalMigrationStamp,
  D1_STEP_TIMEOUT_MS,
  formatD1MigrationError,
  formatLocalPreviewBanner,
  inspectD1Sqlite,
  parseLocalArgs,
  resolvePreviewPortBeforeSetup,
  runD1Subprocess,
  shouldSkipLocalMigrations,
  verifyTargetLocalD1,
} from '../modules/commerce/commerce/local.mjs'
import { registerHooks } from 'node:module'
import { isOwner, originsMatchForAdminEnvironment } from '../template/src/admin/auth.ts'
import { adminRoute } from '../template/src/admin/route.ts'
import { assertBoundEnvironment } from '../template/src/admin/control-plane/auth.ts'
import { checkFirstDraft } from '../template/scripts/first-draft-check.mjs'
import { fileUsesStudioApp } from '../template/tests/studio-entry.ts'
import {
  getNeutralPricingState,
  resolveLandingCopy,
  shouldRenderPricingOfferCards,
} from '../modules/marketing/src/marketing/landing-copy.ts'
import { zh as zhMarketing } from '../modules/marketing/src/marketing/locales/zh.ts'
import { en as enMarketing } from '../modules/marketing/src/marketing/locales/en.ts'

const root = fileURLToPath(new URL('../', import.meta.url))

test('Local dev flags: pnpm dev and commerce/local.mjs preserve v1.5.1 flags (--port, --strictPort, --host, --open, --help) with zero-stack unknown option hints', () => {
  // Leading `--` separator from `pnpm dev -- --port 4342 --strictPort --host 127.0.0.1`
  const parsedDev = parseDevArgs(['--', '--port', '4342', '--strictPort', '--host', '127.0.0.1', '--open'])
  assert.deepEqual(parsedDev.viteArgs, ['--port', '4342', '--strictPort', '--host', '127.0.0.1', '--open'])

  const parsedLocal = parseLocalArgs(['--', '--port', '4342', '--strictPort', '--host', '127.0.0.1', '--open'])
  assert.equal(parsedLocal.port, 4342)
  assert.equal(parsedLocal.strictPort, true)
  assert.equal(parsedLocal.host, '127.0.0.1')
  assert.equal(parsedLocal.open, true)

  const helpPlan = resolveDevCommand({ argv: ['--', '--help'], cwd: root, resolveCf: () => '/fake/cf' })
  assert.equal(helpPlan.mode, 'help')
  assert.match(helpPlan.helpText, /--port/)
  assert.match(helpPlan.helpText, /--strictPort/)
  assert.match(helpPlan.helpText, /--host/)
  assert.match(helpPlan.helpText, /--open/)

  // Unknown option produces friendly single-line suggestion with no stack trace
  assert.throws(
    () => parseDevArgs(['--prot', '4342']),
    err => /没有 --prot，是不是 --port/.test(err.message) && !/\bat\s+/.test(err.message),
  )
  assert.throws(
    () => parseLocalArgs(['--prot', '4342']),
    err => /没有 --prot，是不是 --port/.test(err.message) && !/\bat\s+/.test(err.message),
  )
})

test('Commerce DB ID env guard: STARTER_COMMERCE_DB_ID triggers direct cf-dev ONLY from explicit process env, never from .dev.vars files', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-sg2-db-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'commerce'), { recursive: true })
  writeFileSync(join(dir, 'commerce', 'local.mjs'), '// stub\n')
  writeFileSync(join(dir, 'site.config.json'), JSON.stringify({}))
  const secretDbId = 'owner-custom-db-uuid-9876543210'
  writeFileSync(join(dir, '.dev.vars'), `STARTER_COMMERCE_DB_ID=${secretDbId}\nCOMMERCE_AUTH_SECRET=super-secret-value\n`)
  writeFileSync(join(dir, '.dev.vars.local'), `STARTER_COMMERCE_DB_ID=${secretDbId}\n`)

  // Files alone (.dev.vars / .dev.vars.local) must NOT trigger raw cf-dev bypass -> keeps commerce-local!
  assert.deepEqual(detectCustomCommerceDbId({ cwd: dir, env: {} }), { configured: false, source: null })
  const fileOnlyPlan = resolveDevCommand({
    cwd: dir,
    argv: ['--', '--port', '4342', '--strictPort', '--host', '127.0.0.1'],
    env: {},
    site: {},
    resolveCf: () => '/fake/cf',
  })
  assert.equal(fileOnlyPlan.mode, 'commerce-local')

  // Explicit process env STARTER_COMMERCE_DB_ID DOES trigger direct cf-dev without echoing secrets
  assert.deepEqual(detectCustomCommerceDbId({ cwd: dir, env: { STARTER_COMMERCE_DB_ID: secretDbId } }), {
    configured: true,
    source: 'env',
  })
  const envPlan = resolveDevCommand({
    cwd: dir,
    argv: ['--', '--port', '4342', '--strictPort', '--host', '127.0.0.1'],
    env: { STARTER_COMMERCE_DB_ID: secretDbId },
    site: {},
    resolveCf: () => '/fake/cf',
  })
  assert.equal(envPlan.mode, 'cf-dev')
  assert.equal(envPlan.reason, 'custom-commerce-db-id')
  assert.ok(envPlan.notice && envPlan.notice.includes('STARTER_COMMERCE_DB_ID'))
  assert.ok(!envPlan.notice.includes(secretDbId))
  assert.ok(!envPlan.notice.includes('super-secret-value'))
  assert.deepEqual(envPlan.args, ['/fake/cf', 'dev', '--', '--port', '4342', '--strictPort', '--host', '127.0.0.1'])
})

test('Clean shutdown signal handling: attachCleanShutdown avoids duplicate SIGINT forwarding on TTY and exits cleanly with 0 and zero stack trace', () => {
  const fakeChild = new EventEmitter()
  fakeChild.pid = 99999
  fakeChild.exitCode = null
  fakeChild.signalCode = null
  const signalsSent = []
  fakeChild.kill = sig => signalsSent.push(sig)

  let exitCode = null
  const handle = attachCleanShutdown(fakeChild, {
    isTTY: true,
    fallbackMs: 5000,
    onExit: code => { exitCode = code },
  })
  try {
    process.emit('SIGINT')
    // On TTY, OS already signalled the process group -> do NOT double-forward SIGINT immediately.
    assert.deepEqual(signalsSent, [])
    fakeChild.emit('exit', null, 'SIGINT')
    assert.equal(exitCode, 0)
  } finally {
    handle.cleanup()
  }
})

test('Local D1 migration verification: verifyTargetLocalD1 inspects the exact target SQLite file & d1_migrations and forces re-migration when target DB is deleted even if a sibling SQLite file remains', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-sg4-d1-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'commerce/migrations'), { recursive: true })
  mkdirSync(join(dir, '.cloudflare/state/v3/d1/miniflare-D1DatabaseObject'), { recursive: true })
  writeFileSync(join(dir, 'commerce/migrations/0001_identity.sql'), 'CREATE TABLE t(id TEXT);')
  writeFileSync(join(dir, 'commerce/migrations/0002_billing.sql'), 'CREATE TABLE b(id TEXT);')

  const targetRel = '.cloudflare/state/v3/d1/miniflare-D1DatabaseObject/target-db.sqlite'
  const siblingRel = '.cloudflare/state/v3/d1/miniflare-D1DatabaseObject/sibling-db.sqlite'
  const origin = 'http://127.0.0.1:5173'

  const seedSqlite = (absPath, dbOrigin, migrations) => {
    const db = new DatabaseSync(absPath)
    db.exec('CREATE TABLE starter_environment (slot INTEGER PRIMARY KEY, origin TEXT, mode TEXT)')
    db.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)')
    db.prepare('INSERT INTO starter_environment VALUES (1, ?, ?)').run(dbOrigin, 'test')
    for (const m of migrations) {
      db.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run(m)
    }
    db.close()
  }

  seedSqlite(join(dir, targetRel), origin, ['0001_identity.sql', '0002_billing.sql'])
  seedSqlite(join(dir, siblingRel), 'http://127.0.0.1:5999', ['0001_identity.sql', '0002_billing.sql'])

  const identity = {
    sqlitePath: targetRel,
    migrationStamp: 'abc123',
    migrationOrigin: origin,
    migrationMode: 'test',
  }

  // Healthy target SQLite -> skip allowed
  const okCheck = await verifyTargetLocalD1({ identity, root: dir, origin })
  assert.equal(okCheck.ok, true)
  assert.equal(
    shouldSkipLocalMigrations({ identity, currentStamp: 'abc123', origin, targetSqliteValid: okCheck.ok }),
    true,
  )

  // Delete target DB while sibling SQLite remains intact -> MUST NOT skip migrations!
  await rm(join(dir, targetRel))
  const deletedCheck = await verifyTargetLocalD1({ identity, root: dir, origin })
  assert.equal(deletedCheck.ok, false)
  assert.equal(deletedCheck.reason, 'missing_sqlite_file')
  assert.equal(
    shouldSkipLocalMigrations({ identity, currentStamp: 'abc123', origin, targetSqliteValid: deletedCheck.ok }),
    false,
  )

  // Missing a migration inside target SQLite -> MUST NOT skip migrations!
  seedSqlite(join(dir, targetRel), origin, ['0001_identity.sql'])
  const partialCheck = await inspectD1Sqlite(join(dir, targetRel), {
    origin,
    requiredCommerceMigrations: ['0001_identity.sql', '0002_billing.sql'],
  })
  assert.equal(partialCheck.ok, false)
  assert.equal(partialCheck.reason, 'missing_commerce_migration:0002_billing.sql')
})

test('D1 migration error formatting: formatD1MigrationError names the exact failing SQL file and error reason without noisy preamble or stack frames', () => {
  const msg = formatD1MigrationError({
    operation: ['migrations', 'apply'],
    stdout: 'About to apply 3 migrations...\nApplying 0003_billing.sql\n',
    stderr: '✘ [ERROR] Migration 0003_billing.sql failed: SQLITE_ERROR: duplicate column name: currency\n    at runMigration (/fake/cf/index.js:123:45)\n',
  })
  assert.match(msg, /0003_billing\.sql/)
  assert.match(msg, /duplicate column name: currency/)
  assert.doesNotMatch(msg, /About to apply/)
  assert.doesNotMatch(msg, /at runMigration/)
})

test('Preview port pre-setup resolution: resolvePreviewPortBeforeSetup fails fast on occupied port with --strictPort and switches early without --strictPort', async t => {
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const occupied = server.address().port

  const { isPortFree, findAvailablePort } = await import('../template/scripts/dev-ports.mjs')

  await assert.rejects(
    () => resolvePreviewPortBeforeSetup({
      requestedPort: occupied,
      host: '127.0.0.1',
      strictPort: true,
      probe: isPortFree,
      findFree: findAvailablePort,
    }),
    err => /--strictPort/.test(err.message) && /未执行数据库迁移/.test(err.message),
  )

  const switched = await resolvePreviewPortBeforeSetup({
    requestedPort: occupied,
    host: '127.0.0.1',
    strictPort: false,
    probe: isPortFree,
    findFree: findAvailablePort,
  })
  assert.equal(switched.reassigned, true)
  assert.notEqual(switched.port, occupied)
})

test('CLI Node 24+ startup guard: all CLI entrypoints guard Node < 24 BEFORE static imports of Node-24-only modules', async () => {
  // Note: `scripts/upgrade.mjs` is intentionally kept as a single file (without splitting into
  // `scripts/upgrade-impl.mjs`) ahead of integrating with finalized v1.6.0; it still calls
  // `assertSupportedNodeVersion()` at CLI startup.
  const entries = [
    'scripts/create.mjs',
    'scripts/growth.mjs',
    'template/scripts/dev.mjs',
  ]
  for (const rel of entries) {
    const src = await readFile(join(root, rel), 'utf8')
    assert.match(src, /node-version-guard\.mjs/, `${rel} must import zero-dep node-version-guard.mjs`)
    assert.match(src, /ensureSupportedNodeOrExit/, `${rel} must invoke ensureSupportedNodeOrExit()`)
    // Verify NO static imports of heavy modules (like export-scanner, base-upgrade, dev-impl, etc.)
    const staticImports = [...src.matchAll(/^import\s+[^\n]+from\s+['"]([^'"]+)['"]/gm)].map(m => m[1])
    for (const spec of staticImports) {
      assert.ok(
        spec === 'node:fs' || spec === 'node:url' || spec.endsWith('node-version-guard.mjs'),
        `${rel} has forbidden static import before Node 24 guard: ${spec}`,
      )
    }
  }
  const upgradeSrc = await readFile(join(root, 'scripts/upgrade.mjs'), 'utf8')
  assert.match(upgradeSrc, /assertSupportedNodeVersion/, 'scripts/upgrade.mjs must retain Node 24+ startup guard')

  // Simulate Node 20.18.0 and Node 22.12.0 directly before executing create.mjs & dev.mjs
  for (const fakeVer of ['20.18.0', '22.12.0']) {
    for (const entry of ['scripts/create.mjs', 'template/scripts/dev.mjs']) {
      const absEntry = join(root, entry)
      const res = spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `Object.defineProperty(process.versions, 'node', { value: ${JSON.stringify(fakeVer)} }); process.argv[1] = ${JSON.stringify(absEntry)}; await import(${JSON.stringify('file://' + absEntry)});`,
        ],
        { encoding: 'utf8' },
      )
      assert.equal(res.status, 1, `Expected exit 1 on Node ${fakeVer} for ${entry}`)
      assert.match(res.stderr, new RegExp(`v${fakeVer.replaceAll('.', '\\.')}`))
      assert.match(res.stderr, /Node\.js 24\+/)
      assert.doesNotMatch(res.stderr, /SyntaxError|stripTypeScriptTypes|\bat\s+\S+/)
    }
  }
})

test('CLI --name project title: --name my-shop without --product-config displays my-shop in CLI summary and project title', async t => {
  const base = await mkdtemp(join(tmpdir(), 'a7s-cli-name-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const dir = join(base, 'shop')
  const res = spawnSync(
    process.execPath,
    [join(root, 'scripts/create.mjs'), '--target', dir, '--name', 'my-shop'],
    { cwd: root, encoding: 'utf8' },
  )
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stderr, /已创建项目：my-shop/)
  assert.doesNotMatch(res.stderr, /已创建项目：Launch Studio/)
  const product = JSON.parse(await readFile(join(dir, 'product.config.json'), 'utf8'))
  const site = JSON.parse(await readFile(join(dir, 'site.config.json'), 'utf8'))
  assert.equal(product.name, 'my-shop')
  assert.equal(site.seo.title, 'my-shop')
})

test('Default telemetry opt-out: dev-impl.mjs and commerce/local.mjs default CF_SEND_TELEMETRY=false', async () => {
  const devImpl = await readFile(join(root, 'template/scripts/dev-impl.mjs'), 'utf8')
  const localMjs = await readFile(join(root, 'modules/commerce/commerce/local.mjs'), 'utf8')
  assert.match(devImpl, /CF_SEND_TELEMETRY:\s*process\.env\.CF_SEND_TELEMETRY\s*\?\?\s*'false'/)
  assert.match(localMjs, /CF_SEND_TELEMETRY:\s*process\.env\.CF_SEND_TELEMETRY\s*\?\?\s*'false'/)
})

test('UI/Test-4: marketing landing copy & pricing hide media-studio copy and $9/mo on free/non-media sites, and first-draft:check scans src/marketing/locales/', async t => {
  // Free site without commerce -> never renders "$9 / mo" offer cards
  assert.equal(
    shouldRenderPricingOfferCards({ hasCommerce: false, catalogConfigured: false, isCustomized: false }),
    false,
  )
  // Customized commerce site without configured catalog -> hides template "$9 / mo" cards
  assert.equal(
    shouldRenderPricingOfferCards({ hasCommerce: true, catalogConfigured: false, isCustomized: true }),
    false,
  )
  // Live configured catalog -> renders real pricing cards
  assert.equal(
    shouldRenderPricingOfferCards({ hasCommerce: true, catalogConfigured: true, isCustomized: true }),
    true,
  )
  const freeZh = getNeutralPricingState('zh', { hasCommerce: false })
  assert.doesNotMatch(freeZh.body + freeZh.title, /\$9/)

  // Neutralized marketing locales contain zero hardcoded "高清海报、播音配音" / "15-second film"
  const zhLanding = resolveLandingCopy({
    copy: zhMarketing,
    locale: 'zh',
    product: {
      name: '邻里寄养',
      tagline: '小区宠物家庭寄养预约，透明交定金。',
      audience: '小区养宠家庭',
      primaryAction: '预约寄养',
      layout: 'tool',
      examples: [
        { tag: '猫咪', title: '猫咪短期寄养', prompt: '独立猫房与每日视频反馈。' },
        { tag: '狗狗', title: '小型犬日托', prompt: '同小区认证寄养家庭。' },
        { tag: '上门', title: '假期上门喂养', prompt: '每日打卡拍照记录。' },
      ],
    },
    hasMedia: false,
    hasCommerce: true,
  })
  assert.doesNotMatch(JSON.stringify(zhLanding), /高清海报|播音配音|15 秒/)
  assert.doesNotMatch(JSON.stringify(enMarketing), /15-second film|Studio poster/i)

  // first-draft:check MUST catch leftover media template copy inside src/marketing/locales/
  const dir = await mkdtemp(join(tmpdir(), 'a7s-ui4-mkt-check-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cfgPath = join(dir, 'p.json')
  await writeFile(cfgPath, JSON.stringify({
    name: '邻里寄养',
    tagline: '小区宠物家庭寄养预约与透明定金管理。',
    audience: '养宠家庭',
    primaryAction: '立即预约',
    examples: [
      { tag: '猫咪', title: '猫咪寄养', prompt: '独立空间每日反馈。' },
      { tag: '狗狗', title: '狗狗寄养', prompt: '小区步行可达。' },
      { tag: '喂养', title: '上门喂养', prompt: '假期安心照看。' },
    ],
  }))
  const appDir = join(dir, 'app')
  const gen = spawnSync(
    process.execPath,
    [join(root, 'scripts/create.mjs'), '--target', appDir, '--modules', 'marketing', '--product-config', cfgPath],
    { cwd: root, encoding: 'utf8' },
  )
  assert.equal(gen.status, 0, gen.stderr)
  // Unedited starter homepage & legal placeholders are caught first
  assert.equal(checkFirstDraft(appDir).ok, false)
  await writeFile(
    join(appDir, 'src/routes/index.tsx'),
    "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({ component: () => <main><h1>邻里寄养</h1></main> })\n",
  )
  await writeFile(
    join(appDir, 'src/legal/content.ts'),
    "export const legalUi = { zh: { privacy: '隐私', terms: '条款', refund: '退款' } }\nexport function getLegalDocument() { return { title: '条款', subtitle: '邻里寄养', templateNotice: '', effectiveLabel: '2026-12-01', sections: [] } }\n",
  )
  assert.equal(checkFirstDraft(appDir).ok, true)

  // Inject stock Chinese media template copy into src/marketing/locales/zh.ts -> MUST be caught!
  await writeFile(
    join(appDir, 'src/marketing/locales/zh.ts'),
    'export const zh = { desc: "一键同步生成高清海报、播音配音与 15 秒产品短片" }\n',
  )
  const failed = checkFirstDraft(appDir)
  assert.equal(failed.ok, false)
  assert.ok(failed.issues.some(issue => issue.file === 'src/marketing/locales/zh.ts'))
})

test('First-draft placeholder and theme dock: NextSteps renders honest building page with collapsed single prompt, ThemePreviewDock defaults hidden, and CommerceNavigation reacts live', async () => {
  const heroVisual = await readFile(join(root, 'template/src/components/ProductHeroVisual.tsx'), 'utf8')
  assert.match(heroVisual, /showHeaderCopy = false/)
  assert.match(heroVisual, /<g className="hidden sm:block">/)
  assert.doesNotMatch(heroVisual, /text-\[10px\]|text-\[11px\]/)
  assert.match(heroVisual, /break-words \[overflow-wrap:anywhere\]/)

  const nextSteps = await readFile(join(root, 'template/src/studio/NextSteps.tsx'), 'utf8')
  assert.match(nextSteps, /data-starter-building-page="true"/)
  assert.match(nextSteps, /const isDev = Boolean\(import\.meta\.env\.DEV\)/)
  assert.match(nextSteps, /\(isDev && productConfig\.brief\)/)
  assert.doesNotMatch(nextSteps, /ProductHeroVisual/, 'building placeholder page must not render fake-button hero visual')
  assert.doesNotMatch(nextSteps, /<ol\b/, 'building placeholder page must not display 01/02/03 agent instructions inline')
  assert.match(nextSteps, /<details\b/, 'non-agent fallback prompt must be collapsed inside <details>')

  // ThemePreviewDock defaults hidden (zero DOM) unless ?theme-dock=1 / Alt+Shift+T / site.config previewDock: true
  const dockSrc = await readFile(join(root, 'template/src/components/ThemePreviewDock.tsx'), 'utf8')
  assert.match(dockSrc, /export function shouldShowThemeDock/)
  assert.match(dockSrc, /event\.altKey && event\.shiftKey && event\.key\.toLowerCase\(\) === 't'/)
  const rootSrc = await readFile(join(root, 'template/src/routes/__root.tsx'), 'utf8')
  assert.match(rootSrc, /lazy\(\(\) =>[\s\S]*ThemePreviewDock/)

  // CommerceNavigation uses live MutationObserver + shouldRenderCommerceHomeBar so replacing index.tsx hides stray bar immediately
  const navSrc = await readFile(join(root, 'modules/commerce/src/commerce/navigation.tsx'), 'utf8')
  assert.match(navSrc, /export function shouldRenderCommerceHomeBar/)
  assert.match(navSrc, /MutationObserver\(syncDomMounts\)/)
})

test('port conflict classification, dev retry, --strictPort preservation, port DB notice, and app-migrations detection', async t => {
  assert.deepEqual(
    classifyPortConflict('Error: Port 5173 is already in use', { previewPort: 5173, inspectorPort: 9229 }),
    { kind: 'preview', conflictPort: 5173 },
  )
  assert.deepEqual(
    classifyPortConflict('Error: listen EADDRINUSE: address already in use 127.0.0.1:5173', { previewPort: 5173 }),
    { kind: 'preview', conflictPort: 5173 },
  )
  assert.deepEqual(
    classifyPortConflict('Error: listen EADDRINUSE: address already in use 127.0.0.1:9229', { previewPort: 5173, inspectorPort: 9229 }),
    { kind: 'inspector', conflictPort: 9229 },
  )
  // Without any "inspector" keyword and without inspectorPort passed: non-preview EADDRINUSE port MUST classify as inspector
  assert.deepEqual(
    classifyPortConflict('Error: listen EADDRINUSE: address already in use 127.0.0.1:9229', { previewPort: 5173 }),
    { kind: 'inspector', conflictPort: 9229 },
  )
  assert.equal(classifyPortConflict('SyntaxError: Unexpected token', { previewPort: 5173, inspectorPort: 9229 }), null)

  // Real local SQLite DB preservation when 9229 conflicts without "inspector" wording:
  // previewPort stays 5173 and existing local accounts/data in port 5173's SQLite DB remain 100% intact.
  const dbDir = await mkdtemp(join(tmpdir(), 'a7s-port9229-db-'))
  t.after(() => rm(dbDir, { recursive: true, force: true }))
  const dbPathForPort = p => join(dbDir, `local-preview-${p}.sqlite`)
  const seedDb = new DatabaseSync(dbPathForPort(5173))
  try {
    seedDb.exec('CREATE TABLE starter_users (id TEXT PRIMARY KEY, email TEXT NOT NULL)')
    seedDb.prepare('INSERT INTO starter_users (id, email) VALUES (?, ?)').run('u-keep-1', 'owner@local.test')
  } finally {
    seedDb.close()
  }
  const seenPreviewPorts = []
  const inspectorOnlyCode = await runDevProcessWithPortRetry({
    command: 'node',
    baseArgs: ['/fake/cf', 'dev'],
    initialViteArgs: ['--port', '5173'],
    baseEnv: {},
    strictPort: false,
    initialPreviewPort: 5173,
    explicitPreviewPort: false,
    probe: async () => true,
    findFree: async ({ startPort }) => startPort,
    sleep: async () => {},
    writeStdout: () => {},
    writeStderr: () => {},
    spawnChild: (_cmd, args) => {
      const child = new EventEmitter()
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      child.pid = 2000 + seenPreviewPorts.length
      child.exitCode = null
      child.signalCode = null
      child.kill = () => {}
      const idx = args.indexOf('--port')
      seenPreviewPorts.push(Number(args[idx + 1]))
      queueMicrotask(() => {
        if (seenPreviewPorts.length === 1) {
          child.stderr.emit('data', 'Error: listen EADDRINUSE: address already in use 127.0.0.1:9229\n')
          child.exitCode = 1
          child.emit('exit', 1, null)
        } else {
          child.exitCode = 0
          child.emit('exit', 0, null)
        }
      })
      return child
    },
  })
  assert.equal(inspectorOnlyCode, 0)
  assert.deepEqual(seenPreviewPorts, [5173, 5173], '9229 conflict without inspector keyword must preserve preview port 5173')
  const checkDb = new DatabaseSync(dbPathForPort(seenPreviewPorts[1]), { readOnly: true })
  try {
    const row = checkDb.prepare('SELECT id, email FROM starter_users WHERE id = ?').get('u-keep-1')
    assert.deepEqual({ ...row }, { id: 'u-keep-1', email: 'owner@local.test' })
  } finally {
    checkDb.close()
  }

  // Automatic retry on preview + transient inspector collision when strictPort is false (without pinning STARTER_INSPECTOR_PORT)
  const attempts = []
  let errLog = ''
  const exitCode = await runDevProcessWithPortRetry({
    command: 'node',
    baseArgs: ['/fake/cf', 'dev'],
    initialViteArgs: ['--port', '5173'],
    baseEnv: { STARTER_INSPECTOR_PORT: '9229' },
    strictPort: false,
    initialPreviewPort: 5173,
    explicitPreviewPort: true,
    probe: async () => true,
    findFree: async ({ startPort }) => startPort,
    sleep: async () => {},
    writeStdout: () => {},
    writeStderr: chunk => { errLog += String(chunk) },
    spawnChild: (_cmd, args, opts) => {
      const child = new EventEmitter()
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      child.pid = 1000 + attempts.length
      child.exitCode = null
      child.signalCode = null
      child.kill = () => {}
      attempts.push({ args, inspector: opts.env.STARTER_INSPECTOR_PORT })
      queueMicrotask(() => {
        if (attempts.length === 1) {
          child.stderr.emit('data', 'Error: Port 5173 is already in use\n')
          child.exitCode = 1
          child.emit('exit', 1, null)
        } else if (attempts.length === 2) {
          child.stderr.emit('data', 'Error: inspector port already bound on 127.0.0.1:9229\n')
          child.exitCode = 1
          child.emit('exit', 1, null)
        } else {
          child.exitCode = 0
          child.emit('exit', 0, null)
        }
      })
      return child
    },
  })
  assert.equal(exitCode, 0)
  assert.equal(attempts.length, 3)
  assert.ok(attempts[1].args.includes('5174'))
  assert.equal(attempts[0].inspector, undefined, 'Must never pre-pin STARTER_INSPECTOR_PORT')
  assert.equal(attempts[2].inspector, undefined, 'Must never pre-pin STARTER_INSPECTOR_PORT')
  assert.match(errLog, /5174/)
  assert.match(errLog, /Inspector port|调试端口/)

  // Explicit --strictPort MUST fail immediately without switching ports
  let strictAttempts = 0
  const strictCode = await runDevProcessWithPortRetry({
    command: 'node',
    baseArgs: ['/fake/cf', 'dev'],
    initialViteArgs: ['--port', '5173', '--strictPort'],
    baseEnv: {},
    strictPort: true,
    initialPreviewPort: 5173,
    explicitPreviewPort: true,
    probe: async () => true,
    findFree: async ({ startPort }) => startPort,
    resolveInspector: async ({ startPort = 9229 }) => ({ port: startPort, reassigned: false }),
    sleep: async () => {},
    writeStdout: () => {},
    writeStderr: () => {},
    spawnChild: () => {
      strictAttempts += 1
      const child = new EventEmitter()
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      child.pid = 2000
      child.exitCode = null
      child.signalCode = null
      child.kill = () => {}
      queueMicrotask(() => {
        child.stderr.emit('data', 'Error: Port 5173 is already in use\n')
        child.exitCode = 1
        child.emit('exit', 1, null)
      })
      return child
    },
  })
  assert.equal(strictCode, 1)
  assert.equal(strictAttempts, 1, '--strictPort must never retry on another port')

  // Port-switch DB isolation notice explains both ports and how to recover previous local DB
  const notice = formatPortDbNotice({ requestedPort: 5173, activePort: 5174 })
  assert.match(notice, /5173/)
  assert.match(notice, /5174/)
  assert.match(notice, /独立本地数据库/)
  assert.match(notice, /--port 5173/)

  // app-migrations/*.sql discovery, migration stamp invalidation, and SQLite verification
  const appDir = await mkdtemp(join(tmpdir(), 'a7s-r2-appmig-'))
  t.after(() => rm(appDir, { recursive: true, force: true }))
  mkdirSync(join(appDir, 'commerce/migrations'), { recursive: true })
  mkdirSync(join(appDir, 'app-migrations'), { recursive: true })
  writeFileSync(join(appDir, 'commerce/migrations/0001_identity.sql'), 'CREATE TABLE t(id TEXT);')
  const stampBefore = computeLocalMigrationStamp(appDir)
  writeFileSync(join(appDir, 'app-migrations/0001_items.sql'), 'CREATE TABLE app_items(id TEXT PRIMARY KEY, name TEXT);')
  assert.deepEqual(listAppMigrationFiles(appDir), ['0001_items.sql'])
  assert.notEqual(computeLocalMigrationStamp(appDir), stampBefore)

  const dbPath = join(appDir, 'local.sqlite')
  const db = new DatabaseSync(dbPath)
  db.exec('CREATE TABLE starter_environment (slot INTEGER PRIMARY KEY, origin TEXT, mode TEXT)')
  db.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)')
  db.exec('CREATE TABLE app_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)')
  db.prepare('INSERT INTO starter_environment VALUES (1, ?, ?)').run('http://127.0.0.1:5173', 'test')
  db.prepare('INSERT INTO d1_migrations(name) VALUES (?)').run('0001_identity.sql')
  db.close()

  const missingAppMig = await inspectD1Sqlite(dbPath, {
    origin: 'http://127.0.0.1:5173',
    requiredCommerceMigrations: ['0001_identity.sql'],
    requiredAppMigrations: ['0001_items.sql'],
  })
  assert.equal(missingAppMig.ok, false)
  assert.equal(missingAppMig.reason, 'missing_app_migration:0001_items.sql')

  const db2 = new DatabaseSync(dbPath)
  db2.prepare('INSERT INTO app_migrations(name) VALUES (?)').run('0001_items.sql')
  db2.close()
  const verifiedAppMig = await inspectD1Sqlite(dbPath, {
    origin: 'http://127.0.0.1:5173',
    requiredCommerceMigrations: ['0001_identity.sql'],
    requiredAppMigrations: ['0001_items.sql'],
  })
  assert.equal(verifiedAppMig.ok, true)
})

test('UI/Test-7: fileUsesStudioApp detects StudioApp through local wrapper components and handles cycles safely', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-ui7-wrapper-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'src/routes'), { recursive: true })
  mkdirSync(join(dir, 'src/components'), { recursive: true })

  // Wrapper component mounts StudioApp
  await writeFile(
    join(dir, 'src/components/MyStudioShell.tsx'),
    "import { StudioApp } from '../studio/StudioApp'\nexport function MyStudioShell() { return <div className='shell'><StudioApp /></div> }\n",
  )
  await writeFile(
    join(dir, 'src/routes/studio.tsx'),
    "import { createFileRoute } from '@tanstack/react-router'\nimport { MyStudioShell } from '../components/MyStudioShell'\nexport const Route = createFileRoute('/studio')({ component: MyStudioShell })\n",
  )
  assert.equal(fileUsesStudioApp(join(dir, 'src/routes/studio.tsx')), true)

  // Wrapper that does NOT mount StudioApp -> false
  await writeFile(
    join(dir, 'src/components/PureCustom.tsx'),
    'export function PureCustom() { return <main>Custom Page</main> }\n',
  )
  await writeFile(
    join(dir, 'src/routes/custom.tsx'),
    "import { PureCustom } from '../components/PureCustom'\nexport function Page() { return <PureCustom /> }\n",
  )
  assert.equal(fileUsesStudioApp(join(dir, 'src/routes/custom.tsx')), false)

  // Circular imports never hang
  await writeFile(join(dir, 'src/components/A.tsx'), "import { B } from './B'\nexport function A() { return <B /> }\n")
  await writeFile(join(dir, 'src/components/B.tsx'), "import { A } from './A'\nexport function B() { return <A /> }\n")
  assert.equal(fileUsesStudioApp(join(dir, 'src/components/A.tsx')), false)
})

test('UI/Test-2 & 3: admin-dashboard waits for Subscriptions heading and handoff.spec.ts checks post-hydration pageerror', async () => {
  const adminSpec = await readFile(join(root, 'template/tests/admin-dashboard.spec.ts'), 'utf8')
  assert.match(adminSpec, /visit\(page, '\/admin\/subscriptions'\)\s*\n\s*await expect\(page\.getByRole\('heading', \{ name: 'Subscriptions' \}\)\)\.toBeVisible\(\)/)

  const handoffSpec = await readFile(join(root, 'template/tests/handoff.spec.ts'), 'utf8')
  assert.match(handoffSpec, /waitUntil:\s*'load'/)
  assert.match(handoffSpec, /threw uncaught client error after hydration/)
})

test('dev runtime hardening: no hardcoded inspectorPort, async D1 with heartbeat+timeout, ::1 probe, localhost banner, build secret guard, clean SQL error, and 0.0.0.0 phone guidance', async t => {
  // P0: template/vite.config.ts must NOT hardcode inspectorPort / STARTER_INSPECTOR_PORT
  const viteCfg = await readFile(join(root, 'template/vite.config.ts'), 'utf8')
  assert.ok(!/inspectorPort/.test(viteCfg), 'vite.config.ts must let Cloudflare Vite plugin pick inspector port dynamically')
  assert.ok(!/STARTER_INSPECTOR_PORT/.test(viteCfg))

  // Item 1: local.mjs has zero spawnSync/d1Sync and uses 3-minute D1_STEP_TIMEOUT_MS
  const localSrc = await readFile(join(root, 'modules/commerce/commerce/local.mjs'), 'utf8')
  assert.ok(!/\bspawnSync\b/.test(localSrc), 'local.mjs must not block event loop with spawnSync')
  assert.ok(!/\bd1Sync\b/.test(localSrc), 'local.mjs must not use synchronous d1Sync')
  assert.equal(D1_STEP_TIMEOUT_MS, 180_000)

  // Item 1 unit test: async heartbeat fires while child is silent AND timeout kills hung child with actionable recovery
  const slowMessages = []
  const killedSignals = []
  await assert.rejects(
    () =>
      runD1Subprocess({
        cfCli: '/fake/cf',
        database: '00000000-0000-4000-8000-000000000000',
        operation: ['migrations', 'apply'],
        stepLabel: 'Applying local D1 migrations',
        timeoutMs: 120,
        heartbeatThresholdMs: 35,
        heartbeatIntervalMs: 35,
        createHeartbeat: createSlowStepHeartbeat,
        onSlow: msg => slowMessages.push(msg),
        killGraceMs: 5000,
        spawnImpl: () => {
          const child = new EventEmitter()
          child.stdout = new EventEmitter()
          child.stderr = new EventEmitter()
          child.kill = sig => killedSignals.push(sig)
          return child
        },
      }),
    err => /超时|timed out/i.test(err.message) && /pnpm dev -- --force-migrate/.test(err.message),
  )
  assert.ok(slowMessages.length >= 1, 'Slow-step heartbeat must fire asynchronously during silent D1 step')
  assert.ok(killedSignals.includes('SIGTERM'), 'Timed-out D1 child must receive SIGTERM')

  // Item 3a: --host localhost prints ONLY http://localhost:<port>, never 127.0.0.1
  const localhostBanner = formatLocalPreviewBanner({ host: 'localhost', port: 5178, stepPrefix: '[dev 2/2]' })
  assert.ok(localhostBanner.includes('http://localhost:5178'))
  assert.ok(!localhostBanner.includes('127.0.0.1'), 'localhost banner must not print unreachable 127.0.0.1')
  const ipv4Banner = formatLocalPreviewBanner({ host: '127.0.0.1', port: 5178, stepPrefix: '[dev 2/2]' })
  assert.ok(ipv4Banner.includes('http://127.0.0.1:5178') && ipv4Banner.includes('http://localhost:5178'))

  // Item 3b: isPortFree & findAvailablePort detect ports occupied on IPv6 ::1
  const ipv6Server = createServer()
  let ipv6BoundPort = null
  try {
    await new Promise((resolveBind, rejectBind) => {
      ipv6Server.once('error', rejectBind)
      ipv6Server.listen(0, '::1', () => {
        const addr = ipv6Server.address()
        ipv6BoundPort = typeof addr === 'object' && addr ? addr.port : null
        resolveBind()
      })
    })
  } catch {
    ipv6BoundPort = null
  }
  if (ipv6BoundPort) {
    t.after(() => new Promise(r => ipv6Server.close(() => r())))
    assert.equal(await isPortFree(ipv6BoundPort, '127.0.0.1'), false, 'isPortFree(127.0.0.1) must detect ::1 listener')
    assert.equal(await isPortFree(ipv6BoundPort, 'localhost'), false, 'isPortFree(localhost) must detect ::1 listener')
    const picked = await findAvailablePort({ startPort: ipv6BoundPort, host: '127.0.0.1', maxAttempts: 20 })
    assert.notEqual(picked, ipv6BoundPort, 'findAvailablePort must skip port bound on ::1')
  }

  // Item 4: isLocalDevServerInvocation & commerceBindings() block plaintext secret injection during build/deploy
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'cf/config') {
        return { url: 'data:text/javascript,export const bindings = { text: v => ({ kind: "text", value: v }), secret: () => ({ kind: "secret" }), d1: opts => ({ kind: "d1", ...opts }), sendEmail: () => ({ kind: "sendEmail" }) }', shortCircuit: true }
      }
      return nextResolve(specifier, context)
    },
  })
  t.after(() => hooks.deregister())
  const { isLocalDevServerInvocation, commerceBindings } = await import('../modules/commerce/commerce/bindings.ts')
  assert.equal(isLocalDevServerInvocation(['node', '/path/cf', 'build'], { STARTER_COMMERCE_LOCAL_PREVIEW: 'true' }), false)
  assert.equal(isLocalDevServerInvocation(['node', '/path/cf', 'build'], { STARTER_COMMERCE_LOCAL_DEV_SERVER: 'true' }), false)
  assert.equal(isLocalDevServerInvocation(['node', '/path/cf', 'deploy'], { STARTER_COMMERCE_LOCAL_DEV_SERVER: 'true' }), false)
  assert.equal(isLocalDevServerInvocation(['node', '/path/cf', 'dev'], { NODE_ENV: 'production' }), false)
  assert.equal(isLocalDevServerInvocation(['node', '/path/cf', 'dev'], { STARTER_COMMERCE_LOCAL_PREVIEW: 'true' }), true)

  const prevArgv = process.argv
  const prevEnv = { ...process.env }
  try {
    const marker = 'SYNTHETIC_SECRET_MARKER_UNIT_9f8e7d6c5b4a3210'
    Object.assign(process.env, {
      STARTER_COMMERCE_ACTIVE: 'true',
      STARTER_COMMERCE_DB_ID: '00000000-0000-4000-8000-000000000000',
      STARTER_COMMERCE_ORIGIN: 'http://127.0.0.1:5173',
      STARTER_COMMERCE_MODE: 'test',
      STARTER_COMMERCE_LOCAL_PREVIEW: 'true',
      COMMERCE_AUTH_SECRET: marker,
    })
    delete process.env.NODE_ENV
    process.argv = ['node', '/path/cf', 'build']
    const buildResult = commerceBindings()
    assert.deepEqual(buildResult.COMMERCE_AUTH_SECRET, { kind: 'secret' })
    assert.ok(!JSON.stringify(buildResult).includes(marker), 'cf build must NEVER embed plaintext COMMERCE_AUTH_SECRET')

    process.argv = ['node', '/path/cf', 'dev']
    const devResult = commerceBindings()
    assert.deepEqual(devResult.COMMERCE_AUTH_SECRET, { kind: 'text', value: marker })
  } finally {
    process.argv = prevArgv
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k]
    }
    Object.assign(process.env, prevEnv)
  }

  // Item 5: formatD1MigrationError strips `│ "message":` box noise and names the SQL file cleanly
  const noisy = [
    '┌──────────────────────────────────────────────┐',
    '│  About to apply 1 migration: 0003_broken.sql │',
    '│  "message": "SQLITE_ERROR: near \\"BROKEN\\": syntax error",',
    '└──────────────────────────────────────────────┘',
  ].join('\n')
  const formatted = formatD1MigrationError({ operation: ['migrations', 'apply'], stderr: noisy })
  assert.ok(formatted.includes('0003_broken.sql'), 'must point to exact SQL filename')
  assert.ok(formatted.includes('SQLITE_ERROR: near "BROKEN": syntax error'), 'must surface clean SQLite message')
  assert.ok(!formatted.includes('│'), 'must strip box border pipes')
  assert.ok(!formatted.includes('"message":'), 'must strip JSON message wrapper')

  // Item 6: rejecting --host 0.0.0.0 points to preview deployment without recommending cloudflared/Tailscale forwarding
  assert.throws(
    () => parseLocalArgs(['--host', '0.0.0.0']),
    err =>
      !/cloudflared|tailscale/i.test(err.message) &&
      /pnpm run deploy/.test(err.message) &&
      /STARTER_DEV_RAW_CF=1/.test(err.message),
  )
  const startMd = await readFile(join(root, 'START.md'), 'utf8')
  assert.ok(startMd.includes('STARTER_DEV_RAW_CF'), 'START.md must document STARTER_DEV_RAW_CF')

  // Local preview /admin denied copy & Accept-Language: zh-CN localization
  const deniedSrc = await readFile(join(root, 'template/src/admin/denied.ts'), 'utf8')
  assert.ok(deniedSrc.includes('本地预览不开放后台，部署后用站长邮箱登录。'), 'denied.ts must include exact Chinese local-preview guidance')
  assert.ok(deniedSrc.includes('resolveDeniedLocale'), 'denied.ts must respect Accept-Language over defaultLocale')
})
