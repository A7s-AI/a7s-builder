// Read-only release verification. Only known URLs of this site are checked.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { root, locales, homePath } from './locales.mjs'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const published = process.argv[2] === '--published'
if (process.argv[2] && !published) throw Error('Use no argument for local preview or --published for the project website.')
const origin = published ? root : 'http://127.0.0.1:44618'
const report = { origin, started: new Date().toISOString(), pages: 0, assets: 0, redirects: 0, retired: 0, failures: [] }
const languages = Object.keys(locales)
const suffixes = ['']
const jobs = []
const compare = (bytes, local) => {
  const sha = input => createHash('sha256').update(input).digest('hex')
  return sha(bytes) === sha(readFileSync('public' + local))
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
      assert.equal(headers.get('referrer-policy'), 'no-referrer')
      assert.doesNotMatch(headers.get('x-robots-tag') || '', /noindex/i)
      assert.ok(!headers.has('set-cookie'), 'unexpected cookie')
      if (lang === 'en') {
        assert.equal(headers.get('vary'), 'Accept-Language, Cookie')
        assert.equal(headers.get('cache-control'), 'private, no-store')
      }
      const html = bytes.toString()
      assert.ok(html.includes('rel="canonical" href="' + root + path + '"'), 'wrong canonical')
      assert.ok(html.includes('hreflang="x-default" href="' + root + '/' + suffix + '"'))
      assert.doesNotMatch(html, /noindex|<textarea\b|<form\b|<iframe\b|\/api\/|\/sample\/|analytics-preview|workers\.dev/)
      assert.ok(compare(bytes, path + 'index.html'), 'content differs from this build')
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
        assert.equal(resHeaders.get('cache-control'), 'private, no-store')
        assert.ok(compare(bytes, '/index.html'), 'content differs from this build')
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

for (const path of ['/robots.txt', '/sitemap.xml', '/favicon.svg', ...readdirSync('public/assets').filter(file => file !== 'ai-liuxiaopai-qr.png').map(file => '/assets/' + file)]) {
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
