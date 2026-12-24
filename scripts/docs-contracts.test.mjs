import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

test('Item 11: docs-version-audit flags stale updated frontmatter on changed bodies, allows untouched historical modules, and degrades cleanly without .git', async () => {
  const { auditDocsUpdatedVersions } = await import('./lib/docs-version-audit.mjs')
  const { parseFrontmatter } = await import('./lib/gfm-markdown.mjs')
  const locales = ['en', 'zh']

  const makeModule = (dir, updated, bodyEn, bodyZh) => {
    const en = `---\nslug: ${dir.slice(3)}\nsince: v1.0.0\nupdated: ${updated}\n---\n\n${bodyEn}\n`
    const zh = `---\nslug: ${dir.slice(3)}\nsince: v1.0.0\nupdated: ${updated}\n---\n\n${bodyZh}\n`
    return { en, zh }
  }

  const readParsed = (rootDir, dirs) =>
    dirs.map(dirName => ({
      dirName,
      base: parseFrontmatter(readFileSync(join(rootDir, 'docs/modules', dirName, 'en.md'), 'utf8')).frontmatter,
    }))

  const tmp = mkdtempSync(join(tmpdir(), 'a7s-docs-ver-audit-'))
  try {
    const git = (...args) =>
      spawnSync(
        'git',
        ['-C', tmp, '-c', 'user.name=A7s AI', '-c', 'user.email=builder@a7s.ai', '-c', 'commit.gpgsign=false', ...args],
        { encoding: 'utf8' },
      )
    mkdirSync(join(tmp, 'docs/modules/03-auth-account'), { recursive: true })
    mkdirSync(join(tmp, 'docs/modules/04-commerce'), { recursive: true })
    writeFileSync(join(tmp, 'package.json'), JSON.stringify({ version: '1.7.0' }) + '\n')
    writeFileSync(join(tmp, 'CHANGELOG.md'), '# Changelog\n\n## [1.7.0] - 2026-12-23\n\n- Release.\n')

    const m3 = makeModule('03-auth-account', 'v1.5.0', 'Auth body v1.5', '认证正文 v1.5')
    const m4 = makeModule('04-commerce', 'v1.7.0', 'Commerce body v1.7', '支付正文 v1.7')
    writeFileSync(join(tmp, 'docs/modules/03-auth-account/en.md'), m3.en)
    writeFileSync(join(tmp, 'docs/modules/03-auth-account/zh.md'), m3.zh)
    writeFileSync(join(tmp, 'docs/modules/04-commerce/en.md'), m4.en)
    writeFileSync(join(tmp, 'docs/modules/04-commerce/zh.md'), m4.zh)

    // Without .git: skips history check cleanly while still running static validation
    const noGitRes = auditDocsUpdatedVersions({
      repoRoot: tmp,
      parsedModules: readParsed(tmp, ['03-auth-account', '04-commerce']),
      locales,
    })
    assert.equal(noGitRes.checkedHistory, false)
    assert.deepEqual(noGitRes.errors, [])

    // Initialize git baseline and tag v1.7.0
    assert.equal(git('init', '-q').status, 0)
    assert.equal(git('add', '-A').status, 0)
    assert.equal(git('commit', '-qm', 'v1.7.0').status, 0)
    assert.equal(git('tag', 'v1.7.0').status, 0)

    // Mutate 04-commerce zh body WITHOUT bumping updated -> MUST fail
    const staleM4 = makeModule('04-commerce', 'v1.7.0', 'Commerce body v1.7', '支付正文 v1.8 新增怎么卖视频课')
    writeFileSync(join(tmp, 'docs/modules/04-commerce/zh.md'), staleM4.zh)
    const staleRes = auditDocsUpdatedVersions({
      repoRoot: tmp,
      parsedModules: readParsed(tmp, ['03-auth-account', '04-commerce']),
      locales,
    })
    assert.equal(staleRes.checkedHistory, true)
    assert.equal(staleRes.errors.length, 1)
    assert.match(staleRes.errors[0], /\[docs-version\].*04-commerce.*changed locales: zh.*still v1\.7\.0/)

    // Bump 04-commerce to v1.8.0 while untouched 03-auth-account stays v1.5.0 -> MUST pass (0 false positives)
    const freshM4 = makeModule('04-commerce', 'v1.8.0', 'Commerce body v1.8', '支付正文 v1.8 新增怎么卖视频课')
    writeFileSync(join(tmp, 'docs/modules/04-commerce/en.md'), freshM4.en)
    writeFileSync(join(tmp, 'docs/modules/04-commerce/zh.md'), freshM4.zh)
    const passRes = auditDocsUpdatedVersions({
      repoRoot: tmp,
      parsedModules: readParsed(tmp, ['03-auth-account', '04-commerce']),
      locales,
    })
    assert.equal(passRes.checkedHistory, true)
    assert.deepEqual(passRes.errors, [])

    // Preparing v1.8.0 (version and CHANGELOG written, no tag yet) still compares with v1.7.0
    for (const heading of ['## v1.8.0\n\n- Next.\n\n## v1.7.0\n\n- Release.\n', '## [1.8.0] - 2026-12-25\n\n- Next.\n\n## [1.7.0] - 2026-12-23\n\n- Release.\n']) {
      writeFileSync(join(tmp, 'package.json'), JSON.stringify({ version: '1.8.0' }) + '\n')
      writeFileSync(join(tmp, 'CHANGELOG.md'), `# Changelog\n\n${heading}`)
      const audit = () => auditDocsUpdatedVersions({ repoRoot: tmp, parsedModules: readParsed(tmp, ['03-auth-account', '04-commerce']), locales })
      assert.deepEqual([audit().checkedHistory, audit().lastReleasedVer, audit().errors], [true, '1.7.0', []])
      writeFileSync(join(tmp, 'docs/modules/03-auth-account/zh.md'), m3.zh + '\n新增一句。\n')
      assert.match(audit().errors.join(), /03-auth-account body changed since v1\.7\.0 \(changed locales: zh\)/)
      writeFileSync(join(tmp, 'docs/modules/03-auth-account/zh.md'), m3.zh)
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
