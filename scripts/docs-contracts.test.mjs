import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { checkDocsContracts } from './check-docs-contracts.mjs'

import { selectUpgradingEntries } from './upgrade.mjs'
const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

test('checkDocsContracts passes on the current repository', async () => {
  const result = await checkDocsContracts({ repoRoot, checkCreateIsolation: true })
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.ok(result.stats.modules >= 1)
  assert.ok(result.stats.docsJsGzipBytes > 0 && result.stats.docsJsGzipBytes <= 8192)
})

test('checkDocsContracts catches parity drift, forbidden terms, utm_, and bad start_anchor', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'a7s-docs-contract-'))
  try {
    cpSync(join(repoRoot, 'package.json'), join(tmp, 'package.json'))
    cpSync(join(repoRoot, 'START.md'), join(tmp, 'START.md'))
    cpSync(join(repoRoot, 'template', 'package.json'), join(tmp, 'template', 'package.json'))
    cpSync(join(repoRoot, 'template', 'src'), join(tmp, 'template', 'src'), { recursive: true })
    cpSync(join(repoRoot, 'website', 'docs-ui'), join(tmp, 'website', 'docs-ui'), { recursive: true })
    cpSync(join(repoRoot, 'website', 'docs.js'), join(tmp, 'website', 'docs.js'))
    cpSync(join(repoRoot, 'docs', 'modules'), join(tmp, 'docs', 'modules'), { recursive: true })

    const zhPath = join(tmp, 'docs', 'modules', '01-getting-started', 'zh.md')
    const zhOrig = readFileSync(zhPath, 'utf8')
    writeFileSync(
      zhPath,
      zhOrig
        .replace('order: 10', 'order: 99')
        .replace('快速上手', '领域编排')
        .concat('\nSee https://example.com/?utm_source=bad\n\n```sh\nunclosed\n'),
    )
    const result = await checkDocsContracts({ repoRoot: tmp, checkPublic: false, checkCreateIsolation: false })
    assert.equal(result.ok, false)
    const joined = result.errors.join('\n')
    assert.match(joined, /\[fences\]/)

    // Now close the fence so parity, zh-tone, and utm checks all fire
    writeFileSync(
      zhPath,
      zhOrig
        .replace('order: 10', 'order: 99')
        .replace('快速上手', '领域编排')
        .replace('npm install -g', 'npm other')
        .replace('deploy:check --profile', ['deploy:check', '--', '--profile'].join(' '))
        .concat('\nSee https://example.com/?utm_source=bad\n'),
    )
    const enPath = join(tmp, 'docs', 'modules', '01-getting-started', 'en.md')
    writeFileSync(
      enPath,
      readFileSync(enPath, 'utf8').replace(
        'start_anchor: "#5-step-1-and-2-docker-free-local-preview-cli-reference-and-two-layer-modularity"',
        'start_anchor: "#missing-anchor"',
      ),
    )
    const res2 = await checkDocsContracts({ repoRoot: tmp, checkPublic: false, checkCreateIsolation: false })
    assert.equal(res2.ok, false)
    const joined2 = res2.errors.join('\n')
    assert.match(joined2, /\[deploy\]/)
    assert.match(joined2, /\[pnpm\]/)
    assert.match(joined2, /\[parity\]/)
    assert.match(joined2, /\[zh-tone\]/)
    assert.match(joined2, /\[utm\]/)
    assert.match(joined2, /\[anchors\]/)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('checkDocsContracts enforces H2, table row, image, and code fence parity against en.md', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'a7s-docs-structure-'))
  try {
    cpSync(join(repoRoot, 'package.json'), join(tmp, 'package.json'))
    cpSync(join(repoRoot, 'START.md'), join(tmp, 'START.md'))
    cpSync(join(repoRoot, 'template', 'package.json'), join(tmp, 'template', 'package.json'))
    cpSync(join(repoRoot, 'template', 'src'), join(tmp, 'template', 'src'), { recursive: true })
    cpSync(join(repoRoot, 'website', 'docs-ui'), join(tmp, 'website', 'docs-ui'), { recursive: true })
    cpSync(join(repoRoot, 'website', 'docs.js'), join(tmp, 'website', 'docs.js'))
    cpSync(join(repoRoot, 'docs', 'modules'), join(tmp, 'docs', 'modules'), { recursive: true })

    const jaPath = join(tmp, 'docs', 'modules', '08-media-containers', 'ja.md')
    const jaOrig = readFileSync(jaPath, 'utf8')
    // Remove 1 H2 heading, 1 table row, 1 image, and 1 fenced code block
    const mutated = jaOrig
      .replace(/^## 監視と再試行.*$/m, '監視と再試行')
      .replace(/^\| プローブとレンダリング制限時間.*$\n/m, '')
      .replace(/^!\[.*admin-media-jobs-en\.webp\)\n/m, '')
      .replace(/```sh\n[\s\S]*?\n```\n/, '')
    writeFileSync(jaPath, mutated)

    const result = await checkDocsContracts({ repoRoot: tmp, checkPublic: false, checkCreateIsolation: false })
    assert.equal(result.ok, false)
    const joined = result.errors.join('\n')
    assert.match(joined, /\[structure\].*08-media-containers\/ja\.md H2 heading count/)
    assert.match(joined, /\[structure\].*08-media-containers\/ja\.md Markdown table row count/)
    assert.match(joined, /\[structure\].*08-media-containers\/ja\.md image count/)
    assert.match(joined, /\[structure\].*08-media-containers\/ja\.md code fence count/)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('deployment checks allow a single pnpm separator and still validate all arguments', () => {
  const script = join(repoRoot, 'template/scripts/deploy.mjs')
  // Stop at the dry-run safety gate, before loading a profile or building anything.
  for (const prefix of [['--dry-run'], ['--dry-run', '--'], ['--', '--dry-run']]) {
    const run = (...args) => spawnSync(process.execPath, [script, ...prefix, ...args], { encoding: 'utf8' })
    const result = run('--profile', 'default', '--remote-check')
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Separate local --dry-run/)
    assert.match(run('--unknown').stderr, /ERR_PARSE_ARGS_UNKNOWN_OPTION/)
    assert.match(run('unexpected').stderr, /ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL/)
    assert.match(run('--profile').stderr, /ERR_PARSE_ARGS_INVALID_OPTION_VALUE/)
  }
})

test('upgrade summaries cover recent releases and include the first action for nested lists', () => {
  const entries = selectUpgradingEntries(readFileSync(join(repoRoot, 'UPGRADING.md'), 'utf8'), '1.1.3', '1.4.1')
  assert.deepEqual(entries.map(e => e.version), ['1.1.4', '1.2.0', '1.2.1', '1.3.0', '1.4.0', '1.4.1'])
  for (const { body, summary } of entries) {
    assert.match(summary, /^- \*\*Action required\*\*: \S/)
    const firstAction = body.match(/^- \*\*Action required\*\*:\s*\n\s+- (.+)/m)
    if (firstAction) assert.equal(summary, '- **Action required**: ' + firstAction[1])
  }
})
