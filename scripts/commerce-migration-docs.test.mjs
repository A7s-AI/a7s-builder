import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { CROSS_PLATFORM_APPLY_COMMAND, CROSS_PLATFORM_PLAN_COMMAND } from '../template/src/admin/updates.ts'
import { locateLocalShard } from '../modules/commerce/commerce/preflight.mjs'
import { DOC_LOCALES } from './check-docs-contracts.mjs'
import { extractReleaseNotes, prependReleaseToUpgrading } from './release/changelog.mjs'
import { prepareRelease } from './release/prepare.mjs'
import { selectUpgradingEntries } from './upgrade.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))

const examples = [
  'node commerce/preflight.mjs --local "$SQLITE_FILE" --origin "$ORIGIN" --mode test',
  'node commerce/preflight.mjs --remote "$DB_ID" --profile "$PROFILE" --origin "$ORIGIN" --mode live',
]

const localGuides = [
  'UPGRADING.md', 'START.md', 'template/.agents/skills/upgrade-a7s/SKILL.md',
  ...DOC_LOCALES.map(lang => `docs/modules/04-commerce/${lang}.md`),
]

const preview = 'node commerce/preflight.mjs --local-preview'
const canonical = 'https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md'

test('the direct entry exactly matches the Updates application command', async () => {
  const guide = await readFile(join(root, 'UPGRADING.md'), 'utf8')
  const entry = guide.split('### First command for older sites\n')[1]?.split('\n##')[0]
  assert.ok(entry?.includes('```sh\n' + CROSS_PLATFORM_APPLY_COMMAND + '\n```'))
  assert.equal(guide.split(CROSS_PLATFORM_APPLY_COMMAND).length, 2)
  assert.equal(guide.includes(CROSS_PLATFORM_PLAN_COMMAND), false)
  const flow = guide.split('\n### First command')[0]
  assert.deepEqual([...flow.matchAll(/^(\d)\. /gm)].map(match => match[1]), ['1', '2', '3'])
  assert.match(flow, /--apply-safe[\s\S]*--migrate --remote-config[\s\S]*--verify/)
  for (const term of ['Node 24', 'Git', 'pnpm', 'v1.1.4', '--plan', 'four commands', '--local-port',
    '--yes', 'recovery point', 'Next:', 'verified', 'deploy', '0015']) assert.ok(flow.includes(term), term)
  assert.doesNotMatch(flow, /<[^>]+>|\/path\/to/)
})

test('guides link to the same procedure and omit the old database search', async t => {
  for (const file of [...localGuides, 'docs/INSTALLATION.md', 'docs/INSTALLATION.zh-CN.md']) {
    await t.test(file, async () => {
      const doc = await readFile(join(root, file), 'utf8')
      assert.doesNotMatch(doc, /miniflare-D1DatabaseObject|new DatabaseSync|const scratch = mkdtempSync/)
      if (file !== 'UPGRADING.md') {
        assert.doesNotMatch(doc, /mkdtempSync|node -e "const\{mkdtemp/)
        assert.match(doc, /UPGRADING\.md#(?:upgrade-an-existing-site|first-command-for-older-sites)\)/)
      }
      if (localGuides.includes(file)) {
        assert.equal(doc.split('```sh\n' + preview + '\n```').length, 2)
        for (const term of ['--local-port', '--media', '--migrate', '--verify', '--remote-config', '--local',
          'v1.5.0', '0015', '#migrate-and-verify-commerce']) assert.ok(doc.includes(term), term)
      }
      assertTargeted(doc, file)
    })
  }
})

test('the preview lookup selects exactly one stopped preview and preserves WAL state', async t => {
  const cwd = await mkdtemp(join(await realpath(tmpdir()), 'preview with spaces '))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const dir = join(cwd, '.cloudflare/state/v3/d1/miniflare-D1DatabaseObject')
  await mkdir(dir, { recursive: true })
  const origin = 'http://127.0.0.1:5188'
  const other = 'http://127.0.0.1:5199'
  const source = join(cwd, 'source.sqlite')
  const file = join(dir, 'preview.sqlite')
  const db = new DatabaseSync(source)
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE starter_environment(slot INTEGER PRIMARY KEY, origin TEXT, mode TEXT)')
    db.prepare("INSERT INTO starter_environment VALUES (1, ?, 'test')").run(origin)
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    await copyFile(source, file)
    await copyFile(source, join(dir, 'metadata.sqlite'))
    db.prepare('UPDATE starter_environment SET origin = ?').run(other)
    for (const suffix of ['-wal', '-shm']) await copyFile(source + suffix, file + suffix)
  } finally {
    db.close()
  }
  const snapshot = async () => Promise.all((await readdir(dir)).sort().map(async name =>
    [name, createHash('sha256').update(await readFile(join(dir, name))).digest('hex')]))
  async function check(expected, target = origin, mode = 'test') {
    const before = await snapshot()
    const lookup = locateLocalShard(join(cwd, '.cloudflare/state'), target, mode, cwd)
    if (expected) assert.equal(await lookup, expected)
    else await assert.rejects(lookup, error => {
      assert.match(error.message, /unique local shard/)
      assert.doesNotMatch(error.message, /127\.0\.0\.1|\b(?:test|live)\b/)
      return true
    })
    assert.deepEqual(await snapshot(), before)
  }
  await t.test('committed WAL and shared memory', () => check(file, other))
  await rm(file + '-shm')
  await t.test('WAL without shared memory', () => check(file, other))
  await t.test('the superseded marker does not match', () => check(null))
  await rm(file + '-wal')
  await t.test('checkpointed main file without sidecars', () => check(file))
  await t.test('wrong mode', () => check(null, origin, 'live'))
  await copyFile(source, join(dir, 'second.sqlite'))
  await t.test('another port does not match', () => check(file))
  await copyFile(file, join(dir, 'duplicate.sqlite'))
  await t.test('ambiguous marker', () => check(null))
})

test('each localized Commerce guide separates five decisions from three commands', async t => {
  for (const lang of DOC_LOCALES) {
    await t.test(lang, async () => {
      const doc = await readFile(join(root, 'docs/modules/04-commerce', lang + '.md'), 'utf8')
      const section = doc.split('\n## ').at(-1)
      const steps = [...section.matchAll(/^(\d+)\. (.+)$/gm)]
      assert.deepEqual(steps.map(step => step[1]), ['1', '2', '3', '4', '5'])
      assert.ok(section.length < 1500)
      const required = [['Node 24', 'Git', 'pnpm'], ['/admin/updates', '--apply-safe', '--plan', '4', '#first-command-for-older-sites'],
        ['Next:', '--migrate', '--remote-config', '--local'], ['0015', 'yes', '#migrate-and-verify-commerce'],
        ['Next:', '--verify', 'verified']]
      for (const [index, tokens] of required.entries()) {
        for (const token of tokens) assert.ok(steps[index][2].includes(token), token)
      }
      assert.equal(section.match(/```sh\n/g)?.length, 1)
      assert.ok(section.includes(canonical + '#commerce-migration-preflight'))
      assert.doesNotMatch(section, /SQLITE_FILE|cf d1|--yes|\/path\/to|0012/)
    })
  }
})

test('German Commerce guidance describes the separate Owner migration history', async () => {
  const guide = await readFile(join(root, 'docs/modules/04-commerce/de.md'), 'utf8')
  assert.doesNotMatch(guide, /Owner-Konto/i)
  assert.match(guide, /Migration[^.]*starter_owner_migrations/i)
})

test('the 1.4.3 handoff is visible when upgrading from 1.4.2', async () => {
  const guide = await readFile(join(root, 'UPGRADING.md'), 'utf8')
  const entries = selectUpgradingEntries(guide, '1.4.2', '1.4.3')
  assert.deepEqual(entries.map(item => item.version), ['1.4.3'])
  assert.match(entries[0].summary, /admin/i)
  for (const item of ['currentSrc', 'src/blocks/hero.tsx', 'test:e2e:commerce:mock']) {
    assert.ok(entries[0].body.includes(item), item)
  }
})

test('Commerce guides include recovery checks and link to the migration procedure', async () => {
  const guide = await readFile(join(root, 'UPGRADING.md'), 'utf8')
  assert.ok(guide.includes('### Migrate and verify Commerce\n'))
  const procedure = guide.split('### Migrate and verify Commerce\n')[1].split('\n## v')[0]
  assert.match(procedure, /0015_payment_settlement\.sql.*[Pp]ause.*old writers.*ownership/)
  assert.match(procedure, /0013.*0014.*can stay online.*low traffic/)
  for (const token of ['v1.1.4', 'v1.3.0', '0012', 'overloaded', 'one migration command at a time']) {
    assert.ok(procedure.includes(token), token)
  }
  for (const heading of ['File backups and recovery', 'Uncommitted changes', 'Owner files and merge proposals',
    'Manual upgrade', 'When maintenance is necessary', 'Optional independent SQL backup', 'Emergency restore only']) {
    assert.ok(guide.includes('## ' + heading + '\n'), heading)
    assert.ok(guide.includes('](#' + heading.toLowerCase().replaceAll(' ', '-') + ')'), heading)
  }
  const retry = procedure.split('\n').find(line => line.includes('10 seconds'))
  for (const term of ['sqlite_schema', 'pending', 'SQL', 'the original operation ended and no other migration is running']) {
    assert.ok(retry?.includes(term), term)
  }
  assert.doesNotMatch(retry, /no concurrent writers/i)
  for (const token of ['cf d1 time-travel get-bookmark', 'cf d1 time-travel restore', '--bookmark', '7 days', '30 days',
    'cf workers deployments create', '--strategy percentage', '--dry-run', 'MAINTENANCE_VERSION',
    'current_bookmark', 'at_bookmark', 'signed_url', 'd1/database/', 'AbortSignal.timeout', '"wx"', '0o600',
    'cf d1 migrations apply', 'starter_media_migrations']) {
    assert.ok(guide.includes(token), token)
  }
  assert.doesNotMatch(guide, /cf d1 export|--bypass-deployment-checks/)
})

test('upgrade guides keep a manual copy plan and explain generated route trees', async () => {
  for (const file of ['UPGRADING.md', 'template/.agents/skills/upgrade-a7s/SKILL.md']) {
    const guide = await readFile(join(root, file), 'utf8')
    assert.ok(guide.includes('pnpm upgrade:starter --target /path/to/project-copy --plan'), file)
    const route = guide.split('\n\n').find(block => block.includes('src/routeTree.gen.ts'))
    assert.ok(route?.includes('needsAgentMerge') && route.includes('pnpm run typecheck') && route.includes('src/routes/'), file)
  }
})

test('the 1.5.0 plan, handoff and release notes retain the migration and recheck instructions', async () => {
  const guide = await readFile(join(root, 'UPGRADING.md'), 'utf8')
  const prepared = guide.includes('\n## v1.5.0\n')
  const preview = prepared ? null : await prepareRelease({ repoRoot: root, dryRun: true })
  const upgraded = preview ? prependReleaseToUpgrading(guide, preview.upgradingSection, preview.nextVersion) : guide
  const notes = extractReleaseNotes(preview?.section ?? await readFile(join(root, 'CHANGELOG.md'), 'utf8'), 'v1.5.0')
  assert.ok(notes.split('\n').find(line => line.startsWith('1. '))?.includes('pnpm upgrade:starter --target /path/to/project-copy --plan'))
  assert.ok(notes.includes('once per history') && notes.includes('one migration command at a time'))
  assert.doesNotMatch(notes, /pending files, one at a time/i)
  assert.ok(notes.includes('UPGRADING.md#migrate-and-verify-commerce'))
  assert.ok(notes.includes('UPGRADING.md#commerce-migration-preflight'))
  assert.match(notes, /standalone command did not (?:check|query) the database/i)
  for (const version of ['1.1.4', '1.3.0', '1.4.3']) {
    const entries = selectUpgradingEntries(upgraded, version, '1.5.0')
    assert.equal(entries.some(item => item.version === '1.4.3'), version !== '1.4.3')
    const entry = entries.at(-1)
    assert.equal(entry.version, '1.5.0')
    assert.match(entry.summary, /Rerun .*\]\(#commerce-migration-preflight\)/)
    assert.ok(entry.summary.includes('did not query the database'))
    assert.ok(entry.summary.includes('](#migrate-and-verify-commerce)'))
    assert.ok(entry.body.split('**Manual handoff**')[1].includes('](#migrate-and-verify-commerce)'))
    assert.doesNotMatch(entry.body, /Pause writers before migrating/)
  }
})

test('settlement upgrade plans show the write pause before the manual handoff', async () => {
  const guide = await readFile(join(root, 'UPGRADING.md'), 'utf8')
  const release = guide.includes('\n## v1.6.0\n') ? guide : prependReleaseToUpgrading(guide,
    (await prepareRelease({ repoRoot: root, dryRun: true })).upgradingSection, '1.6.0')
  for (const from of ['1.1.4', '1.3.0', '1.5.0', '1.5.1']) {
    const entry = selectUpgradingEntries(release, from, '1.6.0').at(-1)
    assert.equal(entry.version, '1.6.0')
    assert.match(entry.summary, /#upgrade-an-existing-site.*pause affected writers.*0015/)
    for (const file of ['commerce/migrations/0015_payment_settlement.sql', 'commerce/settlement-preflight.mjs',
      'commerce/preflight.mjs', 'src/commerce/billing/settlement.ts']) assert.ok(entry.body.includes(file), file)
    const handoff = entry.body.split('**Manual handoff**')[1]
    assert.match(handoff, /recovery.*#migrate-and-verify-commerce/)
    assert.match(handoff, /old writers.*ownership/)
  }
})

test('both READMEs use the installed Commerce migration range for mock payments', async () => {
  const ids = (await readdir(join(root, 'modules/commerce/commerce/migrations')))
    .filter(file => /^\d{4}_.+\.sql$/.test(file)).sort()
  const range = ids[0].slice(0, 4) + '..' + ids.at(-1).slice(0, 4)
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const readme = await readFile(join(root, file), 'utf8')
    const row = readme.split('\n').find(line => line.startsWith('- **') && line.includes('test:e2e:commerce:mock'))
    assert.ok(row?.includes('`' + range + '`'), file)
  }
})

test('manual fallback requires a verified target and matching dependencies', async () => {
  const doc = await readFile(join(root, 'UPGRADING.md'), 'utf8')
  for (const command of examples) assert.ok(doc.includes('```sh\n' + command + '\n```'), command)
  for (const term of ['v1.5.0', 'upgrade:starter', '--plan', 'scripts/', 'media/', 'pnpm install --frozen-lockfile',
    'metadata.sqlite', 'UUID', 'starter_environment', '--media', 'Owner', 'd1_migrations', 'starter_media_migrations', 'pending',
    '--persist-to', '-wal', '.cloudflare/commerce-preview-<port>.json', 'STARTER_COMMERCE_DB_ID', 'STARTER_COMMERCE_ORIGIN',
    'STARTER_COMMERCE_MODE', 'http://127.0.0.1:', 'test', 'live', 'CF_PROFILE', '--restore-files', 'review.json']) {
    assert.ok(doc.includes(term), term)
  }
})

// Check inline handoffs as well as fenced examples.
function assertTargeted(doc, file) {
  assert.doesNotMatch(doc, /\bnode\s+(?:\.\/)?commerce\/preflight\.mjs\b(?![ \t]+--(?:(?:local|remote)\s+\S|local-preview(?=\s|`|$)))/, file)
}

test('installation and module guides point to a targeted check for shared Media', async () => {
  for (const [file, target] of [
    ['docs/INSTALLATION.md', 'UPGRADING.md#commerce-migration-preflight'],
    ['docs/INSTALLATION.zh-CN.md', 'UPGRADING.md#commerce-migration-preflight'],
    ['modules/commerce/commerce/setup.md', 'UPGRADING.md#commerce-migration-preflight'],
    ['modules/commerce/commerce/setup.zh-CN.md', 'UPGRADING.md#commerce-migration-preflight'],
    ['modules/commerce/commerce/resources.md', 'setup.md#local-simulation'],
    ['modules/commerce/commerce/resources.zh-CN.md', 'setup.zh-CN.md'],
    ['template/media/setup.md', 'upgrade-a7s/SKILL.md'],
  ]) {
    const doc = await readFile(join(root, file), 'utf8')
    assertTargeted(doc, file)
    assert.ok(doc.split('\n').some(line => line.includes(target + ')') && line.includes('--media')), file)
    assert.doesNotMatch(doc, /no concurrent writes|无并发写入/i, file)
    assert.ok(doc.includes('UPGRADING.md#migrate-and-verify-commerce)'), file)
  }
})

test('historical Commerce handoffs direct upgrades to the current read-only check', async () => {
  const guide = await readFile(join(root, 'UPGRADING.md'), 'utf8')
  assert.ok(guide.includes('## Commerce migration preflight\n'))
  const entries = selectUpgradingEntries(guide, '1.0.11', '1.2.0')
  for (const version of ['1.1.0', '1.2.0']) {
    assert.ok(entries.find(entry => entry.version === version)?.body.includes('](#commerce-migration-preflight)'), version)
  }
})

test('generated skills and contributor guidance protect the full Commerce migration range', async t => {
  const project = await mkdtemp(join(tmpdir(), 'commerce-docs-'))
  t.after(() => rm(project, { recursive: true, force: true }))
  execFileSync(process.execPath, [join(root, 'scripts/create.mjs'), '--target', project, '--add', 'commerce'])

  const [line] = (await readFile(join(project, '.agents/skills/upgrade-a7s/SKILL.md'), 'utf8'))
    .split('\n').filter(item => item.startsWith('node commerce/preflight.mjs'))
  assert.equal(line, preview)
  const check = spawnSync(process.execPath, line.split(' ').slice(1), { cwd: project, encoding: 'utf8' })
  assert.equal(check.status, 1)
  assert.match(check.stderr, /No local preview state/)
  assert.equal(check.stdout, '')
  const ids = (await readdir(join(project, 'commerce/migrations')))
    .filter(file => /^\d{4}_.+\.sql$/.test(file))
    .map(file => file.slice(0, 4))
    .sort()
  assert.ok(ids.length > 0)
  assert.deepEqual(ids, ids.map((_, i) => String(i + 1).padStart(4, '0')))
  const range = `0001..${ids.at(-1)}`

  // Match the current policy separately from historical upgrade examples and inventory totals.
  const skills = join(project, '.agents/skills')
  await t.test('the upgrade example applies all missing migrations after 0008 and protects the entire chain', async () => {
    const skill = await readFile(join(skills, 'upgrade-a7s/SKILL.md'), 'utf8')
    const example = skill.split('\n').find(line => line.startsWith('- **`newFiles`**'))
    assert.ok(example?.includes(`\`0009..${ids.at(-1)}\``))
    assert.ok(example.includes(`\`${range}\``))
  })
  const checks = [
    [skills, 'security-scan/SKILL.md', 'commerce/migrations/'],
    [skills, 'security-scan/references/checklist.md', 'commerce/migrations/'],
    [skills, 'upgrade-a7s/SKILL.md', 'commerce/migrations/'],
    [skills, 'add-feature/SKILL.md', 'commerce/migrations/'],
    [root, 'docs/modules/04-commerce/en.md', 'Immutable `'],
    [root, 'docs/modules/04-commerce/zh.md', '迁移只增不改**：`'],
    [root, 'CONTRIBUTING.md', 'modules/commerce/commerce/migrations/', 2],
    [root, '.github/pull_request_template.md', 'Existing Commerce SQL migrations (`'],
  ]
  for (const [dir, file, prefix, count = 1] of checks) {
    await t.test(file, async () => {
      const ranges = (await readFile(join(dir, file), 'utf8'))
        .split('\n')
        .filter(line => line.includes(prefix))
        .map(line => line.split(prefix)[1].split('`')[0])
      assert.deepEqual(ranges, Array(count).fill(range))
    })
  }
})
