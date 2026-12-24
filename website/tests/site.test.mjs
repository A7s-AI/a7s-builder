import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { locales, homePath, root, repo, raphaelUrl, startDocUrl, contactEmail, language } from '../locales.mjs'
import worker, { parseLangCookie, prefersMarkdown, route } from '../worker.mjs'
import { collectAssetPaths } from '../verify.mjs'
import { comparison, SCHEMA_INVENTORY } from '../engineering.mjs'
import { SPONSORS } from '../sponsors.mjs'

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const get = (path) => read('../public' + path)
const parse = (url) => new URL(url, root)
const readHTML = (path) => get(path + 'index.html')
const all = Object.keys(locales)
const nonEnglish = all.filter((lang) => lang !== 'en')
const suffixes = ['']
const pages = new Map(
  all.flatMap((lang) =>
    suffixes.map((part) => {
      const path = homePath(lang) + part
      return [path, readHTML(path)]
    }),
  ),
)
const shaMatches = (prefix, bytes) => createHash('sha256').update(bytes).digest('hex').startsWith(prefix)

test('eight locales render overview with root English and synced start.md without legacy /en/ or /guide/ pages', () => {
  assert.equal(all.length, 8)
  assert.equal(pages.size, 8)
  assert.equal(get('/start.md'), read('../../START.md'))
  assert.ok(!readdirSync(new URL('../public/', import.meta.url)).includes('en'), 'public/en/ must not be generated')
  for (const lang of nonEnglish) {
    assert.ok(!readdirSync(new URL('../public/' + lang, import.meta.url)).includes('guide'), lang)
  }
})

test('published /start.md contains zero bare relative links and every repo link exists', () => {
  const repoBlobPrefix = 'https://github.com/A7s-AI/a7s-builder/blob/main/'
  for (const [label, markdown] of [['website/public/start.md', get('/start.md')]]) {
    const links = [...markdown.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map((m) => m[1])
    assert.ok(links.length > 0, label)
    for (const target of links) {
      if (target.startsWith('#')) continue
      assert.match(target, /^https:\/\//, `${label} must not contain bare relative link: ${target}`)
      if (target.startsWith(repoBlobPrefix)) {
        const relWithHash = target.slice(repoBlobPrefix.length)
        const [relPath, hash] = relWithHash.split('#')
        const body = read('../../' + relPath)
        assert.ok(body.length > 0, `${label} broken repo link: ${relPath}`)
        if (hash) {
          const decoded = decodeURIComponent(hash)
          const anchors = [...body.matchAll(/^#+ (.+)$/gm)].map(([, title]) =>
            title
              .toLowerCase()
              .replace(/[^\p{L}\p{N}\s-]/gu, '')
              .trim()
              .replaceAll(/\s+/g, '-'),
          )
          assert.ok(anchors.includes(decoded), `${label} missing anchor #${decoded} in ${relPath}`)
        }
      }
    }
  }
})

test('sitemap and robots cover exactly the rendered localized pages', () => {
  const moduleDirs = readdirSync(new URL('../../docs/modules/', import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
  const slugs = moduleDirs.map((entry) => {
    const raw = read(`../../docs/modules/${entry.name}/en.md`)
    return /^slug:\s*([a-z0-9-]+)\s*$/m.exec(raw)?.[1]
  }).filter(Boolean)
  const expectedUrls = [
    ...pages.keys(),
    ...all.flatMap((lang) => [`${homePath(lang)}docs/`, ...slugs.map((slug) => `${homePath(lang)}docs/${slug}/`)]),
  ].map((path) => root + path).sort()
  const urls = [...get('/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort()
  assert.deepEqual(urls, expectedUrls)
  assert.equal(get('/robots.txt').trim(), `User-agent: *\nAllow: /\nSitemap: ${root}/sitemap.xml`)
})

test('every page has valid SEO metadata, links, anchors, JSON-LD, and footer licensing', () => {
  const titles = new Set()
  const descriptions = new Set()
  for (const [path, html] of pages) {
    const lang = path === '/' ? 'en' : path.split('/')[1]
    const suffix = path.slice(homePath(lang).length)
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])
    assert.equal(new Set(ids).size, ids.length, path)
    assert.equal((html.match(/<h1\b/g) || []).length, 1, path)

    const title = html.match(/<title>(.+?)<\/title>/)[1]
    assert.ok(title.length <= 72, title)
    assert.ok(!titles.has(title) && title.includes('A7s Builder'), title)
    titles.add(title)

    const summary = html.match(/<meta name="description" content="(.+?)">/)[1]
    assert.ok(summary.length > 20 && summary.length <= 185 && !descriptions.has(summary), path)
    descriptions.add(summary)

    assert.ok(html.includes(`<html lang="${locales[lang][1]}">`), path)
    assert.ok(html.includes(`rel="canonical" href="${root + path}"`), path)
    assert.ok(html.includes(`hreflang="x-default" href="${root}/${suffix}"`), path)
    assert.ok(html.includes('© 2026 A7s.ai'), path)
    assert.ok(html.includes(`mailto:${contactEmail}`), path)
    assert.ok(html.includes('>MIT<'), path)

    for (const alt of all) {
      const altPath = homePath(alt) + suffix
      assert.ok(html.includes(`hreflang="${locales[alt][1]}" href="${root}${altPath}"`), path)
      assert.ok(html.includes(`data-lang="${alt}" lang="${locales[alt][1]}" hreflang="${locales[alt][1]}" href="${altPath}"`), path)
    }

    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1])
    assert.equal(schema['@graph'][1].url, root + path)
    const preview = parse(schema['@graph'][1].image)
    const imgBytes = readFileSync(new URL('../public' + preview.pathname, import.meta.url))
    assert.equal(imgBytes.readUInt16BE(0), 0xffd8)
    assert.ok(shaMatches(preview.pathname.split('.')[1], imgBytes))

    for (const [, href] of html.matchAll(/(?:src|srcset|href)="([^"]+)"/g)) {
      if (href.startsWith('mailto:')) continue
      const url = new URL(href, root + path)
      if (url.origin !== root) {
        assert.equal(url.protocol, 'https:')
        assert.notEqual(url.hostname, 'launch.a7s.ai')
        continue
      }
      if (url.pathname === '/start.md' || url.pathname === '/favicon.svg') {
        assert.ok(readFileSync(new URL('../public' + url.pathname, import.meta.url)).length > 0)
      } else if (url.pathname.startsWith('/assets/')) {
        const bytes = readFileSync(new URL('../public' + url.pathname, import.meta.url))
        assert.ok(shaMatches(url.pathname.split('.')[1], bytes))
      } else if (/^\/(?:[a-z]{2}\/)?docs\/$/.test(url.pathname)) {
        assert.ok(existsSync(new URL('../public' + url.pathname + 'index.html', import.meta.url)), `${path} -> ${href}`)
      } else {
        const doc = pages.get(url.pathname)
        assert.ok(doc, `${path} -> ${href}`)
        if (url.hash) assert.ok(doc.includes(`id="${url.hash.slice(1)}"`), `${path} -> ${href}`)
      }
    }
    assert.doesNotMatch(
      html,
      /undefined|null<\/|noindex|<form\b|<textarea\b|<iframe\b|\/compare\/|workers\.dev|Private beta|私有内测|尚未启用|\bCursor\b|\bwrangler\b|AI Gateway|launch\.a7s\.ai|Daybreak|Inter · Newsreader · Lucide|licenses\.[a-f0-9]+\.txt|计划.{0,6}开源|开源日期还没定|release planned|no release date|無償公開予定|日程は未定|공개 예정|날짜는 미정|Freigabe unter MIT geplant|Termin gibt es noch nicht|licence MIT prévue|date reste à fixer|bajo MIT prevista|no hay fecha|Plano de abrir o código|não há data|START\.zh-CN\.md/i,
    )
    for (const [, attrs] of html.matchAll(/<a ([^>]*href="https:[^"]+"[^>]*)>/g)) {
      if (/href="https:\/\/a7s\.ai\//.test(attrs)) {
        assert.match(attrs, /\brel="noopener"/, attrs)
        assert.doesNotMatch(attrs, /\bnoreferrer\b/, attrs)
      } else {
        assert.match(attrs, /\brel="noopener noreferrer(?:\s+sponsored)?"/, attrs)
      }
    }
    const sponsorsHtml = html.match(/<section[^>]*id="sponsors"[\s\S]*?<\/section>/)?.[0] ?? ''
    assert.ok(sponsorsHtml, `${path} missing #sponsors section`)
    assert.ok(html.indexOf(sponsorsHtml) > html.indexOf('id="start"'), `${path} #sponsors must follow #start`)
    assert.ok(html.indexOf(sponsorsHtml) < html.indexOf('<footer'), `${path} #sponsors must precede <footer>`)
    for (const sp of SPONSORS) {
      const escapedHref = sp.href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      assert.match(
        sponsorsHtml,
        new RegExp(`href="${escapedHref}"[^>]*target="_blank" rel="noopener noreferrer sponsored" aria-label="[^"]+"`),
        `${path} missing compliant sponsor link for ${sp.id}`,
      )
    }

    // Header top-right CTA must be GitHub link; footer must have exactly 4 primary links and 3 meta items
    assert.match(html, new RegExp(`<a class="start-link" href="${repo.replaceAll('/', '\\/')}"[^>]*aria-label="GitHub · A7s Builder"[^>]*><span>GitHub `))
    const footerHtml = html.match(/<footer[\s\S]*?<\/footer>/)?.[0] ?? ''
    assert.ok(!footerHtml.includes('class="link"'), `${path} footer must not repeat back-to-top link`)
    const footerLinks = [...footerHtml.match(/<div class="footer-links">([\s\S]*?)<\/div>/)[1].matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)]
    const a7sBase = lang === 'zh' ? 'https://a7s.ai/zh/' : 'https://a7s.ai/'
    const expectedFooterA7s = `${a7sBase}?utm_source=builder&amp;utm_medium=referral&amp;utm_campaign=footer_a7s&amp;utm_content=${lang}`
    const expectedHeroA7s = `${a7sBase}?utm_source=builder&amp;utm_medium=referral&amp;utm_campaign=hero_a7s&amp;utm_content=${lang}`
    assert.deepEqual(
      footerLinks.map((m) => [m[1], m[2]]),
      [
        [repo, 'GitHub ↗'],
        ['/start.md', 'start.md'],
        [raphaelUrl, 'Raphael AI ↗'],
      ],
      path,
    )
    assert.ok(footerHtml.includes('<p class="a7s-family">A7s.ai · A7s Builder · <a href="' + expectedFooterA7s +
      '" target="_blank" rel="noopener">A7s Analytics ↗</a></p>'), path)
    assert.equal(html.match(/href="https:\/\/a7s\.ai\//g)?.length, 2, path)
    assert.equal(html.match(/utm_source=builder/g)?.length, 2, path)
    assert.doesNotMatch(html, /(?:start\.md|llms\.txt|agent\.md|mcp)\?[^"]*utm_/i)
    const footerMeta = footerHtml.match(/<div class="footer-meta">([\s\S]*?)<\/div>/)[1]
    assert.equal([...footerMeta.matchAll(/<(?:span|a)\b/g)].length, 3, path)
    // Hero lead line 3 must link A7s Analytics cleanly with UTM & rel="noopener" (no noreferrer)
    assert.ok(
      html.includes(`<a class="a7s-inline-brand" href="${expectedHeroA7s}" target="_blank" rel="noopener">A7s Analytics</a>`),
      `${path} missing lightweight A7s Analytics link in hero lead`,
    )
  }
})

test('all 40 home and case prompts use the canonical Markdown URL once followed by an ASCII space', () => {
  for (const lang of all) {
    const html = readHTML(homePath(lang))
    const page = JSON.parse(html.match(/<script type="application\/json" id="a7s-page-data">(.*?)<\/script>/s)[1])
    const home = page.start.after.map((after) => page.start.before + page.startDocUrl + after)
    assert.equal(home.length, 4, lang)
    assert.equal(new Set(home).size, 4, lang)
    const casePrompt = html.match(/<p id="a7s-case-prompt">(.*?)<\/p>/s)[1]
    for (const [index, text] of [...home, casePrompt].entries()) {
      const label = lang + (index === home.length ? ' case' : ' start.after[' + index + ']')
      const parts = text.split(startDocUrl)
      assert.equal(parts.length, 2, label)
      assert.equal(parts[1][0], ' ', label)
      assert.doesNotMatch(text, /[\u200B-\u200D\uFEFF]/, label)
    }
  }
})

test('Chinese copy enforces Liu Xiaopai anti-AI-tone rules and A7s Analytics brand disambiguation', async () => {
  const zhSrc = read('../content/zh.mjs')
  const zhHtml = readHTML('/zh/')
  assert.ok(zhHtml.includes('用 A7s Analytics 分析用户行为'))
  assert.ok(
    zhHtml.includes(
      '用 <a class="a7s-inline-brand" href="https://a7s.ai/zh/?utm_source=builder&amp;utm_medium=referral&amp;utm_campaign=hero_a7s&amp;utm_content=zh" target="_blank" rel="noopener">A7s Analytics</a> 分析用户行为，知道该改什么。',
    ),
  )
  const forbidden = /自愿接入|由你决定是否接入|领域编排|防重积分账本|预制交互样例|合并请求|站点地图|模型密钥|用户来信|分享贴|，“|的委托|——|A7s\.ai 统计|\ba7S\b/
  assert.doesNotMatch(zhSrc, forbidden)
  assert.doesNotMatch(zhHtml.replace(/<script[\s\S]*?<\/script>/g, ''), /自愿接入|由你决定是否接入|领域编排|防重积分账本|预制交互样例|合并请求|站点地图|模型密钥|用户来信|分享贴|，“|的委托|A7s\.ai 统计/)
})

test('complete localizations, consistent examples and no default copy leaking into home pages', async () => {
  const dicts = await Promise.all(all.map(async (lang) => (await import('../content/' + lang + '.mjs')).default))
  function strings(object, path = '') {
    if (typeof object === 'string') {
      assert.ok(object.trim().length, path)
      return { [path]: object }
    }
    return Object.assign({}, ...Object.entries(object).map(([k, v]) => strings(v, path + '.' + k)))
  }
  const base = strings(dicts[0])
  for (const [i, lang] of all.entries()) {
    const t = dicts[i]
    const values = strings(t)
    assert.deepEqual(Object.keys(values), Object.keys(base), lang)
    if (!['zh', 'ja'].includes(lang)) assert.doesNotMatch(JSON.stringify(t), /\p{Script=Han}/u)
    if (lang !== 'en') {
      for (const [key, value] of Object.entries(values)) {
        if (!key.startsWith('.guide.') && /[A-Za-z]{2,} [a-z]{2,} [a-z]{2,}/.test(value)) {
          assert.notEqual(value, base[key], lang + key)
        }
      }
    }
    const html = readHTML(homePath(lang))
    assert.equal(t.menu.items.length, 16)
    assert.equal(t.menu.stack.length, 6)
    assert.equal(t.faq.items.length, 10)
    assert.equal(t.ledger.cases.length, 4)
    assert.equal(t.cases.products.length, 3)
    assert.equal(t.cases.film.shots.length, 4)
    assert.equal(t.cases.offer.rights.length, 4)
    assert.equal(t.cases.books.pages.length, 6)
    assert.ok(!html.includes('launch.a7s.ai'))
    assert.ok(html.includes('href="#license"'))
    assert.ok(html.includes(t.hero.license))
    assert.ok(html.includes('Codex　Orca　Claude Code　Antigravity'), lang)
    assert.doesNotMatch(html, /本次预览|语言预览|当前为中文稿|<iframe/i)
    assert.match(html, /<video id="a7s-movie" playsinline preload="none" aria-label=/)
    assert.match(html, /rel="preload" as="image" media="\(max-width: 810px\)" href="\/assets\/poster-768\.[a-f0-9]{16}\.webp"/)
    assert.match(html, /rel="preload" as="image" media="\(width > 810px\)" href="\/assets\/poster\.[a-f0-9]{16}\.webp"/)
    assert.doesNotMatch(html, /<video[^>]+src=/i, `${lang} video must load strictly on demand`)
    assert.match(html, /href="\/assets\/next-stop\.[a-f0-9]{16}\.mp4"/)
    assert.match(html, /href="\/assets\/reconciliation\.[a-f0-9]{16}\.xlsx"/)
    assert.match(html, /<img src="\/assets\/raphael\.[a-f0-9]{16}\.webp" alt=""/)
    for (const id of [
      'sample',
      'panel-film',
      'panel-offer',
      'panel-books',
      'a7s-offer-preview',
      'ledger',
      'numbers',
      'menu',
      'product',
      'insights',
      'matrix',
      'deploy',
      'interfaces',
      'access',
      'license',
      'start',
      'sponsors',
    ]) {
      assert.ok(html.includes('id="' + id + '"'), lang + ' ' + id)
    }
  }
  const css = read('../home.css')
  assert.doesNotMatch(css, /infinite|url\(/i)
  assert.match(css, /prefers-reduced-motion/)
  for (const [, token] of css.matchAll(/(--[a-z0-9-]+)\s*:/gi)) assert.ok(token.startsWith('--a7s-'), token)
  const app = read('../client.js')
  assert.doesNotMatch(app, /fetch\(|sendBeacon|XMLHttpRequest|WebSocket|\.innerHTML/)
})

test('the founder note identifies Raphael AI and its monthly users only once, outside the sample data', async () => {
  const audiences = {
    zh: '300 万人', en: '3 million', ja: '300万人', ko: '300만 명',
    de: '3 Millionen', fr: '3 millions', es: '3 millones', pt: '3 milhões',
  }
  for (const lang of all) {
    const html = readHTML(homePath(lang))
    const main = html.match(/<main[\s\S]*?<\/main>/)?.[0] ?? ''
    const note = html.match(/<aside id="raphael"[\s\S]*?<\/aside>/)?.[0]
    assert.ok(note && html.indexOf(note) > html.indexOf('id="numbers"'))
    assert.ok(html.indexOf(note) < html.indexOf('id="menu"'))
    assert.equal(main.match(/Raphael AI/g)?.length, 1)
    assert.match(note, /<a href="https:\/\/raphael\.app\/" [^>]+>Raphael AI<\/a>/)
    assert.ok(note.includes('<span>' + audiences[lang] + '</span>'))
    const { default: t } = await import('../content/' + lang + '.mjs')
    assert.ok(note.includes(t.raphael.architecture))
    assert.doesNotMatch(note, /\{users\}/)
  }
})

test('CSS tokens use --a7s-* exclusively with approved rice-paper and crimson seal palette', () => {
  const css = read('../style.css')
  const defs = [...css.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1])
  assert.ok(defs.length > 10)
  for (const name of defs) assert.ok(name.startsWith('--a7s-'), `Non-namespaced CSS token: ${name}`)
  for (const hex of ['#FAF8F3', '#F2EFE7', '#1D1C1A', '#8F2429', '#141311', '#1D1B18', '#F2EFE9', '#C94A4E']) {
    assert.ok(css.includes(hex), `Missing palette token ${hex}`)
  }
})

test('package.json contains MIT license, author, repository, homepage, and bugs metadata', () => {
  const pkg = JSON.parse(read('../package.json'))
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.author, 'A7s AI <builder@a7s.ai>')
  assert.equal(pkg.homepage, 'https://builder.a7s.ai')
  assert.equal(pkg.repository.url, 'https://github.com/A7s-AI/a7s-builder.git')
  assert.equal(pkg.bugs.email, 'builder@a7s.ai')
})

test('worker serves /start.md as 200 text/markdown without Accept-Language redirect and 308 for /START.md', async () => {
  const expectedTop = [
    ...nonEnglish,
    '404.html',
    'assets',
    'docs',
    'download',
    'favicon.svg',
    'index.html',
    'llms-full.txt',
    ...all.map((l) => `llms-${l}.txt`),
    'llms.txt',
    'robots.txt',
    'sitemap.xml',
    'start.md',
  ].sort()
  assert.deepEqual(
    readdirSync(new URL('../public/', import.meta.url)).sort(),
    expectedTop,
  )
  const cfConfigSource = read('../cloudflare.config.ts')
  assert.doesNotMatch(
    cfConfigSource,
    /bindings\.(d1|r2|queue|kv)|workersDev: true|previewUrls: true/,
  )
  assert.match(cfConfigSource, /compatibilityFlags:\s*\[\s*'enable_request_signal'\s*\]/)
  assert.match(cfConfigSource, /BUILDER_A7S_ENABLED === 'true'/)

  const env = {
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname
        const etag = '"asset-etag-v1"'
        if (request.headers.get('if-none-match') === etag) {
          return new Response(null, { status: 304, headers: { ETag: etag } })
        }
        try {
          const data = readFileSync(new URL('../public' + path, import.meta.url))
          const headers = new Headers({ ETag: etag, 'Content-Length': String(data.byteLength) })
          if (path.endsWith('.mp4')) headers.set('Content-Type', 'video/mp4')
          return new Response(request.method === 'HEAD' ? null : data, { status: 200, headers })
        } catch {
          return new Response(null, { status: 404 })
        }
      },
    },
  }
  const req = (path, init) => worker.fetch(new Request(parse(path), init), env)

  const qrRes = await req('/assets/ai-liuxiaopai-qr.png')
  assert.equal(qrRes.status, 200)
  assert.equal(qrRes.headers.get('cache-control'), 'public, max-age=3600, must-revalidate')
  const qrBytes = Buffer.from(await qrRes.arrayBuffer())
  assert.equal(qrBytes.subarray(0, 4).toString('hex'), '89504e47')
  const qrSource = readFileSync(new URL('../../docs/assets/ai-liuxiaopai-qr.png', import.meta.url))
  assert.ok(qrBytes.equals(qrSource), 'served QR PNG must match docs/assets/ai-liuxiaopai-qr.png byte-for-byte')

  const hashedAsset = readdirSync(new URL('../public/assets/', import.meta.url)).find((file) =>
    /\.[a-f0-9]{16}\.\w+$/.test(file),
  )
  assert.ok(hashedAsset, 'expected at least one content-hashed asset')
  const hashedRes = await req('/assets/' + hashedAsset)
  assert.equal(hashedRes.status, 200)
  assert.equal(hashedRes.headers.get('cache-control'), 'public, max-age=31536000, immutable')

  const startRes = await req('/start.md', { headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' } })
  assert.equal(startRes.status, 200)
  assert.equal(startRes.headers.get('content-type'), 'text/markdown; charset=utf-8')
  assert.equal(startRes.headers.get('vary'), null)
  assert.match(startRes.headers.get('cache-control') || '', /max-age=300/)
  const startText = await startRes.text()
  assert.equal(startText, read('../../START.md'))
  const startLines = startText.split('\n')
  const fastPathLine = startLines.findIndex(line => line.startsWith('## 0. First Preview Fast Path')) + 1
  const firstCreateLine = startLines.findIndex(line => line.includes('pnpm create:starter')) + 1
  assert.ok(fastPathLine > 0 && fastPathLine <= 100, 'START.md Fast Path must start within first 100 lines')
  assert.ok(firstCreateLine > 0 && firstCreateLine <= 100, 'START.md first create command must appear within first 100 lines')
  for (let section = 1; section <= 15; section++) {
    assert.ok(startLines.some(line => line.startsWith(`## ${section}. `)), `START.md missing section ## ${section}.`)
  }

  const upperRes = await req('/START.md', { headers: { 'Accept-Language': 'zh-CN' } })
  assert.equal(upperRes.status, 308)
  assert.equal(upperRes.headers.get('location'), '/start.md')
  assert.equal(upperRes.headers.get('vary'), null)

  const zhHead = await req('/zh/', { method: 'HEAD' })
  assert.equal(zhHead.status, 200)
  assert.equal(await zhHead.text(), '')
  assert.equal(zhHead.headers.get('content-language'), 'zh-CN')
  assert.match(zhHead.headers.get('content-security-policy') || '', /media-src 'self'/)

  const assetFiles = readdirSync(new URL('../public/assets/', import.meta.url))
  const evolinkPng = assetFiles.find((f) => /^evolink-logo\.[a-f0-9]{16}\.png$/.test(f))
  assert.ok(evolinkPng, 'hashed evolink-logo PNG asset must exist')
  const evolinkRes = await req('/assets/' + evolinkPng)
  assert.equal(evolinkRes.status, 200)
  assert.equal(evolinkRes.headers.get('cache-control'), 'public, max-age=31536000, immutable')
  const evolinkBytes = Buffer.from(await evolinkRes.arrayBuffer())
  assert.equal(evolinkBytes.subarray(0, 4).toString('hex'), '89504e47')
  // Verify zero non-essential metadata chunks (eXIf/iTXt/tEXt/zTXt/pHYs)
  for (let pos = 8; pos < evolinkBytes.length;) {
    const len = evolinkBytes.readUInt32BE(pos)
    const type = evolinkBytes.subarray(pos + 4, pos + 8).toString('ascii')
    assert.ok(['IHDR', 'PLTE', 'tRNS', 'sRGB', 'IDAT', 'IEND'].includes(type), `unexpected PNG chunk ${type}`)
    pos += 12 + len
  }
  const mp4File = assetFiles.find((f) => /^next-stop\.[a-f0-9]{16}\.mp4$/.test(f))
  const mp4TallFile = assetFiles.find((f) => /^next-stop-vertical\.[a-f0-9]{16}\.mp4$/.test(f))
  const xlsxFile = assetFiles.find((f) => /^reconciliation\.[a-f0-9]{16}\.xlsx$/.test(f))
  assert.ok(mp4File && mp4TallFile && xlsxFile, 'hashed mp4 & xlsx assets must exist')
  for (const file of [mp4File, mp4TallFile, xlsxFile]) {
    const res = await req('/assets/' + file, { method: 'HEAD' })
    assert.equal(res.status, 200, file)
    assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable')
  }

  for (const [file, srcName] of [
    [mp4File, 'next-stop.mp4'],
    [mp4TallFile, 'next-stop-vertical.mp4'],
  ]) {
    const source = readFileSync(new URL('../assets/' + srcName, import.meta.url))
    const total = source.byteLength

    const headRes = await req('/assets/' + file, { method: 'HEAD' })
    assert.equal(headRes.status, 200)
    assert.equal(headRes.headers.get('accept-ranges'), 'bytes')
    assert.equal(headRes.headers.get('content-length'), String(total))
    assert.equal((await headRes.arrayBuffer()).byteLength, 0)

    const fullRes = await req('/assets/' + file)
    assert.equal(fullRes.status, 200)
    assert.equal(fullRes.headers.get('accept-ranges'), 'bytes')
    assert.equal(fullRes.headers.get('cache-control'), 'public, max-age=31536000, immutable')
    assert.equal((await fullRes.arrayBuffer()).byteLength, total)

    const r1 = await req('/assets/' + file, { headers: { Range: 'bytes=0-1' } })
    assert.equal(r1.status, 206)
    assert.equal(r1.headers.get('content-range'), `bytes 0-1/${total}`)
    assert.equal(r1.headers.get('content-length'), '2')
    assert.equal(r1.headers.get('accept-ranges'), 'bytes')
    assert.equal(r1.headers.get('content-type'), 'video/mp4')
    assert.ok(Buffer.from(await r1.arrayBuffer()).equals(source.subarray(0, 2)))

    const r2 = await req('/assets/' + file, { headers: { Range: 'bytes=2-13' } })
    assert.equal(r2.status, 206)
    assert.equal(r2.headers.get('content-range'), `bytes 2-13/${total}`)
    assert.equal(r2.headers.get('content-length'), '12')
    assert.ok(Buffer.from(await r2.arrayBuffer()).equals(source.subarray(2, 14)))

    const rSuffix = await req('/assets/' + file, { headers: { Range: 'bytes=-8' } })
    assert.equal(rSuffix.status, 206)
    assert.equal(rSuffix.headers.get('content-range'), `bytes ${total - 8}-${total - 1}/${total}`)
    assert.ok(Buffer.from(await rSuffix.arrayBuffer()).equals(source.subarray(total - 8)))

    const rOpen = await req('/assets/' + file, { headers: { Range: `bytes=${total - 4}-` } })
    assert.equal(rOpen.status, 206)
    assert.equal(rOpen.headers.get('content-range'), `bytes ${total - 4}-${total - 1}/${total}`)
    assert.ok(Buffer.from(await rOpen.arrayBuffer()).equals(source.subarray(total - 4)))

    const rOut = await req('/assets/' + file, { headers: { Range: 'bytes=99999999-100000000' } })
    assert.equal(rOut.status, 416)
    assert.equal(rOut.headers.get('content-range'), `bytes */${total}`)
    assert.equal((await rOut.arrayBuffer()).byteLength, 0)

    const rBad = await req('/assets/' + file, { headers: { Range: 'items=0-1' } })
    assert.equal(rBad.status, 416)
    assert.equal(rBad.headers.get('content-range'), `bytes */${total}`)

    const rMulti = await req('/assets/' + file, { headers: { Range: 'bytes=0-1, 4-5' } })
    assert.equal(rMulti.status, 200)
    assert.equal((await rMulti.arrayBuffer()).byteLength, total)

    const rIfRangeMiss = await req('/assets/' + file, {
      headers: { Range: 'bytes=0-1', 'If-Range': '"stale-etag"' },
    })
    assert.equal(rIfRangeMiss.status, 200)
    assert.equal((await rIfRangeMiss.arrayBuffer()).byteLength, total)

    const rIfRangeHit = await req('/assets/' + file, {
      headers: { Range: 'bytes=0-1', 'If-Range': '"asset-etag-v1"' },
    })
    assert.equal(rIfRangeHit.status, 206)
    assert.equal(rIfRangeHit.headers.get('content-range'), `bytes 0-1/${total}`)

    const r304 = await req('/assets/' + file, { headers: { 'If-None-Match': '"asset-etag-v1"' } })
    assert.equal(r304.status, 304)
    assert.equal(r304.headers.get('accept-ranges'), 'bytes')
  }

  for (const missingPath of [
    '/compare/',
    '/en/compare/',
    '/zh/compare/',
    '/api/version',
    '/admin',
    '/zh/index.html',
  ]) {
    const res = await req(missingPath)
    assert.equal(res.status, 404, missingPath)
    assert.equal(res.headers.get('x-robots-tag'), 'noindex')
    assert.equal((await req(missingPath, { method: 'POST' })).status, 405)
  }

  assert.equal(language('zz,zh-TW;q=0.5,FR-fr;q=0.9'), 'fr')
  assert.equal(parseLangCookie('foo=1; a7s_builder_lang=en; bar=2'), 'en')
  assert.equal(parseLangCookie('a7s_builder_lang=zh-CN'), undefined)
  assert.equal(parseLangCookie('a7s_builder_lang=../zh'), undefined)
  assert.equal(route(parse('/?lang=ja'), 'en').redirect, '/ja/')
  assert.deepEqual(route(parse('/?lang=en'), 'zh-CN'), { file: '/index.html', lang: 'en', varyLang: true })
  assert.deepEqual(route(parse('/?lang=en-US&utm_source=x'), 'zh-CN', 'a7s_builder_lang=zh'), {
    file: '/index.html',
    lang: 'en',
    varyLang: true,
  })
  assert.deepEqual(route(parse('/guide?lang=en&utm_source=x'), 'zh-CN', 'a7s_builder_lang=zh'), {
    redirect: '/?lang=en&utm_source=x#start',
    temporary: true,
    varyLang: true,
  })
  assert.deepEqual(route(parse('/guide/?lang=en-US&utm_source=x'), 'zh-CN'), {
    redirect: '/?lang=en&utm_source=x#start',
    temporary: true,
    varyLang: true,
  })
  assert.equal(route(parse('/start.md'), 'zh-CN').file, '/start.md')
  assert.equal(route(parse('/START.md'), 'zh-CN').redirect, '/start.md')

  const follow = async (startPath, init = {}) => {
    const hops = []
    let current = parse(startPath)
    for (let i = 0; i < 5; i++) {
      const res = await worker.fetch(new Request(current, init), env)
      const location = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && location) {
        hops.push({
          status: res.status,
          location,
          vary: res.headers.get('vary'),
          cacheControl: res.headers.get('cache-control'),
        })
        current = new URL(location, current)
        continue
      }
      return { hops, res, finalUrl: current }
    }
    throw new Error(`Too many redirects for ${startPath}`)
  }

  // Explicit ?lang=en on / and bare /guide must end on 200 English (never re-negotiate back to zh)
  const zhScenarios = [
    ['zh-CN without cookie', { 'Accept-Language': 'zh-CN,zh;q=0.9' }],
    ['zh-CN with zh cookie', { 'Accept-Language': 'zh-CN,zh;q=0.9', Cookie: 'a7s_builder_lang=zh' }],
    ['en-US with zh cookie', { 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'a7s_builder_lang=zh' }],
  ]
  for (const [label, headers] of zhScenarios) {
    for (const method of ['GET', 'HEAD']) {
      for (const path of ['/?lang=en&utm_source=x', '/?lang=en-US&utm_source=x']) {
        const { hops, res, finalUrl } = await follow(path, { method, headers })
        assert.equal(hops.length, 0, `${label} ${method} ${path} must not redirect`)
        assert.equal(res.status, 200, `${label} ${method} ${path}`)
        assert.equal(res.headers.get('content-language'), 'en', `${label} ${method} ${path}`)
        assert.equal(res.headers.get('vary'), 'Accept-Language, Cookie', `${label} ${method} ${path}`)
        assert.equal(res.headers.get('cache-control'), 'private, no-cache', `${label} ${method} ${path}`)
        assert.equal(finalUrl.searchParams.get('utm_source'), 'x', `${label} ${method} ${path}`)
        const body = await res.text()
        if (method === 'GET') {
          assert.ok(body.includes('<html lang="en">'), `${label} ${path}`)
          assert.ok(body.includes('<link rel="canonical" href="https://builder.a7s.ai/">'), `${label} ${path}`)
        } else {
          assert.equal(body, '', `${label} HEAD ${path}`)
        }
      }

      for (const guidePath of [
        '/guide?lang=en&utm_source=x',
        '/guide/?lang=en&utm_source=x',
        '/guide?lang=en-US&utm_source=x',
      ]) {
        const { hops, res, finalUrl } = await follow(guidePath, { method, headers })
        assert.equal(hops.length, 1, `${label} ${method} ${guidePath}`)
        assert.equal(hops[0].status, 302, `${label} ${method} ${guidePath}`)
        assert.equal(hops[0].location, '/?lang=en&utm_source=x#start', `${label} ${method} ${guidePath}`)
        assert.equal(hops[0].vary, 'Accept-Language, Cookie', `${label} ${method} ${guidePath}`)
        assert.equal(hops[0].cacheControl, 'private, no-store', `${label} ${method} ${guidePath}`)
        assert.equal(res.status, 200, `${label} ${method} ${guidePath} final`)
        assert.equal(res.headers.get('content-language'), 'en', `${label} ${method} ${guidePath} final`)
        assert.equal(res.headers.get('vary'), 'Accept-Language, Cookie', `${label} ${method} ${guidePath} final`)
        assert.equal(res.headers.get('cache-control'), 'private, no-cache', `${label} ${method} ${guidePath} final`)
        assert.equal(finalUrl.pathname, '/', `${label} ${method} ${guidePath} final pathname`)
        assert.equal(finalUrl.searchParams.get('lang'), 'en', `${label} ${method} ${guidePath} final lang`)
        assert.equal(finalUrl.searchParams.get('utm_source'), 'x', `${label} ${method} ${guidePath} final utm`)
        assert.equal(finalUrl.hash, '#start', `${label} ${method} ${guidePath} final hash`)
        const body = await res.text()
        if (method === 'GET') {
          assert.ok(body.includes('<html lang="en">'), `${label} ${guidePath} final html`)
          assert.ok(body.includes('<link rel="canonical" href="https://builder.a7s.ai/">'), `${label} ${guidePath} canonical`)
        } else {
          assert.equal(body, '', `${label} HEAD ${guidePath} final`)
        }
      }
    }

    // Explicit non-English ?lang=ja also lands on final 200 ja while preserving utm_source
    const jaRoot = await follow('/?lang=ja&utm_source=x', { headers })
    assert.equal(jaRoot.hops.length, 1, `${label} /?lang=ja`)
    assert.equal(jaRoot.hops[0].location, '/ja/?utm_source=x')
    assert.equal(jaRoot.res.status, 200)
    assert.equal(jaRoot.res.headers.get('content-language'), 'ja')
    assert.equal(jaRoot.finalUrl.searchParams.get('utm_source'), 'x')
    assert.ok((await jaRoot.res.text()).includes('<html lang="ja">'))

    const jaGuide = await follow('/guide?lang=ja&utm_source=x', { headers })
    assert.equal(jaGuide.hops.length, 1, `${label} /guide?lang=ja`)
    assert.equal(jaGuide.hops[0].location, '/ja/?utm_source=x#start')
    assert.equal(jaGuide.res.status, 200)
    assert.equal(jaGuide.res.headers.get('content-language'), 'ja')
    assert.equal(jaGuide.finalUrl.searchParams.get('utm_source'), 'x')
    assert.equal(jaGuide.finalUrl.hash, '#start')
  }

  // Root / negotiation, cookie override (anti-loop), and legacy /en/ 308 redirects
  const rootNoHeader = await req('/')
  assert.equal(rootNoHeader.status, 200)
  assert.equal(rootNoHeader.headers.get('content-language'), 'en')
  assert.equal(rootNoHeader.headers.get('vary'), 'Accept-Language, Cookie')
  assert.equal(rootNoHeader.headers.get('cache-control'), 'private, no-cache')
  assert.ok((await rootNoHeader.text()).includes('<html lang="en">'))

  const validator = rootNoHeader.headers.get('etag')
  assert.equal(validator, '"asset-etag-v1"')
  for (const method of ['GET', 'HEAD']) {
    const headers = { 'If-None-Match': validator }
    const unchanged = await req('/', { method, headers })
    assert.equal(unchanged.status, 304)
    assert.equal(await unchanged.text(), '')
    for (const key of ['cache-control', 'vary', 'etag', 'content-language']) {
      assert.equal(unchanged.headers.get(key), rootNoHeader.headers.get(key), key)
    }
    const changed = await req('/', { method, headers: { 'If-None-Match': '"old"' } })
    assert.equal(changed.status, 200)
    const redirect = await req('/?utm_source=x', { method, headers: { ...headers, 'Accept-Language': 'zh' } })
    assert.equal(redirect.status, 302)
    assert.equal(redirect.headers.get('location'), '/zh/?utm_source=x')
    assert.equal(redirect.headers.get('cache-control'), 'private, no-store')
    assert.equal(redirect.headers.get('vary'), 'Accept-Language, Cookie')
  }

  const rootEnHeader = await req('/', { headers: { 'Accept-Language': 'en-US,en;q=0.9' } })
  assert.equal(rootEnHeader.status, 200)
  assert.equal(rootEnHeader.headers.get('content-language'), 'en')
  assert.equal(rootEnHeader.headers.get('vary'), 'Accept-Language, Cookie')
  assert.equal(rootEnHeader.headers.get('cache-control'), 'private, no-cache')

  const rootZhNoCookie = await req('/', { headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' } })
  assert.equal(rootZhNoCookie.status, 302)
  assert.equal(rootZhNoCookie.headers.get('location'), '/zh/')
  assert.equal(rootZhNoCookie.headers.get('vary'), 'Accept-Language, Cookie')
  assert.equal(rootZhNoCookie.headers.get('cache-control'), 'private, no-store')

  const rootZhWithEnCookie = await req('/', {
    headers: { 'Accept-Language': 'zh-CN,zh;q=0.9', Cookie: 'a7s_builder_lang=en' },
  })
  assert.equal(rootZhWithEnCookie.status, 200)
  assert.equal(rootZhWithEnCookie.headers.get('content-language'), 'en')
  assert.equal(rootZhWithEnCookie.headers.get('vary'), 'Accept-Language, Cookie')
  assert.equal(rootZhWithEnCookie.headers.get('cache-control'), 'private, no-cache')

  const rootEnWithJaCookie = await req('/', {
    headers: { 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'a7s_builder_lang=ja' },
  })
  assert.equal(rootEnWithJaCookie.status, 302)
  assert.equal(rootEnWithJaCookie.headers.get('location'), '/ja/')
  assert.equal(rootEnWithJaCookie.headers.get('vary'), 'Accept-Language, Cookie')
  assert.equal(rootEnWithJaCookie.headers.get('cache-control'), 'private, no-store')

  const rootInvalidCookie = await req('/', {
    headers: { 'Accept-Language': 'zh-CN,zh;q=0.9', Cookie: 'a7s_builder_lang=invalid_xx' },
  })
  assert.equal(rootInvalidCookie.status, 302)
  assert.equal(rootInvalidCookie.headers.get('location'), '/zh/')

  // Explicit locale subpaths are NEVER hijacked by cookie
  const zhWithEnCookie = await req('/zh/', {
    headers: { 'Accept-Language': 'en-US', Cookie: 'a7s_builder_lang=en' },
  })
  assert.equal(zhWithEnCookie.status, 200)
  assert.equal(zhWithEnCookie.headers.get('content-language'), 'zh-CN')

  // Legacy /en and /en/ permanently redirect (308) to /
  for (const legacyEn of ['/en', '/en/', '/en-US/']) {
    const res = await req(legacyEn, { headers: { 'Accept-Language': 'zh-CN' } })
    assert.equal(res.status, 308, legacyEn)
    assert.equal(res.headers.get('location'), '/', legacyEn)
    assert.equal(res.headers.get('vary'), null, legacyEn)
  }

  // Dynamic bare /guide negotiates via 302 + Vary + private, no-store
  for (const [legacyPath, headers, expectedLocation] of [
    ['/guide', { 'Accept-Language': 'en-US,en;q=0.9' }, '/#start'],
    ['/guide/', { 'Accept-Language': 'zh-CN,zh;q=0.9' }, '/zh/#start'],
    ['/guide/', { 'Accept-Language': 'zh-CN,zh;q=0.9', Cookie: 'a7s_builder_lang=en' }, '/#start'],
    ['/guide/', { 'Accept-Language': 'nl' }, '/#start'],
  ]) {
    const res = await req(legacyPath, { headers })
    assert.equal(res.status, 302, legacyPath)
    assert.equal(res.headers.get('location'), expectedLocation, legacyPath)
    assert.equal(res.headers.get('vary'), 'Accept-Language, Cookie', legacyPath)
    assert.equal(res.headers.get('cache-control'), 'private, no-store', legacyPath)
  }

  // Explicit /:lang/guide routes permanently redirect (308) to homePath(lang) + #start
  for (const [legacyPath, accept, expectedLocation] of [
    ['/en/guide', 'zh-CN', '/#start'],
    ['/en/guide/', 'zh-CN', '/#start'],
    ['/zh/guide', 'en', '/zh/#start'],
    ['/zh/guide/', 'en', '/zh/#start'],
    ['/pt-BR/guide', 'fr', '/pt/#start'],
    ...all.map((lang) => [`/${lang}/guide/`, 'en', `${homePath(lang)}#start`]),
  ]) {
    const res = await req(legacyPath, { headers: { 'Accept-Language': accept } })
    assert.equal(res.status, 308, legacyPath)
    assert.equal(res.headers.get('location'), expectedLocation, legacyPath)
  }
})

test('all generated HTML excludes competitor domains, line numbers and shortened product names', () => {
  const languages = ['de', 'en', 'es', 'fr', 'ja', 'ko', 'pt', 'zh']
  assert.deepEqual([...all].sort(), languages)
  const moduleDirs = readdirSync(new URL('../../docs/modules/', import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
  const slugs = moduleDirs.map((entry) => {
    const raw = read(`../../docs/modules/${entry.name}/en.md`)
    return /^slug:\s*([a-z0-9-]+)\s*$/m.exec(raw)?.[1]
  }).filter(Boolean)
  assert.ok(slugs.length >= 1, 'expected at least one docs module')
  const paths = languages.flatMap(lang => [
    'index.html',
    '404.html',
    'docs/index.html',
    ...slugs.map((slug) => `docs/${slug}/index.html`),
  ].map(file => homePath(lang) + file))
  const actual = readdirSync(new URL('../public/', import.meta.url), { recursive: true })
    .filter(file => file.endsWith('.html')).map(file => '/' + file.replaceAll('\\', '/'))
  assert.deepEqual(actual.sort(), paths.sort())
  assert.equal(actual.length, 16 + 8 * (1 + slugs.length))
  // Reject the domain itself, even in subdomains, protocol-relative URLs and inline data.
  const forbidden = /(?:supastarter\.dev|makerkit\.dev|turbostarter\.dev|shipany\.ai|shipfa\.st)\b/i
  for (const path of actual) {
    const html = get(path)
    assert.match(html, /<html lang=/, path)
    assert.doesNotMatch(html, forbidden, path)
    assert.doesNotMatch(html, /#L\d+|a7S\b|(?<!A7s )Builder/, path)
    if (path.endsWith('/404.html')) assert.doesNotMatch(html, /utm_campaign=/)
  }
  for (const doc of ['../../README.md', '../../README.zh-CN.md', '../engineering.mjs']) {
    assert.doesNotMatch(read(doc), forbidden, doc)
  }
  const expectedSitemapCount = 8 * (2 + slugs.length)
  assert.deepEqual(get('/sitemap.xml').match(/<lastmod>.*?<\/lastmod>/g), Array(expectedSitemapCount).fill('<lastmod>2026-12-19</lastmod>'))
})

test('each generated homepage survives production-style analytics injection byte for byte', async () => {
  for (const lang of all) {
    const path = homePath(lang)
    const env = {
      A7S_SITE_KEY: 's_local_fixture',
      ASSETS: { fetch: request => new Response(get(new URL(request.url).pathname)) },
    }
    const response = await worker.fetch(new Request(parse(path)), env)
    assert.equal(response.status, 200)
    const body = await response.text()
    const tag = '  <script defer data-site="s_local_fixture" data-api="/_a7s/e" data-scroll-depth data-outbound-links data-url-privacy="standard" referrerpolicy="no-referrer" src="/_a7s/s.js"></script>\n'
    assert.equal(body, readHTML(path).replace('</head>', tag + '</head>'), lang)
  }
})

test('architecture, sources and product identity are complete in every language', async () => {
  const expected = ['sample', 'ledger', 'numbers', 'raphael', 'architecture', 'source', 'comparison', 'menu', 'faq', 'start', 'sponsors']
  const titles = new Set()
  for (const lang of all) {
    const path = homePath(lang)
    const html = readHTML(path)
    const { default: t } = await import('../content/' + lang + '.mjs')
    assert.doesNotMatch(html + get(path + '404.html'), /a7S\b|A7s AI\b/)
    assert.ok(html.includes('property="og:site_name" content="A7s Builder"'))
    assert.ok(html.includes('property="og:image:alt" content="A7s Builder'))
    assert.ok(html.includes('"name":"A7s Builder"'))
    assert.ok(html.includes('href="#architecture">' + t.engineering.nav + '</a>'))
    assert.ok(html.includes('<details class="technical" id="stack">'))
    assert.ok(!html.includes('<details class="technical" id="stack" open>'))
    assert.ok(html.includes('<details class="a7s-fold" id="architecture-details">'))
    assert.ok(html.includes('<details class="a7s-fold" id="source-details">'))
    const offsets = expected.map(id => html.indexOf('id="' + id + '"'))
    assert.ok(offsets.every((v, i) => v > (offsets[i - 1] ?? -1)), path)
    assert.deepEqual([...html.matchAll(/(?:id="a7s-case-num">|class="kicker"><i>)(\d+)/g)].map(m => m[1]),
      ['01', '02', '03', '04', '05', '06', '07', '08'])
    assert.equal(html.match(/class="a7s-case-study"/g)?.length, 6)
    assert.equal(html.match(/class="a7s-references"/g)?.length, 6)
    const architecture = html.split('id="architecture"')[1].split('</section>')[0]
    assert.equal(architecture.match(/<h3>/g)?.length, 6)
    assert.equal(architecture.match(/<a /g)?.length, 6)
    for (const [, row] of architecture.matchAll(/<article[^>]*>([\s\S]*?)<\/article>/g)) {
      assert.doesNotMatch(row.split('</h3>')[0], /<a\b|↗/)
      assert.equal(row.match(/<a href="https:\/\/github\.com\/A7s-AI\/a7s-builder\/blob\/main\/[^"?#]+"/g)?.length, 1)
    }
    for (const token of ['starter_allocate_task', '409 scope_changed', 'audit_log_immutable', 'POST /mcp', 'starter_environment']) {
      assert.ok(architecture.includes('<span class="a7s-token">' + token + '</span>'), lang + token)
    }
    const section = html.split('id="comparison"')[1].split('</section>')[0]
    assert.doesNotMatch(section, /<a\b|<u\b|href\s*=|onclick|role=["']link|↗|↔|scroll-help|Vinext|\$[1-9]/i)
    assert.ok(section.trim().endsWith('<p class="a7s-terms">' + t.engineering.snapshot + '</p>'))
    assert.equal(section.match(/type="radio"/g)?.length, 5)
    const table = section.split('<table')[1].split('</table>')[0]
    assert.equal(table.match(/scope="col"/g)?.length, 7)
    assert.equal(table.match(/scope="row"/g)?.length, 7)
    assert.equal(table.match(/<td headers="dimension-[0-6] starter-[0-5]">/g)?.length, 42)
    for (const phrase of ['Supastarter', 'MakerKit', 'TurboStarter', 'ShipAny', 'ShipFast', 'Solo / Startup / Agency',
      'Pro / Teams', 'Core / AI / Edge', 'TanStack / Premium', 'Starter / All-in', 'PGlite', 'SQLite', 'FIFO', 'DataFast']) assert.ok(table.includes(phrase), lang + phrase)
    assert.ok(table.includes('<code>&#47;api/mcp</code>'), lang)
    assert.ok(html.includes('<code>&#47;api/v1/media/*</code>'), lang)
    assert.equal(html.split('&#47;api/').length - 1, 2)
    assert.doesNotMatch(html, /\/api\//)
    for (const key of ['title', 'sourceTitle', 'compareTitle', 'snapshot']) {
      assert.ok(html.includes(t.engineering[key]), lang + key)
      titles.add(t.engineering[key])
    }
    for (const [, kind, target] of html.matchAll(/href="https:\/\/github.com\/A7s-AI\/a7s-builder\/(blob|tree)\/main\/([^"?#]+)/g)) {
      if (kind === 'tree') assert.ok(readdirSync(new URL('../../' + target, import.meta.url)).length)
      else assert.ok(read('../../' + target).length)
    }
    if (lang === 'en' || lang === 'zh') {
      const readme = read(lang === 'en' ? '../../README.md' : '../../README.zh-CN.md')
      const { products, rows } = comparison(t.engineering)
      const grid = [[t.engineering.dimension, ...products], ...rows.map((row, i) => [t.engineering.dimensions[i], ...row])]
      for (const row of grid) assert.ok(readme.replaceAll('`', '').includes('| ' + row.join(' | ') + ' |'), row[0])
      assert.ok(readme.includes(t.engineering.snapshot))
      assert.match(readme, new RegExp(`${SCHEMA_INVENTORY.totalTables} .*D1`))
      assert.ok(html.includes(t.engineering.inventory) && t.engineering.inventory.includes(String(SCHEMA_INVENTORY.totalTables)))
      assert.ok(html.includes(`${SCHEMA_INVENTORY.commerceTables} / ${SCHEMA_INVENTORY.triggers}`), lang)
    }
  }
  assert.equal(titles.size, 32)
  for (const file of ['/start.md', '/llms.txt']) {
    const doc = get(file)
    assert.ok(doc.startsWith('# A7s Builder'))
    assert.ok(doc.includes('A7s Analytics'))
    assert.doesNotMatch(doc, /a7S\b|\/(start\.md|llms\.txt|agent\.md|mcp)\?[^\s]*utm_/)
  }
  assert.ok(readHTML('/').includes('Products you build with A7s Builder run on the same underlying architecture.'))
  assert.ok(readHTML('/zh/').includes('A7s Analytics 行为分析'))
})

test('dual-readable docs routes, Accept q-negotiation, raw .md zero-redirect, hreflang, llms*.txt, and budgets', async () => {
  const env = {
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname
        try {
          const data = readFileSync(new URL('../public' + path, import.meta.url))
          return new Response(request.method === 'HEAD' ? null : data, {
            status: 200,
            headers: { 'Content-Length': String(data.byteLength) },
          })
        } catch {
          return new Response(null, { status: 404 })
        }
      },
    },
  }
  const req = (path, init) => worker.fetch(new Request(parse(path), init), env)

  // q-value negotiation helper assertions
  assert.equal(prefersMarkdown('text/markdown'), true)
  assert.equal(prefersMarkdown('text/markdown;q=0.9, text/html;q=0.5'), true)
  assert.equal(prefersMarkdown('text/markdown;q=0.8, text/html;q=0.8'), false)
  assert.equal(prefersMarkdown('text/html, text/markdown;q=0.9'), false)
  assert.equal(prefersMarkdown('text/html,application/xhtml+xml,*/*;q=0.8'), false)
  assert.equal(prefersMarkdown('*/*'), false)
  assert.equal(prefersMarkdown('text/markdown;q=0'), false)
  assert.equal(prefersMarkdown('text/markdown;q=-0.5'), false)
  assert.equal(prefersMarkdown('text/markdown;q=abc'), false)
  assert.equal(prefersMarkdown('text/markdown;q=invalid, text/html;q=0.5'), false)
  assert.equal(prefersMarkdown('text/markdown;q=1.5'), false)
  assert.equal(prefersMarkdown(''), false)

  // Permanent 308 normalization for /en/docs/* and missing trailing slashes (preserving query string)
  for (const [src, dest] of [
    ['/en/docs', '/docs/'],
    ['/en/docs/', '/docs/'],
    ['/en/docs/getting-started', '/docs/getting-started/'],
    ['/en/docs/getting-started/', '/docs/getting-started/'],
    ['/en/docs/getting-started.md', '/docs/getting-started.md'],
    ['/en-US/docs/getting-started', '/docs/getting-started/'],
    ['/docs', '/docs/'],
    ['/docs?ref=foo', '/docs/?ref=foo'],
    ['/zh/docs', '/zh/docs/'],
    ['/docs/getting-started', '/docs/getting-started/'],
    ['/docs/commerce?ref=foo', '/docs/commerce/?ref=foo'],
    ['/en/docs/commerce?ref=foo', '/docs/commerce/?ref=foo'],
    ['/zh/docs/getting-started', '/zh/docs/getting-started/'],
  ]) {
    const res = await req(src, { headers: { 'Accept-Language': 'zh-CN', Cookie: 'a7s_builder_lang=zh' } })
    assert.equal(res.status, 308, src)
    assert.equal(res.headers.get('location'), dest, src)
    assert.equal(res.headers.get('vary'), null, src)
  }

  // Raw .md ALWAYS returns 200 text/markdown, zero Vary, Link canonical, zero Accept-Language/Cookie redirect
  for (const lang of all) {
    const mdPath = `${homePath(lang)}docs/getting-started.md`
    const htmlPath = `${homePath(lang)}docs/getting-started/`
    const mdRes = await req(mdPath, { headers: { 'Accept-Language': 'de-DE', Cookie: 'a7s_builder_lang=fr' } })
    assert.equal(mdRes.status, 200, mdPath)
    assert.equal(mdRes.headers.get('content-type'), 'text/markdown; charset=utf-8', mdPath)
    assert.equal(mdRes.headers.get('vary'), null, mdPath)
    assert.equal(mdRes.headers.get('link'), `<${root}${htmlPath}>; rel="canonical"`, mdPath)
    assert.match(mdRes.headers.get('cache-control') || '', /max-age=300/, mdPath)
    const mdText = await mdRes.text()
    const head = mdText.split('\n')
    assert.equal(head[0], `Canonical: ${root}${htmlPath}`, mdPath)
    assert.equal(head[1], `Raw Markdown: ${root}${mdPath}`, mdPath)
    assert.match(head[2], /^Back to Start: https:\/\/builder\.a7s\.ai\/start\.md#/, mdPath)
    assert.match(head[3], /^Applies To: A7s Builder /, mdPath)
    assert.match(head[4], /^Install: /, mdPath)
    assert.match(head[5], /^Verify: /, mdPath)
    assert.doesNotMatch(mdText, /utm_|<\/?(?:div|aside|Callout|script)\b/i, mdPath)

    // HTML response carries Vary: Accept, never auto-redirects, and has all 9 hreflang links
    const htmlRes = await req(htmlPath, { headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'ja-JP', Cookie: 'a7s_builder_lang=ko' } })
    assert.equal(htmlRes.status, 200, htmlPath)
    assert.equal(htmlRes.headers.get('content-language'), locales[lang][1], htmlPath)
    assert.equal(htmlRes.headers.get('vary'), 'Accept', htmlPath)
    assert.match(htmlRes.headers.get('content-security-policy') || '', /script-src 'self'/)
    const html = await htmlRes.text()
    assert.ok(html.includes(`rel="canonical" href="${root}${htmlPath}"`), htmlPath)
    assert.ok(html.includes(`hreflang="x-default" href="${root}/docs/getting-started/"`), htmlPath)
    assert.ok(html.includes(`<link rel="alternate" type="text/markdown" href="${root}${mdPath}">`), htmlPath)
    for (const alt of all) {
      assert.ok(html.includes(`hreflang="${locales[alt][1]}" href="${root}${homePath(alt)}docs/getting-started/"`), `${htmlPath} -> ${alt}`)
    }
    assert.doesNotMatch(html, /<form\b|<textarea\b|<iframe\b|noindex|\bwrangler\b|\bCursor\b|AI Gateway|\bstyle="/i, htmlPath)

    // Accept: text/markdown internally serves paired .md with Vary: Accept + Link canonical
    const negRes = await req(htmlPath, { headers: { Accept: 'text/markdown;q=0.9, text/html;q=0.5' } })
    assert.equal(negRes.status, 200, htmlPath)
    assert.equal(negRes.headers.get('content-type'), 'text/markdown; charset=utf-8', htmlPath)
    assert.equal(negRes.headers.get('vary'), 'Accept', htmlPath)
    assert.equal(negRes.headers.get('link'), `<${root}${htmlPath}>; rel="canonical"`, htmlPath)
    assert.equal(await negRes.text(), mdText, htmlPath)

    // Docs hub also checks 200 + Vary: Accept + zero redirect
    const hubRes = await req(`${homePath(lang)}docs/`, { headers: { 'Accept-Language': 'pt-BR', Cookie: 'a7s_builder_lang=de' } })
    assert.equal(hubRes.status, 200, `${lang} hub`)
    assert.equal(hubRes.headers.get('vary'), 'Accept', `${lang} hub`)
  }

  // Missing docs routes return 404 without Link canonical or text/markdown
  for (const miss of ['/docs/nope/', '/docs/nope.md', '/zh/docs/nope/', '/en/docs//evil.com']) {
    const res = await req(miss, { headers: { Accept: 'text/markdown' } })
    assert.equal(res.status, 404, miss)
    assert.equal(res.headers.get('link'), null, miss)
  }

  // llms*.txt & hashed search JSON budgets
  for (const name of ['llms.txt', ...all.map((l) => `llms-${l}.txt`), 'llms-full.txt']) {
    const res = await req('/' + name)
    assert.equal(res.status, 200, name)
    assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8', name)
    assert.equal(res.headers.get('vary'), null, name)
    const text = await res.text()
    assert.doesNotMatch(text, /utm_/i, name)
    if (name === 'llms-full.txt') {
      assert.ok(Buffer.byteLength(text, 'utf8') <= 180 * 1024, name)
    } else {
      assert.ok(Buffer.byteLength(text, 'utf8') <= 6 * 1024, name)
      if (name === 'llms.txt') assert.ok(text.trimEnd().split('\n').length < 80, name)
    }
  }
  const pubDocsFiles = readdirSync(new URL('../public/docs/', import.meta.url))
  for (const lang of all) {
    const searchFile = pubDocsFiles.find((f) => new RegExp(`^search-${lang}\\.[a-f0-9]{16}\\.json$`).test(f))
    assert.ok(searchFile, `missing search JSON for ${lang}`)
    const res = await req('/docs/' + searchFile)
    assert.equal(res.status, 200, searchFile)
    assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8', searchFile)
    assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable', searchFile)
    const buf = Buffer.from(await res.arrayBuffer())
    assert.ok(gzipSync(buf, { level: 9 }).byteLength <= 20 * 1024, `${searchFile} gzip size exceeds 20 KB`)
  }

  // docs.css uses --a7s-* tokens exclusively (zero purple hues) and built minified docs.js fits <= 8 KB gzip with zero innerHTML
  const docsCss = read('../docs.css')
  for (const [, token] of docsCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)) {
    assert.ok(token.startsWith('--a7s-'), `Non-namespaced docs CSS token: ${token}`)
  }
  const docsCssBody = docsCss.replace(/\/\*[\s\S]*?\*\//g, '')
  assert.doesNotMatch(docsCssBody, /\b(?:purple|violet|indigo|magenta|orchid|plum)\b/i)
  for (const [, hex] of docsCssBody.matchAll(/#([0-9a-f]{6})\b/gi)) {
    const r = Number.parseInt(hex.slice(0, 2), 16) / 255
    const g = Number.parseInt(hex.slice(2, 4), 16) / 255
    const b = Number.parseInt(hex.slice(4, 6), 16) / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const d = max - min
    if (d === 0) continue
    const l = (max + min) / 2
    const s = d / (1 - Math.abs(2 * l - 1))
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    h = (h * 60 + 360) % 360
    assert.ok(!(s >= 0.15 && h >= 255 && h <= 315), `Purple hue detected in docs.css: #${hex} (h=${Math.round(h)}, s=${s.toFixed(2)})`)
  }
  const docsSourceBuf = readFileSync(new URL('../docs.js', import.meta.url))
  assert.doesNotMatch(docsSourceBuf.toString('utf8'), /\.innerHTML\b/)
  assert.ok(gzipSync(docsSourceBuf, { level: 9 }).byteLength <= 8192, 'source docs.js exceeds 8 KB gzip budget')
  const docsHtml = read('../public/docs/index.html')
  const docsJsMatch = docsHtml.match(/<script\s+defer\s+src="(\/assets\/docs\.[a-f0-9]{16}\.js)"/)
  assert.ok(docsJsMatch, 'docs HTML must reference built hashed docs.js asset')
  const docsJsBuiltBuf = readFileSync(new URL('../public' + docsJsMatch[1], import.meta.url))
  assert.ok(docsJsBuiltBuf.byteLength < docsSourceBuf.byteLength, 'built docs.js must be minified')
  assert.ok(gzipSync(docsJsBuiltBuf, { level: 9 }).byteLength <= 8192, 'built docs.js exceeds 8 KB gzip budget')
  assert.doesNotMatch(docsJsBuiltBuf.toString('utf8'), /\.innerHTML\b/)

  const docsSearchSourceBuf = readFileSync(new URL('../docs-search.js', import.meta.url))
  assert.doesNotMatch(docsSearchSourceBuf.toString('utf8'), /\.innerHTML\b/)
  assert.ok(gzipSync(docsSearchSourceBuf, { level: 9 }).byteLength <= 6144, 'source docs-search.js exceeds 6 KB gzip budget')
  assert.doesNotMatch(docsHtml, /<script[^>]+docs-search\./, 'docs-search.js must be lazy-loaded, never in initial HTML <script>')
  const dataMatch = docsHtml.match(/<script[^>]*id="a7s-docs-data"[^>]*>([\s\S]*?)<\/script>/)
  assert.ok(dataMatch, 'docs HTML must embed #a7s-docs-data JSON')
  const docsData = JSON.parse(dataMatch[1])
  assert.match(docsData.searchJsUrl, /^\/assets\/docs-search\.[a-f0-9]{16}\.js$/)
  const docsSearchBuiltBuf = readFileSync(new URL('../public' + docsData.searchJsUrl, import.meta.url))
  assert.ok(docsSearchBuiltBuf.byteLength < docsSearchSourceBuf.byteLength, 'built docs-search.js must be minified')
  assert.ok(gzipSync(docsSearchBuiltBuf, { level: 9 }).byteLength <= 6144, 'built docs-search.js exceeds 6 KB gzip budget')
  assert.doesNotMatch(docsSearchBuiltBuf.toString('utf8'), /\.innerHTML\b/)
})

test('collectAssetPaths recursively emits only real sorted POSIX file paths and skips directories', () => {
  const assetsDir = fileURLToPath(new URL('../public/assets', import.meta.url))
  const paths = collectAssetPaths(assetsDir)
  assert.ok(paths.length >= 60, `expected nested docs assets to be included, got ${paths.length}`)
  assert.ok(!paths.includes('/assets/docs'), 'must never emit /assets/docs directory')
  assert.ok(!paths.includes('/assets/docs/diagrams'), 'must never emit /assets/docs/diagrams directory')
  assert.ok(!paths.includes('/assets/ai-liuxiaopai-qr.png'), 'must exclude separately checked QR PNG')
  const sorted = [...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  assert.deepEqual(paths, sorted, 'asset paths must be deterministically sorted')
  const diagrams = paths.filter((p) => /^\/assets\/docs\/diagrams\/[^/]+\.[a-f0-9]{16}\.svg$/.test(p))
  const screenshots = paths.filter((p) => /^\/assets\/docs\/[^/]+\/[^/]+\.[a-f0-9]{16}\.webp$/.test(p))
  assert.equal(diagrams.length, 10, 'must include all 10 hashed SVG diagrams')
  assert.equal(screenshots.length, 25, 'must include all 25 hashed WebP screenshots')
  for (const urlPath of paths) {
    assert.ok(urlPath.startsWith('/assets/'), urlPath)
    assert.ok(!urlPath.includes('\\'), `unexpected backslash in ${urlPath}`)
    const rel = urlPath.slice('/assets/'.length)
    assert.ok(statSync(join(assetsDir, rel)).isFile(), `expected real file for ${urlPath}`)
  }

  const sandbox = mkdtempSync(join(tmpdir(), 'a7s-verify-assets-'))
  try {
    mkdirSync(join(sandbox, 'empty-dir'), { recursive: true })
    mkdirSync(join(sandbox, 'docs', 'diagrams'), { recursive: true })
    mkdirSync(join(sandbox, 'fake-image.png'), { recursive: true })
    writeFileSync(join(sandbox, 'ai-liuxiaopai-qr.png'), 'qr')
    writeFileSync(join(sandbox, 'z-top.js'), 'z')
    writeFileSync(join(sandbox, 'docs', 'guide.webp'), 'g')
    writeFileSync(join(sandbox, 'docs', 'diagrams', 'arch.svg'), 'a')
    assert.deepEqual(collectAssetPaths(sandbox), [
      '/assets/docs/diagrams/arch.svg',
      '/assets/docs/guide.webp',
      '/assets/z-top.js',
    ])
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
})

test('source downloads match the commit, and only the fixed address is never cached', async () => {
  const { buildSourceArchive } = await import('../../scripts/release/source-archive.mjs')
  const source = buildSourceArchive({ root: fileURLToPath(new URL('../../', import.meta.url)) })
  const file = path => readFileSync(new URL('../public' + path, import.meta.url))
  const env = { ASSETS: { fetch: async request => new Response(file(new URL(request.url).pathname)) } }
  const latest = '/download/a7s-builder-latest.tar.gz'
  const pinned = `/download/a7s-builder-v${source.version}.tar.gz`
  for (const [path, cache] of [[latest, 'no-store'], [pinned, 'public, max-age=31536000, immutable']]) {
    assert.ok(file(path).equals(source.archive), path)
    const response = await worker.fetch(new Request(root + path, { headers: { 'Accept-Language': 'zh-CN' } }), env)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), cache)
    assert.equal(response.headers.get('content-type'), 'application/gzip')
    assert.equal(response.headers.get('content-encoding'), null)
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(source.archive))
  }
  for (const { name, bytes } of source.samples) {
    const path = `/download/samples/${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}/${name}`
    assert.ok(file(path).equals(bytes))
    assert.deepEqual(route(parse(path)), { file: path, download: true })
  }
  for (const path of ['/download/', '/download/other.tar.gz', '/download/a7s-builder-v1.tar.gz']) assert.ok(!route(parse(path)).file, path)
})

test('demo clips include smaller fast-start variants for both aspect ratios', () => {
  const { caseMedia } = JSON.parse(readHTML('/').match(/id="a7s-page-data">(.+?)<\/script>/)[1])
  for (const orientation of ['wide', 'tall']) {
    const clip = caseMedia[orientation + 'VideoSmall']
    assert.match(clip, /-720p\.[a-f0-9]{16}\.mp4$/)
    const bytes = readFileSync(new URL('../public' + clip, import.meta.url))
    assert.ok(bytes.length < 2_000_000)
    assert.ok(bytes.indexOf('moov') > 0 && bytes.indexOf('moov') < bytes.indexOf('mdat'))
  }
})

test('Chinese homepage cold resources fit 180 KB including analytics with either poster', () => {
  const assets = new URL('../public/assets/', import.meta.url)
  const logo = readFileSync(new URL(readdirSync(assets).find(f => f.startsWith('evolink-logo.')), assets))
  assert.deepEqual([logo.readUInt32BE(16), logo.readUInt32BE(20)], [96, 85])
  assert.ok(logo.length <= 5000)
  const small = readdirSync(assets).find(f => f.startsWith('poster-768.'))
  assert.ok(small && statSync(new URL(small, assets)).size <= 30_000)

  // Count each lazy storyboard image once, even when visible below the fold.
  const html = readHTML('/zh/')
  const { caseMedia } = JSON.parse(html.match(/id="a7s-page-data">(.+?)<\/script>/)[1])
  const files = readdirSync(assets)
  const scriptsAndStyles = files.filter(f => /^(?:home\..+\.css|site\..+\.js)$/.test(f))
  const images = files.filter(f => /^(raphael|shot-\d+|evolink-logo)\./.test(f))
  assert.equal(scriptsAndStyles.length, 2)
  assert.equal(images.length, 6)
  const text = [html, get('/favicon.svg'), ...scriptsAndStyles.map(f => get('/assets/' + f))]
  const options = { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }
  // Budget for less aggressive edge compression as well as local Brotli quality 5.
  const brotli = text.reduce((n, body) => n + brotliCompressSync(body, options).length, 0)
  const gzip = text.reduce((n, body) => n + gzipSync(body, { level: 4 }).length, 0)
  // Eleven static response headers, plus the production analytics script, event and speculation rules.
  const overhead = 8_000 + 3_600 + 750 + 500
  const base = overhead + Math.max(brotli, gzip) + images.reduce((n, f) => n + statSync(new URL(f, assets)).size, 0)
  for (const poster of [caseMedia.widePosterSmall, caseMedia.widePoster]) {
    const bytes = base + statSync(new URL('../public' + poster, import.meta.url)).size
    assert.ok(bytes <= 180_000, poster + ' gives ' + bytes + ' bytes')
  }
})

test('chapter 01 begins the product introduction below the demo tabs', () => {
  for (const [path, html] of pages) {
    assert.match(html, /class="a7s-stage">\s*<div class="a7s-intro">\s*<div class="a7s-case-kicker"><span id="a7s-case-num">01<\/span>/, path)
    assert.ok(html.indexOf('class="a7s-casebar"') < html.indexOf('class="a7s-stage"'), path)
  }
})

test('all localized documentation cards reuse their published homepage cover', () => {
  const paths = [...get('/sitemap.xml').matchAll(/<loc>([^<]+\/docs\/(?:[^/]+\/)?)<\/loc>/g)]
  assert.equal(paths.length, 88)
  for (const [, url] of paths) {
    const path = parse(url).pathname
    const html = readHTML(path)
    const home = path.split('docs/')[0]
    const cover = readHTML(home).match(/property="og:image" content="([^"]+)"/)[1]
    assert.ok(html.includes('property="og:image" content="' + cover + '"'), path)
    assert.match(html, /property="og:image:alt" content="[^"]+"/)
    assert.match(html, /property="og:image:width" content="1200"/)
    assert.match(html, /property="og:image:height" content="630"/)
    assert.match(html, /name="twitter:card" content="summary_large_image"/)
    assert.ok(html.includes('name="twitter:image" content="' + cover + '"'), path)
  }
})

test('Commerce preflight examples stay individually copyable in localized HTML and Markdown', () => {
  const preflight = code => code.includes('commerce/preflight.mjs') || code.includes('miniflare-D1DatabaseObject')
  const examples = markdown => [...markdown.matchAll(/```sh\n([\s\S]*?)\n```/g)]
    .map(([, command]) => command)
    .filter(preflight)
  const commands = examples(get('/start.md'))
  assert.deepEqual(commands, ['node commerce/preflight.mjs --local-preview'])
  for (const lang of all) {
    const path = homePath(lang) + 'docs/commerce'
    assert.deepEqual(examples(get(path + '.md')), commands, path)
    const rendered = [...readHTML(path + '/').matchAll(/<pre\b[^>]*><code\b[^>]*>([\s\S]*?)<\/code><\/pre>/g)]
      .map(([, code]) => code.replace(/<[^>]+>/g, '').replaceAll('&quot;', '"').replaceAll('&#39;', "'")
        .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'))
      .filter(preflight)
    assert.deepEqual(rendered, commands, path)
    const html = readHTML(path + '/')
    const steps = html.match(/<ol>(?:(?!<\/ol>)[\s\S])*?--apply-safe[\s\S]*?<\/ol>/)?.[0]
    assert.equal(steps?.match(/<li>/g)?.length, 5, path)
    assert.match(steps, /--apply-safe.*--migrate.*--remote-config.*0015.*--verify/s)
    const copyable = [...html.matchAll(/<div class="a7s-code-block"[^>]*>(.*?)<\/pre>/gs)]
      .filter(([, block]) => block.includes('class="a7s-copy-code"'))
      .map(([, block]) => block.split('<pre').at(-1).replace(/^[^>]*>|<[^>]+>/g, ''))
      .filter(preflight)
    assert.deepEqual(copyable, commands, path)
    for (const id of ['first-command-for-older-sites', 'commerce-migration-preflight']) {
      const url = 'https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#' + id
      assert.ok(get(path + '.md').includes('](' + url + ')') && html.includes('href="' + url + '"'), path)
    }
  }
})

test('German Commerce names the Owner migration table in both outputs', () => {
  for (const doc of [get('/de/docs/commerce.md'), readHTML('/de/docs/commerce/')]) {
    assert.doesNotMatch(doc, /Owner-Konto/i)
    assert.ok(doc.includes('starter_owner_migrations'))
  }
})

test('every Commerce translation links to the same maintenance and migration procedure', () => {
  const target = 'https://github.com/A7s-AI/a7s-builder/blob/main/UPGRADING.md#migrate-and-verify-commerce'
  for (const lang of all) {
    const path = homePath(lang) + 'docs/commerce'
    assert.ok(get(path + '.md').includes('](' + target + ')'), path)
    assert.ok(readHTML(path + '/').includes('href="' + target + '"'), path)
  }
})

test('docs navigation follows the same group order in the sidebar, hub and pager', () => {
  for (const lang of all) {
    const base = homePath(lang) + 'docs/'
    const hub = readHTML(base)
    const groups = [...hub.matchAll(/class="a7s-side-group">(.+?)<\/div>/g)].slice(0, 4)
      .map(([, body]) => [...body.matchAll(/href="([^"]+)"/g)].map(([, url]) => url.slice(base.length, -1)))
    assert.deepEqual(groups.map(g => g.length), [1, 4, 3, 2])
    assert.deepEqual(groups[2], ['agent-mcp', 'media-containers', 'sandbox'])
    assert.deepEqual(groups[3], ['marketing-blog', 'analytics-ops'])
    const urls = groups.flat().map(slug => base + slug + '/')
    const cards = [...hub.matchAll(/class="a7s-hub-card" href="([^"]+)"><div class="a7s-hub-card-top"><span>(\d+)<\/span>/g)]
    assert.deepEqual(cards.map(([, url]) => url), urls)
    for (const [i, url] of urls.entries()) {
      assert.equal(cards[i][2], String(i + 1).padStart(2, '0'))
      const pager = [...readHTML(url).matchAll(/class="a7s-pager-card[^"]*" href="([^"]+)"/g)]
      assert.deepEqual(pager.map(([, href]) => href), [urls[i - 1], urls[i + 1]].filter(Boolean), url)
    }
  }
})

test('root language negotiation isolates request data and keeps other responses out of private revalidation', async () => {
  const env = {
    A7S_SITE_KEY: 's_localtest',
    ASSETS: {
      async fetch(request) {
        assert.equal(request.headers.get('cookie'), null)
        assert.equal(request.headers.get('authorization'), null)
        assert.equal(new URL(request.url).search, '')
        return new Response(readHTML('/'), { headers: { 'Content-Type': 'text/html' } })
      },
    },
  }
  const getRoot = (value) => worker.fetch(new Request(parse('/?utm_source=' + value), {
    headers: { Cookie: 'a7s_builder_lang=en; private=' + value, Authorization: 'Bearer ' + value, 'Accept-Language': 'zh' },
  }), env)
  const bodies = []
  for (const value of ['first-private-probe', 'second-private-probe']) {
    const response = await getRoot(value)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('vary'), 'Accept-Language, Cookie')
    assert.equal(response.headers.get('cache-control'), 'private, no-cache')
    assert.equal(response.headers.get('set-cookie'), null)
    const html = await response.text()
    assert.ok(!html.includes(value) && html.includes('data-site="s_localtest"'))
    bodies.push(html)
  }
  assert.equal(bodies[0], bodies[1])
  for (const path of ['/_a7s/e', '/unknown']) {
    const response = await worker.fetch(new Request(parse(path)), env)
    assert.equal(response.headers.get('cache-control'), 'no-store', path)
  }
})

test('only validated English homepage responses get the private revalidation policy', async () => {
  const date = 'Mon, 07 Dec 2026 00:00:00 GMT'
  const headers = { 'If-Modified-Since': date, 'Accept-Language': 'zh', Cookie: 'a7s_builder_lang=zh' }
  const env = {
    ASSETS: {
      async fetch(request) {
        assert.equal(new URL(request.url).pathname, '/index.html')
        if (request.headers.get('if-modified-since') === date) {
          return new Response(null, { status: 304, headers: { 'Last-Modified': date } })
        }
        return new Response(readHTML('/'), { headers: { ETag: '"asset"' } })
      },
    },
  }
  const request = new Request(parse('/?lang=en&utm_source=x'), { headers })
  const validated = await worker.fetch(request, env)
  assert.equal(validated.status, 304)
  assert.equal(validated.headers.get('last-modified'), date)
  assert.equal(validated.headers.get('cache-control'), 'private, no-cache')
  assert.equal(validated.headers.get('vary'), 'Accept-Language, Cookie')
  const injected = await worker.fetch(request, { ...env, A7S_SITE_KEY: 's_localtest' })
  assert.equal(injected.status, 200)
  assert.equal(injected.headers.get('etag'), null)
  assert.ok((await injected.text()).includes('data-site="s_localtest"'))

  for (const status of [304, 403, 500]) {
    const response = await worker.fetch(new Request(parse('/')), {
      ASSETS: { fetch: async () => new Response(null, { status }) },
    })
    assert.equal(response.status, status)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
  }
})

function guideSlugs(lang) {
  const hub = readHTML(homePath(lang) + 'docs/')
  const slugs = [...hub.matchAll(/class="a7s-hub-card" href="[^"]*\/docs\/([^/]+)\/"/g)].map(([, slug]) => slug)
  assert.equal(slugs.length, 10)
  assert.deepEqual(slugs.slice(6, 9), ['media-containers', 'sandbox', 'marketing-blog'])
  return slugs
}

for (const [file, languages] of [['README.md', ['en', 'zh']], ['README.zh-CN.md', ['zh', 'en']]]) {
  test(file + ' numbers both HTML and Markdown links in docs hub order', () => {
    const rows = read('../../' + file).split('\n').filter(line => /^\| \d\d \| .*\/docs\//.test(line))
    const slugs = guideSlugs(languages[0])
    assert.equal(rows.length, slugs.length)
    for (const [i, slug] of slugs.entries()) {
      const columns = rows[i].split('|').map(s => s.trim())
      assert.equal(columns[1], String(i + 1).padStart(2, '0'))
      assert.deepEqual(columns.slice(3, -1), languages.map(lang => {
        const url = root + homePath(lang) + 'docs/' + slug
        return '[HTML](' + url + '/) · [`.md`](' + url + '.md)'
      }))
    }
  })
}

for (const lang of all) {
  test('llms index follows the docs hub for ' + lang, () => {
    const index = get('/llms-' + lang + '.txt')
    const guides = [...index.matchAll(/^- \[.+?\]\((https:\/\/[^)]+\/docs\/[^/]+\.md)\):/gm)]
    assert.deepEqual(guides.map(([, url]) => url), guideSlugs(lang).map(slug => root + homePath(lang) + 'docs/' + slug + '.md'))
    if (lang === 'en') assert.equal(get('/llms.txt'), index)
  })
}

test('llms-full pairs HTML and Markdown links in docs hub order', () => {
  const links = get('/llms-full.txt').split('\n').filter(line => /^(Canonical|Raw Markdown): /.test(line))
  assert.deepEqual(links, guideSlugs('en').flatMap(slug => [
    'Canonical: ' + root + '/docs/' + slug + '/',
    'Raw Markdown: ' + root + '/docs/' + slug + '.md',
  ]))
})
