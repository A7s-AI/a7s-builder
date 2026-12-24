import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  assertSafeBaseUrl,
  assertSafeOutputPath,
  assertValidImageMagicBytes,
  readBoundedImageBuffer,
} from '../template/.agents/skills/generate-asset/scripts/generate.mjs'
import { planStarterUpgrade, selectUpgradingEntries } from './upgrade.mjs'

const repoRoot = fileURLToPath(new URL('../', import.meta.url))
const templateDir = join(repoRoot, 'template')
const agentsSkillsDir = join(templateDir, '.agents', 'skills')
const claudeSkillsDir = join(templateDir, '.claude', 'skills')
const scanScript = join(agentsSkillsDir, 'security-scan', 'scripts', 'scan.mjs')
const createScript = join(repoRoot, 'scripts', 'create.mjs')

const EXPECTED_SKILLS = [
  'a7s-site-admin',
  'add-feature',
  'commerce-billing',
  'deploy-cf',
  'design-theme',
  'generate-asset',
  'growth-loop',
  'launch-audit',
  'media-providers',
  'security-scan',
  'upgrade-a7s',
]

async function walkEntries(dir, prefix = '', acc = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name)
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    const stat = await lstat(abs)
    acc.push({ abs, rel, stat })
    if (stat.isDirectory()) {
      await walkEntries(abs, rel, acc)
    }
  }
  return acc
}

test('template .agents/skills and .claude/skills maintain exact 1:1 parity with zero symlinks and zero drift', async () => {
  const agentDirs = (await readdir(agentsSkillsDir, { withFileTypes: true }))
    .filter(e => e.isDirectory())
    .map(e => e.name)
    .sort()
  const claudeDirs = (await readdir(claudeSkillsDir, { withFileTypes: true }))
    .filter(e => e.isDirectory())
    .map(e => e.name)
    .sort()

  assert.deepEqual(agentDirs, EXPECTED_SKILLS)
  assert.deepEqual(claudeDirs, EXPECTED_SKILLS)

  // Verify zero symlinks anywhere inside template/.agents or template/.claude
  const allEntries = [
    ...(await walkEntries(join(templateDir, '.agents'), '.agents')),
    ...(await walkEntries(join(templateDir, '.claude'), '.claude')),
  ]
  for (const item of allEntries) {
    assert.equal(item.stat.isSymbolicLink(), false, `Symbolic link forbidden: ${item.rel}`)
  }

  const templatePkg = JSON.parse(await readFile(join(templateDir, 'package.json'), 'utf8'))
  const knownTemplateScripts = new Set([
    ...Object.keys(templatePkg.scripts ?? {}),
    'test:commerce',
    'test:marketing',
    'test:media',
    'test:sandbox',
  ])

  const forbiddenLegacyCli = new RegExp(`\\b${'wran' + 'gler'}\\b`, 'i')
  const forbiddenBrandTerms = /\b(?:Cursor|Supastarter|MakerKit|TurboStarter|ShipAny|ShipFast)\b/i

  for (const skillName of EXPECTED_SKILLS) {
    const canonicalPath = join(agentsSkillsDir, skillName, 'SKILL.md')
    const stubPath = join(claudeSkillsDir, skillName, 'SKILL.md')
    const canonical = await readFile(canonicalPath, 'utf8')
    const stub = await readFile(stubPath, 'utf8')

    // Thin Claude Code pointer stub must stay concise and reference canonical .agents/skills/<name>/SKILL.md
    assert.ok(stub.split('\n').length <= 12, `${skillName} Claude pointer stub should stay concise`)
    assert.ok(
      stub.includes(`.agents/skills/${skillName}/SKILL.md`),
      `${skillName} Claude pointer stub must reference .agents/skills/${skillName}/SKILL.md`,
    )

    // Verify frontmatter name matches folder name
    assert.match(canonical, new RegExp(`^---[\\s\\S]*?name:\\s*${skillName}\\b`), `${skillName} missing frontmatter name`)
    assert.match(stub, new RegExp(`^---[\\s\\S]*?name:\\s*${skillName}\\b`), `${skillName} stub missing frontmatter name`)

    // Verify zero forbidden terms across skill markdown
    for (const [label, body] of [[`canonical:${skillName}`, canonical], [`stub:${skillName}`, stub]]) {
      assert.doesNotMatch(body, forbiddenLegacyCli, `${label} must not reference forbidden legacy Cloudflare CLI`)
      assert.doesNotMatch(body, forbiddenBrandTerms, `${label} must not contain forbidden brand terms`)
      assert.doesNotMatch(body, /\ba7S\b/, `${label} must spell A7s Builder consistently`)
    }

    // Verify every referenced `.agents/skills/...` path exists on disk
    for (const [, refPath] of canonical.matchAll(/`(\.agents\/skills\/[^`\s]+)`/g)) {
      const target = join(templateDir, refPath)
      const stat = await lstat(target)
      assert.ok(stat.isFile(), `${skillName} references missing file: ${refPath}`)
    }

    // Verify every referenced `pnpm run <script>` exists in template/package.json (or known module scripts)
    for (const [, scriptName] of canonical.matchAll(/\bpnpm\s+run\s+([a-z0-9:_-]+)/g)) {
      assert.ok(knownTemplateScripts.has(scriptName), `${skillName} references unknown npm script: ${scriptName}`)
    }
  }

  // Verify synced non-pointer admin-client copy matches the served control-plane asset byte-for-byte.
  const servedClient = await readFile(join(templateDir, 'src', 'admin', 'control-plane', 'skill-assets', 'admin-client.mjs'), 'utf8')
  const skillClient = await readFile(join(agentsSkillsDir, 'a7s-site-admin', 'scripts', 'admin-client.mjs'), 'utf8')
  assert.equal(skillClient, servedClient)
  const claudeAdminStub = await readFile(join(claudeSkillsDir, 'a7s-site-admin', 'SKILL.md'), 'utf8')
  assert.equal(claudeAdminStub.trimEnd().split('\n').length, 7)

  // Verify create.mjs distributes both .agents/skills and .claude/skills into generated projects
  const tmp = await mkdtemp(join(tmpdir(), 'a7s-skills-gen-'))
  try {
    const gen = spawnSync(process.execPath, [createScript, '--target', tmp], { encoding: 'utf8' })
    assert.equal(gen.status, 0, gen.stderr)
    const generatedClaude = await readFile(join(tmp, 'CLAUDE.md'), 'utf8')
    assert.equal(
      generatedClaude.split(/\r?\n/, 1)[0],
      '@AGENTS.md',
      'Generated project CLAUDE.md line 1 must be strictly "@AGENTS.md"',
    )
    for (const skillName of EXPECTED_SKILLS) {
      assert.ok((await lstat(join(tmp, '.agents', 'skills', skillName, 'SKILL.md'))).isFile())
      assert.ok((await lstat(join(tmp, '.claude', 'skills', skillName, 'SKILL.md'))).isFile())
    }
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})

test('security-scan/scripts/scan.mjs passes clean generated project and flags HIGH findings accurately', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-sec-scan-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const gen = spawnSync(process.execPath, [createScript, '--target', dir], { encoding: 'utf8' })
  assert.equal(gen.status, 0, gen.stderr)

  const runScan = () =>
    spawnSync(process.execPath, [scanScript, '--target', dir, '--json'], { encoding: 'utf8' })

  // 1) Clean generated project passes with exit code 0 and 0 HIGH findings.
  const clean = runScan()
  assert.equal(clean.status, 0, clean.stdout + clean.stderr)
  const cleanJson = JSON.parse(clean.stdout)
  assert.equal(cleanJson.high, 0)

  // 2) Inject forbidden files & secrets -> exit code 1 with exact HIGH rules.
  await writeFile(join(dir, '.dev.vars'), 'EVOLINK_API_KEY=secret\n')
  await writeFile(join(dir, 'deploy.secrets.json'), '{}')
  await writeFile(join(dir, 'wran' + 'gler.toml'), 'name = "bad"\n')
  await writeFile(
    join(dir, 'src', 'leak.ts'),
    [
      `export const k = "${'sk_live_' + '1234567890abcdef1234'}";`,
      `export const s = "${'a7s_sk_' + 'abcdef1234567890'}";`,
      `export const adm = "${'a7s_adm_' + 'abcdefghijklmnopqrstuvwxyz0123456789'}";`,
      'export async function badTx(db: any) { return db.transaction(() => {}) }',
      'export const badHtml = { dangerouslySetInnerHTML: { __html: "<b>x</b>" } };',
    ].join('\n') + '\n',
  )
  await symlink(join(dir, 'package.json'), join(dir, 'bad-link.json'))

  const dirty = runScan()
  assert.equal(dirty.status, 1)
  const dirtyJson = JSON.parse(dirty.stdout)
  const rules = new Set(dirtyJson.findings.filter(f => f.severity === 'HIGH').map(f => f.rule))
  const mediumRules = new Set(dirtyJson.findings.filter(f => f.severity === 'MEDIUM').map(f => f.rule))
  assert.ok(rules.has('secret-file-present'))
  assert.ok(rules.has('cf-cli-only'))
  assert.ok(rules.has('stripe-live-key'))
  assert.ok(rules.has('a7s-server-key-in-client'))
  assert.ok(rules.has('a7s-admin-agent-key'))
  assert.ok(rules.has('no-symlink'))
  assert.ok(mediumRules.has('d1-no-transaction'))
  assert.ok(mediumRules.has('xss-dangerously-set-inner-html'))
})

test('upgrade:starter --plan classifies autoUpgrade / userOwned / needsAgentMerge and selects UPGRADING.md entries', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-upgrade-plan-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const gen = spawnSync(process.execPath, [createScript, '--target', dir, '--add', 'marketing,a7s'], { encoding: 'utf8' })
  assert.equal(gen.status, 0, gen.stderr)

  // Simulate an older supported project (v1.1.4) with a customized homepage (userOwned) and customized server.ts (needsAgentMerge)
  const metaPath = join(dir, 'starter.json')
  const meta = JSON.parse(await readFile(metaPath, 'utf8'))
  meta.version = '1.1.4'
  await writeFile(metaPath, JSON.stringify(meta, null, 2) + '\n')
  await writeFile(join(dir, 'src', 'routes', 'index.tsx'), '// custom product home\n')
  const serverOrig = await readFile(join(dir, 'src', 'server.ts'), 'utf8')
  await writeFile(join(dir, 'src', 'server.ts'), '// custom header comment\n' + serverOrig)
  // Remove one new skill file so it appears in autoUpgrade
  await rm(join(dir, '.agents', 'skills', 'upgrade-a7s', 'SKILL.md'))

  const plan = await planStarterUpgrade({ target: dir, repoRoot })
  assert.equal(plan.fromVersion, '1.1.4')
  assert.ok(plan.userOwned.includes('src/routes/index.tsx'))
  assert.ok(plan.userOwned.includes('site.config.json'))
  assert.ok(plan.needsAgentMerge.includes('src/server.ts'))
  assert.ok(plan.autoUpgrade.includes('.agents/skills/upgrade-a7s/SKILL.md'))
  assert.equal(plan.conflicts.length, 0)
  assert.ok(plan.upgradingEntries.some(e => e.version === '1.2.0'))
  assert.ok(plan.upgradingEntries.some(e => e.version === '1.3.0'))

  // Verify CLI invocation with --plan succeeds with JSON output
  const cli = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'upgrade.mjs'), '--target', dir, '--plan', '--json'], {
    encoding: 'utf8',
  })
  assert.equal(cli.status, 0, cli.stderr)
  const parsed = JSON.parse(cli.stdout)
  assert.equal(parsed.fromVersion, '1.1.4')

  // Verify selectUpgradingEntries ordering (oldest -> newest)
  const upgradingMd = await readFile(join(repoRoot, 'UPGRADING.md'), 'utf8')
  const entries = selectUpgradingEntries(upgradingMd, '1.0.7', '1.1.3')
  assert.deepEqual(
    entries.map(e => e.version),
    ['1.0.11', '1.1.0', '1.1.1', '1.1.2', '1.1.3'],
  )

  // Verify generate-asset CLI --dry-run runs cleanly with zero dependencies
  const genAsset = spawnSync(
    process.execPath,
    [
      join(dir, '.agents', 'skills', 'generate-asset', 'scripts', 'generate.mjs'),
      '--prompt',
      'Minimalist studio desk scene',
      '--output',
      'public/assets/hero.png',
      '--dry-run',
    ],
    { cwd: dir, encoding: 'utf8' },
  )
  assert.equal(genAsset.status, 0, genAsset.stderr)
  const dryJson = JSON.parse(genAsset.stdout)
  assert.equal(dryJson.dryRun, true)
  assert.equal(dryJson.provider, 'evolink')
})

test('P1-4: generate-asset rejects unsafe base URLs and ancestor symlinks', async t => {
  assert.equal(assertSafeBaseUrl('https://api.evolink.ai/'), 'https://api.evolink.ai')
  assert.throws(() => assertSafeBaseUrl('http://api.evolink.ai'), /https:/i)
  assert.throws(() => assertSafeBaseUrl('https://user:pass@api.evolink.ai'), /userinfo/i)
  assert.throws(() => assertSafeBaseUrl('https://api.evolink.ai?foo=1'), /query/i)
  assert.throws(() => assertSafeBaseUrl('https://api.evolink.ai#frag'), /fragment/i)
  assert.throws(() => assertSafeBaseUrl('https://evil.example.test'), /unapproved API base URL/i)
  assert.equal(
    assertSafeBaseUrl('https://custom-ai.example.test/v1/', { allowCustomHost: true }),
    'https://custom-ai.example.test/v1',
  )
  assert.throws(() => assertSafeBaseUrl('https://localhost/v1', { allowCustomHost: true }), /loopback/i)
  for (const privateUrl of [
    'https://10.0.0.1/v1',
    'https://172.16.0.1/v1',
    'https://192.168.1.1/v1',
    'https://169.254.169.254/latest/meta-data',
    'https://0.0.0.0/v1',
    'https://127.0.0.2/v1',
    'https://[::ffff:169.254.169.254]/v1',
    'https://[fe80::1]/v1',
    'https://[fd00::1]/v1',
  ]) {
    assert.throws(
      () => assertSafeBaseUrl(privateUrl, { allowCustomHost: true }),
      /loopback, private, or link-local/i,
      `Must block private/metadata URL: ${privateUrl}`,
    )
  }

  // P2-S3: Magic-byte verification accepts valid PNG/JPEG/WebP and rejects spoofed HTML/SVG.
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
  const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])
  const validWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1')
  assert.equal(assertValidImageMagicBytes(validPng), 'png')
  assert.equal(assertValidImageMagicBytes(validJpeg), 'jpeg')
  assert.equal(assertValidImageMagicBytes(validWebp), 'webp')
  const spoofedRes = new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', {
    headers: { 'Content-Type': 'image/png' },
  })
  await assert.rejects(() => readBoundedImageBuffer(spoofedRes), /magic-byte/i)
  const validRes = new Response(validPng, { headers: { 'Content-Type': 'image/png' } })
  assert.equal((await readBoundedImageBuffer(validRes)).byteLength, validPng.byteLength)

  const dir = await mkdtemp(join(tmpdir(), 'a7s-gen-symlink-'))
  const outside = await mkdtemp(join(tmpdir(), 'a7s-gen-outside-'))
  t.after(async () => {
    await rm(dir, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  })

  await mkdir(join(dir, 'public'), { recursive: true })
  await symlink(outside, join(dir, 'public', 'linked-assets'))
  await assert.rejects(
    () => assertSafeOutputPath(dir, 'public/linked-assets/hero.png'),
    /symbolic link/i,
  )
  await assert.rejects(() => assertSafeOutputPath(dir, '../escape.png'), /outside project/i)
})

test('P1-5: security-scan downgrades gitignored local .dev.vars to INFO, flags tracked .dev.vars HIGH, and catches git mv on 0001..0008 migrations', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-sec-git-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const gen = spawnSync(process.execPath, [createScript, '--target', dir, '--add', 'commerce'], { encoding: 'utf8' })
  assert.equal(gen.status, 0, gen.stderr)

  const git = (...args) =>
    execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git('init')
  git('config', 'user.email', 'test@example.test')
  git('config', 'user.name', 'Test User')
  git('add', '-A')
  git('commit', '-m', 'init')

  // 1) Local untracked .dev.vars protected by .gitignore -> INFO (exit code 0)
  await writeFile(join(dir, '.dev.vars'), 'EVOLINK_API_KEY=local-dev-only\n')
  const ignoredRes = spawnSync(process.execPath, [scanScript, '--target', dir, '--json'], { encoding: 'utf8' })
  assert.equal(ignoredRes.status, 0, ignoredRes.stdout + ignoredRes.stderr)
  const ignoredJson = JSON.parse(ignoredRes.stdout)
  assert.equal(ignoredJson.high, 0)
  assert.ok(ignoredJson.findings.some(f => f.severity === 'INFO' && f.rule === 'secret-file-present'))

  // 2) Force-tracked .dev.vars -> HIGH (exit code 1)
  git('add', '-f', '.dev.vars')
  const trackedRes = spawnSync(process.execPath, [scanScript, '--target', dir, '--json'], { encoding: 'utf8' })
  assert.equal(trackedRes.status, 1)
  const trackedJson = JSON.parse(trackedRes.stdout)
  assert.ok(trackedJson.findings.some(f => f.severity === 'HIGH' && f.rule === 'secret-file-present'))

  // Unstage .dev.vars, then test `git mv` renaming an immutable 0001..0011 migration out of commerce/migrations/
  git('rm', '--cached', '.dev.vars')
  git('mv', 'commerce/migrations/0001_identity.sql', 'commerce/migrations/0099_renamed.sql')
  const mvRes = spawnSync(process.execPath, [scanScript, '--target', dir, '--json'], { encoding: 'utf8' })
  assert.equal(mvRes.status, 1)
  const mvJson = JSON.parse(mvRes.stdout)
  assert.ok(
    mvJson.findings.some(f => f.severity === 'HIGH' && f.rule === 'immutable-commerce-migration'),
    'git mv of 0001..0011 migration must trigger HIGH finding',
  )

  // Restore 0001 and verify modifying 0009 / 0010 is ALSO flagged HIGH (P1-S1)
  git('mv', 'commerce/migrations/0099_renamed.sql', 'commerce/migrations/0001_identity.sql')
  const mig0009 = join(dir, 'commerce', 'migrations', '0009_admin_platform.sql')
  await writeFile(mig0009, (await readFile(mig0009, 'utf8')) + '\n-- tampered\n')
  const mig0010 = join(dir, 'commerce', 'migrations', '0010_admin_agent_control_plane.sql')
  await writeFile(mig0010, (await readFile(mig0010, 'utf8')) + '\n-- tampered\n')
  const additions = [
    'commerce/migrations/0013_read_path_indexes.sql',
    'commerce/migrations/0014_account_scoped_balance_view.sql',
    'media/migrations/0002_job_indexes.sql',
  ]
  for (const file of additions) await writeFile(join(dir, file), '-- replacement\n')
  const modRes = spawnSync(process.execPath, [scanScript, '--target', dir, '--json'], { encoding: 'utf8' })
  assert.equal(modRes.status, 1)
  const modJson = JSON.parse(modRes.stdout)
  const flaggedFiles = new Set(
    modJson.findings.filter(f => f.severity === 'HIGH' && f.rule === 'immutable-commerce-migration').map(f => f.file),
  )
  assert.ok(flaggedFiles.has('commerce/migrations/0009_admin_platform.sql'))
  assert.ok(flaggedFiles.has('commerce/migrations/0010_admin_agent_control_plane.sql'))
  for (const file of additions) {
    assert.ok(modJson.findings.some(f => f.file === file && f.severity === 'HIGH' &&
      f.rule === 'immutable-' + file.split('/')[0] + '-migration'), file)
  }
})

test('a generated scanner protects tracked Commerce settlement SQL and leaves owner migrations alone', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'commerce-scan-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  execFileSync(process.execPath, [createScript, '--target', dir, '--add', 'commerce'])
  const previous = 'commerce/migrations/0014_account_scoped_balance_view.sql'
  const settlement = 'commerce/migrations/0015_payment_settlement.sql'
  const owner = 'app-migrations/0015_payment_settlement.sql'
  const git = (...args) => execFileSync('git', ['-C', dir, ...args])
  const save = () => git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org',
    '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Snapshot')
  const check = expected => {
    const scan = spawnSync(process.execPath, ['.agents/skills/security-scan/scripts/scan.mjs', '--json'], {
      cwd: dir, encoding: 'utf8',
    })
    assert.equal(scan.status, expected.length ? 1 : 0, scan.stdout + scan.stderr)
    const files = JSON.parse(scan.stdout).findings
      .filter(f => f.severity === 'HIGH' && f.rule === 'immutable-commerce-migration')
      .map(f => f.file)
    assert.deepEqual(files.sort(), expected)
  }
  git('init', '-q')
  await mkdir(join(dir, 'app-migrations'), { recursive: true })
  await writeFile(join(dir, owner), '-- owner schema\n')
  git('add', previous, owner)
  // First-time staging of an unmodified starter migration before initial commit must not trigger a false HIGH.
  check([])
  save()
  // A clean upgrade writes a previously absent file without staging it.
  check([])
  git('add', settlement)
  // Staging a newly added unmodified starter migration before commit must not trigger a false HIGH.
  check([])
  const originalSettlement = await readFile(join(dir, settlement), 'utf8')
  await writeFile(join(dir, settlement), originalSettlement + '\n-- tampered before first commit\n')
  git('add', settlement)
  // Staging a tampered migration on first add must still fail HIGH.
  check([settlement])
  await writeFile(join(dir, settlement), originalSettlement)
  git('add', settlement)
  check([])
  save()
  await writeFile(join(dir, owner), '-- owner update\n')
  check([])
  await writeFile(join(dir, previous), '-- changed view\n')
  check([previous])
  await writeFile(join(dir, settlement), '-- changed settlement\n')
  check([previous, settlement])
  await rm(join(dir, settlement))
  check([previous, settlement])
  git('restore', '--', settlement)
  git('mv', settlement, 'renamed.sql')
  check([previous, settlement])
})

test('P0-U1: upgrade:starter --plan rejects pre-v1.1.4 (v1.1.3) with migration guidance and accepts unmodified real v1.2.0 Commerce/Full projects with 0 conflicts', async t => {
  const v113Rev = 'a4aa4dc'
  const v120Rev = 'fc3a397'
  const hasV113 = spawnSync('git', ['-C', repoRoot, 'cat-file', '-e', `${v113Rev}^{commit}`], { stdio: 'ignore' }).status === 0
  const hasV120 = spawnSync('git', ['-C', repoRoot, 'cat-file', '-e', `${v120Rev}^{commit}`], { stdio: 'ignore' }).status === 0
  if (!hasV113 || !hasV120) return

  const work = await mkdtemp(join(tmpdir(), 'a7s-upg-v120-'))
  t.after(() => rm(work, { recursive: true, force: true }))

  // 1) Pre-v1.1.4 (v1.1.3) explains unsupported automatic upgrade cleanly without suggesting --apply-safe
  const tar113 = join(work, 'v113.tar')
  const v113Src = join(work, 'v113-src')
  await mkdir(v113Src, { recursive: true })
  assert.equal(spawnSync('git', ['-C', repoRoot, 'archive', '-o', tar113, v113Rev], { encoding: 'utf8' }).status, 0)
  assert.equal(spawnSync('tar', ['-xf', tar113, '-C', v113Src], { encoding: 'utf8' }).status, 0)
  const v113App = join(work, 'v113-base')
  assert.equal(spawnSync(process.execPath, [join(v113Src, 'scripts', 'create.mjs'), '--target', v113App], { encoding: 'utf8' }).status, 0)
  const v113Cli = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'upgrade.mjs'), '--target', v113App, '--plan', '--json'], {
    encoding: 'utf8',
  })
  assert.equal(v113Cli.status, 1)
  const v113Plan = JSON.parse(v113Cli.stdout)
  assert.equal(v113Plan.unsupportedVersion, true)
  assert.doesNotMatch(v113Plan.next, /--apply-safe/)

  // 2) Supported v1.2.0 (fc3a397) upgrades with 0 conflicts and groups new migrations cleanly
  const tarPath = join(work, 'v120.tar')
  const v120Src = join(work, 'v120-src')
  await mkdir(v120Src, { recursive: true })
  assert.equal(spawnSync('git', ['-C', repoRoot, 'archive', '-o', tarPath, v120Rev], { encoding: 'utf8' }).status, 0)
  assert.equal(spawnSync('tar', ['-xf', tarPath, '-C', v120Src], { encoding: 'utf8' }).status, 0)

  for (const [label, args] of [
    ['base', []],
    ['commerce', ['--add', 'commerce']],
    ['full', ['--preset', 'launch-assistant', '--add', 'commerce,marketing,media,a7s']],
  ]) {
    const appDir = join(work, `v120-${label}`)
    const gen = spawnSync(process.execPath, [join(v120Src, 'scripts', 'create.mjs'), '--target', appDir, ...args], {
      encoding: 'utf8',
    })
    assert.equal(gen.status, 0, `${label}: ${gen.stderr}`)

    const cli = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'upgrade.mjs'), '--target', appDir, '--plan', '--json'], {
      encoding: 'utf8',
    })
    assert.equal(cli.status, 0, `v1.2.0 ${label} upgrade --plan must exit 0: ${cli.stdout}\n${cli.stderr}`)
    const plan = JSON.parse(cli.stdout)
    assert.deepEqual(plan.conflicts, [], `v1.2.0 ${label} must have 0 conflicts`)

    assert.ok(Array.isArray(plan.newFiles), 'plan must include newFiles array')
    assert.equal(plan.starterMetaPatch.version, plan.toVersion)
    assert.equal(plan.starterMetaPatch.starterJson.version, plan.toVersion)
    for (const mig of plan.migrationsToApply) {
      assert.ok(plan.newFiles.includes(mig), `migration ${mig} in migrationsToApply must be a new file`)
      assert.ok(plan.autoUpgrade.includes(mig), `new migration ${mig} must be auto-addable`)
    }

    if (label !== 'base') {
      assert.ok(
        plan.autoUpgrade.includes('src/commerce/billing.ts'),
        `v1.2.0 ${label} unmodified billing.ts should fast-forward in autoUpgrade`,
      )
      assert.ok(
        plan.newFiles.includes('commerce/migrations/0013_read_path_indexes.sql') &&
          plan.autoUpgrade.includes('commerce/migrations/0013_read_path_indexes.sql'),
        `v1.2.0 ${label} 0013 new migration must be cleanly classified in newFiles/autoUpgrade`,
      )
      assert.ok(
        plan.newFiles.includes('commerce/migrations/0014_account_scoped_balance_view.sql') &&
          plan.newFiles.includes('commerce/migrations/0015_payment_settlement.sql'),
        `v1.2.0 ${label} 0014 and 0015 new migrations must be cleanly classified in newFiles`,
      )
    }
  }

  // Customized v1.2.0 billing.ts must STILL fail closed with SHA-256 conflict.
  const customDir = join(work, 'v120-commerce-custom-billing')
  assert.equal(
    spawnSync(process.execPath, [join(v120Src, 'scripts', 'create.mjs'), '--target', customDir, '--add', 'commerce'], {
      encoding: 'utf8',
    }).status,
    0,
  )
  const billingPath = join(customDir, 'src', 'commerce', 'billing.ts')
  await writeFile(billingPath, (await readFile(billingPath, 'utf8')) + '\n// custom user patch\n')
  const customCli = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'upgrade.mjs'), '--target', customDir, '--plan', '--json'], {
    encoding: 'utf8',
  })
  assert.equal(customCli.status, 1, 'Customized v1.1.3 billing.ts must still fail closed with exit 1')
  const customPlan = JSON.parse(customCli.stdout)
  assert.ok(customPlan.conflicts.some(c => c.path === 'src/commerce/billing.ts'))
})

test('P1-6: upgrade:starter --plan reports zero false-positive autoUpgrade or needsAgentMerge on unmodified Base, Marketing, Commerce, and Full generated projects', async t => {
  const cases = [
    ['base', []],
    ['marketing', ['--add', 'marketing,a7s']],
    ['commerce', ['--add', 'commerce']],
    ['full', ['--preset', 'launch-assistant', '--add', 'commerce,marketing,media,a7s,sandbox']],
  ]

  for (const [label, args] of cases) {
    const dir = await mkdtemp(join(tmpdir(), `a7s-upg-clean-${label}-`))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const gen = spawnSync(process.execPath, [createScript, '--target', dir, ...args], { encoding: 'utf8' })
    assert.equal(gen.status, 0, `${label}: ${gen.stderr}`)

    const plan = await planStarterUpgrade({ target: dir, repoRoot })
    assert.deepEqual(plan.autoUpgrade, [], `${label} unexpected autoUpgrade`)
    assert.deepEqual(plan.needsAgentMerge, [], `${label} unexpected needsAgentMerge`)
    assert.ok(!plan.notes.some(note => note.includes('account-custom.tsx')), `${label} unexpected account review`)
    assert.deepEqual(plan.conflicts, [], `${label} unexpected conflicts`)
    if (label === 'base' || label === 'marketing') {
      for (const file of ['src/commerce/account-custom.tsx', 'src/commerce/account-custom.types.ts']) {
        await assert.rejects(lstat(join(dir, file)), { code: 'ENOENT' })
        assert.ok(!plan.newFiles.includes(file), `${label} must not install ${file}`)
        assert.ok(!plan.userOwned.includes(file), `${label} must not claim ${file}`)
      }
    }
  }
})

test('upgrade:starter preserves customized src/commerce/account-custom.tsx and creates it if missing', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-upg-account-custom-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const gen = spawnSync(process.execPath, [createScript, '--target', dir, '--add', 'commerce'], { encoding: 'utf8' })
  assert.equal(gen.status, 0, gen.stderr)

  const file = 'src/commerce/account-custom.tsx'
  const customPath = join(dir, file)
  const stock = await readFile(customPath)
  for (const [label, source] of [
    ['zero bytes', ''],
    ['unrelated export', 'export const existing = true\r\n'],
    ['valid customization', "import type { AccountCustomization } from './account-custom.types.ts'\r\n" +
      'export const accountCustomization: AccountCustomization = { hideUnavailableSkuCode: true }\r\n'],
    ['same length edit', stock.toString().replace('User-owned', 'Site-owned')],
  ]) {
    await t.test(label, async () => {
      await writeFile(customPath, source)
      for (let attempt = 0; attempt < 2; attempt++) {
        const plan = await planStarterUpgrade({ target: dir, repoRoot })
        assert.deepEqual(await readFile(customPath), Buffer.from(source))
        assert.ok(plan.userOwned.includes(file))
        assert.ok(!plan.autoUpgrade.includes(file))
        assert.ok(!plan.newFiles.includes(file))
        assert.deepEqual(plan.conflicts, [])
        assert.ok(plan.needsAgentMerge.includes(file))
        const note = plan.notes.find(text => text.includes(file))
        assert.match(note, /TS2306/)
        assert.match(note, /TS2305/)
        assert.ok(note.includes("import type { AccountCustomization } from './account-custom.types.ts'"))
        assert.match(note, /export const accountCustomization: AccountCustomization = \{\}/)
      }
    })
  }

  await rm(customPath)
  const missingPlan = await planStarterUpgrade({ target: dir, repoRoot })
  assert.ok(missingPlan.autoUpgrade.includes(file))
  assert.ok(missingPlan.newFiles.includes(file))
  assert.ok(!missingPlan.userOwned.includes(file))
  assert.ok(!missingPlan.needsAgentMerge.includes(file))
  assert.ok(!missingPlan.notes.some(note => note.includes(file)))
  await assert.rejects(lstat(customPath), { code: 'ENOENT' })
  assert.deepEqual(missingPlan.conflicts, [])

  await writeFile(customPath, stock)
  const restored = await planStarterUpgrade({ target: dir, repoRoot })
  assert.ok(restored.userOwned.includes(file))
  assert.ok(!restored.needsAgentMerge.includes(file))
  assert.ok(!restored.notes.some(note => note.includes(file)))
})
