import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { planStarterUpgrade } from './upgrade.mjs'
import { create, parseConfirmAnswer } from './create-impl.mjs'
import {
  formatCommerceQuestionPrompt,
  formatNoCommerceFooterNotice,
  inferWithDiagnostics,
} from './infer.mjs'
import { deriveProductFromBrief } from './lib/product-config.mjs'
import {
  assertDeployReadiness,
  checkDeployReadiness,
  checkFirstDraft,
  formatDeployReadinessMessage,
  hasConfiguredSupportEmail,
  isAtLeastSemver,
  isPlaceholderHomepage,
  parseSemver,
  resolveDeployContentGatePolicy,
  scanLegalPlaceholders,
  stripJsCommentsPreserveLines,
} from '../template/scripts/first-draft-check.mjs'
import {
  catalogHasCreditsOrSubscriptions,
  getLegalDocument,
} from '../template/src/legal/content.ts'
import { resolveSyncedSiteSeo } from '../template/src/product-config.ts'
import { resolvePublicSiteConfig } from '../template/src/kernel/public-config.ts'
import { buildHeadMeta } from '../template/src/seo.ts'
import { trustedRelease } from './upgrade-files.mjs'
import { APP_MIGRATIONS_TABLE } from '../modules/commerce/commerce/local.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const createScript = join(root, 'scripts/create.mjs')

function installMockCf(projectDir) {
  const cfPkg = join(projectDir, 'node_modules/cf')
  mkdirSync(cfPkg, { recursive: true })
  writeFileSync(
    join(cfPkg, 'package.json'),
    JSON.stringify({
      name: 'cf',
      version: '1.0.0',
      bin: { cf: 'cf.mjs' },
      exports: { './package.json': './package.json' },
    }),
  )
  writeFileSync(
    join(cfPkg, 'cf.mjs'),
    `#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const args = process.argv.slice(2)
if (args[0] === 'auth' && args[1] === 'whoami') {
  const idx = args.indexOf('--profile')
  const profile = idx >= 0 ? args[idx + 1] : 'default'
  process.stdout.write(JSON.stringify({ authenticated: true, tokenValid: true, profile: { name: profile }, accounts: [{ id: 'a'.repeat(32) }] }) + '\\n')
  process.exit(0)
}
if (args[0] === 'build') {
  const starter = JSON.parse(readFileSync(join(process.cwd(), 'starter.json'), 'utf8'))
  const site = JSON.parse(readFileSync(join(process.cwd(), 'site.config.json'), 'utf8'))
  const out = join(process.cwd(), '.cloudflare/output/v1/workers/default')
  mkdirSync(join(out, 'bundle'), { recursive: true })
  mkdirSync(join(out, 'assets/assets'), { recursive: true })
  mkdirSync(join(out, 'assets/.vite'), { recursive: true })
  writeFileSync(join(out, 'bundle/index.js'), 'export default { fetch() { return new Response("ok") } }\\n')
  writeFileSync(join(out, 'assets/assets/main.js'), 'console.log("ok")\\n')
  writeFileSync(
    join(out, 'assets/.vite/manifest.json'),
    JSON.stringify({
      'src/routes/index.tsx': { file: 'assets/main.js', isEntry: true, imports: [] },
    }),
  )
  writeFileSync(
    join(out, 'worker.config.json'),
    JSON.stringify({
      name: starter.name,
      main: 'bundle/index.js',
      compatibility_date: '2026-12-01',
      workersDev: true,
      previewUrls: false,
      assets: { directory: 'assets', runWorkerFirst: Boolean(site.testProtection) },
      env: {
        ASSETS: { type: 'assets' },
        CF_VERSION_METADATA: { type: 'version-metadata' },
        TEST_PROTECTION: { type: 'text', value: String(Boolean(site.testProtection)) },
        OFFICIAL_DEMO: { type: 'text', value: String(site.officialDemo === true) },
        DEMO_MODE: { type: 'text', value: 'true' },
        DEMO_ACCESS_CODE: { type: 'secret' },
        SESSION_SECRET: { type: 'secret' },
      },
    }),
  )
  process.exit(0)
}
if (args[0] === 'workers' && args[1] === 'check') {
  process.stdout.write(JSON.stringify({ bundle: { gzipSizeBytes: 12000 } }) + '\\n')
  process.exit(0)
}
if (args[0] === 'workers' && args[1] === 'get') {
  console.error('10007 worker not found')
  process.exit(1)
}
if (args[0] === 'workers' && args[1] === 'secrets') {
  process.stdout.write(JSON.stringify([{ name: 'DEMO_ACCESS_CODE' }, { name: 'SESSION_SECRET' }]) + '\\n')
  process.exit(0)
}
if (args[0] === 'deploy') {
  process.stdout.write('Mock deploy ok\\n')
  process.exit(0)
}
process.stdout.write('{}' + '\\n')
`,
  )
}

test('Semver and createdVersion gate policy enforce strictly >= 1.7.0 while keeping legacy sites non-blocking', () => {
  assert.deepEqual(parseSemver('1.7.0'), { major: 1, minor: 7, patch: 0, prerelease: null })
  assert.equal(parseSemver('invalid'), null)

  assert.equal(isAtLeastSemver('1.5.1', '1.7.0'), false)
  assert.equal(isAtLeastSemver('1.6.9', '1.7.0'), false)
  assert.equal(isAtLeastSemver('1.7.0-rc.1', '1.7.0'), false)
  assert.equal(isAtLeastSemver('1.7.0', '1.7.0'), true)
  assert.equal(isAtLeastSemver('1.7.1', '1.7.0'), true)
  assert.equal(isAtLeastSemver('2.0.0', '1.7.0'), true)
  assert.equal(isAtLeastSemver(undefined, '1.7.0'), false)
})

test('Compat Test 1: upgrading StudioApp.tsx preserves v1.5.1 image site homepage as a working studio (never turns into building placeholder)', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-compat-t1-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  // Generate an image site and simulate a v1.5.1 site with custom product name + stock v1.5.1 index.tsx mounting StudioApp
  const appDir = join(dir, 'legacy-image-site')
  execFileSync(process.execPath, [createScript, '--target', appDir, '--modules', 'image', '--name', 'legacy-poster'], {
    stdio: 'pipe',
  })
  // Simulate v1.5.1 starter.json (no createdVersion) and customized product name
  const starterMeta = JSON.parse(await readFile(join(appDir, 'starter.json'), 'utf8'))
  delete starterMeta.createdVersion
  starterMeta.version = '1.5.1'
  await writeFile(join(appDir, 'starter.json'), JSON.stringify(starterMeta, null, 2) + '\n')
  await writeFile(
    join(appDir, 'product.config.json'),
    JSON.stringify({ name: 'Retro Poster Maker', tagline: 'Make vintage posters quickly.' }, null, 2) + '\n',
  )

  // Verify stock v1.5.1 index.tsx mounts StudioApp (not BuildingPlaceholder)
  const indexSrc = await readFile(join(appDir, 'src/routes/index.tsx'), 'utf8')
  assert.match(indexSrc, /import \{ StudioApp \} from '\.\.\/studio\/StudioApp'/)
  assert.doesNotMatch(indexSrc, /BuildingPlaceholder/)

  // Verify upgraded StudioApp.tsx restored v1.5.1 branch (`if (!available.length)`) and does NOT force NextSteps for customProduct
  const studioSrc = await readFile(join(appDir, 'src/studio/StudioApp.tsx'), 'utf8')
  assert.match(studioSrc, /if \(!available\.length\) return <div className="studio compact"/)
  assert.doesNotMatch(studioSrc, /onStudioSubroute/)
  assert.doesNotMatch(studioSrc, /customProduct && !onStudioSubroute/)

  // Verify legacy media studio homepage is NOT flagged as placeholder by deploy readiness
  assert.equal(isPlaceholderHomepage(appDir, { legacyAllowMediaStudio: true }), false)

  // Verify BuildingPlaceholder exists as a dedicated decoupled component for newly generated custom sites
  assert.equal(existsSync(join(appDir, 'src/studio/BuildingPlaceholder.tsx')), true)
  const customNewDir = join(dir, 'new-custom-image')
  const cfgPath = join(dir, 'custom.json')
  await writeFile(
    cfgPath,
    JSON.stringify({
      name: 'Fresh Studio',
      tagline: 'Clean product tagline.',
      audience: 'Creators',
      primaryAction: 'Start',
      examples: [
        { tag: 'One', title: 'A', prompt: 'Prompt A' },
        { tag: 'Two', title: 'B', prompt: 'Prompt B' },
        { tag: 'Three', title: 'C', prompt: 'Prompt C' },
      ],
    }),
  )
  execFileSync(
    process.execPath,
    [createScript, '--target', customNewDir, '--modules', 'image', '--product-config', cfgPath],
    { stdio: 'pipe' },
  )
  const newIndexSrc = await readFile(join(customNewDir, 'src/routes/index.tsx'), 'utf8')
  assert.match(newIndexSrc, /import \{ BuildingPlaceholder \} from '\.\.\/studio\/BuildingPlaceholder'/)
  assert.match(newIndexSrc, /component: BuildingPlaceholder/)
  assert.equal(isPlaceholderHomepage(customNewDir), true)
  assert.equal(checkFirstDraft(customNewDir).ok, false)
})

test('Compat Test 2: legacy v1.5.1 site with legal placeholders exits 0 with full bilingual reminder on deploy:check, mock deploy, and CI', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-compat-t2-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const appDir = join(dir, 'legacy-live')
  execFileSync(process.execPath, [createScript, '--target', appDir, '--name', 'legacy-live'], { stdio: 'pipe' })

  // Simulate v1.5.1 legacy site: no createdVersion in starter.json, custom homepage, untouched legal placeholders
  const starterMeta = JSON.parse(await readFile(join(appDir, 'starter.json'), 'utf8'))
  delete starterMeta.createdVersion
  starterMeta.version = '1.5.1'
  await writeFile(join(appDir, 'starter.json'), JSON.stringify(starterMeta, null, 2) + '\n')
  await writeFile(
    join(appDir, 'src/routes/index.tsx'),
    "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({ component: () => <main><h1>Legacy Live Site</h1></main> })\n",
  )

  // Install local mock cf (isolated, never contacts remote Cloudflare)
  installMockCf(appDir)

  const policy = resolveDeployContentGatePolicy(appDir)
  assert.equal(policy.enforce, false)
  assert.equal(policy.createdVersion, null)

  // Verify shared legal config findings for an unconfigured legacy site (no commerce -> 3 base fields)
  const findings = scanLegalPlaceholders(appDir, { env: {} })
  assert.equal(findings.length, 1)
  assert.equal(findings[0].file, 'site.config.json')
  assert.equal(findings[0].location, 'legal-config')
  assert.deepEqual(
    findings[0].missingFields.map(f => f.key),
    ['supportEmail', 'legal.effectiveDate', 'legal.jurisdiction'],
  )

  // 1) Local `node scripts/deploy.mjs --dry-run` (deploy:check) MUST exit 0 and emit complete bilingual reminder
  const dryRun = spawnSync(process.execPath, ['scripts/deploy.mjs', '--dry-run'], {
    cwd: appDir,
    encoding: 'utf8',
    env: { ...process.env, STARTER_SKIP_DEPLOY_CONTENT_CHECK: undefined },
  })
  assert.equal(dryRun.status, 0, `Legacy deploy:check must exit 0:\nSTDOUT:\n${dryRun.stdout}\nSTDERR:\n${dryRun.stderr}`)
  const dryCombined = dryRun.stdout + '\n' + dryRun.stderr
  assert.match(dryCombined, /老站兼容模式：仅提醒，不阻断/)
  assert.match(dryCombined, /legacy site compatibility: warning only/i)
  assert.match(dryCombined, /site\.config\.json/)
  assert.match(dryCombined, /legal\.effectiveDate/)
  assert.match(dryCombined, /legal\.jurisdiction/)
  assert.match(dryCombined, /可直接复制发给你的编程 Agent/)
  assert.match(dryCombined, /Ready-to-copy prompt for your coding agent/)
  assert.doesNotMatch(dryCombined, /STARTER_SKIP_DEPLOY_CONTENT_CHECK/, 'Must NEVER expose internal env var in user output')

  // 2) Isolated mock remote preflight (`node scripts/deploy.mjs --remote-check`, same deploy() path, never deploys remotely)
  const secretsFile = join(dir, 'legacy-secrets.json')
  writeFileSync(
    secretsFile,
    JSON.stringify({ DEMO_ACCESS_CODE: 'mock-access-code-for-local-test-1234', SESSION_SECRET: 'b'.repeat(64) }),
    { mode: 0o600 },
  )
  const mockDeploy = spawnSync(
    process.execPath,
    ['scripts/deploy.mjs', '--remote-check', '--url', 'https://legacy-live.example.workers.dev', '--secrets-file', secretsFile],
    {
      cwd: appDir,
      encoding: 'utf8',
      env: { ...process.env, STARTER_SKIP_DEPLOY_CONTENT_CHECK: undefined },
    },
  )
  assert.equal(mockDeploy.status, 0, `Legacy mock deploy must exit 0:\nSTDOUT:\n${mockDeploy.stdout}\nSTDERR:\n${mockDeploy.stderr}`)
  assert.match(mockDeploy.stderr, /老站兼容模式：仅提醒，不阻断/)
  assert.match(mockDeploy.stdout, /Remote preflight passed/)
  assert.doesNotMatch(mockDeploy.stdout + mockDeploy.stderr, /STARTER_SKIP_DEPLOY_CONTENT_CHECK/)

  // 3) Generated CI workflow deploy:check step exits 0 on legacy site (mocking pnpm -> node scripts/deploy.mjs --dry-run)
  const ciYml = await readFile(join(appDir, '.github/workflows/ci.yml'), 'utf8')
  assert.match(ciYml, /pnpm run deploy:check/)
  assert.doesNotMatch(ciYml, /STARTER_SKIP_DEPLOY_CONTENT_CHECK/)
  const ciCheck = spawnSync(process.execPath, ['scripts/deploy.mjs', '--dry-run'], {
    cwd: appDir,
    encoding: 'utf8',
    env: { ...process.env, CI: 'true', STARTER_COMMERCE_ACTIVE: 'false', STARTER_SKIP_DEPLOY_CONTENT_CHECK: undefined },
  })
  assert.equal(ciCheck.status, 0, ciCheck.stderr)
  assert.match(ciCheck.stderr, /老站兼容模式/)
})

test('Compat Test 3: newly created >= 1.7.0 site records createdVersion 1.7.0, blocks unedited home & legal placeholders with bilingual line-numbered guidance, and passes once fixed', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-compat-t3-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  // Create an isolated copy of the builder repo bumped to 1.7.0 (simulating release prepare.mjs)
  const repoCopy = join(dir, 'builder-1-7-0')
  mkdirSync(repoCopy, { recursive: true })
  for (const entry of ['package.json', 'scripts', 'template', 'modules']) {
    cpSync(join(root, entry), join(repoCopy, entry), {
      recursive: true,
      filter: src => !src.includes('/node_modules') && !src.includes('/.cloudflare'),
    })
  }
  const pkgPath = join(repoCopy, 'package.json')
  const pkg = JSON.parse(await readFile(pkgPath, 'utf8'))
  pkg.version = '1.7.0'
  await writeFile(pkgPath, JSON.stringify(pkg, null, 2) + '\n')

  const cfgPath = join(dir, 'product.json')
  await writeFile(
    cfgPath,
    JSON.stringify({
      name: 'Maple Ledger',
      tagline: 'Track shared studio bookings cleanly.',
      audience: 'Independent studios',
      primaryAction: 'Open schedule',
      examples: [
        { tag: 'Schedule', title: 'Weekly Slots', prompt: 'Show open hours.' },
        { tag: 'Rooms', title: 'Room A', prompt: 'Pick a room.' },
        { tag: 'Summary', title: 'Monthly Log', prompt: 'Review monthly bookings.' },
      ],
    }),
  )

  const newSite = join(dir, 'maple-site')
  execFileSync(
    process.execPath,
    [join(repoCopy, 'scripts/create.mjs'), '--target', newSite, '--product-config', cfgPath],
    { cwd: repoCopy, stdio: 'pipe' },
  )

  // Verify starter.json records real createdVersion: "1.7.0" and index.tsx mounts BuildingPlaceholder
  const meta = JSON.parse(await readFile(join(newSite, 'starter.json'), 'utf8'))
  assert.equal(meta.version, '1.7.0')
  assert.equal(meta.createdVersion, '1.7.0')
  const homeSrc = await readFile(join(newSite, 'src/routes/index.tsx'), 'utf8')
  assert.match(homeSrc, /BuildingPlaceholder/)

  installMockCf(newSite)

  // 1) Both placeholder homepage and missing shared legal settings -> deploy:check & deploy MUST exit 1
  for (const args of [
    ['scripts/deploy.mjs', '--dry-run'],
    ['scripts/deploy.mjs', '--remote-check', '--url', `https://${meta.name}.example.workers.dev`],
  ]) {
    const res = spawnSync(process.execPath, args, {
      cwd: newSite,
      encoding: 'utf8',
      env: { ...process.env, STARTER_SKIP_DEPLOY_CONTENT_CHECK: undefined },
    })
    assert.equal(res.status, 1, `Expected exit 1 for ${args.join(' ')}:\n${res.stdout}\n${res.stderr}`)
    assert.match(res.stderr, /部署前检查未通过/)
    assert.match(res.stderr, /Production deploy check blocked/)
    assert.match(res.stderr, /src\/routes\/index\.tsx/)
    assert.match(res.stderr, /site\.config\.json/)
    assert.match(res.stderr, /legal\.effectiveDate/)
    assert.match(res.stderr, /legal\.jurisdiction/)
    assert.match(res.stderr, /可直接复制发给你的编程 Agent/)
    assert.doesNotMatch(res.stdout + res.stderr, /STARTER_SKIP_DEPLOY_CONTENT_CHECK/)
  }

  // 2) Replace homepage but leave shared legal settings empty -> still blocked (exit 1)
  await writeFile(
    join(newSite, 'src/routes/index.tsx'),
    "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({ component: () => <main><h1>Maple Ledger</h1></main> })\n",
  )
  assert.equal(checkDeployReadiness(newSite).ok, false)
  assert.throws(() => assertDeployReadiness(newSite), /site\.config\.json/)

  // 2b) Fill shared legal settings in site.config.json -> passes without editing src/legal/content.ts
  const siteJson = JSON.parse(await readFile(join(newSite, 'site.config.json'), 'utf8'))
  siteJson.supportEmail = 'support@mapleledger.io'
  siteJson.legal = {
    legalEntity: 'Maple Ledger Inc.',
    effectiveDate: '2026-12-23',
    governingJurisdiction: 'Delaware, USA',
  }
  await writeFile(join(newSite, 'site.config.json'), JSON.stringify(siteJson, null, 2) + '\n')
  assert.equal(checkDeployReadiness(newSite).ok, true)
  // Reset site.config.json legal fields to verify legacy hand-edited source compatibility below
  siteJson.supportEmail = ''
  siteJson.legal = {}
  await writeFile(join(newSite, 'site.config.json'), JSON.stringify(siteJson, null, 2) + '\n')

  // 3) Replace bracket placeholders in body but leave templateNotice -> still blocked (exit 1)
  await writeFile(
    join(newSite, 'src/legal/content.ts'),
    "export const doc = { templateNotice: 'Placeholder template: update before going live.', effectiveLabel: '2026-12-23' }\n",
  )
  const noticeReport = checkDeployReadiness(newSite)
  assert.equal(noticeReport.ok, false)
  assert.deepEqual(noticeReport.issues[0].templateNoticeLines, [1])
  assert.match(formatDeployReadinessMessage(noticeReport), /templateNotice 默认提示（第 1 行 \/ lines 1）/)

  // 3b) Comment-only placeholders (`// [Effective Date]` and `/* [Effective Date] */`) MUST NOT be falsely flagged,
  //     while line numbers for real code below comments remain exact
  await writeFile(
    join(newSite, 'src/legal/content.ts'),
    [
      '// Historical note: previously used [Effective Date] and [14 days]',
      '/*',
      ' * Do not flag [Your Governing Jurisdiction] or [support@your-domain.com] inside comments',
      ' */',
      "export const legalUi = { en: { privacy: 'Privacy', terms: 'Terms', refund: 'Refund' } }",
      "export const contact = interpolateLegalText('Email [support@your-domain.com] for help')",
      "export const realUrl = 'https://maple-ledger.example/help'",
      '',
    ].join('\n'),
  )
  const stripped = stripJsCommentsPreserveLines(await readFile(join(newSite, 'src/legal/content.ts'), 'utf8'))
  assert.equal(stripped.split('\n').length, 8, 'Comment stripping must preserve exact line count')
  assert.doesNotMatch(stripped, /\[Effective Date\]/)
  assert.match(stripped, /https:\/\/maple-ledger\.example\/help/)
  // Without real SUPPORT_EMAIL, line 6 [support@your-domain.com] is flagged (and nothing from comments on lines 1-4)
  assert.equal(hasConfiguredSupportEmail(newSite, {}), false)
  const commentTestUnconfigured = scanLegalPlaceholders(newSite, { env: {} })
  assert.equal(commentTestUnconfigured.length, 1)
  assert.deepEqual(commentTestUnconfigured[0].matches, [{ label: '[support@your-domain.com]', lines: [6] }])
  assert.equal(checkDeployReadiness(newSite).ok, false)
  // Once a real SUPPORT_EMAIL is configured in .dev.vars, [support@your-domain.com] is cleared and comment placeholders never fire
  await writeFile(join(newSite, '.dev.vars'), 'SUPPORT_EMAIL=support@mapleledger.io\n')
  assert.equal(hasConfiguredSupportEmail(newSite, {}), true)
  assert.deepEqual(scanLegalPlaceholders(newSite, { env: {} }), [])
  assert.equal(checkDeployReadiness(newSite).ok, true)
  await rm(join(newSite, '.dev.vars'), { force: true })

  // 4) Replace legal content cleanly and remove templateNotice -> deploy:check & mock deploy PASS (exit 0)
  await writeFile(
    join(newSite, 'src/legal/content.ts'),
    "export const legalUi = { en: { privacy: 'Privacy', terms: 'Terms', refund: 'Refund' } }\nexport function getLegalDocument() { return { title: 'Policy', subtitle: 'Maple Ledger', templateNotice: '', effectiveLabel: '2026-12-23', sections: [] } }\n",
  )
  assert.equal(checkDeployReadiness(newSite).ok, true)
  const passDry = spawnSync(process.execPath, ['scripts/deploy.mjs', '--dry-run'], {
    cwd: newSite,
    encoding: 'utf8',
    env: { ...process.env, STARTER_SKIP_DEPLOY_CONTENT_CHECK: undefined },
  })
  assert.equal(passDry.status, 0, passDry.stderr)
  const newSecretsFile = join(dir, 'maple-secrets.json')
  writeFileSync(
    newSecretsFile,
    JSON.stringify({ DEMO_ACCESS_CODE: 'mock-access-code-for-local-test-5678', SESSION_SECRET: 'c'.repeat(64) }),
    { mode: 0o600 },
  )
  const passDeploy = spawnSync(
    process.execPath,
    ['scripts/deploy.mjs', '--remote-check', '--url', `https://${meta.name}.example.workers.dev`, '--secrets-file', newSecretsFile],
    {
      cwd: newSite,
      encoding: 'utf8',
      env: { ...process.env, STARTER_SKIP_DEPLOY_CONTENT_CHECK: undefined },
    },
  )
  assert.equal(passDeploy.status, 0, passDeploy.stderr)
})

test('Compat Test 4: createdVersion is never backfilled on legacy sites and never mutated when upgrading a >= 1.7.0 site', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-compat-t4-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  // Case A: Legacy site (no createdVersion) -> additive --add & upgrade plan must NEVER backfill createdVersion
  const legacyDir = join(dir, 'legacy-app')
  execFileSync(process.execPath, [createScript, '--target', legacyDir, '--modules', 'image'], { stdio: 'pipe' })
  const legacyMeta = JSON.parse(await readFile(join(legacyDir, 'starter.json'), 'utf8'))
  delete legacyMeta.createdVersion
  legacyMeta.version = '1.5.1'
  await writeFile(join(legacyDir, 'starter.json'), JSON.stringify(legacyMeta, null, 2) + '\n')

  execFileSync(process.execPath, [createScript, '--target', legacyDir, '--add', 'marketing'], { stdio: 'pipe' })
  const legacyAfterAdd = JSON.parse(await readFile(join(legacyDir, 'starter.json'), 'utf8'))
  assert.equal(Object.hasOwn(legacyAfterAdd, 'createdVersion'), false, 'Legacy starter.json must never receive a backfilled createdVersion')

  const legacyUpgradePlan = await planStarterUpgrade({ target: legacyDir, repoRoot: root })
  assert.ok(!legacyUpgradePlan.autoUpgrade.includes('starter.json'))
  assert.ok(!legacyUpgradePlan.newFiles.includes('starter.json'))
  const legacyAfterPlan = JSON.parse(await readFile(join(legacyDir, 'starter.json'), 'utf8'))
  assert.equal(Object.hasOwn(legacyAfterPlan, 'createdVersion'), false)

  // Case B: New 1.7.0 site upgraded to 1.8.0 -> version updates while createdVersion remains immutable "1.7.0"
  const modernDir = join(dir, 'modern-app')
  execFileSync(process.execPath, [createScript, '--target', modernDir, '--modules', 'image'], { stdio: 'pipe' })
  const modernMeta = JSON.parse(await readFile(join(modernDir, 'starter.json'), 'utf8'))
  modernMeta.version = '1.7.0'
  modernMeta.createdVersion = '1.7.0'
  await writeFile(join(modernDir, 'starter.json'), JSON.stringify(modernMeta, null, 2) + '\n')

  // Additive --add preserves createdVersion: "1.7.0"
  execFileSync(process.execPath, [createScript, '--target', modernDir, '--add', 'marketing'], { stdio: 'pipe' })
  const modernAfterAdd = JSON.parse(await readFile(join(modernDir, 'starter.json'), 'utf8'))
  assert.equal(modernAfterAdd.createdVersion, '1.7.0')

  // Simulate upgrading starter.json.version to 1.8.0 via an isolated 1.8.0 repo copy -> createdVersion stays "1.7.0"
  const repo180 = join(dir, 'builder-1-8-0')
  mkdirSync(repo180, { recursive: true })
  for (const entry of ['package.json', 'scripts', 'template', 'modules']) {
    cpSync(join(root, entry), join(repo180, entry), {
      recursive: true,
      filter: src => !src.includes('/node_modules') && !src.includes('/.cloudflare'),
    })
  }
  const pkg180 = JSON.parse(await readFile(join(repo180, 'package.json'), 'utf8'))
  pkg180.version = '1.8.0'
  await writeFile(join(repo180, 'package.json'), JSON.stringify(pkg180, null, 2) + '\n')
  const upgradePlan = await planStarterUpgrade({ target: modernDir, repoRoot: repo180 })
  assert.ok(!upgradePlan.autoUpgrade.includes('starter.json'))
  assert.ok(!upgradePlan.newFiles.includes('starter.json'))
  modernAfterAdd.version = '1.8.0'
  await writeFile(join(modernDir, 'starter.json'), JSON.stringify(modernAfterAdd, null, 2) + '\n')
  const afterUpgrade = JSON.parse(await readFile(join(modernDir, 'starter.json'), 'utf8'))
  assert.equal(afterUpgrade.version, '1.8.0')
  assert.equal(afterUpgrade.createdVersion, '1.7.0')
  assert.deepEqual(resolveDeployContentGatePolicy(modernDir), { enforce: true, createdVersion: '1.7.0' })
})

test('Compat Test 5: 8-language refund page restores subscription cancellation & credit wording based on real COMMERCE_CATALOG across all 4 product combinations', async () => {
  const locales = ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']

  const subCatalog = JSON.stringify({
    defaultProvider: 'waffo',
    products: [{ id: 'pro-monthly', kind: 'subscription', amount: 1900, currency: 'usd', interval: 'month' }],
  })
  const packCatalog = JSON.stringify({
    defaultProvider: 'waffo',
    products: [{ id: 'credits-100', kind: 'pack', units: 100, amount: 900, currency: 'usd' }],
  })
  const oneTimeCatalog = JSON.stringify({
    defaultProvider: 'waffo',
    products: [{ id: 'preset-bundle', kind: 'one_time', units: 0, amount: 2900, currency: 'usd' }],
  })
  const emptyCatalog = JSON.stringify({ defaultProvider: 'waffo', products: [] })

  // 1) Pure catalog classifier covers all 4 combinations
  assert.equal(catalogHasCreditsOrSubscriptions(subCatalog), true)
  assert.equal(catalogHasCreditsOrSubscriptions(packCatalog), true)
  assert.equal(catalogHasCreditsOrSubscriptions(oneTimeCatalog), false)
  assert.equal(catalogHasCreditsOrSubscriptions(emptyCatalog), false)
  assert.equal(catalogHasCreditsOrSubscriptions(undefined), false)

  // 2) SSR PublicSiteConfig resolves `hasCreditsOrSubscriptions` from real COMMERCE_CATALOG env
  const [subSite, packSite, oneTimeSite, emptySite] = await Promise.all([
    resolvePublicSiteConfig({ BRAND_NAME: 'SubApp', COMMERCE_CATALOG: subCatalog }),
    resolvePublicSiteConfig({ BRAND_NAME: 'PackApp', COMMERCE_CATALOG: packCatalog }),
    resolvePublicSiteConfig({ BRAND_NAME: 'OneOffApp', COMMERCE_CATALOG: oneTimeCatalog }),
    resolvePublicSiteConfig({ BRAND_NAME: 'FreeApp' }),
  ])
  assert.equal(subSite.hasCreditsOrSubscriptions, true)
  assert.equal(packSite.hasCreditsOrSubscriptions, true)
  assert.equal(oneTimeSite.hasCreditsOrSubscriptions, false)
  assert.equal(emptySite.hasCreditsOrSubscriptions, false)

  // 3) All 8 locales render full subscription/credit refund copy for subscriptions & credit packs,
  //    and neutral one-time/service copy without subscription/credit mentions for one-time & empty catalogs
  for (const locale of locales) {
    const subDoc = getLegalDocument(locale, 'refund', {
      brandName: subSite.brandName,
      hasCommerce: true,
      hasCreditsOrSubscriptions: subSite.hasCreditsOrSubscriptions,
    })
    const packDoc = getLegalDocument(locale, 'refund', {
      brandName: packSite.brandName,
      hasCommerce: true,
      hasCreditsOrSubscriptions: packSite.hasCreditsOrSubscriptions,
    })
    const oneTimeDoc = getLegalDocument(locale, 'refund', {
      brandName: oneTimeSite.brandName,
      hasCommerce: true,
      hasCreditsOrSubscriptions: oneTimeSite.hasCreditsOrSubscriptions,
    })
    const emptyDoc = getLegalDocument(locale, 'refund', {
      brandName: emptySite.brandName,
      hasCommerce: false,
      hasCreditsOrSubscriptions: emptySite.hasCreditsOrSubscriptions,
    })

    const subText = `${subDoc.subtitle}\n${subDoc.sections.map(s => `${s.heading} ${s.paragraphs.join(' ')}`).join('\n')}`
    const packText = `${packDoc.subtitle}\n${packDoc.sections.map(s => `${s.heading} ${s.paragraphs.join(' ')}`).join('\n')}`
    const oneTimeText = `${oneTimeDoc.subtitle}\n${oneTimeDoc.sections.map(s => `${s.heading} ${s.paragraphs.join(' ')}`).join('\n')}`
    const emptyText = `${emptyDoc.subtitle}\n${emptyDoc.sections.map(s => `${s.heading} ${s.paragraphs.join(' ')}`).join('\n')}`

    const creditExpectations = {
      zh: { sub: /订阅取消说明/, pack: /积分包/, forbid: /订阅|积分包|预占积分/ },
      en: { sub: /Subscription Cancellation/i, pack: /credit pack/i, forbid: /subscription|credit pack|reserved credits/i },
      ja: { sub: /サブスクリプションの解約/, pack: /クレジットパック/, forbid: /サブスクリプション|クレジットパック|仮押さえクレジット/ },
      ko: { sub: /구독 해지 안내/, pack: /크레딧 팩/, forbid: /구독|크레딧 팩|예약 크레딧/ },
      de: { sub: /Kündigung von Abonnements/i, pack: /Guthabenpaket/i, forbid: /Abonnement|Guthabenpaket|reserviertes Guthaben/i },
      fr: { sub: /Annulation d’abonnement/i, pack: /pack de crédits/i, forbid: /abonnement|pack de crédits|crédits réservés/i },
      es: { sub: /Cancelación de suscripción/i, pack: /paquete de créditos/i, forbid: /suscripción|paquete de créditos|créditos reservados/i },
      pt: { sub: /Cancelamento de assinatura/i, pack: /pacote de créditos/i, forbid: /assinatura|pacote de créditos|créditos reservados/i },
    }
    const exp = creditExpectations[locale]
    assert.match(subText, exp.sub, `${locale} subscription refund doc must include localized subscription cancellation`)
    assert.match(packText, exp.pack, `${locale} pack refund doc must include localized credit pack copy`)
    assert.doesNotMatch(oneTimeText, exp.forbid, `${locale} one-time refund doc must not mention subscriptions or credit packs`)
    assert.doesNotMatch(emptyText, exp.forbid, `${locale} empty catalog refund doc must not mention subscriptions or credit packs`)
  }

  // 4) Refund route and LegalPage both wire `hasCreditsOrSubscriptions` from PublicSiteConfig
  const refundRouteSrc = await readFile(join(root, 'template/src/routes/refund.tsx'), 'utf8')
  const legalPageSrc = await readFile(join(root, 'template/src/legal/LegalPage.tsx'), 'utf8')
  assert.match(refundRouteSrc, /hasCreditsOrSubscriptions/)
  assert.match(legalPageSrc, /hasCreditsOrSubscriptions/)
})

test('Compat Test 6: --brief (y/N) default-no, single non-duplicated footer hint, unlimited/not-free fixes, natural naming, and clean app_migrations', async t => {
  // 1) Interactive prompt defaults to No (`(y/N)`) and empty Enter returns false
  assert.match(formatCommerceQuestionPrompt('想做一个会员订阅站'), /\(y\/N\)/)
  assert.match(formatCommerceQuestionPrompt('Paid membership site'), /\(y\/N\)/)
  assert.equal(parseConfirmAnswer(''), false)
  assert.equal(parseConfirmAnswer('   '), false)
  assert.equal(parseConfirmAnswer('n'), false)
  assert.equal(parseConfirmAnswer('y'), true)
  assert.equal(parseConfirmAnswer('yes'), true)
  assert.equal(parseConfirmAnswer('是'), true)

  // 2) "不限" and "not free" are NOT treated as refusals -> classified as 'ask'
  for (const wish of [
    '不限次数的包月健身课',
    '健身房不限次数季卡预约系统',
    'Not free: customers pay $5 per template',
    'This tool is not free, $9 monthly plan',
  ]) {
    const diag = inferWithDiagnostics(wish)
    assert.equal(diag.commerceDecision, 'ask', `Expected ask (not declined) for "${wish}", got ${JSON.stringify(diag)}`)
    assert.match(diag.suggestedCommands[0], /--modules [^\s]*commerce/)
  }

  // 3) Single unified no-commerce footer notice with zero duplication across none, declined, and TTY-No
  const dir = await mkdtemp(join(tmpdir(), 'a7s-compat-t6-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const noneBrief = join(dir, 'none.md')
  await writeFile(noneBrief, '我想要一个记账工具')
  const noneTarget = join(dir, 'app-none')
  const noneRun = spawnSync(process.execPath, [createScript, '--target', noneTarget, '--brief', noneBrief], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, STARTER_NON_INTERACTIVE: '1' },
  })
  assert.equal(noneRun.status, 0, noneRun.stderr)
  assert.equal((noneRun.stderr.match(/--add commerce/g) ?? []).length, 1, `Expected exactly 1 --add commerce hint:\n${noneRun.stderr}`)
  assert.ok(noneRun.stderr.includes(formatNoCommerceFooterNotice('我想要一个记账工具', noneTarget)))

  const declinedBrief = join(dir, 'declined.md')
  await writeFile(declinedBrief, '给独立摄影师用的交片网站，不需要注册登录。')
  const declinedTarget = join(dir, 'app-declined')
  const declinedRun = spawnSync(process.execPath, [createScript, '--target', declinedTarget, '--brief', declinedBrief], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, STARTER_NON_INTERACTIVE: '1' },
  })
  assert.equal(declinedRun.status, 0, declinedRun.stderr)
  assert.equal(
    (declinedRun.stderr.match(/--add commerce/g) ?? []).length,
    1,
    `Declined brief must NOT print duplicate --add commerce lines:\n${declinedRun.stderr}`,
  )

  const askBrief = join(dir, 'ask.md')
  await writeFile(askBrief, '不限次数的包月健身课预约')
  const ttyNoTarget = join(dir, 'app-tty-no')
  const capturedStderr = []
  const origWrite = process.stderr.write.bind(process.stderr)
  process.stderr.write = chunk => {
    capturedStderr.push(String(chunk))
    return true
  }
  try {
    await create({
      argv: ['--target', ttyNoTarget, '--brief', askBrief],
      isTTY: true,
      askConfirm: async q => {
        assert.match(q, /\(y\/N\)/)
        return parseConfirmAnswer('')
      },
    })
  } finally {
    process.stderr.write = origWrite
  }
  const ttyNoStderr = capturedStderr.join('')
  assert.equal(existsSync(join(ttyNoTarget, 'src/commerce/entry.ts')), false)
  assert.equal(
    (ttyNoStderr.match(/--add commerce/g) ?? []).length,
    1,
    `TTY default-No must print exactly 1 --add commerce footer notice:\n${ttyNoStderr}`,
  )

  // 4) Natural product name extraction strips "我想要一个" and trims dangling English prepositions/possessives
  assert.equal(deriveProductFromBrief('我想要一个记账工具')?.name, '记账工具')
  assert.equal(deriveProductFromBrief('I want to build a recipe box for my family')?.name, 'Recipe Box')
  assert.equal(deriveProductFromBrief('Build a habit tracker for our team')?.name, 'Habit Tracker')
  assert.doesNotMatch(deriveProductFromBrief('I want to build a recipe box for my family')?.name ?? '', /\b(?:for|my)$/i)

  // 5) Clean app_migrations without legacy starter_app_migrations branch
  assert.equal(APP_MIGRATIONS_TABLE, 'app_migrations')
  const localMjs = await readFile(join(root, 'modules/commerce/commerce/local.mjs'), 'utf8')
  assert.doesNotMatch(localMjs, /starter_app_migrations/)
})

test('Compat Test 7: real scripts/upgrade.mjs --apply-safe never backfills createdVersion on a v1.5.1 legacy site and preserves createdVersion on a >= 1.7.0 site', async t => {
  const v151Rev = '56f535a423889ff8cc939cbbf9c5a4237d47934d'
  const hasV151 = spawnSync('git', ['-C', root, 'cat-file', '-e', `${v151Rev}^{commit}`], { stdio: 'ignore' }).status === 0
  if (!hasV151) return t.skip('Historical v1.5.1 commit not present in shallow checkout')

  const dir = await mkdtemp(join(tmpdir(), 'a7s-compat-t7-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const git = (cwd, ...args) =>
    execFileSync('git', ['-C', cwd, '-c', 'user.name=A7s AI', '-c', 'user.email=builder@a7s.ai', '-c', 'commit.gpgsign=false', ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
    })

  // Materialize real v1.5.1 generator from git archive
  const v151Repo = join(dir, 'builder-v151')
  mkdirSync(v151Repo, { recursive: true })
  const archive = join(dir, 'v151.tar')
  execFileSync('git', ['-C', root, 'archive', '--output', archive, v151Rev], { stdio: 'pipe' })
  execFileSync('tar', ['-xf', archive, '-C', v151Repo], { stdio: 'pipe' })

  // Case A: Real v1.5.1 legacy site upgraded in-place via current finalized scripts/upgrade.mjs --apply-safe
  const legacyDir = join(dir, 'legacy-v151-site')
  execFileSync(process.execPath, [join(v151Repo, 'scripts/create.mjs'), '--target', legacyDir, '--modules', 'image'], { stdio: 'pipe' })
  const initialMeta = JSON.parse(await readFile(join(legacyDir, 'starter.json'), 'utf8'))
  initialMeta.source = v151Rev
  await writeFile(join(legacyDir, 'starter.json'), JSON.stringify(initialMeta, null, 2) + '\n')
  await writeFile(join(legacyDir, 'src/starter-meta.ts'), 'export const starter = ' + JSON.stringify(initialMeta, null, 2) + '\n')
  assert.equal(Object.hasOwn(initialMeta, 'createdVersion'), false, 'Real v1.5.1 site must start without createdVersion')

  const customHome = "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({ component: () => <main>Legacy Custom Home</main> })\n"
  await writeFile(join(legacyDir, 'src/routes/index.tsx'), customHome)
  git(legacyDir, 'init', '-q')
  git(legacyDir, 'add', '-A')
  git(legacyDir, 'commit', '-qm', 'Initial v1.5.1 site')

  const upgradeRes = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', legacyDir, '--apply-safe', '--json'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(upgradeRes.status, 0, upgradeRes.stdout + upgradeRes.stderr)
  const afterLegacyMeta = JSON.parse(await readFile(join(legacyDir, 'starter.json'), 'utf8'))
  const currentBuilderVer = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version
  assert.equal(afterLegacyMeta.version, currentBuilderVer)
  assert.equal(Object.hasOwn(afterLegacyMeta, 'createdVersion'), false, 'Upgraded legacy starter.json must NEVER receive createdVersion')
  const afterLegacyMetaTs = await readFile(join(legacyDir, 'src/starter-meta.ts'), 'utf8')
  assert.doesNotMatch(afterLegacyMetaTs, /createdVersion/, 'Upgraded legacy src/starter-meta.ts must NEVER receive createdVersion')
  assert.equal(await readFile(join(legacyDir, 'src/routes/index.tsx'), 'utf8'), customHome)

  // Case B: New >= 1.7.0 site upgraded via real scripts/upgrade.mjs --apply-safe to 1.8.0 keeps createdVersion: "1.7.0"
  const repo180 = join(dir, 'builder-180')
  mkdirSync(repo180, { recursive: true })
  for (const entry of ['package.json', 'UPGRADING.md', 'CHANGELOG.md', 'scripts', 'template', 'modules']) {
    cpSync(join(root, entry), join(repo180, entry), {
      recursive: true,
      filter: src => !src.includes('/node_modules') && !src.includes('/.cloudflare'),
    })
  }
  const pkg170 = JSON.parse(await readFile(join(repo180, 'package.json'), 'utf8'))
  pkg170.version = '1.7.0'
  await writeFile(join(repo180, 'package.json'), JSON.stringify(pkg170, null, 2) + '\n')
  const starter170 = JSON.parse(await readFile(join(repo180, 'template/starter.json'), 'utf8'))
  starter170.version = '1.7.0'
  await writeFile(join(repo180, 'template/starter.json'), JSON.stringify(starter170, null, 2) + '\n')
  git(repo180, 'init', '-q')
  git(repo180, 'add', '-A')
  git(repo180, 'commit', '-qm', 'Release 1.7.0')
  const rev170 = git(repo180, 'rev-parse', 'HEAD').trim()
  const tree170 = git(repo180, 'rev-parse', 'HEAD^{tree}').trim()

  const modernDir = join(dir, 'modern-170-site')
  execFileSync(process.execPath, [join(repo180, 'scripts/create.mjs'), '--target', modernDir, '--modules', 'image'], { stdio: 'pipe' })
  const modernInitial = JSON.parse(await readFile(join(modernDir, 'starter.json'), 'utf8'))
  assert.equal(modernInitial.version, '1.7.0')
  assert.equal(modernInitial.createdVersion, '1.7.0')
  assert.equal(modernInitial.source, rev170)
  git(modernDir, 'init', '-q')
  git(modernDir, 'add', '-A')
  git(modernDir, 'commit', '-qm', 'Initial 1.7.0 site')

  // Advance simulated upstream builder repo to 1.8.0 and pin 1.7.0 release tree in its trusted release map
  const upgradeFilesPath = join(repo180, 'scripts/upgrade-files.mjs')
  const upgradeFilesSrc = await readFile(upgradeFilesPath, 'utf8')
  const nextUpgradeFilesSrc = /\['1\.7\.0',\s*'[^']+'\]/.test(upgradeFilesSrc)
    ? upgradeFilesSrc.replace(/\['1\.7\.0',\s*'[^']+'\]/, `['1.7.0', '${tree170}']`)
    : upgradeFilesSrc.replace(
        "['1.5.1', '1b4eff4b14cbb9380c9c5b0e0ea8cdc845e6cbde'],",
        `['1.5.1', '1b4eff4b14cbb9380c9c5b0e0ea8cdc845e6cbde'],\n  ['1.7.0', '${tree170}'],`,
      )
  await writeFile(upgradeFilesPath, nextUpgradeFilesSrc)
  pkg170.version = '1.8.0'
  await writeFile(join(repo180, 'package.json'), JSON.stringify(pkg170, null, 2) + '\n')
  starter170.version = '1.8.0'
  await writeFile(join(repo180, 'template/starter.json'), JSON.stringify(starter170, null, 2) + '\n')
  git(repo180, 'add', '-A')
  git(repo180, 'commit', '-qm', 'Release 1.8.0')

  const modernUpgrade = spawnSync(process.execPath, [join(repo180, 'scripts/upgrade.mjs'), '--target', modernDir, '--apply-safe', '--json'], {
    cwd: repo180,
    encoding: 'utf8',
  })
  assert.equal(modernUpgrade.status, 0, modernUpgrade.stdout + modernUpgrade.stderr)
  const modernAfter = JSON.parse(await readFile(join(modernDir, 'starter.json'), 'utf8'))
  assert.equal(modernAfter.version, '1.8.0')
  assert.equal(modernAfter.createdVersion, '1.7.0', 'Modern site createdVersion must remain immutable across upgrades')
  assert.deepEqual(resolveDeployContentGatePolicy(modernDir), { enforce: true, createdVersion: '1.7.0' })
})

test('Compat Test 8: legacy site freshly git-cloned on a clean machine (no node_modules, no .cloudflare) stays legacy after upgrade.mjs --apply-safe', async t => {
  const v151Rev = '56f535a423889ff8cc939cbbf9c5a4237d47934d'
  const hasV151 = spawnSync('git', ['-C', root, 'cat-file', '-e', `${v151Rev}^{commit}`], { stdio: 'ignore' }).status === 0
  if (!hasV151) return t.skip('Historical v1.5.1 commit not present in shallow checkout')

  const dir = await mkdtemp(join(tmpdir(), 'a7s-compat-t8-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const git = (cwd, ...args) =>
    execFileSync('git', ['-C', cwd, '-c', 'user.name=A7s AI', '-c', 'user.email=builder@a7s.ai', '-c', 'commit.gpgsign=false', ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
    })

  // 1) Create an authentic v1.5.1 site with custom homepage and untouched legal placeholders, then push to bare remote
  const v151Repo = join(dir, 'builder-v151')
  mkdirSync(v151Repo, { recursive: true })
  const archive = join(dir, 'v151.tar')
  execFileSync('git', ['-C', root, 'archive', '--output', archive, v151Rev], { stdio: 'pipe' })
  execFileSync('tar', ['-xf', archive, '-C', v151Repo], { stdio: 'pipe' })

  const originWork = join(dir, 'origin-work')
  execFileSync(process.execPath, [join(v151Repo, 'scripts/create.mjs'), '--target', originWork, '--modules', 'image'], { stdio: 'pipe' })
  const meta = JSON.parse(await readFile(join(originWork, 'starter.json'), 'utf8'))
  meta.source = v151Rev
  await writeFile(join(originWork, 'starter.json'), JSON.stringify(meta, null, 2) + '\n')
  await writeFile(join(originWork, 'src/starter-meta.ts'), 'export const starter = ' + JSON.stringify(meta, null, 2) + '\n')
  const originalHome = "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({ component: () => <main>Cloned Legacy Product Home</main> })\n"
  await writeFile(join(originWork, 'src/routes/index.tsx'), originalHome)
  git(originWork, 'init', '-q')
  git(originWork, 'add', '-A')
  git(originWork, 'commit', '-qm', 'Legacy site snapshot')

  const bareRemote = join(dir, 'legacy-remote.git')
  execFileSync('git', ['clone', '--bare', '-q', originWork, bareRemote], { stdio: 'pipe' })

  // 2) Simulate a brand-new machine: fresh git clone with NO node_modules and NO .cloudflare cache
  const freshClone = join(dir, 'new-machine-clone')
  execFileSync('git', ['clone', '-q', bareRemote, freshClone], { stdio: 'pipe' })
  assert.equal(existsSync(join(freshClone, 'node_modules')), false)
  assert.equal(existsSync(join(freshClone, '.cloudflare')), false)

  // 3) Run real current scripts/upgrade.mjs --apply-safe on the clean clone
  const up = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', freshClone, '--apply-safe', '--json'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(up.status, 0, up.stdout + up.stderr)

  // 4) Assert legacy invariants: no createdVersion, untouched homepage, non-blocking deploy content gate (exit 0) despite legal placeholders
  const upgradedMeta = JSON.parse(await readFile(join(freshClone, 'starter.json'), 'utf8'))
  const currentBuilderVer = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version
  assert.equal(upgradedMeta.version, currentBuilderVer)
  assert.equal(Object.hasOwn(upgradedMeta, 'createdVersion'), false, 'Clean-cloned legacy site must NEVER receive createdVersion after upgrade')
  assert.equal(await readFile(join(freshClone, 'src/routes/index.tsx'), 'utf8'), originalHome, 'Homepage must remain byte-identical after upgrade')

  // Verify legacy owner-owned src/legal/content.ts is preserved untouched on upgrade and deploy gate stays non-blocking (enforce: false, exit 0)
  const legalFile = join(freshClone, 'src/legal/content.ts')
  assert.ok(existsSync(legalFile), 'Expected src/legal/content.ts in upgraded project')
  assert.match(await readFile(legalFile, 'utf8'), /\[Effective Date\]/, 'Legacy src/legal/content.ts must be preserved as owner content on upgrade')

  const policy = resolveDeployContentGatePolicy(freshClone)
  assert.deepEqual(policy, { enforce: false, createdVersion: null })

  const gate = checkDeployReadiness(freshClone)
  assert.equal(gate.ok, false)
  assert.equal(gate.enforce, false)
  assert.ok(gate.issues.length > 0, 'Expected non-blocking reminder issues for unfilled shared legal config')
  assert.doesNotThrow(() => assertDeployReadiness(freshClone, { writeWarning: () => {} }))

  // Run real `node scripts/deploy.mjs --dry-run` (with isolated local mock cf, never touches remote Cloudflare)
  installMockCf(freshClone)
  const dryRun = spawnSync(process.execPath, ['scripts/deploy.mjs', '--dry-run'], {
    cwd: freshClone,
    encoding: 'utf8',
    env: { ...process.env, STARTER_SKIP_DEPLOY_CONTENT_CHECK: undefined },
  })
  assert.equal(
    dryRun.status,
    0,
    `Legacy upgraded clone deploy:check must warn without blocking (exit 0), got:\nSTDOUT:\n${dryRun.stdout}\nSTDERR:\n${dryRun.stderr}`,
  )
  const combined = dryRun.stdout + '\n' + dryRun.stderr
  assert.match(combined, /老站兼容模式：仅提醒，不阻断/)
  assert.match(combined, /legacy site compatibility: warning only/i)
  assert.match(combined, /src\/legal\/content\.ts|site\.config\.json/)
})

test('Compat Test 9: legacy v1.5.1 & v1.6.0 sites look identical before and after upgrade across 4 archetypes (custom icon, no icon, title!=siteName, stock image homepage)', async t => {
  const v151Rev = '56f535a423889ff8cc939cbbf9c5a4237d47934d'
  const v160Rev = '60488dfd3fab0b1bf1a9245250c8e50d27b557d5'
  const hasV151 = spawnSync('git', ['-C', root, 'cat-file', '-e', `${v151Rev}^{commit}`], { stdio: 'ignore' }).status === 0
  if (!hasV151) return t.skip('Historical v1.5.1 commit not present in shallow checkout')

  const dir = await mkdtemp(join(tmpdir(), 'a7s-compat-t9-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const git = (cwd, ...args) =>
    execFileSync('git', ['-C', cwd, '-c', 'user.name=A7s AI', '-c', 'user.email=builder@a7s.ai', '-c', 'commit.gpgsign=false', ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
    })

  // Materialize real v1.5.1 generator
  const v151Repo = join(dir, 'builder-v151')
  mkdirSync(v151Repo, { recursive: true })
  const archive = join(dir, 'v151.tar')
  execFileSync('git', ['-C', root, 'archive', '--output', archive, v151Rev], { stdio: 'pipe' })
  execFileSync('tar', ['-xf', archive, '-C', v151Repo], { stdio: 'pipe' })

  const snapshotSiteState = async siteDir => {
    const starterMeta = JSON.parse(await readFile(join(siteDir, 'starter.json'), 'utf8'))
    const siteCfg = JSON.parse(await readFile(join(siteDir, 'site.config.json'), 'utf8'))
    const productCfg = existsSync(join(siteDir, 'product.config.json'))
      ? JSON.parse(await readFile(join(siteDir, 'product.config.json'), 'utf8'))
      : {}
    const syncedSeo = resolveSyncedSiteSeo(siteCfg.seo ?? {}, productCfg, siteCfg.officialDemo === true)
    const fallbackTitle = syncedSeo.title || syncedSeo.siteName || 'Launch Studio'
    const publicCfg = await resolvePublicSiteConfig(
      {},
      {
        officialDemo: siteCfg.officialDemo === true,
        fallbackTitle,
        fallbackSubtitle: syncedSeo.description,
      },
    )
    const hasFaviconSvg = existsSync(join(siteDir, 'public/favicon.svg'))
    const hasFaviconIco = existsSync(join(siteDir, 'public/favicon.ico'))
    const rootSrc = await readFile(join(siteDir, 'src/routes/__root.tsx'), 'utf8')
    const conditionalFavicon = /\.\.\.\(hasFaviconSvg\s*\?\s*\[\{\s*rel:\s*'icon'[^}]*href:\s*'\/favicon\.svg'/.test(rootSrc)
    const customIconMatch = /rel:\s*'icon'[^}]*href:\s*'([^']+)'/.exec(rootSrc)
    const explicitLinkIcon =
      customIconMatch?.[1] && !(customIconMatch[1] === '/favicon.svg' && conditionalFavicon && !hasFaviconSvg)
        ? customIconMatch[1]
        : null
    const activeTabIcon = explicitLinkIcon ?? (hasFaviconSvg ? '/favicon.svg' : hasFaviconIco ? '/favicon.ico' : null)
    const pageMarkKind = publicCfg.brandLogoUrl ? 'custom' : hasFaviconSvg ? 'favicon' : 'initial'
    const createdVersion = typeof starterMeta.createdVersion === 'string' ? starterMeta.createdVersion : null
    const studioNoIndex = Boolean(createdVersion && isAtLeastSemver(createdVersion, '1.7.0'))
    const homeHead = buildHeadMeta({
      title: fallbackTitle,
      siteName: syncedSeo.siteName || fallbackTitle,
      description: syncedSeo.description,
      siteUrl: syncedSeo.siteUrl,
      canonicalPath: '/',
      ogImage: syncedSeo.ogImage,
      twitterCard: syncedSeo.twitterCard,
    })
    const studioHead = buildHeadMeta({
      title: `Studio · ${syncedSeo.siteName || fallbackTitle}`,
      siteName: syncedSeo.siteName || fallbackTitle,
      description: syncedSeo.description,
      siteUrl: syncedSeo.siteUrl,
      canonicalPath: '/studio',
      noindex: studioNoIndex,
      ogImage: syncedSeo.ogImage,
      twitterCard: syncedSeo.twitterCard,
    })
    return {
      homeSource: await readFile(join(siteDir, 'src/routes/index.tsx'), 'utf8'),
      createdVersion,
      hasFaviconSvg,
      activeTabIcon,
      pageMarkKind,
      brandName: publicCfg.brandName,
      siteTitle: publicCfg.siteTitle,
      homeTitle: homeHead.meta.find(m => 'title' in m)?.title,
      ogTitle: homeHead.meta.find(m => m.property === 'og:title')?.content,
      ogSiteName: homeHead.meta.find(m => m.property === 'og:site_name')?.content,
      ogDescription: homeHead.meta.find(m => m.property === 'og:description')?.content,
      ogImage: homeHead.meta.find(m => m.property === 'og:image')?.content,
      homeRobots: homeHead.meta.find(m => m.name === 'robots')?.content ?? null,
      homeCanonical: homeHead.links.find(l => l.rel === 'canonical')?.href ?? null,
      studioRobots: studioHead.meta.find(m => m.name === 'robots')?.content ?? null,
      studioCanonical: studioHead.links.find(l => l.rel === 'canonical')?.href ?? null,
    }
  }

  const createLegacySite = async (name, { modules = 'image', seoOverride = {}, customHome = true, setup = async () => {} } = {}) => {
    const siteDir = join(dir, name)
    execFileSync(process.execPath, [join(v151Repo, 'scripts/create.mjs'), '--target', siteDir, '--modules', modules], { stdio: 'pipe' })
    const meta = JSON.parse(await readFile(join(siteDir, 'starter.json'), 'utf8'))
    meta.source = v151Rev
    await writeFile(join(siteDir, 'starter.json'), JSON.stringify(meta, null, 2) + '\n')
    await writeFile(join(siteDir, 'src/starter-meta.ts'), 'export const starter = ' + JSON.stringify(meta, null, 2) + '\n')

    const siteCfg = JSON.parse(await readFile(join(siteDir, 'site.config.json'), 'utf8'))
    Object.assign(siteCfg.seo, {
      siteName: 'Acme Photo Studio',
      title: 'Acme Photo Studio',
      description: 'Fast gallery delivery for portrait studios.',
      siteUrl: 'https://acme-photo.example',
      ...seoOverride,
    })
    await writeFile(join(siteDir, 'site.config.json'), JSON.stringify(siteCfg, null, 2) + '\n')

    if (customHome) {
      await writeFile(
        join(siteDir, 'src/routes/index.tsx'),
        "import { createFileRoute } from '@tanstack/react-router'\nexport const Route = createFileRoute('/')({ component: () => <main><h1>Acme Photo Studio</h1></main> })\n",
      )
    }
    await setup(siteDir)

    git(siteDir, 'init', '-q')
    git(siteDir, 'add', '-A')
    git(siteDir, 'commit', '-qm', `Initial legacy ${name}`)
    return siteDir
  }

  // Archetype 1A: Legacy site with custom public/favicon.ico (untouched __root.tsx)
  const site1a = await createLegacySite('legacy-ico', {
    setup: async siteDir => {
      await writeFile(join(siteDir, 'public/favicon.ico'), Buffer.from('ICO-CUSTOM-ICON'))
    },
  })
  const before1a = await snapshotSiteState(site1a)
  const up1a = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', site1a, '--apply-safe', '--json'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(up1a.status, 0, up1a.stdout + up1a.stderr)
  const after1a = await snapshotSiteState(site1a)
  assert.deepEqual(after1a, before1a, 'Archetype 1A (favicon.ico) must remain identical before and after upgrade')
  assert.equal(after1a.hasFaviconSvg, false)
  assert.equal(after1a.activeTabIcon, '/favicon.ico')
  assert.equal(after1a.pageMarkKind, 'initial')

  // Archetype 1B: Legacy site with custom /brand-icon.png in src/routes/__root.tsx
  const site1b = await createLegacySite('legacy-custom-root-icon', {
    setup: async siteDir => {
      await writeFile(join(siteDir, 'public/brand-icon.png'), Buffer.from('PNG-CUSTOM-ICON'))
      const rootPath = join(siteDir, 'src/routes/__root.tsx')
      const rootSrc = await readFile(rootPath, 'utf8')
      await writeFile(
        rootPath,
        rootSrc.replace(
          "{ rel: 'stylesheet', href: styles },",
          "{ rel: 'icon', href: '/brand-icon.png' },\n      { rel: 'stylesheet', href: styles },",
        ),
      )
    },
  })
  const before1b = await snapshotSiteState(site1b)
  const up1b = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', site1b, '--apply-safe', '--json'], {
    cwd: root,
    encoding: 'utf8',
  })
  // Customized src/routes/__root.tsx must be held for manual merge (exit 1) rather than overwritten.
  assert.equal(up1b.status, 1, up1b.stdout + up1b.stderr)
  const up1bJson = JSON.parse(up1b.stdout)
  assert.deepEqual(up1bJson.needsAgentMerge, ['src/routes/__root.tsx'])
  const after1b = await snapshotSiteState(site1b)
  assert.deepEqual(after1b, before1b, 'Archetype 1B (/brand-icon.png in __root.tsx) must remain identical before and after upgrade')
  assert.equal(after1b.activeTabIcon, '/brand-icon.png')

  // Archetype 2: Legacy site with NO icon files at all -> must NOT gain a default "L" public/favicon.svg
  const site2 = await createLegacySite('legacy-no-icon')
  const before2 = await snapshotSiteState(site2)
  const up2 = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', site2, '--apply-safe', '--json'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(up2.status, 0, up2.stdout + up2.stderr)
  const after2 = await snapshotSiteState(site2)
  assert.deepEqual(after2, before2, 'Archetype 2 (no icon) must remain identical before and after upgrade')
  assert.equal(after2.hasFaviconSvg, false)
  assert.equal(after2.activeTabIcon, null)
  assert.equal(after2.pageMarkKind, 'initial')

  // Archetype 3: Legacy site where site.config.json title != siteName -> top-left brandName keeps original title
  const site3 = await createLegacySite('legacy-title-vs-sitename', {
    seoOverride: {
      title: 'Acme Studio — Portrait Proofs',
      siteName: 'AcmePhoto',
      description: 'Private client proofing rooms.',
    },
  })
  const before3 = await snapshotSiteState(site3)
  const up3 = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', site3, '--apply-safe', '--json'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(up3.status, 0, up3.stdout + up3.stderr)
  const after3 = await snapshotSiteState(site3)
  assert.deepEqual(after3, before3, 'Archetype 3 (title != siteName) must remain identical before and after upgrade')
  assert.equal(after3.brandName, 'Acme Studio — Portrait Proofs')
  assert.equal(after3.ogSiteName, 'AcmePhoto')
  const serverSrc = await readFile(join(site3, 'src/server.ts'), 'utf8')
  assert.match(serverSrc, /fallbackTitle:\s*createdAtLeastV170 \? \(siteSeo\.siteName \|\| siteSeo\.title\) : \(siteSeo\.title \|\| siteSeo\.siteName\)/)

  // Archetype 4: Stock image site with untouched homepage -> stays StudioApp, /studio keeps indexable canonical (no noindex)
  const site4 = await createLegacySite('legacy-stock-image-home', {
    modules: 'image,marketing',
    customHome: false,
  })
  const before4 = await snapshotSiteState(site4)
  const up4 = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', site4, '--apply-safe', '--json'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(up4.status, 0, up4.stdout + up4.stderr)
  const after4 = await snapshotSiteState(site4)
  assert.deepEqual(after4, before4, 'Archetype 4 (untouched image homepage) must remain identical before and after upgrade')
  assert.match(after4.homeSource, /StudioApp/)
  assert.doesNotMatch(after4.homeSource, /BuildingPlaceholder/)
  assert.equal(after4.studioRobots, 'index, follow')
  assert.equal(after4.studioCanonical, 'https://acme-photo.example/studio')
  assert.equal(isPlaceholderHomepage(site4, { legacyAllowMediaStudio: true }), false)
  // Contrast: newly created >= 1.7.0 site marks /studio noindex and omits canonical
  const modernStudioHead = buildHeadMeta({
    title: 'Studio · Modern App',
    siteName: 'Modern App',
    description: 'New product',
    siteUrl: 'https://modern-app.example',
    canonicalPath: '/studio',
    noindex: isAtLeastSemver('1.7.0', '1.7.0'),
  })
  assert.equal(modernStudioHead.meta.find(m => m.name === 'robots')?.content, 'noindex, nofollow')
  assert.equal(modernStudioHead.links.find(l => l.rel === 'canonical'), undefined)

  // Verify v1.6.0 published release tree is trusted by upgrade-files.mjs (no "Cannot verify starter source or version")
  const hasV160 = spawnSync('git', ['-C', root, 'cat-file', '-e', `${v160Rev}^{commit}`], { stdio: 'ignore' }).status === 0
  if (hasV160) {
    assert.equal(trustedRelease(root, { version: '1.6.0', source: v160Rev }, v160Rev), true)
    const v160Repo = join(dir, 'builder-v160')
    mkdirSync(v160Repo, { recursive: true })
    const tar160 = join(dir, 'v160.tar')
    execFileSync('git', ['-C', root, 'archive', '--output', tar160, v160Rev], { stdio: 'pipe' })
    execFileSync('tar', ['-xf', tar160, '-C', v160Repo], { stdio: 'pipe' })
    const site160 = join(dir, 'legacy-v160-site')
    execFileSync(process.execPath, [join(v160Repo, 'scripts/create.mjs'), '--target', site160, '--modules', 'image'], { stdio: 'pipe' })
    const meta160 = JSON.parse(await readFile(join(site160, 'starter.json'), 'utf8'))
    meta160.source = v160Rev
    await writeFile(join(site160, 'starter.json'), JSON.stringify(meta160, null, 2) + '\n')
    await writeFile(join(site160, 'src/starter-meta.ts'), 'export const starter = ' + JSON.stringify(meta160, null, 2) + '\n')
    git(site160, 'init', '-q')
    git(site160, 'add', '-A')
    git(site160, 'commit', '-qm', 'Initial v1.6.0 site')
    const up160 = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', site160, '--apply-safe', '--json'], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(up160.status, 0, `v1.6.0 site upgrade must succeed:\n${up160.stdout}\n${up160.stderr}`)
    assert.equal(Object.hasOwn(JSON.parse(await readFile(join(site160, 'starter.json'), 'utf8')), 'createdVersion'), false)
  }

  // Configured BRAND_LOGO_URL takes strict priority over /favicon.svg; without BRAND_LOGO_URL and without favicon.svg keeps original initial mark
  const withCustomLogo = await resolvePublicSiteConfig({
    BRAND_NAME: 'Acme Photo Studio',
    BRAND_LOGO_URL: 'https://cdn.acme.example/logo.png',
  })
  assert.equal(withCustomLogo.brandLogoUrl, 'https://cdn.acme.example/logo.png')
  const brandMarkSrc = await readFile(join(root, 'template/src/components/site/BrandMark.tsx'), 'utf8')
  assert.match(brandMarkSrc, /logoUrl\?\.trim\(\)\s*\|\|\s*\(hasFavicon \? '\/favicon\.svg' : null\)/)
  assert.match(brandMarkSrc, /onError=\{\(\)\s*=>\s*setFailedSrc\(effectiveSrc\)\}/)
  assert.match(brandMarkSrc, /hideFallback\s*\?\s*null\s*:/)
  const footerSrc = await readFile(join(root, 'template/src/components/site/SiteFooter.tsx'), 'utf8')
  assert.match(footerSrc, /<BrandMark[\s\S]*hideFallback/)
  const deniedSrc = await readFile(join(root, 'template/src/admin/denied.ts'), 'utf8')
  assert.match(deniedSrc, /const logoHref = rawLogo \?\? \(hasFaviconSvg && createdAtLeastV170 \? '\/favicon\.svg' : null\)/)
  assert.match(deniedSrc, /本地预览不开放后台，部署后用站长邮箱登录。/)

  // Legacy non-commerce /refund preservation (including hand-edited refund.tsx) vs >= 1.7.0 non-commerce 404
  const { isRefundRouteEnabled } = await import(pathToFileURL(join(root, 'template/src/studio/site.ts')).href)
  assert.equal(isRefundRouteEnabled(false, false), true, 'Legacy (< 1.7.0 / no createdVersion) non-commerce site must keep /refund enabled (200)')
  assert.equal(isRefundRouteEnabled(false, true), false, 'New (>= 1.7.0) non-commerce site must disable /refund (404)')
  assert.equal(isRefundRouteEnabled(true, true), true, 'Commerce site must always keep /refund enabled (200)')
  assert.equal(isRefundRouteEnabled(true, false), true)

  // All 4 surfaces (server routing + sitemap, /refund route, LegalPage nav+footer, MarketingLayout footer) share isRefundRouteEnabled
  for (const rel of [
    'template/src/server.ts',
    'template/src/routes/refund.tsx',
    'template/src/legal/LegalPage.tsx',
    'modules/marketing/src/marketing/MarketingLayout.tsx',
  ]) {
    const src = await readFile(join(root, rel), 'utf8')
    assert.match(src, /\bisRefundRouteEnabled\(/, `${rel} must share isRefundRouteEnabled`)
  }
  const serverFileSrc = await readFile(join(root, 'template/src/server.ts'), 'utf8')
  assert.match(serverFileSrc, /isRefundRouteEnabled\(hasCommerceInstalled\(reqEnv\)\)[\s\S]*\/refund/)

  // Archetype 5: Legacy non-commerce site with hand-edited src/routes/refund.tsx preserves custom refund page on upgrade
  const site5 = await createLegacySite('legacy-custom-refund', {
    modules: 'image',
    setup: async siteDir => {
      const refundPath = join(siteDir, 'src/routes/refund.tsx')
      const orig = await readFile(refundPath, 'utf8')
      await writeFile(refundPath, orig + '\n// Custom owner refund policy override\n')
    },
  })
  const up5 = spawnSync(process.execPath, [join(root, 'scripts/upgrade.mjs'), '--target', site5, '--apply-safe', '--json'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(up5.status, 1, up5.stdout + up5.stderr)
  const up5Json = JSON.parse(up5.stdout)
  assert.deepEqual(up5Json.needsAgentMerge, ['src/routes/refund.tsx'])
  const afterRefundSrc = await readFile(join(site5, 'src/routes/refund.tsx'), 'utf8')
  assert.match(afterRefundSrc, /Custom owner refund policy override/)
  // Unedited non-commerce legacy site (site1a) upgraded cleanly and keeps createdVersion absent so /refund stays 200
  assert.equal(after1a.createdVersion, null)
  assert.equal(isRefundRouteEnabled(false, Boolean(after1a.createdVersion && isAtLeastSemver(after1a.createdVersion, '1.7.0'))), true)
})

test('Compat Test 10: owner content files stay untouched on upgrade, legacy marketing locales fall back without crashing, and all 6 legacy display rules honor !createdAtLeastV170', async () => {
  const { shouldRenderPricingOfferCards } = await import(
    pathToFileURL(join(root, 'modules/marketing/src/marketing/pricing-surface.ts')).href
  )
  const { resolveLandingCopy } = await import(
    pathToFileURL(join(root, 'modules/marketing/src/marketing/landing-copy.ts')).href
  )
  const { applyMarketingCopyFallbacks, marketingCopy } = await import(
    pathToFileURL(join(root, 'modules/marketing/src/marketing/i18n.ts')).href
  )
  const { getLegacySignInSubtitle } = await import(
    pathToFileURL(join(root, 'modules/commerce/src/commerce/auth/auth-copy.ts')).href
  )

  // 1. Legacy non-commerce marketing site keeps owner pricing plans & landing copy
  assert.equal(
    shouldRenderPricingOfferCards({ hasCommerce: false, catalogConfigured: false, isCustomized: false, isLegacySite: true }),
    true,
  )
  assert.equal(
    shouldRenderPricingOfferCards({ hasCommerce: false, catalogConfigured: false, isCustomized: false, isLegacySite: false }),
    false,
  )
  const baseCopy = marketingCopy('en')
  const customCopy = { ...baseCopy, featuresTitle: 'Own features title' }
  assert.equal(
    resolveLandingCopy({
      copy: customCopy,
      locale: 'en',
      product: { name: 'Launch Studio', tagline: '', brief: '', primaryAction: '', examples: [] },
      hasMedia: false,
      hasCommerce: false,
      isLegacySite: true,
    }).featuresTitle,
    'Own features title',
  )

  // 2. Legacy sign-in subtitle stays identical to v1.6.0
  assert.equal(getLegacySignInSubtitle('zh'), '登录以管理你的工作空间、积分余额与账单。')
  assert.equal(getLegacySignInSubtitle('en'), 'Sign in to manage your workspace, credits, and billing.')

  // 3. Decoupled legal/config.ts allows old src/legal/content.ts without new exports
  const pubCfgSrc = await readFile(join(root, 'template/src/kernel/public-config.ts'), 'utf8')
  assert.match(pubCfgSrc, /from '\.\.\/legal\/config\.ts'/)
  assert.doesNotMatch(pubCfgSrc, /from '\.\.\/legal\/content/)
  const siteTsSrc = await readFile(join(root, 'template/src/studio/site.ts'), 'utf8')
  assert.match(siteTsSrc, /from '\.\.\/legal\/config'/)
  assert.doesNotMatch(siteTsSrc, /from '\.\.\/legal\/content/)

  // 4. Legacy marketing locale missing v1.7.0 optional fields never throws or renders error screen
  for (const loc of ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']) {
    const full = marketingCopy(loc)
    const legacyShaped = {
      ...full,
      blog: { ...full.blog, emptyNotice: undefined },
      changelog: { title: full.changelog.title, subtitle: full.changelog.subtitle },
    }
    const recovered = applyMarketingCopyFallbacks(loc, legacyShaped)
    assert.ok(typeof recovered.blog.emptyNotice === 'string' && recovered.blog.emptyNotice.length > 4, `${loc} blog.emptyNotice fallback`)
    assert.ok(typeof recovered.changelog.defaultEntryHeading === 'string' && recovered.changelog.defaultEntryHeading.length > 4, `${loc} changelog.defaultEntryHeading fallback`)
    assert.ok(Array.isArray(recovered.changelog.defaultEntryItems) && recovered.changelog.defaultEntryItems.length >= 2, `${loc} changelog.defaultEntryItems fallback`)
  }
  const changelogRouteSrc = await readFile(join(root, 'modules/marketing/src/routes/changelog.tsx'), 'utf8')
  assert.match(changelogRouteSrc, /Array\.isArray\(copy\.changelog\.defaultEntryItems\)/)

  // 5. Legacy brand mark stays initial-only even when public/favicon.svg exists; sitemap & llms.txt include /studio
  const brandMarkSrc = await readFile(join(root, 'template/src/components/site/BrandMark.tsx'), 'utf8')
  assert.match(brandMarkSrc, /hasFavicon = hasFaviconSvg && createdAtLeastV170/)
  const serverSrc = await readFile(join(root, 'template/src/server.ts'), 'utf8')
  assert.match(serverSrc, /!createdAtLeastV170[\s\S]*\/studio/)

  // 6. Owner content files (src/legal/content.ts, src/marketing/content/*, src/marketing/locales/*) are user-owned in upgrade.mjs
  const upgradeSrc = await readFile(join(root, 'scripts/upgrade.mjs'), 'utf8')
  assert.match(upgradeSrc, /'src\/legal\/content\.ts'/)
  assert.match(upgradeSrc, /'src\/marketing\/content\/'/)
  assert.match(upgradeSrc, /'src\/marketing\/locales\/'/)
})

test('Compat Test 11: v1.1.4-shaped 8-locale marketing files (without perWeek/perQuarter/perYear or v1.7 fields) pass real typecheck and fall back cleanly', async t => {
  const { applyMarketingCopyFallbacks, marketingCopy } = await import(
    pathToFileURL(join(root, 'modules/marketing/src/marketing/i18n.ts')).href
  )
  const { cadenceSuffix } = await import(
    pathToFileURL(join(root, 'modules/marketing/src/marketing/pricing-config.ts')).href
  )

  const expectedV160Cadence = {
    en: { perWeek: '/ wk', perQuarter: '/ qtr', perYear: '/ yr' },
    zh: { perWeek: '/ 周', perQuarter: '/ 季', perYear: '/ 年' },
    ja: { perWeek: '/ 週', perQuarter: '/ 四半期', perYear: '/ 年' },
    ko: { perWeek: '/ 주', perQuarter: '/ 분기', perYear: '/ 년' },
    de: { perWeek: '/ Wo.', perQuarter: '/ Quartal', perYear: '/ Jahr' },
    fr: { perWeek: '/ sem.', perQuarter: '/ trim.', perYear: '/ an' },
    es: { perWeek: '/ sem.', perQuarter: '/ trim.', perYear: '/ año' },
    pt: { perWeek: '/ sem.', perQuarter: '/ trim.', perYear: '/ ano' },
  }

  for (const [loc, expected] of Object.entries(expectedV160Cadence)) {
    const full = marketingCopy(loc)
    const legacyPricing = { ...full.pricing }
    delete legacyPricing.perWeek
    delete legacyPricing.perQuarter
    delete legacyPricing.perYear
    const recovered = applyMarketingCopyFallbacks(loc, { ...full, pricing: legacyPricing })
    assert.equal(recovered.pricing.perWeek, expected.perWeek, `${loc} perWeek fallback`)
    assert.equal(recovered.pricing.perQuarter, expected.perQuarter, `${loc} perQuarter fallback`)
    assert.equal(recovered.pricing.perYear, expected.perYear, `${loc} perYear fallback`)
  }

  // cadenceSuffix handles missing optional fields safely even without applyMarketingCopyFallbacks
  assert.equal(cadenceSuffix('weekly', { perMonth: '/ mo' }), '/ wk')
  assert.equal(cadenceSuffix('quarterly', { perMonth: '/ mo' }), '/ qtr')
  assert.equal(cadenceSuffix('yearly', { perMonth: '/ mo' }), '/ yr')
  assert.equal(cadenceSuffix('monthly', { perMonth: '/ mo' }), '/ mo')

  // Real generated marketing site with v1.1.4-shaped 8-locale files must pass pnpm run typecheck
  const dir = await mkdtemp(join(tmpdir(), 'a7s-v114-typecheck-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  execFileSync(process.execPath, [join(root, 'scripts/create.mjs'), '--target', dir, '--modules', 'marketing,commerce'], { stdio: 'pipe' })
  for (const loc of ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']) {
    const localePath = join(dir, `src/marketing/locales/${loc}.ts`)
    let src = await readFile(localePath, 'utf8')
    src = src
      .replace(/^\s*"perWeek":.*\n/m, '')
      .replace(/^\s*"perQuarter":.*\n/m, '')
      .replace(/^\s*"perYear":.*\n/m, '')
      .replace(/^\s*"emptyNotice":.*\n/m, '')
      .replace(/^\s*"defaultEntryHeading":.*\n/m, '')
      .replace(/^\s*"defaultEntryItems":\s*\[[\s\S]*?\],?\n/m, '')
    await writeFile(localePath, src)
  }
  execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd: dir, stdio: 'pipe' })
  execFileSync('pnpm', ['run', 'typecheck'], { cwd: dir, stdio: 'pipe' })
})

test('Compat Test 12: templateNotice prompts keep field as empty string, rendered legacy legal pages have zero errors, legacy empty blog & untouched homepage preserve v1.6.0 behavior', async t => {
  const fdcSrc = await readFile(join(root, 'template/scripts/first-draft-check.mjs'), 'utf8')
  assert.doesNotMatch(fdcSrc, /删除[^。\n]*templateNotice/, 'Chinese hints must never instruct deleting templateNotice')
  assert.doesNotMatch(fdcSrc, /(?:delete|remove)\s+(?:the\s+)?default\s+templateNotice/i, 'English hints must never instruct deleting templateNotice')
  assert.match(fdcSrc, /把[^。\n]*templateNotice[^。\n]*空字符串 ""/)
  assert.match(fdcSrc, /set templateNotice to an empty string ""/)

  // Verify NextSteps omits first-draft:check for legacy sites across all 8 locales while keeping it for >= 1.7.0 sites
  const nextStepsCopySrc = await readFile(join(root, 'template/src/studio/nextStepsCopy.ts'), 'utf8')
  const legacyPromptMatches = [...nextStepsCopySrc.matchAll(/legacyManualPrompt:\s*'([^']+)'/g)]
  assert.equal(legacyPromptMatches.length, 8, 'All 8 locales must define legacyManualPrompt')
  for (const [, text] of legacyPromptMatches) {
    assert.doesNotMatch(text, /first-draft:check/)
  }

  // Real build & preview verification on a legacy site (no createdVersion):
  // 1) Legacy src/legal/content.ts with templateNotice set to "" renders /privacy, /terms, /refund cleanly (200, readable body, no Something went wrong!, no templateNotice aside)
  // 2) Legacy site with all blog posts deleted keeps /blog in nav, footer, sitemap, and omits v1.7.0 emptyNotice box
  // 3) Legacy untouched homepage omits pnpm run first-draft:check prompt
  const { previewPort, startPreview } = await import(
    pathToFileURL(join(root, 'modules/marketing/tests/marketing/preview.mjs')).href
  )
  const dir = await mkdtemp(join(tmpdir(), 'a7s-legacy-render-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  execFileSync(process.execPath, [join(root, 'scripts/create.mjs'), '--target', dir, '--modules', 'marketing,commerce'], { stdio: 'pipe' })

  // Mark as legacy site (remove createdVersion)
  const starterPath = join(dir, 'starter.json')
  const starterMeta = JSON.parse(await readFile(starterPath, 'utf8'))
  delete starterMeta.createdVersion
  await writeFile(starterPath, JSON.stringify(starterMeta, null, 2) + '\n')

  // Replace src/legal/content.ts with a v1.6.0-style file where owner set templateNotice to "" per guidance
  const hasV160 = spawnSync('git', ['-C', root, 'cat-file', '-e', '60488dfd^{commit}'], { stdio: 'ignore' }).status === 0
  assert.equal(hasV160, true, 'v1.6.0 commit 60488dfd must be available in repo')
  const v160Legal = execFileSync('git', ['-C', root, 'show', '60488dfd:template/src/legal/content.ts'], { encoding: 'utf8' })
  const cleanedV160Legal = v160Legal
    .replace(/templateNotice:\s*'[^']*'/g, "templateNotice: ''")
    .replace(/\[Effective Date\]/g, '2026-12-23')
    .replace(/\[生效日期\]/g, '2026-12-23')
    .replace(/\[14 days\]/g, '14 days')
    .replace(/\[14 天\]/g, '14 天')
    .replace(/\[5[–-]10 business days\]/g, '5–10 business days')
    .replace(/\[5[–-]10 个工作日\]/g, '5–10 个工作日')
    .replace(/\[Your Governing Jurisdiction\]/g, 'State of Delaware, United States')
    .replace(/\[适用司法管辖区\]/g, '中国北京')
    .replace(/\[support@your-domain\.com\]/g, 'help@legacy-site.io')
  await writeFile(join(dir, 'src/legal/content.ts'), cleanedV160Legal)

  // Verify scanLegalPlaceholders reports 0 findings after setting templateNotice to ""
  const fdcMod = await import(pathToFileURL(join(dir, 'scripts/first-draft-check.mjs')).href)
  assert.deepEqual(fdcMod.scanLegalPlaceholders(dir), [])

  // Delete all built-in blog articles to simulate an owner who cleared sample posts
  const blogDir = join(dir, 'src/marketing/content/blog')
  await rm(blogDir, { recursive: true, force: true })
  mkdirSync(blogDir, { recursive: true })

  execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd: dir, stdio: 'pipe' })
  execFileSync('pnpm', ['run', 'build'], { cwd: dir, stdio: 'pipe' })

  const preview = await startPreview(dir, await previewPort())
  try {
    // 1) Legal pages render 200 with readable body, no error boundary, and no templateNotice aside
    for (const path of ['/privacy', '/terms', '/refund', '/privacy?lang=zh', '/terms?lang=zh', '/refund?lang=zh']) {
      const res = await fetch(`${preview.url}${path}`, { signal: AbortSignal.timeout(15_000) })
      assert.equal(res.status, 200, `${path} must return HTTP 200`)
      const html = await res.text()
      assert.doesNotMatch(html, /Something went wrong!/, `${path} must not render error boundary`)
      assert.doesNotMatch(html, /<aside[^>]*role="note"/, `${path} must not render templateNotice aside when set to ""`)
      assert.match(html, /<h1\b[^>]*>[^<]+<\/h1>/, `${path} must render heading`)
      assert.match(html, /<h2\b[^>]*>[^<]+<\/h2>/, `${path} must render legal section headings`)
    }

    // 2) Legacy empty blog preserves /blog nav/footer, omits v1.7.0 emptyNotice, and keeps /blog in sitemap
    const landingRes = await fetch(`${preview.url}/landing`, { signal: AbortSignal.timeout(15_000) })
    assert.equal(landingRes.status, 200)
    const landingHtml = await landingRes.text()
    assert.match(landingHtml, /href="\/blog(?:\?lang=en)?"/, 'Legacy empty-blog site must keep /blog link in nav/footer')

    const blogRes = await fetch(`${preview.url}/blog`, { signal: AbortSignal.timeout(15_000) })
    assert.equal(blogRes.status, 200)
    const blogHtml = await blogRes.text()
    assert.doesNotMatch(blogHtml, /Something went wrong!/)
    assert.doesNotMatch(blogHtml, /No articles have been published yet\./, 'Legacy empty-blog site must not add v1.7.0 emptyNotice')

    const blogZhRes = await fetch(`${preview.url}/blog?lang=zh`, { signal: AbortSignal.timeout(15_000) })
    assert.equal(blogZhRes.status, 200)
    const blogZhHtml = await blogZhRes.text()
    assert.doesNotMatch(blogZhHtml, /暂无已发布的文章。/, 'Legacy empty-blog site zh must not add v1.7.0 emptyNotice')

    const sitemapRes = await fetch(`${preview.url}/sitemap.xml`, { signal: AbortSignal.timeout(15_000) })
    assert.equal(sitemapRes.status, 200)
    const sitemapXml = await sitemapRes.text()
    assert.match(sitemapXml, /\/blog<\/loc>/, 'Legacy empty-blog site must keep /blog in sitemap.xml')

    // 3) Legacy untouched homepage omits pnpm run first-draft:check
    const homeRes = await fetch(`${preview.url}/`, { signal: AbortSignal.timeout(15_000) })
    assert.equal(homeRes.status, 200)
    const homeHtml = await homeRes.text()
    assert.doesNotMatch(homeHtml, /first-draft:check/, 'Legacy untouched homepage must not mention nonexistent pnpm run first-draft:check')
  } finally {
    await preview.close()
  }
})
