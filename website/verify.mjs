// Read-only release verification. Only known URLs of this site are checked.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { root, locales, homePath } from './locales.mjs'

/**
 * Recursively lists real static asset files using deterministic POSIX URL paths,
 * skipping directories and non-file entries so nested asset folders are never fetched.
 */
export function collectAssetPaths(
  assetsDir,
  { exclude = ['ai-liuxiaopai-qr.png'], prefix = '/assets' } = {},
) {
  const excluded = new Set(exclude.map(item => item.replaceAll('\\', '/').replace(/^\/+/, '')))
  const basePrefix = prefix.replace(/\/+$/, '')
  const collected = []

  function walk(dir, relDir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const relPath = relDir ? `${relDir}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        walk(join(dir, entry.name), relPath)
      } else if (entry.isFile() && !excluded.has(relPath)) {
        collected.push(`${basePrefix}/${relPath}`)
      }
    }
  }

  walk(assetsDir, '')
  return collected.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

async function runVerification(argv = process.argv.slice(2)) {
  process.chdir(fileURLToPath(new URL('.', import.meta.url)))
  const published = argv[0] === '--published'
  if (argv[0] && !published) throw Error('Use no argument for local preview or --published for the project website.')
  const origin = published ? root : 'http://127.0.0.1:44618'
  const report = { origin, started: new Date().toISOString(), pages: 0, assets: 0, redirects: 0, retired: 0, failures: [] }
  const languages = Object.keys(locales)
  const suffixes = ['']
  const jobs = []
  const expectA7sSiteKey = (process.env.EXPECT_A7S_SITE_KEY || '').trim()
  if (expectA7sSiteKey && !/^s_[A-Za-z0-9_-]{4,128}$/.test(expectA7sSiteKey)) {
    throw Error(`Invalid EXPECT_A7S_SITE_KEY: ${expectA7sSiteKey}`)
  }

  const compare = (bytes, local) => {
    const sha = input => createHash('sha256').update(input).digest('hex')
    return sha(bytes) === sha(readFileSync('public' + local))
  }
  const injectedA7sTagPattern =
    /\n?  <script defer data-site="s_[A-Za-z0-9_-]{4,128}" data-api="\/_a7s\/e" data-scroll-depth data-outbound-links data-url-privacy="standard" referrerpolicy="no-referrer" src="\/_a7s\/s\.js"><\/script>\n(?=<\/head>)/
  const compareHtml = (bytes, local) => {
    const html = bytes.toString('utf8')
    if (expectA7sSiteKey) {
      const tagMatches = html.match(/src="\/_a7s\/s\.js"/g) || []
      assert.equal(tagMatches.length, 1, `expected exactly one /_a7s/s.js script tag in ${local}`)
      const exactTag = `  <script defer data-site="${expectA7sSiteKey}" data-api="/_a7s/e" data-scroll-depth data-outbound-links data-url-privacy="standard" referrerpolicy="no-referrer" src="/_a7s/s.js"></script>\n`
      assert.ok(html.includes(`${exactTag}</head>`), `missing exact A7s tag for ${expectA7sSiteKey} in ${local}`)
      const stripped = html.replace(`${exactTag}</head>`, '</head>')
      return compare(Buffer.from(stripped, 'utf8'), local)
    }
    if (compare(bytes, local)) return true
    const stripped = html.replace(injectedA7sTagPattern, '\n')
    return compare(Buffer.from(stripped, 'utf8'), local)
  }

  async function fetchPath(path, headers = {}) {
    const timeoutMs = path.endsWith('.mp4') ? 90000 : 20000
    const response = await fetch(origin + path, { redirect: 'manual', credentials: 'omit', headers, signal: AbortSignal.timeout(timeoutMs) })
    const bytes = Buffer.from(await response.arrayBuffer())
    return { status: response.status, headers: response.headers, bytes }
  }

  for (const lang of languages) {
    for (const suffix of suffixes) {
      const path = homePath(lang) + suffix
      jobs.push([path, async () => {
        const { status, headers, bytes } = await fetchPath(path)
        assert.equal(status, 200)
        assert.match(headers.get('content-type') || '', /text\/html/)
        assert.equal(headers.get('content-language'), locales[lang][1])
        assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
        assert.doesNotMatch(headers.get('x-robots-tag') || '', /noindex/i)
        assert.ok(!headers.has('set-cookie'), 'unexpected cookie')
        if (lang === 'en') {
          assert.equal(headers.get('vary'), 'Accept-Language, Cookie')
          assert.equal(headers.get('cache-control'), 'private, no-cache')
        }
        const html = bytes.toString()
        assert.ok(html.includes('rel="canonical" href="' + root + path + '"'), 'wrong canonical')
        assert.ok(html.includes('hreflang="x-default" href="' + root + '/' + suffix + '"'))
        assert.doesNotMatch(html, /noindex|<textarea\b|<form\b|<iframe\b|\/api\/|\/sample\/|analytics-preview|workers\.dev/)
        assert.ok(compareHtml(bytes, path + 'index.html'), 'content differs from this build')
        report.pages++
      }])
    }
    jobs.push(['/?lang=' + lang, async () => {
      if (lang === 'en') {
        for (const headers of [{}, { 'Accept-Language': 'zh-CN,zh;q=0.9' }]) {
          const { status, headers: resHeaders, bytes } = await fetchPath('/?lang=en', headers)
          assert.equal(status, 200)
          assert.match(resHeaders.get('content-type') || '', /text\/html/)
          assert.equal(resHeaders.get('content-language'), locales.en[1])
          assert.equal(resHeaders.get('vary'), 'Accept-Language, Cookie')
          assert.equal(resHeaders.get('cache-control'), 'private, no-cache')
          assert.ok(compareHtml(bytes, '/index.html'), 'content differs from this build')
        }
        report.pages++
        return
      }
      const { status, headers } = await fetchPath('/?lang=' + lang)
      assert.equal(status, 302)
      assert.equal(new URL(headers.get('location'), origin).href, origin + homePath(lang))
      assert.equal(headers.get('vary'), 'Accept-Language, Cookie')
      assert.equal(headers.get('cache-control'), 'private, no-store')
      report.redirects++
    }])
    jobs.push(['/' + lang + '/guide/', async () => {
      const { status, headers } = await fetchPath('/' + lang + '/guide/')
      assert.equal(status, 308)
      assert.equal(headers.get('location'), homePath(lang) + '#start')
      report.redirects++
    }])
  }

  jobs.push(['/en/', async () => {
    const { status, headers } = await fetchPath('/en/')
    assert.equal(status, 308)
    assert.equal(headers.get('location'), '/')
    report.redirects++
  }])

  jobs.push(['/guide/', async () => {
    const { status, headers } = await fetchPath('/guide/', { 'Accept-Language': 'zh-CN,zh;q=0.9' })
    assert.equal(status, 302)
    assert.equal(headers.get('location'), '/zh/#start')
    assert.equal(headers.get('vary'), 'Accept-Language, Cookie')
    assert.equal(headers.get('cache-control'), 'private, no-store')
    report.redirects++
  }])

  jobs.push(['/guide/?lang=en', async () => {
    const { status, headers } = await fetchPath('/guide/?lang=en', { 'Accept-Language': 'zh-CN,zh;q=0.9' })
    assert.equal(status, 302)
    assert.equal(headers.get('location'), '/?lang=en#start')
    assert.equal(headers.get('vary'), 'Accept-Language, Cookie')
    assert.equal(headers.get('cache-control'), 'private, no-store')
    report.redirects++
  }])

  jobs.push(['/start.md', async () => {
    const { status, headers, bytes } = await fetchPath('/start.md', { 'Accept-Language': 'zh-CN,zh;q=0.9' })
    assert.equal(status, 200)
    assert.match(headers.get('content-type') || '', /text\/markdown/i)
    assert.ok(compare(bytes, '/start.md'), 'start.md differs from build')
    report.assets++
  }])

  jobs.push(['/START.md', async () => {
    const { status, headers } = await fetchPath('/START.md', { 'Accept-Language': 'zh-CN' })
    assert.equal(status, 308)
    assert.equal(headers.get('location'), '/start.md')
    report.redirects++
  }])

  jobs.push(['/llms.txt', async () => {
    const { status, headers, bytes } = await fetchPath('/llms.txt', { 'Accept-Language': 'zh-CN,zh;q=0.9' })
    assert.equal(status, 200)
    assert.match(headers.get('content-type') || '', /^text\/plain\s*;\s*charset=utf-8$/i)
    assert.doesNotMatch(headers.get('vary') || '', /Accept-Language|Cookie/i)
    assert.ok(compare(bytes, '/llms.txt'), 'llms.txt differs from build')
    const body = bytes.toString('utf8')
    assert.ok(body.includes('https://builder.a7s.ai/start.md'))
    assert.ok(body.includes('https://a7s.ai/llms.txt'))
    assert.doesNotMatch(body, /utm_/i)
    report.assets++
  }])

  for (const [path, lang, acceptLang] of [
    ['/docs/', 'en', 'zh-CN,zh;q=0.9'],
    ['/zh/docs/', 'zh', 'en-US,en;q=0.9'],
  ]) {
    jobs.push([path, async () => {
      const { status, headers, bytes } = await fetchPath(path, { 'Accept-Language': acceptLang })
      assert.equal(status, 200)
      assert.match(headers.get('content-type') || '', /text\/html/i)
      assert.equal(headers.get('content-language'), locales[lang][1])
      assert.equal(headers.get('vary'), 'Accept')
      assert.equal(headers.get('cache-control'), 'public, max-age=0, must-revalidate')
      assert.ok(!headers.has('set-cookie'), 'unexpected cookie')
      assert.ok(compareHtml(bytes, path + 'index.html'), 'docs page differs from build')
      report.pages++
    }])
  }

  jobs.push(['/docs/commerce.md', async () => {
    const { status, headers, bytes } = await fetchPath('/docs/commerce.md', { 'Accept-Language': 'zh-CN,zh;q=0.9' })
    assert.equal(status, 200)
    assert.match(headers.get('content-type') || '', /^text\/markdown\s*;\s*charset=utf-8$/i)
    assert.equal(headers.get('vary'), null)
    assert.equal(headers.get('link'), `<${root}/docs/commerce/>; rel="canonical"`)
    assert.ok(compare(bytes, '/docs/commerce.md'), 'docs/commerce.md differs from build')
    report.assets++
  }])

  jobs.push(['/docs/commerce/ (Accept: text/markdown)', async () => {
    const { status, headers, bytes } = await fetchPath('/docs/commerce/', { Accept: 'text/markdown;q=0.9, text/html;q=0.5' })
    assert.equal(status, 200)
    assert.match(headers.get('content-type') || '', /^text\/markdown\s*;\s*charset=utf-8$/i)
    assert.equal(headers.get('vary'), 'Accept')
    assert.equal(headers.get('link'), `<${root}/docs/commerce/>; rel="canonical"`)
    assert.ok(compare(bytes, '/docs/commerce.md'), 'negotiated docs/commerce/ differs from build')
    report.assets++
  }])

  jobs.push(['/en/docs/commerce', async () => {
    const { status, headers } = await fetchPath('/en/docs/commerce', { 'Accept-Language': 'zh-CN' })
    assert.equal(status, 308)
    assert.equal(headers.get('location'), '/docs/commerce/')
    assert.equal(headers.get('vary'), null)
    report.redirects++
  }])

  jobs.push(['/assets/ai-liuxiaopai-qr.png', async () => {
    const { status, headers, bytes } = await fetchPath('/assets/ai-liuxiaopai-qr.png')
    assert.equal(status, 200)
    assert.equal(bytes.subarray(0, 4).toString('hex'), '89504e47', 'invalid PNG magic bytes')
    assert.ok(compare(bytes, '/assets/ai-liuxiaopai-qr.png'), 'advisor QR differs from build')
    assert.ok(
      bytes.equals(readFileSync(new URL('../docs/assets/ai-liuxiaopai-qr.png', import.meta.url))),
      'advisor QR differs from docs/assets/ai-liuxiaopai-qr.png',
    )
    assert.equal(headers.get('cache-control'), 'public, max-age=3600, must-revalidate')
    report.assets++
  }])

  for (const path of collectAssetPaths('public/download', { prefix: '/download' })) {
    jobs.push([path, async () => {
      const { status, headers, bytes } = await fetchPath(path)
      assert.equal(status, 200)
      assert.ok(compare(bytes, path), 'download differs from this build')
      assert.equal(headers.get('cache-control'), path.includes('-latest.') ? 'no-store' : 'public, max-age=31536000, immutable')
      report.assets++
    }])
  }

  for (const path of ['/robots.txt', '/sitemap.xml', '/favicon.svg', ...collectAssetPaths('public/assets')]) {
    jobs.push([path, async () => {
      const { status, headers, bytes } = await fetchPath(path)
      assert.equal(status, 200)
      assert.ok(compare(bytes, path), 'asset content differs from this build')
      if (path.startsWith('/assets/')) {
        const isHashed = /^\/assets\/.+\.[a-f0-9]{16}\.\w+$/.test(path)
        assert.equal(
          headers.get('cache-control'),
          isHashed ? 'public, max-age=31536000, immutable' : 'public, max-age=3600, must-revalidate',
        )
      }
      report.assets++
    }])
  }

  for (const path of ['/api/config', '/api/version', '/api/generate', '/mcp', '/agent.md', '/account', '/media',
    '/analytics-preview', '/admin', '/en/compare/', '/zh/compare/']) {
    jobs.push([path, async () => {
      const { status, headers } = await fetchPath(path)
      assert.equal(status, 404)
      assert.match(headers.get('x-robots-tag') || '', /noindex/)
      report.retired++
    }])
  }

  async function run() {
    while (jobs.length) {
      const [path, check] = jobs.shift()
      try { await check() } catch (error) {
        report.failures.push([path, error.message.split('\n').slice(0, 3).join(' ').slice(0, 100)])
      }
    }
  }
  await Promise.all(Array.from({ length: 3 }, run))
  report.finished = new Date().toISOString()
  console.log(JSON.stringify(report, null, 2))
  if (report.failures.length) process.exitCode = 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runVerification()
}
