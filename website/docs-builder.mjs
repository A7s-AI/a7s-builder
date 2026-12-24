import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, posix, resolve } from 'node:path'
import { build as viteBuild } from 'vite'
import {
  assertBalancedFences,
  parseFrontmatter,
  parseMarkdownDocument,
  renderAgentMarkdown,
} from '../scripts/lib/gfm-markdown.mjs'
import { homePath as localeHomePath, locales, repo, root, startDocUrl } from './locales.mjs'
import { buildSearchLexicon } from './docs-search-lexicon.mjs'

const GROUP_ORDER = ['start', 'core', 'ai_runtime', 'ops']
const SECTION_PROSE_MAX_BYTES = Object.freeze({ ja: 1260, zh: 840 })
const DEFAULT_SECTION_PROSE_MAX_BYTES = 1400

const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const sha16 = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16)

const LEGACY_SECTION_ANCHORS = Object.freeze({
  'marketing-blog': {
    de: 'deterministischer-merge-seo',
    es: 'fusión-determinista-y-seo',
    fr: 'fusion-déterministe-et-seo',
    ja: '決定論的マージと-seo',
    ko: '결정론적-병합-및-seo',
    pt: 'mescla-determinística-e-seo',
  },
})

function stripSectionProse(markdown, stripLeadingHeading = true, maxBytes = DEFAULT_SECTION_PROSE_MAX_BYTES) {
  let text = String(markdown ?? '').replace(/\r\n?/g, '\n')
  if (stripLeadingHeading) text = text.replace(/^\s*#{1,4}\s+[^\n]*(?:\n|$)/, '')
  text = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^>\s*\[!(?:NOTE|TIP|WARNING|CAUTION)\]\s*/gim, '')
    .replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*$/gm, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, ' ')
    .replace(/(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])|[*~>|#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  let end = Math.min(text.length, maxBytes)
  while (end > 0 && Buffer.byteLength(text.slice(0, end), 'utf8') > maxBytes) end -= 40
  const head = text.slice(0, end).trimEnd()
  const tailCodes = [...new Set((text.slice(end).match(/\b[a-zA-Z][a-zA-Z0-9]*_[a-zA-Z0-9_]+\b/g) ?? []).filter((c) => !head.includes(c)))]
  return tailCodes.length ? `${head} ${tailCodes.join(' ')}` : head
}

function extractIntroProse(body, maxBytes = DEFAULT_SECTION_PROSE_MAX_BYTES) {
  const normalized = String(body ?? '').replace(/\r\n?/g, '\n')
  const firstH2 = normalized.search(/^##\s+/m)
  const introRaw = firstH2 >= 0 ? normalized.slice(0, firstH2) : normalized
  return stripSectionProse(introRaw, false, maxBytes)
}

async function minifyDocsJs(entryPath) {
  const result = await viteBuild({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: true,
      sourcemap: false,
      target: 'es2020',
      rolldownOptions: {
        input: entryPath,
        output: { format: 'iife' },
      },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  const chunk = bundle.output.find((item) => item.type === 'chunk')
  if (!chunk || !chunk.code) throw new Error('Vite failed to emit minified docs.js')
  return Buffer.from(chunk.code, 'utf8')
}

function writeOut(relPath, content) {
  const dest = join('public', relPath)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, content)
}

function readImageDimensions(bytes, ext) {
  if (ext === '.svg') {
    const text = bytes.toString('utf8')
    const vb = /viewBox=["']\s*[0-9.-]+\s+[0-9.-]+\s+([0-9.]+)\s+([0-9.]+)\s*["']/i.exec(text)
    if (vb) return { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) }
    const w = /\bwidth=["']([0-9.]+)(?:px)?["']/i.exec(text)
    const h = /\bheight=["']([0-9.]+)(?:px)?["']/i.exec(text)
    if (w && h) return { width: Math.round(Number(w[1])), height: Math.round(Number(h[1])) }
    return null
  }
  if (ext === '.png' && bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  }
  if (ext === '.webp' && bytes.length >= 30 && bytes.subarray(0, 4).toString('ascii') === 'RIFF') {
    const chunk = bytes.subarray(12, 16).toString('ascii')
    if (chunk === 'VP8X' && bytes.length >= 30) {
      return {
        width: 1 + bytes.readUIntLE(24, 3),
        height: 1 + bytes.readUIntLE(27, 3),
      }
    }
    if (chunk === 'VP8L' && bytes.length >= 25) {
      const bits = bytes.readUInt32LE(21)
      return {
        width: 1 + (bits & 0x3fff),
        height: 1 + ((bits >> 14) & 0x3fff),
      }
    }
    if (chunk === 'VP8 ' && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return {
        width: bytes.readUInt16LE(26) & 0x3fff,
        height: bytes.readUInt16LE(28) & 0x3fff,
      }
    }
  }
  return null
}

function collectFilesRecursive(dir, basePrefix = '') {
  if (!existsSync(dir)) return []
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue
    const abs = join(dir, entry.name)
    const rel = posix.join(basePrefix, entry.name)
    if (entry.isDirectory()) out.push(...collectFilesRecursive(abs, rel))
    else if (entry.isFile()) out.push({ abs, rel })
  }
  return out
}

function publishDocsAssets(repoRoot) {
  const assetMap = new Map()
  const sources = [
    { dir: join(repoRoot, 'docs', 'diagrams'), keyPrefix: '/docs/diagrams/', outPrefix: 'assets/docs/diagrams/' },
    { dir: join(repoRoot, 'docs', 'assets', 'docs'), keyPrefix: '/docs/assets/docs/', outPrefix: 'assets/docs/' },
  ]
  for (const src of sources) {
    if (!existsSync(src.dir) || !statSync(src.dir).isDirectory()) continue
    for (const file of collectFilesRecursive(src.dir)) {
      const ext = extname(file.rel).toLowerCase()
      if (!['.svg', '.webp', '.png'].includes(ext)) continue
      const bytes = readFileSync(file.abs)
      const hash = sha16(bytes)
      const hashedRel = posix.join(src.outPrefix, file.rel.replace(/(\.[a-z0-9]+)$/i, `.${hash}$1`))
      writeOut(hashedRel, bytes)
      const dims = readImageDimensions(bytes, ext)
      assetMap.set(src.keyPrefix + file.rel, {
        src: '/' + hashedRel,
        width: dims?.width ?? null,
        height: dims?.height ?? null,
        bytes: bytes.byteLength,
      })
    }
  }
  return assetMap
}

function loadDocModules(repoRoot, allLangs, uiByLang, assetMap) {
  const modulesDir = join(repoRoot, 'docs', 'modules')
  if (!existsSync(modulesDir)) return []
  const dirs = readdirSync(modulesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))

  const modules = []
  for (const dirName of dirs) {
    const dirAbs = join(modulesDir, dirName)
    const variants = {}
    for (const lang of allLangs) {
      const fileAbs = join(dirAbs, `${lang}.md`)
      if (!existsSync(fileAbs)) {
        throw new Error(`Missing locale "${lang}" in docs/modules/${dirName}/`)
      }
      const raw = readFileSync(fileAbs, 'utf8')
      assertBalancedFences(raw, `docs/modules/${dirName}/${lang}.md`)
      const ui = uiByLang[lang]
      const { frontmatter: rawFm } = parseFrontmatter(raw)
      const hasDiagram = typeof rawFm.diagram === 'string' && rawFm.diagram.trim().length > 0
      const parsed = parseMarkdownDocument(raw, {
        context: `docs/modules/${dirName}/${lang}.md`,
        headingIds: true,
        wrapWideTables: true,
        codeCopyButtons: true,
        sectionCopyButtons: true,
        zoomImages: true,
        foldMermaid: hasDiagram,
        resolveCalloutLabel: (type) => ui.callouts[type] ?? type,
        labels: {
          copyCode: ui.actions.copyCode,
          copyLink: ui.actions.copyLink,
          copySection: ui.actions.copySection,
          mermaidSource: ui.meta.mermaidSource,
          zoomImage: ui.a11y.zoomImage,
        },
        resolveImageSrc: (src) => {
          if (src.startsWith('/docs/diagrams/') || src.startsWith('/docs/assets/docs/')) {
            const mapped = assetMap.get(src)
            if (!mapped) throw new Error(`Missing doc asset referenced by ${dirName}/${lang}.md: ${src}`)
            return mapped
          }
          return src
        },
      })
      variants[lang] = parsed
    }
    const base = variants.en.frontmatter
    const slug = String(base.slug ?? '')
    if (!/^[a-z0-9-]+$/.test(slug)) {
      throw new Error(`Invalid frontmatter slug "${slug}" in docs/modules/${dirName}/en.md`)
    }
    for (const assetField of ['hero_image', 'hero_dark_image', 'diagram']) {
      const value = base[assetField]
      if (value && typeof value === 'string' && !assetMap.has(value)) {
        throw new Error(`Missing doc asset "${value}" referenced in ${dirName} frontmatter.${assetField}`)
      }
    }
    modules.push({
      dirName,
      slug,
      order: Number(base.order ?? 999),
      group: String(base.group ?? 'core'),
      meta: base,
      variants,
    })
  }
  return modules.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
}

function buildLlmsIndex({ lang, modules, ui }) {
  const home = localeHomePath(lang)
  const lines = [
    '# A7s Builder',
    '',
    '> MIT open-source, agent-native full-stack AI product starter for Cloudflare Workers, D1, R2, Queues, Containers, and Sandbox.',
    '',
    'Turn a single product wish into a production-ready AI web app with sign-in, multi-gateway payments (Waffo Pancake, Dodo Payments, Stripe), an atomic credit ledger, 8-language UI and emails, and external agent APIs (`/agent.md`, `/mcp`, REST).',
    '',
    '## Canonical Agent Entrypoint',
    '',
    `- [Start Guide](${startDocUrl}): Single canonical onboarding and architecture specification for coding agents (preview-first scaffolding, incremental \`--add\` modules, official Cloudflare \`cf\` CLI deployment, and verification gates).`,
  ]
  if (modules.length > 0) {
    lines.push('', `## Module Guides (${locales[lang][0]})`, '')
    for (const mod of modules) {
      const fm = mod.variants[lang].frontmatter
      lines.push(`- [${fm.title}](${root}${home}docs/${mod.slug}.md): ${fm.summary}`)
    }
  }
  if (lang === 'en') {
    const otherLinks = Object.keys(locales)
      .filter((k) => k !== 'en')
      .map((k) => `[${locales[k][3]}](${root}/llms-${k}.txt)`)
      .join(' · ')
    lines.push('', '## Localized Indexes & Full Text', '')
    lines.push(`- [Full English Module Docs](${root}/llms-full.txt): Combined English Markdown bodies for large-context indexers.`)
    lines.push(`- Other languages: ${otherLinks}`)
  } else {
    lines.push('', '## Cross-Language Index', '')
    lines.push(`- [English Index](${root}/llms.txt) · [Full English Docs](${root}/llms-full.txt) · [${ui.hubEyebrow}](${root}${home}docs/)`)
  }
  lines.push(
    '',
    '## Project & Source',
    '',
    `- [Homepage & Interactive Demos](${root}/): Login-free interactive product demos, credit ledger walkthroughs, and 8-language overview.`,
    `- [Open-Source Repository (MIT)](${repo}): Generator CLI, Cloudflare templates, commerce/marketing/sandbox modules, and documentation.`,
    '',
    '## A7s Analytics',
    '',
    'Build with A7s Builder. Grow with A7s Analytics.',
    '',
    '- [A7s Analytics Documentation Index](https://a7s.ai/llms.txt): Web, AI crawler, and revenue analytics for products built with A7s Builder.',
    '- [A7s Analytics Agent Playbook](https://a7s.ai/agent.md): Automated setup playbook for first-party tags, server-side AI crawler collection, custom events, and revenue attribution.',
    '- [A7s Analytics Remote MCP](https://a7s.ai/mcp): Official Streamable HTTP MCP server for querying traffic, funnels, and revenue.',
    '',
  )
  return lines.join('\n')
}

function buildLlmsFull(modules) {
  const parts = [
    '# A7s Builder — Full English Module Documentation',
    '',
    `Canonical entrypoint: ${startDocUrl}`,
    `Index: ${root}/llms.txt`,
    '',
  ]
  for (const mod of modules) {
    const htmlPath = `/docs/${mod.slug}/`
    const rawPath = `/docs/${mod.slug}.md`
    const md = renderAgentMarkdown({
      frontmatter: mod.variants.en.frontmatter,
      body: mod.variants.en.body,
      canonicalUrl: root + htmlPath,
      rawUrl: root + rawPath,
      startUrl: startDocUrl,
    })
    parts.push('---', '', `## ${mod.variants.en.frontmatter.title}`, '', md.trim(), '')
  }
  return parts.join('\n') + '\n'
}

export async function buildDocsSite({ fontCSS, brandMark, icon, lastmod, sitemapUrls, uiByLang, coverTags }) {
  const repoRoot = resolve('..')
  const allLangs = Object.keys(locales)
  const assetMap = publishDocsAssets(repoRoot)
  const modules = loadDocModules(repoRoot, allLangs, uiByLang, assetMap)
  // Keep the website pager and card numbers in sidebar order, independent of source file numbers.
  const grouped = new Map(GROUP_ORDER.map((g) => [g, []]))
  for (const mod of modules) {
    if (!grouped.has(mod.group)) grouped.set(mod.group, [])
    grouped.get(mod.group).push(mod)
  }
  const navigation = [...grouped.values()].flat()
  const orderIndexBySlug = new Map(navigation.map((m, i) => [m.slug, i]))

  const docsCssBytes = Buffer.from(`${fontCSS}\n${readFileSync('docs.css', 'utf8')}`, 'utf8')
  const docsCssUrl = `/assets/docs.${sha16(docsCssBytes)}.css`
  writeOut(docsCssUrl.slice(1), docsCssBytes)

  const docsJsBytes = await minifyDocsJs(resolve('docs.js'))
  const docsJsUrl = `/assets/docs.${sha16(docsJsBytes)}.js`
  writeOut(docsJsUrl.slice(1), docsJsBytes)

  const docsSearchJsBytes = await minifyDocsJs(resolve('docs-search.js'))
  const docsSearchJsUrl = `/assets/docs-search.${sha16(docsSearchJsBytes)}.js`
  writeOut(docsSearchJsUrl.slice(1), docsSearchJsBytes)

  const searchUrls = {}
  for (const lang of allLangs) {
    const ui = uiByLang[lang]
    const home = localeHomePath(lang)
    const proseMaxBytes = SECTION_PROSE_MAX_BYTES[lang] ?? DEFAULT_SECTION_PROSE_MAX_BYTES
    const entries = modules.map((mod) => {
      const doc = mod.variants[lang]
      const fm = doc.frontmatter
      return {
        slug: mod.slug,
        title: String(fm.nav_label || fm.title),
        group: mod.group,
        groupLabel: ui.groups[mod.group] ?? mod.group,
        summary: String(fm.summary ?? ''),
        intro: extractIntroProse(doc.body, proseMaxBytes),
        url: `${home}docs/${mod.slug}/`,
        envVars: Array.isArray(fm.env_vars) ? fm.env_vars : [],
        routes: Array.isArray(fm.routes) ? fm.routes : [],
        commands: Array.isArray(fm.commands) ? fm.commands : [],
        headings: doc.toc.map((h) => ({ id: h.id, t: h.text, b: stripSectionProse(h.markdown, true, proseMaxBytes) })),
      }
    })
    if (entries.length) entries[0].lex = buildSearchLexicon(lang)
    const jsonBytes = Buffer.from(JSON.stringify(entries), 'utf8')
    const rel = `docs/search-${lang}.${sha16(jsonBytes)}.json`
    writeOut(rel, jsonBytes)
    searchUrls[lang] = '/' + rel
  }

  function renderSidebarGroups(lang, activeSlug) {
    const ui = uiByLang[lang]
    const home = localeHomePath(lang)
    const sections = []
    for (const groupKey of grouped.keys()) {
      const list = grouped.get(groupKey)
      if (!list.length) continue
      const links = list
        .map((mod) => {
          const fm = mod.variants[lang].frontmatter
          const href = `${home}docs/${mod.slug}/`
          const current = mod.slug === activeSlug ? ' aria-current="page"' : ''
          return `<a class="a7s-side-link" href="${href}"${current}>${esc(fm.nav_label || fm.title)}</a>`
        })
        .join('')
      sections.push(`<div class="a7s-side-group"><span class="a7s-side-label">${esc(ui.groups[groupKey] ?? groupKey)}</span>${links}</div>`)
    }
    sections.push(
      `<div class="a7s-side-divider" aria-hidden="true"></div><div class="a7s-side-group"><a class="a7s-side-ext" href="/start.md"><span>start.md</span>${icon('file-text')}</a><a class="a7s-side-ext" href="${lang === 'en' ? '/llms.txt' : `/llms-${lang}.txt`}"><span>${lang === 'en' ? 'llms.txt' : `llms-${lang}.txt`}</span>${icon('book-open')}</a></div>`,
    )
    return sections.join('')
  }

  function renderDocChrome({ lang, subpathSuffix, title, description, isHub, activeSlug, bodyHtml, tocHtml, rawUrl, extraHead = '', jsonLdGraph }) {
    const ui = uiByLang[lang]
    const [nativeName, htmlLang, ogLocale] = locales[lang]
    const home = localeHomePath(lang)
    const docsHome = `${home}docs/`
    const pagePath = `${docsHome}${subpathSuffix}`
    const canonical = root + pagePath
    const langItems = allLangs
      .map((key) => {
        const [name, code] = locales[key]
        const target = `${localeHomePath(key)}docs/${subpathSuffix}`
        const isCurrent = key === lang
        return `<a data-lang="${key}" lang="${code}" hreflang="${code}" href="${target}"${isCurrent ? ' aria-current="page"' : ''}><span>${esc(name)}</span>${isCurrent ? icon('check') : ''}</a>`
      })
      .join('')
    const hreflangs = allLangs
      .map((k) => `<link rel="alternate" hreflang="${locales[k][1]}" href="${root}${localeHomePath(k)}docs/${subpathSuffix}">`)
      .join('\n  ')
    const sidebarHtml = renderSidebarGroups(lang, activeSlug)
    const payload = {
      lang: htmlLang,
      rawUrl: rawUrl || null,
      searchUrl: searchUrls[lang],
      searchJsUrl: docsSearchJsUrl,
      labels: {
        themeLight: ui.a11y.themeLight,
        themeDark: ui.a11y.themeDark,
        themeLightAria: ui.a11y.themeLightAria,
        themeDarkAria: ui.a11y.themeDarkAria,
        copyForAgent: ui.actions.copyForAgent,
        copiedForAgent: ui.actions.copiedForAgent,
        copyFailed: ui.actions.copyFailed,
        copyCode: ui.actions.copyCode,
        copiedCode: ui.actions.copiedCode,
        copyLink: ui.actions.copyLink,
        copiedLink: ui.actions.copiedLink,
        copySection: ui.actions.copySection,
        copiedSection: ui.actions.copiedSection,
        searchEmpty: ui.search.empty,
        searchCount: ui.search.count,
        searchLoading: ui.search.loading,
        searchError: ui.search.loadError,
        searchRetry: ui.search.retry,
      },
    }
    const html = `<!doctype html>
<html lang="${htmlLang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="color-scheme" content="light dark">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="stylesheet" href="${docsCssUrl}">
  <link rel="canonical" href="${canonical}">
  ${hreflangs}
  <link rel="alternate" hreflang="x-default" href="${root}/docs/${subpathSuffix}">
  ${extraHead}
  <meta property="og:site_name" content="A7s Builder">
  <meta property="og:type" content="${isHub ? 'website' : 'article'}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:locale" content="${ogLocale}">
  ${coverTags[lang]}
  <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': jsonLdGraph }).replaceAll('<', '\\u003c')}</script>
  <script defer src="${docsJsUrl}"></script>
</head>
<body>
  <a class="a7s-skip" href="#doc-content">${esc(ui.a11y.skip)}</a>
  <header class="a7s-docs-head">
    <div class="a7s-docs-head-inner">
      <div class="a7s-docs-brand-group">
        <a class="a7s-docs-brand" href="${home}" aria-label="${esc(ui.a11y.home)} · A7s Builder">${brandMark}<span>A7s Builder</span></a>
        <span class="a7s-docs-sep" aria-hidden="true"></span>
        <a class="a7s-docs-sub" href="${docsHome}">${esc(ui.brandSuffix)}</a>
      </div>
      <button type="button" class="a7s-docs-search-btn" id="docsSearchBtn" aria-label="${esc(ui.search.dialogAria)}">
        ${icon('search')}
        <span class="a7s-search-label">${esc(ui.search.button)}</span>
        <kbd>${esc(ui.search.shortcut)}</kbd>
      </button>
      <div class="a7s-docs-head-end">
        <button type="button" class="a7s-icon-btn" id="docsThemeBtn" aria-label="${esc(ui.a11y.themeDarkAria)}">${icon('sun')}<span class="a7s-theme-label">${esc(ui.a11y.themeDark)}</span></button>
        <details id="docsLanguages" class="a7s-docs-lang">
          <summary aria-label="${esc(ui.a11y.langAria)} · ${esc(nativeName)}">${icon('globe')}<span class="a7s-lang-name">${esc(nativeName)}</span></summary>
          <div class="a7s-docs-lang-menu">${langItems}</div>
        </details>
        <a class="a7s-icon-btn" href="${repo}" title="${esc(ui.a11y.githubTitle)}" aria-label="GitHub · A7s Builder" target="_blank" rel="noopener noreferrer">${icon('github')}</a>
      </div>
    </div>
  </header>
  <div class="a7s-docs-shell${isHub ? ' is-hub' : ''}">
    <aside class="a7s-docs-sidebar" aria-label="${esc(ui.a11y.sidebarAria)}">${sidebarHtml}</aside>
    <main id="doc-content" class="a7s-docs-main${isHub ? ' is-hub' : ''}" tabindex="-1">
      <details class="a7s-docs-mobile-nav">
        <summary><span>${esc(ui.toc.mobileNav)}</span>${icon('chevron-down')}</summary>
        <div class="a7s-docs-mobile-body">${sidebarHtml}</div>
      </details>
      ${bodyHtml}
    </main>
    ${isHub ? '' : `<aside class="a7s-docs-toc" aria-label="${esc(ui.toc.title)}">${tocHtml}</aside>`}
  </div>
  <footer class="a7s-docs-foot">
    <span>${esc(ui.footer.meta)} · © 2026 A7s.ai</span>
    <div class="a7s-docs-foot-links">
      <a href="/start.md">${esc(ui.footer.startLabel)}</a>
      <a href="${lang === 'en' ? '/llms.txt' : `/llms-${lang}.txt`}">${esc(ui.footer.llmsLabel)}</a>
      <a href="https://a7s.ai/${lang === 'zh' ? 'zh/' : ''}" target="_blank" rel="noopener">A7s Analytics ↗</a>
      <a href="${repo}" target="_blank" rel="noopener noreferrer">${esc(ui.footer.githubLabel)} ↗</a>
    </div>
  </footer>
  <dialog class="a7s-search-dialog" id="docsSearchDialog" aria-label="${esc(ui.search.dialogAria)}">
    <div class="a7s-search-head">
      ${icon('search')}
      <input type="search" class="a7s-search-input" id="docsSearchInput" role="combobox" aria-label="${esc(ui.search.dialogAria)}" aria-autocomplete="list" aria-expanded="true" aria-controls="docsSearchResults" placeholder="${esc(ui.search.placeholder)}" autocomplete="off" spellcheck="false" />
      <button type="button" class="a7s-search-close" id="docsSearchClose" aria-label="${esc(ui.a11y.close)}">×</button>
    </div>
    <div class="a7s-search-results" id="docsSearchResults" role="listbox" aria-label="${esc(ui.search.dialogAria)}"></div>
    <div class="a7s-search-foot">
      <div class="a7s-search-hints">
        <span>${esc(ui.search.hintNavigate)}</span>
        <span>${esc(ui.search.hintSelect)}</span>
        <span>${esc(ui.search.hintClose)}</span>
      </div>
      <span id="docsSearchCount" role="status" aria-live="polite" aria-atomic="true"></span>
    </div>
  </dialog>
  ${isHub ? '' : `<dialog class="a7s-lightbox" id="docsLightbox" aria-label="${esc(ui.a11y.zoomImage)}">
    <div class="a7s-lb-bar">
      <p class="a7s-lb-cap" id="docsLightboxCap"></p>
      <button type="button" class="a7s-lb-close" id="docsLightboxClose" aria-label="${esc(ui.a11y.close)}">×</button>
    </div>
    <div class="a7s-lb-stage">
      <img id="docsLightboxImg" alt="" />
    </div>
  </dialog>`}
  <script type="application/json" id="a7s-docs-data">${JSON.stringify(payload).replaceAll('<', '\\u003c')}</script>
</body>
</html>\n`
    sitemapUrls.push(canonical)
    writeOut(pagePath.slice(1) + 'index.html', html)
    return pagePath
  }

  const emittedDocPaths = []

  // Emit 8 docs hub pages + 8 llms-<lang>.txt
  for (const lang of allLangs) {
    const ui = uiByLang[lang]
    const [, htmlLang] = locales[lang]
    const home = localeHomePath(lang)
    const countText = ui.hubCountLabel.replace('{n}', String(modules.length))
    const sectionsHtml = [...grouped.entries()]
      .filter(([, list]) => list.length > 0)
      .map(([groupKey, list]) => {
        const cards = list
          .map((mod) => {
            const doc = mod.variants[lang]
            const fm = doc.frontmatter
            const num = String((orderIndexBySlug.get(mod.slug) ?? 0) + 1).padStart(2, '0')
            return `<a class="a7s-hub-card" href="${home}docs/${mod.slug}/"><div class="a7s-hub-card-top"><span>${esc(num)}</span><span>${esc(fm.updated ?? fm.since ?? '')}</span></div><h3>${esc(fm.title)}</h3><p>${esc(fm.summary)}</p><div class="a7s-hub-card-foot"><span>${esc(ui.meta.readingTime.replace('{n}', String(doc.readingMinutes)))}</span><span>${esc(ui.hubReadGuide)} →</span></div></a>`
          })
          .join('')
        return `<section class="a7s-hub-section"><h2>${esc(ui.groups[groupKey] ?? groupKey)}</h2><div class="a7s-hub-grid" data-count="${list.length}">${cards}</div></section>`
      })
      .join('')
    const hubBody = `<section class="a7s-hub-head">
      <div class="a7s-doc-eyebrow"><span>${esc(ui.hubEyebrow)}</span><span class="a7s-meta-dot" aria-hidden="true"></span><span class="a7s-meta-dim">${esc(countText)}</span></div>
      <h1>${esc(ui.hubHeading)}</h1>
      <p>${esc(ui.hubLead)}</p>
      <div class="a7s-hub-actions">
        <a class="a7s-pill-btn" href="/start.md">${icon('file-text')}<span>${esc(ui.hubStartCta)}</span></a>
        <a class="a7s-back-start" href="${lang === 'en' ? '/llms.txt' : `/llms-${lang}.txt`}">${esc(lang === 'en' ? 'llms.txt' : `llms-${lang}.txt`)} ↗</a>
      </div>
    </section>
    ${sectionsHtml}`
    const hubCanonical = `${root}${home}docs/`
    emittedDocPaths.push(
      renderDocChrome({
        lang,
        subpathSuffix: '',
        title: ui.hubTitle,
        description: ui.hubDescription,
        isHub: true,
        activeSlug: null,
        bodyHtml: hubBody,
        tocHtml: '',
        rawUrl: '',
        jsonLdGraph: [
          { '@type': 'WebSite', '@id': `${root}/#site`, url: root, name: 'A7s Builder', inLanguage: allLangs.map((k) => locales[k][1]) },
          { '@type': 'CollectionPage', '@id': hubCanonical, url: hubCanonical, name: ui.hubTitle, description: ui.hubDescription, inLanguage: htmlLang, isPartOf: { '@id': `${root}/#site` } },
        ],
      }),
    )

    const llmsLangContent = buildLlmsIndex({ lang, modules: navigation, ui })
    writeOut(`llms-${lang}.txt`, llmsLangContent)
    if (lang === 'en') writeOut('llms.txt', llmsLangContent)
  }

  writeOut('llms-full.txt', buildLlmsFull(navigation))

  // Emit module HTML + pure Agent Markdown twins
  for (const mod of modules) {
    for (const lang of allLangs) {
      const ui = uiByLang[lang]
      const [, htmlLang] = locales[lang]
      const home = localeHomePath(lang)
      const doc = mod.variants[lang]
      const fm = doc.frontmatter
      const htmlPath = `${home}docs/${mod.slug}/`
      const rawPath = `${home}docs/${mod.slug}.md`
      const startAnchor = typeof fm.start_anchor === 'string' && fm.start_anchor.startsWith('#') ? fm.start_anchor : ''
      const startBackUrl = `${startDocUrl}${startAnchor}`
      const mdOutput = renderAgentMarkdown({
        frontmatter: fm,
        body: doc.body,
        canonicalUrl: root + htmlPath,
        rawUrl: root + rawPath,
        startUrl: startBackUrl,
      })
      writeOut(rawPath.slice(1), mdOutput)

      const heroLight = fm.hero_image ? assetMap.get(fm.hero_image) : null
      const heroDark = fm.hero_dark_image ? assetMap.get(fm.hero_dark_image) : null
      const diagramAsset = fm.diagram ? assetMap.get(fm.diagram) : null
      let figureHtml = ''
      if (diagramAsset) {
        const dims = diagramAsset.width && diagramAsset.height ? ` width="${diagramAsset.width}" height="${diagramAsset.height}"` : ''
        const diagAlt = fm.hero_alt || ui.meta.diagramLabel
        figureHtml += `<figure class="a7s-doc-figure a7s-doc-diagram"><a class="a7s-zoom" href="${esc(diagramAsset.src)}" aria-label="${esc(`${ui.a11y.zoomImage}: ${diagAlt}`)}"><img src="${esc(diagramAsset.src)}" alt="${esc(diagAlt)}"${dims} loading="eager" decoding="async"></a><figcaption>${esc(ui.meta.diagramLabel)}</figcaption></figure>`
      }
      if (heroLight) {
        const dims = heroLight.width && heroLight.height ? ` width="${heroLight.width}" height="${heroLight.height}"` : ''
        const heroAlt = diagramAsset ? fm.title : (fm.hero_alt || fm.title)
        const zoomHeroAria = `${ui.a11y.zoomImage}: ${heroAlt}`
        const darkImg = heroDark
          ? `<a class="a7s-zoom a7s-fig-dark" href="${esc(heroDark.src)}" aria-label="${esc(zoomHeroAria)}"><img src="${esc(heroDark.src)}" alt="${esc(heroAlt)}"${heroDark.width && heroDark.height ? ` width="${heroDark.width}" height="${heroDark.height}"` : ''} loading="lazy" decoding="async"></a>`
          : ''
        figureHtml += `<figure class="a7s-doc-figure${heroDark ? ' has-dark' : ''}"><a class="a7s-zoom a7s-fig-light" href="${esc(heroLight.src)}" aria-label="${esc(zoomHeroAria)}"><img src="${esc(heroLight.src)}" alt="${esc(heroAlt)}"${dims} loading="lazy" decoding="async"></a>${darkImg}</figure>`
      }

      const index = orderIndexBySlug.get(mod.slug)
      const prevMod = navigation[index - 1]
      const nextMod = navigation[index + 1]
      const pagerHtml =
        prevMod || nextMod
          ? `<nav class="a7s-doc-pager" aria-label="${esc(ui.pagination.label)}">${
              prevMod
                ? `<a class="a7s-pager-card" href="${home}docs/${prevMod.slug}/"><small>← ${esc(ui.pagination.prev)}</small><strong>${esc(prevMod.variants[lang].frontmatter.nav_label || prevMod.variants[lang].frontmatter.title)}</strong></a>`
                : ''
            }${
              nextMod
                ? `<a class="a7s-pager-card is-next" href="${home}docs/${nextMod.slug}/"><small>${esc(ui.pagination.next)} →</small><strong>${esc(nextMod.variants[lang].frontmatter.nav_label || nextMod.variants[lang].frontmatter.title)}</strong></a>`
                : ''
            }</nav>`
          : ''

      const tocListHtml = doc.toc.length
        ? `<ul>${doc.toc
            .map(
              (h, i) =>
                `<li><a href="#${esc(h.id)}"${h.level === 3 ? ' class="is-sub"' : ''}${i === 0 ? ' aria-current="location"' : ''}>${esc(h.text)}</a></li>`,
            )
            .join('')}</ul>`
        : ''
      const tocHtml = tocListHtml ? `<h2>${esc(ui.toc.title)}</h2>${tocListHtml}` : ''
      const mobileTocHtml = tocListHtml
        ? `<details class="a7s-mobile-toc" aria-label="${esc(ui.toc.title)}"><summary><span>${esc(ui.toc.title)}</span>${icon('chevron-down')}</summary><div class="a7s-mobile-toc-body">${tocListHtml}</div></details>`
        : ''

      const legacyAnchor = LEGACY_SECTION_ANCHORS[mod.slug]?.[lang]
      let articleHtml = doc.html
      if (legacyAnchor && doc.toc.length >= 2) {
        const secondH2 = doc.toc.filter((h) => h.level === 2)[1]
        if (secondH2) {
          const marker = `id="${esc(secondH2.id)}"`
          const pos = articleHtml.indexOf(marker)
          if (pos >= 0) {
            const wrapPos = articleHtml.lastIndexOf('<div class="a7s-h-wrap', pos)
            const insertAt = wrapPos >= 0 ? wrapPos : articleHtml.lastIndexOf('<h2', pos)
            if (insertAt >= 0) {
              articleHtml =
                articleHtml.slice(0, insertAt) +
                `<span id="${esc(legacyAnchor)}" class="a7s-legacy-anchor" aria-hidden="true"></span>` +
                articleHtml.slice(insertAt)
            }
          }
        }
      }

      const bodyHtml = `<nav class="a7s-crumb" aria-label="${esc(ui.a11y.breadcrumb)}">
        <a href="${home}docs/">${esc(ui.a11y.docsHome)}</a>
        <span aria-hidden="true">/</span>
        <span>${esc(ui.groups[mod.group] ?? mod.group)}</span>
      </nav>
      <header class="a7s-doc-head">
        <div class="a7s-doc-eyebrow">
          <span>${esc(fm.since ?? 'v1.0.0')}</span>
          <span class="a7s-meta-dot" aria-hidden="true"></span>
          <span class="a7s-meta-dim">${esc(ui.meta.updated.replace('{v}', String(fm.updated ?? fm.since ?? 'v1.3.0')))}</span>
          <span class="a7s-meta-dot" aria-hidden="true"></span>
          <span class="a7s-meta-dim">${esc(ui.meta.readingTime.replace('{n}', String(doc.readingMinutes)))}</span>
        </div>
        <h1>${esc(fm.title)}</h1>
        <p class="a7s-doc-summary">${esc(fm.summary)}</p>
        <div class="a7s-doc-actions">
          <nav class="a7s-view-toggle" aria-label="${esc(ui.viewToggle.aria)}">
            <a href="${htmlPath}" aria-current="page">${esc(ui.viewToggle.read)}</a>
            <a href="${rawPath}">${esc(ui.viewToggle.markdown)}</a>
          </nav>
          <button type="button" class="a7s-pill-btn" id="copyAgentBtn" data-flash-span="1">${icon('copy')}<span>${esc(ui.actions.copyForAgent)}</span></button>
          <a class="a7s-back-start" href="${esc(startBackUrl)}" target="_blank" rel="noopener noreferrer">${icon('arrow-up-right')}<span>${esc(ui.actions.backToStart)}</span></a>
        </div>
      </header>
      ${mobileTocHtml}
      <dl class="a7s-doc-meta">
        <div class="a7s-doc-meta-row"><dt>${esc(ui.meta.appliesTo)}</dt><dd>A7s Builder ${esc(fm.since ?? 'v1.0.0')} (${esc(ui.meta.updated.replace('{v}', String(fm.updated ?? fm.since ?? 'v1.3.0')))})</dd></div>
        <div class="a7s-doc-meta-row"><dt>${esc(ui.meta.install)}</dt><dd><code tabindex="0">${esc(fm.install)}</code></dd></div>
        <div class="a7s-doc-meta-row"><dt>${esc(ui.meta.verify)}</dt><dd><code tabindex="0">${esc(fm.verify)}</code></dd></div>
      </dl>
      ${figureHtml}
      <article class="a7s-prose">${articleHtml}</article>
      ${pagerHtml}`

      const fullTitle = `${fm.title} · A7s Builder ${ui.brandSuffix}`
      const shortTitle = `${fm.title} · A7s Builder`
      const pageTitle = fullTitle.length <= 72
        ? fullTitle
        : shortTitle.length <= 72
          ? shortTitle
          : `${String(fm.title).slice(0, 72 - ' · A7s Builder'.length).trimEnd()} · A7s Builder`
      const canonical = root + htmlPath
      emittedDocPaths.push(
        renderDocChrome({
          lang,
          subpathSuffix: `${mod.slug}/`,
          title: pageTitle,
          description: String(fm.summary ?? ''),
          isHub: false,
          activeSlug: mod.slug,
          bodyHtml,
          tocHtml,
          rawUrl: rawPath,
          extraHead: `<link rel="alternate" type="text/markdown" href="${root + rawPath}">`,
          jsonLdGraph: [
            { '@type': 'WebSite', '@id': `${root}/#site`, url: root, name: 'A7s Builder', inLanguage: allLangs.map((k) => locales[k][1]) },
            { '@type': 'TechArticle', '@id': canonical, url: canonical, headline: String(fm.title), name: pageTitle, description: String(fm.summary ?? ''), inLanguage: htmlLang, isPartOf: { '@id': `${root}/#site` }, dateModified: lastmod },
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'A7s Builder', item: root + home },
                { '@type': 'ListItem', position: 2, name: ui.a11y.docsHome, item: `${root}${home}docs/` },
                { '@type': 'ListItem', position: 3, name: String(fm.title), item: canonical },
              ],
            },
          ],
        }),
      )
    }
  }

  return {
    moduleCount: modules.length,
    docPages: emittedDocPaths.length,
    docsCssUrl,
    docsJsUrl,
  }
}
