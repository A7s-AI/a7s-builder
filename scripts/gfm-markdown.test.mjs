import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assertBalancedFences,
  estimateReadingMinutes,
  extractSectionMarkdown,
  highlightCode,
  parseFrontmatter,
  parseMarkdownDocument,
  renderAgentMarkdown,
  slugifyHeading,
} from './lib/gfm-markdown.mjs'

test('parseFrontmatter parses scalars, quoted strings, single-line arrays, and null', () => {
  const input = [
    '---',
    'slug: getting-started',
    'order: 10',
    'title: "Quick Start: From Wish to Preview"',
    "nav_label: 'It''s Live'",
    'routes: [/, /studio, "/api/version"]',
    'empty_list: []',
    'prev: null',
    'next: ~',
    '---',
    '',
    'Hello world.',
  ].join('\n')
  const { frontmatter, body } = parseFrontmatter(input)
  assert.equal(frontmatter.slug, 'getting-started')
  assert.equal(frontmatter.order, '10')
  assert.equal(frontmatter.title, 'Quick Start: From Wish to Preview')
  assert.equal(frontmatter.nav_label, "It's Live")
  assert.deepEqual(frontmatter.routes, ['/', '/studio', '/api/version'])
  assert.deepEqual(frontmatter.empty_list, [])
  assert.equal(frontmatter.prev, null)
  assert.equal(frontmatter.next, null)
  assert.equal(body, 'Hello world.')
})

test('highlightCode escapes HTML safely and emits --a7s-tok classes without double-escaping', () => {
  const js = highlightCode('const x = "<script>alert(1)</script>" // 42', 'ts')
  assert.match(js, /<span class="a7s-tok-kw">const<\/span>/)
  assert.match(js, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.ok(!js.includes('<script>'))
  assert.match(js, /<span class="a7s-tok-com">\/\/ 42<\/span>/)

  const json = highlightCode('{"enabled": true, "count": 3, "name": "a"}', 'json')
  assert.match(json, /<span class="a7s-tok-key">&quot;enabled&quot;<\/span>/)
  assert.match(json, /<span class="a7s-tok-kw">true<\/span>/)
  assert.match(json, /<span class="a7s-tok-num">3<\/span>/)

  const sql = highlightCode("SELECT * FROM starter_users WHERE id = 1 -- note", 'sql')
  assert.match(sql, /<span class="a7s-tok-kw">SELECT<\/span>/)
  assert.match(sql, /<span class="a7s-tok-com">-- note<\/span>/)

  const sh = highlightCode('pnpm create:starter --target ../app # run dry-run', 'sh')
  assert.match(sh, /<span class="a7s-tok-kw">pnpm<\/span>/)
  assert.match(sh, /<span class="a7s-tok-key">--target<\/span>/)
  assert.match(sh, /<span class="a7s-tok-com"># run dry-run<\/span>/)

  const yaml = highlightCode('slug: commerce\nprev: null\norder: 40', 'yaml')
  assert.match(yaml, /<span class="a7s-tok-key">slug<\/span>/)
  assert.match(yaml, /<span class="a7s-tok-kw">null<\/span>/)
  assert.match(yaml, /<span class="a7s-tok-num">40<\/span>/)
})

test('parseMarkdownDocument renders callouts, CJK headings, wide tables, tasks, and blocks XSS', () => {
  const md = [
    '---',
    'slug: demo',
    'title: "Demo"',
    '---',
    '',
    '## 快速开始',
    '',
    '第一行',
    '第二行。',
    '',
    '> [!TIP]',
    '> Use `--plan` first.',
    '',
    '> [!WARNING]',
    '> Never commit secrets.',
    '',
    '| Col A | Col B |',
    '| :--- | ---: |',
    '| `val` | 42 |',
    '',
    '- [x] Done item',
    '- [ ] Open item',
    '',
    '[Bad](javascript:alert(1)) [A7s](https://a7s.ai/docs/mcp.md) ![X](javascript:x)',
    '',
    '```sh',
    '## not a heading',
    'echo "ok"',
    '```',
    '',
    '## 快速开始',
    'Duplicate section.',
  ].join('\n')

  const doc = parseMarkdownDocument(md, {
    headingIds: true,
    sectionCopyButtons: true,
    wrapWideTables: true,
    resolveCalloutLabel: (t) => ({ tip: '提示', warn: '注意' })[t] ?? t,
    labels: { copyCode: 'Copy', copyLink: 'Copy link', copySection: 'Copy section' },
  })
  assert.equal(doc.toc.length, 2)
  assert.equal(doc.toc[0].id, '快速开始')
  assert.equal(doc.toc[1].id, '快速开始-2')
  assert.match(doc.html, /<p>第一行第二行。<\/p>/)
  assert.match(doc.html, /class="a7s-callout a7s-callout-tip"/)
  assert.match(doc.html, />提示<\/p>/)
  assert.match(doc.html, /class="a7s-callout a7s-callout-warn"/)
  assert.match(doc.html, /<div class="a7s-table-wrap" tabindex="0"><table>/)
  assert.match(doc.html, /class="a7s-task"/)
  assert.ok(!doc.html.includes('javascript:'))
  assert.match(doc.html, /href="https:\/\/a7s\.ai\/docs\/mcp\.md" target="_blank" rel="noopener">A7s<\/a>/)
  assert.match(doc.html, /data-copy-section="快速开始" data-heading-idx="0"/)
  assert.equal(doc.codeFences.length, 1)
  assert.equal(doc.codeFences[0].lang, 'sh')
  assert.equal(doc.readingMinutes >= 1, true)

  const extracted = extractSectionMarkdown(doc.body, '快速开始')
  assert.ok(extracted?.startsWith('## 快速开始'))
  assert.ok(extracted?.includes('## not a heading'))
  assert.ok(!extracted?.includes('Duplicate section.'))
  assert.equal(extractSectionMarkdown(doc.body, 'does-not-exist'), null)
})

test('slugifyHeading handles CJK and duplicate counters cleanly', () => {
  const seen = new Map()
  assert.equal(slugifyHeading('5. Step 1 & 2 (`cf`)', seen), '5-step-1-2-cf')
  assert.equal(slugifyHeading('5. Step 1 & 2 (`cf`)', seen), '5-step-1-2-cf-2')
  assert.equal(slugifyHeading('积分账本（先到期先扣）', seen), '积分账本先到期先扣')
})

test('assertBalancedFences rejects unclosed backtick and tilde fences', () => {
  assert.doesNotThrow(() => assertBalancedFences('```sh\necho hi\n```\n', 'ok'))
  assert.doesNotThrow(() => assertBalancedFences('````md\n```sh\nx\n```\n````\n', 'nested'))
  assert.throws(() => assertBalancedFences('```sh\necho oops\n', 'bad-bt'), /Unclosed fenced code block/)
  assert.throws(() => assertBalancedFences('~~~ts\nconst a = 1\n', 'bad-tilde'), /Unclosed fenced code block/)
})

test('renderAgentMarkdown emits exact 6-line semantic header and pure GFM body', () => {
  const out = renderAgentMarkdown({
    frontmatter: {
      since: 'v1.0.0',
      updated: 'v1.3.0',
      install: 'pnpm create:starter --target ../app',
      verify: 'pnpm run test:core',
    },
    body: '## Overview\n\n> [!TIP]\n> Pure GFM.',
    canonicalUrl: 'https://builder.a7s.ai/docs/getting-started/',
    rawUrl: 'https://builder.a7s.ai/docs/getting-started.md',
    startUrl: 'https://builder.a7s.ai/start.md#5-step-1',
  })
  const lines = out.split('\n')
  assert.equal(lines[0], 'Canonical: https://builder.a7s.ai/docs/getting-started/')
  assert.equal(lines[1], 'Raw Markdown: https://builder.a7s.ai/docs/getting-started.md')
  assert.equal(lines[2], 'Back to Start: https://builder.a7s.ai/start.md#5-step-1')
  assert.equal(lines[3], 'Applies To: A7s Builder v1.0.0 (updated v1.3.0)')
  assert.equal(lines[4], 'Install: pnpm create:starter --target ../app')
  assert.equal(lines[5], 'Verify: pnpm run test:core')
  assert.equal(lines[6], '')
  assert.equal(lines[7], '## Overview')
  assert.ok(!/<\/?(?:div|aside|Callout|script)\b/i.test(out))
})

test('estimateReadingMinutes balances CJK characters and Latin words', () => {
  assert.equal(estimateReadingMinutes('short'), 1)
  assert.equal(estimateReadingMinutes('word '.repeat(600)), 3)
  assert.equal(estimateReadingMinutes('中文测试'.repeat(240)), 3)
})
