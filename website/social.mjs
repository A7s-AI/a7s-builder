// Render self-contained OpenGraph covers locally when visual identity or titles change.
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { locales, root } from './locales.mjs'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
mkdirSync('assets/social', { recursive: true })
const bytes = (name, type) => 'data:' + type + ';base64,' + readFileSync(name).toString('base64')
const font = (family, style) =>
  bytes(`node_modules/@fontsource-variable/${family}/files/${family}-latin-wght-${style}.woff2`, 'font/woff2')
const logo = readFileSync('assets/mark.svg', 'utf8')
const posterWide = bytes('assets/poster.webp', 'image/webp')
const posterTall = bytes('assets/poster-vertical.webp', 'image/webp')
const bookArt = bytes('assets/book.webp', 'image/webp')
const fonts = [
  ['newsreader', 'normal'],
  ['newsreader', 'italic'],
  ['inter', 'normal'],
]
  .map(
    ([family, style]) =>
      `@font-face { font-family:${family};font-style:${style};font-weight:100 900;src:url("${font(family, style)}") format('woff2') }`,
  )
  .join('\n')

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, offline: true })
  await page.route('**/*', (route) => route.abort())
  async function shot(id, lang, title, art, caption, section) {
    const gallery =
      art === 'cases'
        ? `<div class="showcase"><figure class="wide"><img src="${posterWide}" alt="wide"></figure><figure class="tall"><img src="${posterTall}" alt="tall"></figure></div>`
        : `<img class="book-art" src="${bookArt}" alt="book">`
    await page.setContent(`<!doctype html><html lang="${locales[lang][1]}"><head>
      <meta charset="utf-8"><style>${fonts}
      *{box-sizing:border-box}
      body{margin:0;background:#FAF8F3;color:#1D1C1A;font-family:inter,sans-serif;-webkit-font-smoothing:antialiased}
      header,footer{display:flex;align-items:center;gap:13px;position:absolute;left:66px;right:66px}
      header{top:52px;font:620 35px/1 newsreader,serif;letter-spacing:-.04em}
      header span{padding-top:7px}
      header svg{width:37px;height:37px}
      footer{bottom:40px;border-top:1px solid #DDD8CC;padding-top:25px;font-size:19px;color:#4A4843;letter-spacing:-.02em;justify-content:space-between}
      main{position:absolute;display:flex;align-items:center;top:107px;height:410px;width:100%}
      h1{margin:0 0 0 66px;max-width:504px;font:500 72px/1.08 newsreader,'Songti SC','Noto Serif CJK SC','Yu Mincho','AppleMyungjo',serif;letter-spacing:-.04em;z-index:1;text-wrap:balance}
      :is(:lang(zh),:lang(ko),:lang(ja)) h1{font-size:58px;font-weight:640;line-height:1.25}
      i{font-style:normal;color:#B84120}
      .showcase{position:absolute;right:56px;top:44px;width:540px;height:328px}
      .showcase figure{margin:0;position:absolute;background:#fffdf6;padding:8px;border-radius:14px;border:1px solid #DDD8CC;box-shadow:0 10px 30px rgba(36,27,19,.16)}
      .showcase img{display:block;width:100%;height:100%;object-fit:cover;border-radius:8px}
      .showcase .wide{left:0;top:18px;width:438px;aspect-ratio:16/9}
      .showcase .tall{right:0;bottom:0;width:166px;aspect-ratio:9/16;transform:rotate(3deg)}
      .book-art{position:absolute;right:-35px;width:735px;mix-blend-mode:multiply;filter:contrast(1.08);mask-image:linear-gradient(90deg, transparent,#000 10%,#000 91%,transparent)}
      </style></head><body>
      <header>${logo}<span>${caption}</span></header><main><h1>${title}</h1>${gallery}</main>
      <footer><span>${new URL(root).hostname}</span><span>${section}</span></footer>
    </body></html>`)
    await page.evaluate(async () => {
      const headline = document.querySelector('h1')
      await Promise.all([
        document.fonts.ready,
        ...[...document.querySelectorAll('img')].map((img) => img.decode().catch(() => {})),
      ])
      const height = () => parseFloat(getComputedStyle(headline).lineHeight)
      let size = parseFloat(getComputedStyle(headline).fontSize)
      while ((headline.clientHeight > height() * 2.3 || headline.scrollWidth > 504) && size > 36) {
        size -= 2
        headline.style.fontSize = size + 'px'
      }
      if (headline.scrollWidth > 504 || headline.clientHeight > 310) throw Error('Cover text does not fit')
    })
    await page.screenshot({ path: 'assets/social/' + id + '.jpg', type: 'jpeg', quality: 90 })
  }
  for (const locale of Object.keys(locales)) {
    const { default: t } = await import(`./content/${locale}.mjs`)
    await shot(
      'home-' + locale,
      locale,
      t.hero.first + '<br>' + t.hero.second + '<i>' + t.hero.accent + '</i>',
      'cases',
      'a7S Builder',
      t.hero.license,
    )
    await shot('guide-' + locale, locale, t.guide.h2, 'book', 'a7S Builder', t.guide.over)
  }
} finally {
  await browser.close()
}
