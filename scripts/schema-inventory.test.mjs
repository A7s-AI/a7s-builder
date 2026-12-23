import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { DOC_LOCALES } from './check-docs-contracts.mjs'
import { SCHEMA_INVENTORY } from '../website/engineering.mjs'

const MIGRATION_DIRS = [
  'modules/commerce/commerce/migrations',
  'template/migrations',
  'template/media/migrations',
  'template/media/owner-migrations',
  'modules/marketing/marketing/migrations',
]

function inspectLiveMigrations() {
  const commerceMigrations = readdirSync(MIGRATION_DIRS[0]).filter((f) => f.endsWith('.sql')).sort()
  const commerceDb = new DatabaseSync(':memory:')
  commerceDb.exec('PRAGMA foreign_keys = ON;')
  for (const file of commerceMigrations) {
    commerceDb.exec(readFileSync(join(MIGRATION_DIRS[0], file), 'utf8'))
  }
  const commerceTables = commerceDb.prepare(
    "SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
  ).get().n
  const commerceViews = commerceDb.prepare(
    "SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='view' AND name NOT LIKE 'sqlite_%'",
  ).get().n
  const commerceTriggers = commerceDb.prepare(
    "SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='trigger'",
  ).get().n
  commerceDb.close()

  const allDb = new DatabaseSync(':memory:')
  allDb.exec('PRAGMA foreign_keys = ON;')
  let migrationCount = 0
  for (const dir of MIGRATION_DIRS) {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      migrationCount += 1
      allDb.exec(readFileSync(join(dir, file), 'utf8'))
    }
  }
  const sqlTables = allDb.prepare(
    "SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
  ).get().n
  const allTriggers = allDb.prepare(
    "SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='trigger'",
  ).get().n
  assert.deepEqual(allDb.prepare('PRAGMA foreign_key_check').all(), [])
  allDb.close()

  return {
    commerceMigrations,
    commerceRange: '0001..' + commerceMigrations.at(-1).slice(0, 4),
    migrationCount,
    commerceTables,
    commerceViews,
    commerceTriggers,
    sqlTables,
    allTriggers,
    // Plus 1 runtime-created Owner environment marker table (`starter_owner_environment`).
    totalTables: sqlTables + 1,
  }
}

test('website/engineering.mjs SCHEMA_INVENTORY matches real SQLite migrations and READMEs', () => {
  const live = inspectLiveMigrations()

  assert.equal(SCHEMA_INVENTORY.commerceTables, live.commerceTables)
  assert.equal(SCHEMA_INVENTORY.views, live.commerceViews)
  assert.equal(SCHEMA_INVENTORY.triggers, live.commerceTriggers)
  assert.equal(live.allTriggers, live.commerceTriggers)
  assert.equal(SCHEMA_INVENTORY.sqlTables, live.sqlTables)
  assert.equal(SCHEMA_INVENTORY.totalTables, live.totalTables)

  const readmeEn = readFileSync('README.md', 'utf8')
  const readmeZh = readFileSync('README.zh-CN.md', 'utf8')
  assert.match(readmeEn, new RegExp(`${live.totalTables} distinct D1 tables`))
  assert.match(readmeEn, new RegExp(`${live.commerceTables} tables and ${live.commerceTriggers} triggers`))
  assert.match(readmeZh, new RegExp(`${live.totalTables} 种 D1 应用表`))
  assert.match(readmeZh, new RegExp(`${live.commerceTables} 张表、${live.commerceTriggers} 个触发器`))
})

test('the current guide, architecture diagram, website locale facts, and every Commerce translation match live migrations', async () => {
  const live = inspectLiveMigrations()
  const latestCommerceMigration = live.commerceMigrations.at(-1)
  const start = readFileSync('START.md', 'utf8')
  const startIntro = start.split('\n').slice(0, 30).join('\n')
  assert.match(
    startIntro,
    new RegExp(`\\b${live.totalTables}-table\\s*/\\s*${live.allTriggers}-trigger D1 database specification\\b`),
    'START.md intro must match live total table and trigger counts',
  )

  const inventory = start.split('### Complete D1 Table Inventory')[1].split('### Six Non-Negotiable Rules')[0]
  assert.ok(inventory.includes(`(${live.totalTables} Tables + ${live.commerceViews} Core View`), 'START.md inventory heading')
  assert.ok(
    inventory.includes(`all ${live.migrationCount} SQL migration files across Commerce and optional modules define ${live.sqlTables} tables, ${live.commerceViews} view`),
    'START.md inventory summary sql tables',
  )
  assert.ok(
    inventory.includes(`and ${live.allTriggers} triggers`),
    'START.md inventory summary triggers',
  )
  assert.ok(
    inventory.includes(`Commerce alone (\`commerce/migrations/${live.commerceRange}\`) accounts for ${live.commerceTables} tables, ${live.commerceViews} view, and all ${live.commerceTriggers} triggers`),
    'START.md inventory Commerce summary',
  )
  for (const name of live.commerceMigrations) assert.ok(inventory.includes(name), name)
  for (const term of ['starter_order_merchants', 'starter_refund_evidence', 'starter_dispute_cases',
    'starter_dispute_decisions', 'starter_capture_dispute_history', 'starter_guard_decided_dispute']) {
    assert.ok(inventory.includes(term), term)
  }
  for (const file of ['UPGRADING.md', 'START.md', 'modules/commerce/commerce/setup.md', 'modules/commerce/commerce/setup.zh-CN.md']) {
    assert.ok(readFileSync(file, 'utf8').includes(latestCommerceMigration), file)
  }

  const commerceDiagram = readFileSync('docs/diagrams/commerce.svg', 'utf8')
  assert.ok(commerceDiagram.includes(`${live.commerceRange} D1 migrations`), 'docs/diagrams/commerce.svg migration range')

  const numbers = line => line.replaceAll('D1', 'D').match(/\d+/g).map(Number)
  for (const lang of DOC_LOCALES) {
    const localeContent = (await import(`../website/content/${lang}.mjs`)).default
    const facts = localeContent?.engineering?.facts
    assert.ok(Array.isArray(facts) && facts.length >= 3, `website/content/${lang}.mjs engineering.facts`)
    assert.deepEqual(
      numbers(facts[2]),
      [live.commerceTables, live.commerceTriggers],
      `website/content/${lang}.mjs engineering.facts[2] must match live Commerce table/trigger counts: ${facts[2]}`,
    )

    const text = readFileSync('docs/modules/04-commerce/' + lang + '.md', 'utf8')
    const row = text.split('\n').find(line => line.includes('SCHEMA_INVENTORY'))
    assert.ok(row.includes(live.commerceRange), lang)
    assert.deepEqual(
      numbers(row.split(live.commerceRange)[1]),
      [live.commerceTables, live.commerceViews, live.commerceTriggers, live.migrationCount, live.sqlTables, live.allTriggers, live.totalTables],
      lang,
    )
    const summary = text.split('\n').find(line => line.startsWith('summary:'))
    assert.ok(numbers(summary).includes(live.commerceTables) && numbers(summary).includes(live.commerceTriggers), lang)
  }
})
