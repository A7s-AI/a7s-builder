import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { locales, root, startDocUrl, demo, repo, contactEmail } from './locales.mjs'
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

const licenseText = [lucide, `${fontPkg}/newsreader`, `${fontPkg}/inter`]
  .map(name => `${name}\n\n${read(`${nm}${name}/LICENSE`)}`)
  .join('\n\n')
const noticesUrl = asset('licenses.txt', licenseText)
const stylesUrl = asset('site.css', `${fontCSS}\n${read('style.css')}`)
const homeStylesUrl = asset('home.css', read('home.css'))
const scriptUrl = asset('site.js', read('client.js'))
const book = asset('book.webp')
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

const brandSafe = text => esc(text).replaceAll('a7S', '<em class="brand-case">a7S</em>')
const allLangs = Object.keys(locales)
const sitemapUrls = []
const lastmod = '2026-12-14'
for (const lang of allLangs) {
  const { default: t } = await import(`./content/${lang}.mjs`)
  const [nativeName, htmlLang, ogLocale, shortCode] = locales[lang]
  const homePath = `/${lang}/`
  const guidePath = `/${lang}/guide/`

  function renderHeader(subpath) {
    const isHome = subpath === ''
    const navLinks = ['#sample', '#ledger', '#numbers', '#menu', '#faq'].map((anchor, i) => {
      const label = t.nav[i]
      const href = isHome ? anchor : `${homePath}${anchor}`
      return `<a href="${href}">${esc(label)}</a>`
    }).join('')
    const langItems = allLangs.map(key => {
      const [name, code] = locales[key]
      const target = `/${key}/${subpath === '404.html' ? '' : subpath}`
      const isCurrent = key === lang
      return `<a lang="${code}" hreflang="${code}" href="${target}"${isCurrent ? ' aria-current="page"' : ''}><span>${esc(name)}</span>${isCurrent ? icon('check') : ''}</a>`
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
          <a class="start-link" href="#start">${esc(t.nav[5])} ↘</a>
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
      guide: [guidePath, false],
      demo: [demo, true],
      a7s: [lang === 'zh' ? 'https://a7s.ai/zh/' : 'https://a7s.ai/', true],
    }
    const linksHtml = t.footer.links.map(([key, label]) => {
      const [href, isExt] = linkMap[key]
      return `<a href="${href}"${isExt ? ` ${extAttrs}` : ''}>${esc(label)}${isExt ? ' ↗' : ''}</a>`
    }).join('')
    return `<footer class="${isHome ? 'sheet' : 'wrap'} site-footer">
      <div class="footer-top">
        <a class="brand brand-case" href="${isHome ? '#home' : homePath}" title="${esc(t.ui.homeAria)}">${brandMark}<span>a7S Builder</span></a>
        <span class="small dim">${esc(t.footer.meta)}</span>
        <a class="link" href="#top">${esc(t.ui.top)} ${icon('arrow-up')}</a>
      </div>
      <div class="footer-links">${linksHtml}</div>
      <div class="footer-meta">
        <span>${esc(t.footer.copyright)}</span>
        <a href="${repo}/blob/main/LICENSE" ${extAttrs}>${esc(t.footer.licenseLabel)}</a>
        <a href="mailto:${contactEmail}">${contactEmail}</a>
        <a href="${noticesUrl}">Inter · Newsreader · Lucide</a>
      </div>
    </footer>`
  }

  function writePage(subpath, title, description, bodyHtml, pageData = null) {
    const isMissing = subpath === '404.html'
    const pagePath = homePath + subpath
    const canonical = root + pagePath
    const coverKey = subpath === 'guide/' ? `guide-${lang}` : `home-${lang}`
    const ogImage = socialCover(coverKey)
    const seoGraph = [
      { '@type': 'WebSite', '@id': `${root}/#site`, url: root, name: 'a7S Builder', inLanguage: allLangs.map(k => locales[k][1]) },
      { '@type': 'WebPage', '@id': canonical, url: canonical, name: title, headline: title, description, inLanguage: htmlLang, isPartOf: { '@id': `${root}/#site` }, image: ogImage },
    ]
    const headMeta = isMissing
      ? '<meta name="robots" content="noindex">'
      : `<link rel="canonical" href="${canonical}">
  ${allLangs.map(k => `<link rel="alternate" hreflang="${locales[k][1]}" href="${root}/${k}/${subpath}">`).join('\n  ')}
  <link rel="alternate" hreflang="x-default" href="${root}/en/${subpath}">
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

  const { guide, hero, controls, start, cases, menu, numbers, showcase } = t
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
    showcase: {
      beatTitles: showcase.beatTitles,
      beatLines: showcase.beatLines,
      posterBrand: showcase.posterBrand,
      notes: showcase.notes,
    },
    plans: menu.plans,
    units: [numbers.countNote, numbers.shareNote],
    experiment: [numbers.expand + ' ↓', numbers.collapse + ' ↑'],
  }
  // Escape all translated strings once for the HTML template. The separate
  // client payload uses the original text for textContent and the clipboard.
  const labels = JSON.parse(JSON.stringify(t), (_, v) => typeof v === 'string' ? esc(v) : v)
  const prompt = promptMarkup(start.before, start.after[0], hero.docTitle)
  writePage('', t.title, t.description, renderHome(labels, icon, prompt, raphaelPortrait, caseMedia), homeData)

  const firstPrompt = guide.prompts[0]
  const guideAnchors = ['step-1', 'step-2', 'step-3', 'step-4', 'docs']
  const guideTocNames = [...t.guide.pageSteps.map(step => step[0]), t.guide.docsTitle]
  const guideHtml = `<section class="page-hero wrap">
      <div>
        <div class="over"><span>04</span>${brandSafe(t.guide.over)}</div>
        <h1>${esc(t.guide.h2)}</h1>
        <p class="lead">${esc(t.guide.lead)}</p>
      </div>
      <figure class="etch"><img width="1536" height="1024" src="${book}" alt="" fetchpriority="high"></figure>
    </section>
    <div class="reading wrap">
      <aside><nav class="toc" aria-label="${esc(t.ui.contents)}">
        <h2>${esc(t.ui.contents)}</h2>
        ${guideAnchors.map((id, i) => `<a href="#${id}">${esc(guideTocNames[i])}</a>`).join('')}
      </nav></aside>
      <article class="prose">
        ${t.guide.pageSteps.map(([heading, body], i) => `<section id="${guideAnchors[i]}">
          <h2><span class="step-num">0${i + 1}</span>${esc(heading)}</h2>
          <p>${esc(body)}</p>
          ${i === 0 ? `<div class="launch-box guide-launch">
            <div class="toggle" data-opt="prompt">
              ${t.guide.tabs.map((label, idx) => `<button type="button" aria-pressed="${idx === 0}" data-i="${idx}">${esc(label)}</button>`).join('')}
            </div>
            <div class="prompt-card">
              <div class="prompt-head">
                <span class="micro">${esc(t.guide.micro)}</span>
                <button class="prompt-copy" type="button" id="copy">${icon('copy')}<span>${esc(t.guide.copyBtn)}</span></button>
              </div>
              <div id="command" tabindex="0">${promptMarkup(firstPrompt.before, firstPrompt.after, t.hero.docTitle)}</div>
              <div class="manual-box" id="guideManual" tabindex="0" hidden></div>
              <p id="copyState" role="status"></p>
            </div>
          </div>` : ''}
        </section>`).join('')}
        <section id="docs">
          <h2>${esc(t.guide.docsTitle)}</h2>
          <p>${esc(t.guide.docsIntro)}</p>
          <div class="doc-refs">
            <a class="link em" href="/start.md">${esc(t.ui.startDoc)} ${icon('file-text')}</a>
            ${t.guide.docsLinks.map(([file, label]) => `<a class="link out" href="${repo}/blob/main/${file}" ${extAttrs}>${esc(label)} ${icon('arrow-up-right')}</a>`).join('')}
          </div>
        </section>
      </article>
    </div>`

  writePage('guide/', `${t.guideTitle} · a7S Builder`, t.guideDescription, guideHtml, {copy, prompts: guide.prompts})

  const missingHtml = `<section class="empty-state wrap">
    <div class="over"><span>404</span>a7S Builder</div>
    <h1>${esc(t.missingTitle)}</h1>
    <p>${esc(t.missingBody)}</p>
    <div class="empty-actions">
      <a class="btn" href="${homePath}">${esc(t.ui.homeAria)} ${icon('arrow-right')}</a>
      <a class="link" href="${guidePath}">${esc(t.guide.guideLink)} ${icon('arrow-right')}</a>
    </div>
  </section>`
  writePage('404.html', `404 · a7S Builder`, t.missingBody, missingHtml)
}

write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${root}/sitemap.xml\n`)
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls.map(url => `  <url><loc>${url}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}\n</urlset>\n`)

console.log('Rendered %s pages + /start.md in %s languages.', sitemapUrls.length, allLangs.length)
