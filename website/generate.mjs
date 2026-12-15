import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { locales, root, homePath as localeHomePath, startDocUrl, repo, raphaelUrl, contactEmail } from './locales.mjs'
import { renderHome } from './home.mjs'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))

const read = file => readFileSync(file, 'utf8')
const write = (name, content) => {
  const path = 'public/' + name
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}
const esc = value => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
const sha16 = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16)
const asset = (file, bytes = readFileSync('assets/' + file)) => {
  const hashed = 'assets/' + file.replace(/(\.\w+)$/, '.' + sha16(bytes) + '$1')
  write(hashed, bytes)
  return '/' + hashed
}

rmSync('public', { force: true, recursive: true })

// Sync canonical root START.md and fixed advisor QR image to public/
write('start.md', read('../START.md'))
write('assets/ai-liuxiaopai-qr.png', readFileSync(new URL('../docs/assets/ai-liuxiaopai-qr.png', import.meta.url)))

const fontPkg = '@fontsource-variable'
const nm = 'node_modules/'
const lucide = 'lucide-static'
const fontCSS = [
  ['newsreader', 'normal'],
  ['newsreader', 'italic'],
  ['inter', 'normal'],
].map(([family, style]) => {
  const file = `${family}-latin-wght-${style}.woff2`
  const url = asset(file, readFileSync(`${nm}${fontPkg}/${family}/files/${file}`))
  return `@font-face{font-family:${family};font-style:${style};font-display:swap;font-weight:100 900;src:url('${url}') format('woff2')}`
}).join('\n')

const stylesUrl = asset('site.css', `${fontCSS}\n${read('style.css')}`)
const evolinkLogoUrl = asset('evolink-logo.png')
const homeStylesUrl = asset('home.css', `:root{--a7s-evolink-logo:url('${evolinkLogoUrl}')}\n${read('home.css')}`)
const scriptUrl = asset('site.js', read('client.js'))
const raphaelPortrait = asset('raphael.webp')
const caseMedia = {
  wideVideo: asset('next-stop.mp4'),
  tallVideo: asset('next-stop-vertical.mp4'),
  widePoster: asset('poster.webp'),
  tallPoster: asset('poster-vertical.webp'),
  shots: [
    asset('shot-1.webp'),
    asset('shot-2.webp'),
    asset('shot-3.webp'),
    asset('shot-4.webp'),
  ],
  workbook: asset('reconciliation.xlsx'),
}

const iconCache = new Map()
function icon(name) {
  if (!iconCache.has(name)) {
    const svg = read(`${nm}${lucide}/icons/${name}.svg`)
      .replace(/<!--.*?-->/g, '')
      .replace('<svg', '<svg aria-hidden="true"')
      .replaceAll(/\s+/g, ' ')
      .trim()
    iconCache.set(name, svg)
  }
  return iconCache.get(name)
}

const favicon = read('assets/mark.svg').trim()
write('favicon.svg', favicon)
const brandMark = favicon.replace('fill="#24221e"', 'fill="currentColor" aria-hidden="true"')

const socialCache = new Map()
function socialCover(id) {
  if (!socialCache.has(id)) {
    socialCache.set(id, asset(`share-${id}.jpg`, readFileSync(`assets/social/${id}.jpg`)))
  }
  return root + socialCache.get(id)
}

const extAttrs = 'target="_blank" rel="noopener noreferrer"'
const promptMarkup = (before, after, docTitle) =>
  `${esc(before)}<a class="doc-url" href="${startDocUrl}" title="${esc(docTitle)}" ${extAttrs}>${startDocUrl}</a>${esc(after)}`

const allLangs = Object.keys(locales)
const sitemapUrls = []
const lastmod = '2026-12-15'
for (const lang of allLangs) {
  const { default: t } = await import(`./content/${lang}.mjs`)
  const [nativeName, htmlLang, ogLocale, shortCode] = locales[lang]
  const homePath = localeHomePath(lang)
  const a7sHref = lang === 'zh' ? 'https://a7s.ai/zh/' : 'https://a7s.ai/'

  function renderHeader(subpath) {
    const isHome = subpath === ''
    const navLinks = ['#sample', '#ledger', '#numbers', '#menu', '#faq'].map((anchor, i) => {
      const label = t.nav[i]
      const href = isHome ? anchor : `${homePath}${anchor}`
      return `<a href="${href}">${esc(label)}</a>`
    }).join('')
    const langItems = allLangs.map(key => {
      const [name, code] = locales[key]
      const target = `${localeHomePath(key)}${subpath === '404.html' ? '' : subpath}`
      const isCurrent = key === lang
      return `<a data-lang="${key}" lang="${code}" hreflang="${code}" href="${target}"${isCurrent ? ' aria-current="page"' : ''}><span>${esc(name)}</span>${isCurrent ? icon('check') : ''}</a>`
    }).join('')
    if (isHome) return `<a class="skip" href="#content">${esc(t.ui.skip)}</a>
    <header class="a7s-wrap" id="top">
      <nav class="a7s-nav" aria-label="${esc(t.ui.mainNav)}">
        <a class="a7s-brand" href="#top" title="${esc(t.ui.homeAria)}">${brandMark}<span>a7S Builder</span></a>
        <div class="a7s-nav-links">${navLinks}</div>
        <div class="a7s-nav-end">
          <button class="a7s-theme-btn" id="themeBtn" aria-label="${esc(t.controls.darkAria)}">${icon('sun')}<span>${esc(t.controls.dark)}</span></button>
          <details id="languages" class="a7s-langs">
            <summary aria-label="${esc(t.ui.langAria)} · ${esc(nativeName)}">${icon('globe')}${esc(nativeName)}</summary>
            <div class="lang-menu a7s-langs-pop">${langItems}</div>
          </details>
          <a class="start-link" href="${repo}" title="${esc(t.ui.githubTitle)}" aria-label="GitHub · a7S Builder" ${extAttrs}>GitHub ${icon('arrow-up-right')}</a>
        </div>
      </nav>
    </header>`
    return `<a class="skip" href="#content">${esc(t.ui.skip)}</a>
    <header class="nav-bar" id="top">
      <div class="wrap nav-inner">
        <a class="brand brand-case" href="${homePath}" title="${esc(t.ui.homeAria)}">${brandMark}<span>a7S Builder</span></a>
        <nav class="site-nav" aria-label="${esc(t.ui.mainNav)}">${navLinks}</nav>
        <div class="nav-end">
          <details id="languages">
            <summary title="${esc(t.ui.langAria)} · ${esc(nativeName)}">
              ${icon('globe')}<span class="sr-only">${esc(t.ui.langAria)}: </span><span class="full-name">${esc(nativeName)}</span><span class="short-code">${esc(shortCode)}</span><span class="chev">${icon('chevron-down')}</span>
            </summary>
            <div class="lang-menu">${langItems}</div>
          </details>
          <a class="gh-link" href="${repo}" title="${esc(t.ui.githubTitle)}" aria-label="GitHub · a7S Builder" ${extAttrs}>GitHub ${icon('arrow-up-right')}</a>
          <button class="menu-btn" type="button" aria-expanded="false" aria-label="${esc(t.ui.menuAria)}">
            <span class="icon-menu">${icon('menu')}</span><span class="icon-close">${icon('x')}</span>
          </button>
        </div>
      </div>
    </header>`
  }

  function renderFooter(isHome) {
    const linkMap = {
      repo: [repo, true],
      start: ['/start.md', false],
      a7s: [a7sHref, true],
      raphael: [raphaelUrl, true],
    }
    const linksHtml = t.footer.links.map(([key, label]) => {
      const [href, isExt] = linkMap[key]
      return `<a href="${href}"${isExt ? ` ${extAttrs}` : ''}>${esc(label)}${isExt ? ' ↗' : ''}</a>`
    }).join('')
    return `<footer class="${isHome ? 'sheet' : 'wrap'} site-footer">
      <div class="footer-top">
        <a class="brand brand-case" href="${isHome ? '#top' : homePath}" title="${esc(t.ui.homeAria)}">${brandMark}<span>a7S Builder</span></a>
        <span class="small dim">${esc(t.footer.meta)}</span>
      </div>
      <div class="footer-links">${linksHtml}</div>
      <div class="footer-meta">
        <span>${esc(t.footer.copyright)}</span>
        <a href="${repo}/blob/main/LICENSE" ${extAttrs}>${esc(t.footer.licenseLabel)}</a>
        <a href="mailto:${contactEmail}">${contactEmail}</a>
      </div>
    </footer>`
  }

  function writePage(subpath, title, description, bodyHtml, pageData = null) {
    const isMissing = subpath === '404.html'
    const pagePath = homePath + subpath
    const canonical = root + pagePath
    const ogImage = socialCover(`home-${lang}`)
    const seoGraph = [
      { '@type': 'WebSite', '@id': `${root}/#site`, url: root, name: 'a7S Builder', inLanguage: allLangs.map(k => locales[k][1]) },
      { '@type': 'WebPage', '@id': canonical, url: canonical, name: title, headline: title, description, inLanguage: htmlLang, isPartOf: { '@id': `${root}/#site` }, image: ogImage },
    ]
    const headMeta = isMissing
      ? '<meta name="robots" content="noindex">'
      : `<link rel="canonical" href="${canonical}">
  ${allLangs.map(k => `<link rel="alternate" hreflang="${locales[k][1]}" href="${root}${localeHomePath(k)}${subpath}">`).join('\n  ')}
  <link rel="alternate" hreflang="x-default" href="${root}/${subpath}">
  <meta property="og:site_name" content="a7S Builder">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${canonical}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:locale" content="${ogLocale}">
  <meta property="og:image" content="${ogImage}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:alt" content="${esc(title)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${ogImage}">
  <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': seoGraph }).replaceAll('<', '\\u003c')}</script>`
    const dataTag = pageData
      ? `<script type="application/json" id="a7s-page-data">${JSON.stringify(pageData).replaceAll('<', '\\u003c')}</script>`
      : ''
    const doc = `<!doctype html>
<html lang="${htmlLang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="color-scheme" content="light dark">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="stylesheet" href="${subpath ? stylesUrl : homeStylesUrl}">
  ${headMeta}
  <script defer src="${scriptUrl}"></script>
</head>
<body>
  ${renderHeader(subpath)}
  <main id="content" class="site-main" tabindex="-1">${bodyHtml}</main>
  ${renderFooter(subpath === '')}
  ${dataTag}
</body>
</html>\n`
    if (!isMissing) sitemapUrls.push(canonical)
    write(pagePath.slice(1) + (isMissing ? '' : 'index.html'), doc)
  }

  const { guide, hero, controls, start, cases, menu, numbers } = t
  const copy = {
    copyBtn: guide.copyBtn,
    copiedBtn: guide.copiedBtn,
    copiedMsg: guide.copiedMsg,
    fallbackMsg: guide.fallbackMsg,
  }
  const homeData = {
    lang: htmlLang,
    startDocUrl,
    copy,
    controls,
    start,
    cases,
    caseMedia,
    plans: menu.plans,
    units: [numbers.countNote, numbers.shareNote],
    experiment: [numbers.expand + ' ↓', numbers.collapse + ' ↑'],
  }
  // Escape all translated strings once for the HTML template. The separate
  // client payload uses the original text for textContent and the clipboard.
  const labels = JSON.parse(JSON.stringify(t), (_, v) => typeof v === 'string' ? esc(v) : v)
  const prompt = promptMarkup(start.before, start.after[0], hero.docTitle)
  writePage('', t.title, t.description, renderHome(labels, icon, prompt, raphaelPortrait, caseMedia, a7sHref), homeData)

  const missingHtml = `<section class="empty-state wrap">
    <div class="over"><span>404</span>a7S Builder</div>
    <h1>${esc(t.missingTitle)}</h1>
    <p>${esc(t.missingBody)}</p>
    <div class="empty-actions">
      <a class="btn" href="${homePath}">${esc(t.ui.homeAria)} ${icon('arrow-right')}</a>
    </div>
  </section>`
  writePage('404.html', `404 · a7S Builder`, t.missingBody, missingHtml)
}

write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${root}/sitemap.xml\n`)
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls.map(url => `  <url><loc>${url}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}\n</urlset>\n`)

console.log('Rendered %s pages + /start.md in %s languages.', sitemapUrls.length, allLangs.length)
