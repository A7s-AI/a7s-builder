import assert from 'node:assert/strict'
import { previewPort, startPreview } from './preview.mjs'
import { existsSync, globSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join } from 'node:path'
import { parseFrontmatter } from '../../src/marketing/markdown.ts'

const projectRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
const builtWorker = join(projectRoot, '.cloudflare/output/v1/workers/default/bundle/index.js')

// Mirror loadBlogPosts' slug and language defaults. Sample one post per language
// so the preview request count stays bounded as the blog grows.
function blogRoutes(files) {
  const byLanguage = new Map()
  const paths = new Set()
  for (const [filename, raw] of files) {
    const { frontmatter } = parseFrontmatter(raw)
    const path = '/blog/' + (frontmatter.slug || basename(filename, '.md'))
    const language = (frontmatter.lang || 'en').toLowerCase()
    paths.add(path)
    if (!byLanguage.has(language)) byLanguage.set(language, path)
  }
  let missing = '/blog/not-a-real-post-slug'
  while (paths.has(missing)) missing += '-missing'
  return { published: [...byLanguage.values()], missing }
}

test('blog SSR probes follow custom slugs and filename fallbacks without colliding with published posts', () => {
  const routes = blogRoutes([
    ['first.md', '---\nslug: "custom-post"\n---\nHello'],
    ['second.md', '---\nslug: not-a-real-post-slug\nlang: EN\n---\nHello'],
    ['custom-zh.md', '---\nlang: zh\n---\n你好'],
  ])
  assert.deepEqual(routes.published, ['/blog/custom-post', '/blog/custom-zh'])
  assert.notEqual(routes.missing, '/blog/not-a-real-post-slug')
  assert.deepEqual(blogRoutes([]).published, [])
})

test('source routes delegate canonical URLs and expose studio links', () => {
  // Always assert source-level SEO and studio routing contracts
  const rootRoute = readFileSync(join(projectRoot, 'src/routes/__root.tsx'), 'utf8')
  assert.doesNotMatch(rootRoute, /canonicalPath\s*:\s*['"]\/['"]/, '__root.tsx must not inject root canonical')
  assert.ok(existsSync(join(projectRoot, 'src/routes/studio.tsx')), '/studio route must exist')
  const landingSource = readFileSync(join(projectRoot, 'src/marketing/LandingView.tsx'), 'utf8')
  assert.match(landingSource, /studioPath\s*=\s*defaultStudioPath/)
})

test('built SSR HTML emits at most one canonical per page, returns true 404 + noindex for missing blog posts, and keeps /studio reachable from /landing', async t => {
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
  const request = url => fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' })

  const blogDir = join(projectRoot, 'src/marketing/content/blog')
  const blog = blogRoutes(globSync('*.md', { cwd: blogDir }).sort().map(file =>
    [file, readFileSync(join(blogDir, file), 'utf8')]))
  const routes = [
    '/',
    '/studio',
    '/landing',
    '/pricing',
    '/blog',
    ...blog.published,
    '/changelog',
    '/waitlist',
    '/privacy',
    '/terms',
    '/refund',
  ]

  for (const path of routes) {
    const res = await request(`${baseUrl}${path}`)
    assert.equal(res.status, 200, `Expected HTTP 200 for ${path}`)
    const html = await res.text()
    const canonicals = [...html.matchAll(/<link[^>]+rel="canonical"[^>]*>/gi)].map(match => match[0])
    if (configuredOrigin) {
      assert.equal(canonicals.length, 1, `${path} expected 1 canonical, got ${canonicals.length}`)
      assert.ok(
        canonicals[0].includes(`href="${configuredOrigin}${path}"`),
        `${path} canonical mismatch: ${canonicals[0]}`,
      )
    } else {
      assert.ok(canonicals.length <= 1, `${path} must never emit duplicate canonicals`)
    }
  }

  // Missing blog article must return real HTTP 404 + noindex, nofollow + zero canonical
  const missing = await request(`${baseUrl}${blog.missing}`)
  assert.equal(missing.status, 404, 'Missing blog slug must return HTTP 404')
  assert.match(missing.headers.get('x-robots-tag') ?? '', /noindex/i)
  const missingHtml = await missing.text()
  assert.equal([...missingHtml.matchAll(/<link[^>]+rel="canonical"[^>]*>/gi)].length, 0)
  assert.match(missingHtml, /<meta[^>]+name="robots"[^>]+content="noindex, nofollow"/i)

  // /landing studio buttons must route to /studio and render the real studio shell
  const landingHtml = await (await request(`${baseUrl}/landing`)).text()
  const studioLinks = [...landingHtml.matchAll(/href="(\/studio\?lang=[^"]+)"/g)].map(match => match[1])
  assert.ok(studioLinks.length >= 3, 'Landing page must route all Studio CTAs to /studio')
  assert.doesNotMatch(landingHtml, /href="\/\?lang=/, 'Landing CTAs must not loop back to /')
  const studioHtml = await (await request(`${baseUrl}${studioLinks[0]}`)).text()
  assert.match(studioHtml, /class="studio/, '/studio must render the real studio view')
})
