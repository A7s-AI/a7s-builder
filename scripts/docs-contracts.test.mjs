import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { checkDocsContracts } from './check-docs-contracts.mjs'

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

test('checkDocsContracts passes on the current repository', async () => {
  const result = await checkDocsContracts({ repoRoot, checkCreateIsolation: true })
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.ok(result.stats.modules >= 1)
  assert.ok(result.stats.docsJsGzipBytes > 0 && result.stats.docsJsGzipBytes <= 4096)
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
    assert.match(joined2, /\[parity\]/)
    assert.match(joined2, /\[zh-tone\]/)
    assert.match(joined2, /\[utm\]/)
    assert.match(joined2, /\[anchors\]/)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
