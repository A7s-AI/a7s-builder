import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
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

function lookupCommand(guide) {
  return guide.split('```sh\n').map(block => block.split('\n```')[0])
    .find(block => block.includes('miniflare-D1DatabaseObject'))
}

test('local Commerce guides inspect every candidate read-only and cross-check the site binding', async t => {
  const command = lookupCommand(await readFile(join(root, 'UPGRADING.md'), 'utf8'))
  assert.ok(command)
  for (const file of [...localGuides, 'docs/INSTALLATION.md', 'docs/INSTALLATION.zh-CN.md']) {
    await t.test(file, async () => {
      const guide = await readFile(join(root, file), 'utf8')
      assert.equal(lookupCommand(guide), command)
      for (const term of ['--persist-to', '-wal', '.cloudflare/commerce-preview-<port>.json',
        'STARTER_COMMERCE_DB_ID', 'STARTER_COMMERCE_ORIGIN',
        'STARTER_COMMERCE_MODE', 'http://127.0.0.1:', 'test', 'live']) {
        assert.ok(guide.includes(term), `Missing ${term}`)
      }
    })
  }
})

test('the documented lookup selects exactly one stopped preview and preserves WAL state', { skip: process.platform === 'win32' }, async t => {
  const command = lookupCommand(await readFile(join(root, 'UPGRADING.md'), 'utf8'))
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
    const run = spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8',
      env: { PATH: process.env.PATH, TMPDIR: cwd, ORIGIN: target, MODE: mode, NODE_NO_WARNINGS: '1' } })
    assert.deepEqual(await snapshot(), before)
    assert.equal(run.status, expected ? 0 : 1, run.stderr)
    // A file search can print a plausible path and exit 0 even when SQLite reports an error.
    if (expected) assert.equal(run.stderr, '')
    assert.equal(run.stdout.trim(), expected ?? '', run.stderr)
    assert.doesNotMatch(run.stderr, /127\.0\.0\.1|\b(?:test|live)\b/)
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

test('online migration remains an option in each low-traffic upgrade path', async t => {
  const optional = {
    en: /consider a low-traffic online upgrade/, zh: /可考虑在低峰在线升级/,
    ja: /閑散時のオンライン更新を検討できます/, ko: /한산한 시간대에 온라인 업그레이드를 고려할 수 있습니다/,
    de: /Online-Upgrade bei geringer Auslastung in Betracht ziehen/,
    fr: /envisager une mise à niveau en ligne en heures creuses/,
    es: /considerar la actualización en línea en horas de poca actividad/,
    pt: /considerar a atualização online em horário de baixo movimento/,
  }
  for (const lang of DOC_LOCALES) {
    await t.test(lang, async () => {
      const doc = await readFile(join(root, 'docs/modules/04-commerce', lang + '.md'), 'utf8')
      const path = doc.split('\n').find(line => line.includes('v1.3.0') && line.includes('0012'))
      assert.match(path, optional[lang])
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
  const anchor = '#migrate-and-verify-commerce'
  const guide = await readFile(join(root, 'UPGRADING.md'), 'utf8')
  assert.ok(guide.includes('### Migrate and verify Commerce\n'))
  for (const file of localGuides) {
    const doc = await readFile(join(root, file), 'utf8')
    for (const token of [anchor, 'v1.1.4', 'v1.3.0', '0012', 'sqlite_schema', '--media', '--origin', '--mode', 'overloaded']) {
      assert.ok(doc.includes(token), file + ' ' + token)
    }
    const retry = doc.split('\n').find(line => /10\s*(?:seconds|秒|초|Sekunden|segundos|secondes)/.test(line))
    for (const term of ['sqlite_schema', 'pending', 'SQL']) {
      assert.ok(retry?.includes(term), file + ' interrupted migration: ' + term)
    }
    // Serialize migrations, without requiring all business traffic to stop on a compatible site.
    assert.doesNotMatch(retry, /no concurrent writers|没有并发写入|並行書き込み|동시 쓰기|parallele Schreibzugriffe|escrituras concurrentes|écritures concurrentes|gravações simultâneas/i, file)
  }
  for (const token of ['cf d1 time-travel get-bookmark', 'cf d1 time-travel restore', '--bookmark', '7 days', '30 days',
    'cf workers deployments create', '--strategy percentage', '--dry-run', 'MAINTENANCE_VERSION',
    'current_bookmark', 'at_bookmark', 'signed_url', 'd1/database/', 'AbortSignal.timeout', '"wx"', '0o600',
    'cf d1 migrations apply', 'starter_media_migrations']) {
    assert.ok(guide.includes(token), token)
  }
  assert.doesNotMatch(guide, /cf d1 export|--bypass-deployment-checks/)
})

test('upgrade guides start with a copy plan and explain generated route trees', async () => {
  for (const file of ['UPGRADING.md', 'template/.agents/skills/upgrade-a7s/SKILL.md']) {
    const guide = await readFile(join(root, file), 'utf8')
    const firstStep = guide.split(/^(?:## )?[12]\. /m)[1]
    assert.ok(firstStep?.includes('pnpm upgrade:starter --target /path/to/project-copy --plan'), file)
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

for (const file of localGuides) {
  test(`${file} gives separate, targeted Commerce preflight commands`, async () => {
    const doc = await readFile(join(root, file), 'utf8')
    assertTargeted(doc, file)
    for (const command of examples) assert.ok(doc.includes('```sh\n' + command + '\n```'), command)
    for (const term of ['v1.5.0', 'upgrade:starter', '--plan', 'scripts/', 'media/', 'pnpm install --frozen-lockfile',
      'metadata.sqlite', 'UUID', 'starter_environment', '--media', 'Owner', 'd1_migrations', 'starter_media_migrations', 'pending']) {
      assert.ok(doc.includes(term), `Missing ${term}`)
    }
  })
}

// Include inline commands in prose and historical handoffs, even alongside correct examples.
function assertTargeted(doc, file) {
  assert.doesNotMatch(doc, /\bnode\s+(?:\.\/)?commerce\/preflight\.mjs\b(?![ \t]+--(?:local|remote)\s+\S)/, file)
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
    if (!file.includes('zh-CN')) assert.ok(doc.includes('the original operation ended and no other migration is running'), file)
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
