import assert from 'node:assert/strict'
import { previewPort, startPreview } from './preview.mjs'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join, resolve } from 'node:path'
import { parseFrontmatter } from '../../src/marketing/markdown.ts'

const projectRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
const builtWorker = join(projectRoot, '.cloudflare/output/v1/workers/default/bundle/index.js')

function stripJsComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
}

function componentIsMounted(code, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return (
    new RegExp(`\\bcomponent\\s*:\\s*${escaped}\\b`).test(code) ||
    new RegExp(`<${escaped}(?:\\s|\\/|>)`).test(code)
  )
}

function resolveRelativeModule(fromFile, specifier) {
  const base = resolve(dirname(fromFile), specifier)
  for (const candidate of [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    `${base}.jsx`,
    `${base}.js`,
    resolve(base, 'index.tsx'),
    resolve(base, 'index.ts'),
  ]) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

function fileUsesStudioApp(filePath, depth = 4, visited = new Set()) {
  const absPath = resolve(filePath)
  if (visited.has(absPath) || !existsSync(absPath)) return false
  visited.add(absPath)
  const code = stripJsComments(readFileSync(absPath, 'utf8'))
  const importsStudio =
    /import\s+(?:type\s+)?\{[^}]*\bStudioApp\b[^}]*\}\s+from\s+['"][^'"]*StudioApp(?:\.tsx?)?['"]/.test(code) ||
    /import\s+StudioApp\b[^;]*from\s+['"][^'"]*StudioApp(?:\.tsx?)?['"]/.test(code)
  if (importsStudio && componentIsMounted(code, 'StudioApp')) return true
  if (depth <= 0) return false
  for (const match of code.matchAll(/\bimport\s+(?!type\b)([^;'"]*?)\s+from\s+['"](\.[^'"]+)['"]/g)) {
    const clause = match[1].trim()
    const specifier = match[2].trim()
    const names = []
    const brace = clause.match(/\{([\s\S]*?)\}/)
    if (brace) {
      for (const raw of brace[1].split(',')) {
        const part = raw.trim().replace(/^type\s+/, '')
        if (!part) continue
        const as = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(part)
        names.push(as ? as[2] : part)
      }
    }
    const rest = clause.replace(/\{[\s\S]*?\}/, '').replace(/,\s*$/, '').trim()
    if (rest && !rest.startsWith('*') && /^[A-Za-z_$][\w$]*$/.test(rest.split(',')[0].trim())) {
      names.push(rest.split(',')[0].trim())
    }
    if (!names.some(name => componentIsMounted(code, name))) continue
    const next = resolveRelativeModule(absPath, specifier)
    if (next && fileUsesStudioApp(next, depth - 1, visited)) return true
  }
  return false
}

// Mirror loadBlogPosts' slug, draft and language defaults. Sample one post per language
// so the preview request count stays bounded as the blog grows.
function blogRoutes(directory) {
  const byLanguage = new Map()
  const paths = new Set()
  const entries = existsSync(directory) ? readdirSync(directory, { withFileTypes: true }) : []
  const files = entries.filter(entry => {
    if (entry.name.startsWith('.') || !entry.name.endsWith('.md')) return false
    return entry.isFile() || (entry.isSymbolicLink() && statSync(join(directory, entry.name), { throwIfNoEntry: false })?.isFile())
  })
  for (const filename of files.map(entry => entry.name).sort()) {
    const raw = readFileSync(join(directory, filename), 'utf8')
    const { frontmatter } = parseFrontmatter(raw)
    const isDraft =
      /^(?:true|1|yes)$/i.test(String(frontmatter.draft ?? '').trim()) ||
      String(frontmatter.status ?? '').trim().toLowerCase() === 'draft'
    const path = '/blog/' + (frontmatter.slug || basename(filename, '.md'))
    paths.add(path)
    if (isDraft) continue
    const language = (frontmatter.lang || 'en').toLowerCase()
    if (!byLanguage.has(language)) byLanguage.set(language, path)
  }
  let missing = '/blog/not-a-real-post-slug'
  while (paths.has(missing)) missing += '-missing'
  return { published: [...byLanguage.values()], missing }
}

const directoryLinkType = process.platform === 'win32' ? 'junction' : 'dir'

function isWindowsSymlinkPrivilegeError(error) {
  return process.platform === 'win32' && (error?.code === 'EPERM' || error?.code === 'EACCES')
}

test('blog SSR probes follow the published Markdown files, ignore drafts, custom slugs and filename fallbacks', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'marketing-blog-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  assert.deepEqual(blogRoutes(directory).published, [])
  assert.deepEqual(blogRoutes(join(directory, 'missing')).published, [])
  await mkdir(join(directory, 'folder.md'))
  for (const name of ['UPPER.MD', '.hidden.md', 'folder.md/nested.md']) {
    await writeFile(join(directory, name), '---\nlang: fr\n---\nBonjour')
  }
  await writeFile(join(directory, 'draft-sample.md'), '---\nslug: sample-draft\ndraft: true\nlang: de\n---\nEntwurf')
  await writeFile(join(directory, 'first.md'), '---\nslug: "custom-post"\n---\nHello')
  await writeFile(join(directory, 'second.md'), '---\nslug: not-a-real-post-slug\nlang: EN\n---\nHello')
  await mkdir(join(directory, 'sub'))
  await writeFile(join(directory, 'sub/source.md'), '---\nlang: zh\n---\n你好')
  await symlink(join(directory, 'sub'), join(directory, 'directory.md'), directoryLinkType)
  let fileSymlinks = true
  try {
    await symlink('sub/source.md', join(directory, 'custom-zh.md'))
    await symlink('sub/missing.md', join(directory, 'broken.md'))
  } catch (error) {
    if (!isWindowsSymlinkPrivilegeError(error)) throw error
    await rm(join(directory, 'custom-zh.md'), { force: true })
    fileSymlinks = false
    t.diagnostic('Skipped file symlink blog assertions on Windows without symlink privileges')
  }
  const routes = blogRoutes(directory)
  assert.deepEqual(
    routes.published,
    fileSymlinks ? ['/blog/custom-zh', '/blog/custom-post'] : ['/blog/custom-post'],
  )
  assert.notEqual(routes.missing, '/blog/not-a-real-post-slug')
})

// Decode React's attribute escapes exactly once, preserving literal entity text in slugs.
function canonicalHref(link) {
  const href = link.match(/\shref=(["'])(.*?)\1/i)?.[2]
  assert.ok(href, `Missing canonical href: ${link}`)
  const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }
  return href.replace(/&(amp|quot|apos|lt|gt|#\d+|#x[\da-fA-F]+);/g, (_, entity) =>
    entities[entity] ?? String.fromCodePoint(Number(entity.slice(1).replace(/^x/, '0x'))))
}

function decodeHtmlAttr(raw) {
  const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }
  return raw.replace(/&(amp|quot|apos|lt|gt|#\d+|#x[\da-fA-F]+);/g, (_, entity) =>
    entities[entity] ?? String.fromCodePoint(Number(entity.slice(1).replace(/^x/, '0x'))))
}

/**
 * Extracts primary CTA same-origin links from rendered `/landing` HTML.
 * Supports owner-customized CTA targets (e.g. /app, /pricing, /waitlist, /).
 */
function extractPrimaryCtaLinks(html) {
  const tagged = []
  for (const match of html.matchAll(/<a\b[^>]*data-marketing-cta="primary"[^>]*>/gi)) {
    const href = match[0].match(/\shref=(["'])(.*?)\1/i)?.[2]
    if (href) tagged.push(decodeHtmlAttr(href))
  }
  if (tagged.length > 0) return tagged
  // Fallback for customized landing pages without data-marketing-cta attributes:
  // inspect internal links inside header and main sections.
  const fallback = []
  for (const match of html.matchAll(/<a\b[^>]*\shref=(["'])(\/[^"']*)\1[^>]*>/gi)) {
    const href = decodeHtmlAttr(match[2])
    if (href.startsWith('/') && !href.startsWith('//')) fallback.push(href)
  }
  return fallback
}

test('canonical href decoding handles escaped URLs without decoding twice', () => {
  const link = '<link rel="canonical" href="https://blog.example/blog/news&amp;notes&amp;amp;&#x27;s">'
  assert.equal(canonicalHref(link), "https://blog.example/blog/news&notes&amp;'s")
})

test('source routes delegate canonical URLs and keep landing CTA defaults configurable', () => {
  // Always assert source-level SEO and configurable landing CTA contracts
  const rootRoute = readFileSync(join(projectRoot, 'src/routes/__root.tsx'), 'utf8')
  assert.doesNotMatch(rootRoute, /canonicalPath\s*:\s*['"]\/['"]/, '__root.tsx must not inject root canonical')
  const landingSource = readFileSync(join(projectRoot, 'src/marketing/LandingView.tsx'), 'utf8')
  assert.match(landingSource, /studioPath\s*=\s*defaultStudioPath/)
})

test('built SSR HTML emits at most one canonical per page, returns true 404 + noindex for missing blog posts, and verifies landing primary CTA targets', async t => {
  if (!existsSync(builtWorker)) {
    const message = 'Missing Worker bundle. Run pnpm build before testing marketing SSR.'
    if (process.env.STARTER_REQUIRE_MARKETING_SSR === 'true') assert.fail(message)
    return t.skip(message)
  }

  const site = JSON.parse(readFileSync(join(projectRoot, 'site.config.json'), 'utf8'))
  const configuredOrigin = typeof site?.seo?.siteUrl === 'string' && site.seo.siteUrl.trim()
    ? site.seo.siteUrl.trim().replace(/\/+$/, '')
    : ''

  const server = await startPreview(projectRoot, await previewPort())
  t.after(server.close)
  const baseUrl = server.url
  const baseOrigin = new URL(baseUrl).origin
  const request = url => fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' })

  // Follow bounded same-origin redirects (for custom homepages or CTA targets), rejecting loops or external jumps.
  async function requestFollowingSameOrigin(initialPath) {
    let current = new URL(initialPath, baseUrl)
    const visited = new Set([current.href])
    for (let hop = 0; hop <= 5; hop++) {
      const res = await fetch(current.href, { signal: AbortSignal.timeout(15_000), redirect: 'manual' })
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        assert.ok(location, `Redirect from ${current.pathname} is missing Location header`)
        const next = new URL(location, current)
        assert.equal(next.origin, baseOrigin, `${initialPath} redirected outside this site to ${next.href}`)
        assert.ok(!visited.has(next.href), `${initialPath} redirect loop detected at ${next.href}`)
        visited.add(next.href)
        current = next
        continue
      }
      return { res, finalPath: current.pathname }
    }
    assert.fail(`${initialPath} exceeded maximum same-origin redirects`)
  }

  const studioRouteFile = join(projectRoot, 'src/routes/studio.tsx')
  const hasStudioRoute = existsSync(studioRouteFile)
  const studioMountsExample = fileUsesStudioApp(studioRouteFile)

  const blogDir = join(projectRoot, 'src/marketing/content/blog')
  const blog = blogRoutes(blogDir)
  const hasCommerce = existsSync(join(projectRoot, 'src/features/installed/commerce.ts')) || existsSync(join(projectRoot, 'src/commerce/entry.ts'))
  const starterMeta = existsSync(join(projectRoot, 'starter.json'))
    ? JSON.parse(readFileSync(join(projectRoot, 'starter.json'), 'utf8'))
    : {}
  const createdVer = typeof starterMeta.createdVersion === 'string' ? starterMeta.createdVersion.trim() : ''
  const createdMatch = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(createdVer)
  const isCreatedAtLeastV170 = Boolean(
    createdMatch &&
      (Number(createdMatch[1]) > 1 ||
        (Number(createdMatch[1]) === 1 &&
          (Number(createdMatch[2]) > 7 || (Number(createdMatch[2]) === 7 && !createdMatch[4])))),
  )
  const studioShouldNoIndex = isCreatedAtLeastV170
  const refundEnabled = hasCommerce || !isCreatedAtLeastV170

  const routes = [
    '/',
    ...(hasStudioRoute ? ['/studio'] : []),
    '/landing',
    '/pricing',
    '/blog',
    ...blog.published,
    '/changelog',
    '/waitlist',
    '/privacy',
    '/terms',
    ...(refundEnabled ? ['/refund'] : []),
  ]
  if (!refundEnabled) {
    const refundRes = await request(`${baseUrl}/refund`)
    assert.equal(refundRes.status, 404, 'New >= 1.7.0 free sites without commerce must return HTTP 404 on /refund')
  }

  for (const path of routes) {
    const { res, finalPath } = path === '/' ? await requestFollowingSameOrigin('/') : { res: await request(`${baseUrl}${path}`), finalPath: path }
    assert.equal(res.status, 200, `Expected HTTP 200 for ${path}${finalPath !== path ? ` (redirected to ${finalPath})` : ''}`)
    const html = await res.text()
    const canonicals = [...html.matchAll(/<link[^>]+rel="canonical"[^>]*>/gi)].map(match => match[0])
    if (finalPath === '/studio' && studioMountsExample && studioShouldNoIndex) {
      assert.match(html, /<meta[^>]+name="robots"[^>]+content="noindex, nofollow"/i, '/studio sample route on >= 1.7.0 site must default to noindex')
      assert.equal(canonicals.length, 0, '/studio noindex route must not emit a canonical link')
      continue
    }
    if (configuredOrigin && (path !== '/' || finalPath === '/' || routes.includes(finalPath))) {
      assert.equal(canonicals.length, 1, `${finalPath} expected 1 canonical, got ${canonicals.length}`)
      assert.equal(canonicalHref(canonicals[0]), configuredOrigin + finalPath, `${finalPath} canonical mismatch: ${canonicals[0]}`)
    } else {
      assert.ok(canonicals.length <= 1, `${finalPath} must never emit duplicate canonicals`)
      if (configuredOrigin && canonicals.length === 1) {
        assert.equal(canonicalHref(canonicals[0]), configuredOrigin + finalPath, `${finalPath} canonical mismatch: ${canonicals[0]}`)
      }
    }
  }

  // Missing blog article must return real HTTP 404 + noindex, nofollow + zero canonical
  const missing = await request(`${baseUrl}${blog.missing}`)
  assert.equal(missing.status, 404, 'Missing blog slug must return HTTP 404')
  assert.match(missing.headers.get('x-robots-tag') ?? '', /noindex/i)
  const missingHtml = await missing.text()
  assert.equal([...missingHtml.matchAll(/<link[^>]+rel="canonical"[^>]*>/gi)].length, 0)
  assert.match(missingHtml, /<meta[^>]+name="robots"[^>]+content="noindex, nofollow"/i)

  // /landing primary CTA links must resolve cleanly to valid same-origin pages (HTTP 200).
  // Owners may point CTAs to /app, /pricing, /waitlist, /, or a custom /studio without failing SSR checks.
  const landingHtml = await (await request(`${baseUrl}/landing`)).text()
  const ctaLinks = extractPrimaryCtaLinks(landingHtml)
  assert.ok(ctaLinks.length >= 1, 'Landing page must expose at least one valid same-origin CTA link')

  // When no blog posts are published, header and footer navigation hide the Blog link.
  if (blog.published.length === 0) {
    assert.doesNotMatch(landingHtml, /<header[\s\S]*?href="\/blog(?:\?[^"]*)?"[\s\S]*?<\/header>/i, 'Header must hide Blog link when no posts are published')
    assert.doesNotMatch(landingHtml, /<footer[\s\S]*?href="\/blog(?:\?[^"]*)?"[\s\S]*?<\/footer>/i, 'Footer must hide Blog link when no posts are published')
  }

  const uniqueCtaLinks = [...new Set(ctaLinks)]
  for (const href of uniqueCtaLinks) {
    assert.ok(href.startsWith('/') && !href.startsWith('//'), `CTA link must be same-origin relative path: ${href}`)
    const { res, finalPath } = await requestFollowingSameOrigin(href)
    assert.equal(res.status, 200, `Landing CTA target ${href} returned HTTP ${res.status}`)
    const targetHtml = await res.text()
    assert.doesNotMatch(targetHtml, /Something went wrong!/, `Landing CTA target ${href} rendered an error boundary`)
    if (finalPath === '/studio' && studioMountsExample) {
      assert.match(targetHtml, /class="studio/, '/studio must render the StudioApp view while StudioApp is mounted')
    }
  }
})
