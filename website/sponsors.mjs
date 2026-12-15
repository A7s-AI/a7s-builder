import { readFileSync } from 'node:fs'

const readSvg = (name) => readFileSync(new URL(`./assets/sponsors/${name}.svg`, import.meta.url), 'utf8').trim()

const bf16Svg = readSvg('bf16')
const waffoSvg = readSvg('waffo')
const dodoSvg = readSvg('dodo')

export const SPONSORS = [
  {
    id: 'bf16',
    name: 'BF16.ai',
    href: 'https://bf16.ai/?ref=s7racemv',
    logoHtml: `${bf16Svg}<span class="a7s-sp-word a7s-sp-word-bf16" aria-hidden="true">bf16.ai</span>`,
  },
  {
    id: 'evolink',
    name: 'EvoLink.AI',
    href: 'https://evolink.ai/signup?aff=GGx8',
    logoHtml: '<span class="a7s-sp-evolink-mark" aria-hidden="true"></span><span class="a7s-sp-word a7s-sp-word-evolink" aria-hidden="true">EvoLink.AI</span>',
  },
  {
    id: 'waffo',
    name: 'Waffo Pancake',
    href: 'https://waffo.ai?ref=RAPH01',
    logoHtml: waffoSvg,
  },
  {
    id: 'dodo',
    name: 'Dodo Payments',
    href: 'https://app.dodopayments.com/partners/W5PU4ZrGTK/signup',
    logoHtml: dodoSvg,
  },
]

export function renderSponsors(s) {
  const cards = SPONSORS.map(({ id, name, href, logoHtml }) => {
    const tag = s.items[id]
    return `<a class="a7s-sp-item a7s-sp-${id}" href="${href}" target="_blank" rel="noopener noreferrer sponsored" aria-label="${name} · ${tag}">
        <span class="a7s-sp-logo">${logoHtml}</span>
        <span class="a7s-sp-tag">${tag}</span>
      </a>`
  }).join('')
  return `<section class="sheet a7s-sponsors" id="sponsors" aria-label="${s.aria}">
    <div class="a7s-sp-head"><span>${s.label}</span></div>
    <div class="a7s-sp-grid">${cards}</div>
  </section>`
}
