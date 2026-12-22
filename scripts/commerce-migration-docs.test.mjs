import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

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
