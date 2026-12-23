import { renderEngineering } from './engineering.mjs'
import { raphaelUrl, startDocUrl } from './locales.mjs'
import { renderSponsors } from './sponsors.mjs'

const counts = [
  [800, 200],
  [320, 120],
  [32, 60],
  [8, 18],
]
const technologies = [
  'TanStack Start · React · TypeScript',
  'Cloudflare Workers · cf CLI',
  'D1 · SQL',
  'Queues · R2 · Containers',
  'REST · MCP',
  'Biome · GitHub Actions',
]
const changes = [
  [-1, 1],
  [-1, 0],
  [-1, 0],
  [-3, -7],
]
const shotTimes = [0, 3.75, 7.5, 11.25]
const shotTimeLabels = ['0.00s', '3.75s', '7.50s', '11.25s']
const rightPrices = [1200, 600, 500, 900]
const circle = `<svg aria-hidden="true" class="ring" viewBox="0 0 86 52" fill="none"><path d="M66 6C49 -1 7 8 4 28S60 54 78 34C96 10 54 3 34 9" stroke="currentColor" stroke-linecap="round" stroke-width="2.1" pathLength="1"/></svg>`

const caseIconDefs = `<svg width="0" height="0" class="defs" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs>
  <symbol id="a7s-i-film" viewBox="0 0 24 24"><path d="M3 9h18v10a2 2 0 01-2 2H5a2 2 0 01-2-2ZM3 9 2 5l18-3 1 4zM7 4l3 3M13 3l3 3M10 12l5 3-5 3z"/></symbol>
  <symbol id="a7s-i-receipt" viewBox="0 0 24 24"><path d="M5 3h14v18l-3.5-2L12 21l-3.5-2L5 21zM9 8h6M9 12h3m3 0h.1"/></symbol>
  <symbol id="a7s-i-table" viewBox="0 0 24 24"><path d="M3 4h18v16H3zM3 9h18M3 14.5h18M9 9v11m6-11v11"/></symbol>
  <symbol id="a7s-i-copy" viewBox="0 0 24 24"><path d="M9 9h12v12H9zM15 5V3H3v12h2"/></symbol>
  <symbol id="a7s-i-chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></symbol>
  <symbol id="a7s-i-wide" viewBox="0 0 24 24"><path d="M2 6h20v12H2z"/></symbol>
  <symbol id="a7s-i-tall" viewBox="0 0 24 24"><path d="M6 2h12v20H6z"/></symbol>
  <symbol id="a7s-i-play" viewBox="0 0 24 24"><path d="M6 3.8a1 1 0 011.5-.9l13.5 8.2a1 1 0 010 1.8L7.5 21.1a1 1 0 01-1.5-.9Z" fill="currentColor" stroke="none"/></symbol>
  <symbol id="a7s-i-pause" viewBox="0 0 24 24"><path d="M5 4h5v16H5zM14 4h5v16h-5z" fill="currentColor" stroke="none"/></symbol>
  <symbol id="a7s-i-volume" viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9zM16 9q3 3 0 6m3-9q6 6 0 12"/></symbol>
  <symbol id="a7s-i-mute" viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9zM16 9l6 6m0-6-6 6"/></symbol>
  <symbol id="a7s-i-expand" viewBox="0 0 24 24"><path d="M9 4H4v5M15 4h5v5M4 15v5h5m6 0h5v-5"/></symbol>
  <symbol id="a7s-i-collapse" viewBox="0 0 24 24"><path d="M4 9h5V4m6 0v5h5M9 20v-5H4m16 0h-5v5"/></symbol>
  <symbol id="a7s-i-strip" viewBox="0 0 24 24"><path d="M2 5h20v14H2zM7 5v14M17 5v14M2 10h5m10 0h5M2 14h5m10 0h5"/></symbol>
  <symbol id="a7s-i-repeat" viewBox="0 0 24 24"><path d="M4 4v6h6M4 10a8.5 8.5 0 118 11 9 9 0 01-7-3"/></symbol>
  <symbol id="a7s-i-download" viewBox="0 0 24 24"><path d="M12 2v13M7 10l5 5 5-5M4 15v5h16v-5"/></symbol>
  <symbol id="a7s-i-mail" viewBox="0 0 24 24"><path d="M2 5h20v14H2zM2 6l10 7L22 6"/></symbol>
  <symbol id="a7s-i-eye" viewBox="0 0 24 24"><path d="M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 11-6 0 3 3 0 016 0Z"/></symbol>
  <symbol id="a7s-i-chart" viewBox="0 0 24 24"><path d="M3 4v16h18M7 15l5-6 3 3 6-8M16 4h5v5"/></symbol>
  <symbol id="a7s-i-close" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></symbol>
  <symbol id="a7s-i-note" viewBox="0 0 24 24"><path d="M9 16V5l11-2v12M9 9l11-2M9 17q0 3-4 3a2 2 0 010-4h4zM20 15q0 3-4 3a2 2 0 010-4h4z"/></symbol>
  <symbol id="a7s-i-go" viewBox="0 0 24 24"><path d="M8 6l6 6-6 6"/></symbol>
</defs></svg>`

const sym = (id) => `<svg aria-hidden="true"><use href="#a7s-i-${id}"/></svg>`

function portraitSvg(i) {
  const bg = ['#e9cfa6', '#eccebf', '#c8d7d0'][i]
  const shirt = ['#bb5542', '#416562', '#475967'][i]
  const hair = [
    'M13 48C3 39 6 9 22 6 43-1 52 15 55 35L48 51Z',
    'M9 59V30Q4 3 30 4T55 58Z',
    'M9 34C4 5 22 12 26 2 31 10 42 2 48 14 55 22 51 29 49 36Z',
  ][i]
  const face = [
    'M14 24Q14 45 31 45T47 23L35 14 25 27 25 21Z',
    'M14 22Q14 45 31 45T47 22L40 14 38 21 22 23 24 14Z',
    'M14 23Q14 45 31 45T47 22L39 19C34 23 25 19 21 13Z',
  ][i]
  const trim = [
    '<path stroke="#ebad61" stroke-width="3" fill="none" d="M9 34Q4 9 28 8T53 34"/><path fill="#eed3a7" d="M7 26h8v13H7zm39 0h8v13h-8z"/>',
    '<path stroke="#fb985f" stroke-width="3" fill="none" d="M44 12l6 6"/>',
    '<path fill="none" stroke="#3c332d" stroke-width="1.7" d="M18 29a6 6 0 1012 0 6 6 0 10-12 0m12 0h2m0 0a6 6 0 1012 0 6 6 0 10-12 0"/>',
  ][i]
  return `<svg class="a7s-avatar" aria-hidden="true" viewBox="0 0 62 62"><circle cx="31" cy="31" r="31" fill="${bg}"/><path fill="#44322d" d="${hair}"/><path fill="${shirt}" d="M5 64Q9 43 31 43T58 64Z"/><path fill="#ffdbb0" d="${face}"/>${trim}<g fill="#30281d"><circle cx="24" cy="29" r="1.6"/><circle cx="38" cy="29" r="1.6"/></g><path d="M28 36q3 3 6 0" fill="none" stroke="#9c4d31" stroke-width="1.8" stroke-linecap="round"/></svg>`
}

function options(key, label, items, selected = 0) {
  return `<div class="settings" role="group" aria-label="${label}" data-opt="${key}">
    ${items.map((item, i) => `<button type="button" aria-pressed="${i === selected}">${item}</button>`).join('')}
  </div>`
}
const kicker = (n, text) => `<div class="kicker"><i>0${n}</i>${text}</div>`

function buildCasePrompt(template, p) {
  return template
    .replace('{url}', startDocUrl)
    .replace('{product}', p.product)
    .replace('{task}', p.task)
    .replace('{billing}', p.billing)
}

function threeCases(c, media) {
  const first = c.products[0]
  const tabIds = [
    ['t-film', 'panel-film', 'film'],
    ['t-offer', 'panel-offer', 'receipt'],
    ['t-books', 'panel-books', 'table'],
  ]
  const f = c.film
  const o = c.offer
  const b = c.books
  const initialTotal = rightPrices.reduce((s, n) => s + n, 0)
  const initialCost = (n) => '$' + n.toLocaleString('en-US')
  const initialPrompt = buildCasePrompt(c.promptTemplate, first)
  const initialOfferDraft = o.draftAll
    .replace('{chosen}', o.draftItemNames.join(o.listJoin))
    .replace('{total}', initialCost(initialTotal))

  return `<section id="sample" class="a7s-wrap a7s-cases" aria-label="${c.sectionAria}" tabindex="-1">
    <div class="a7s-casebar">
      <div class="a7s-tabs" role="tablist" aria-label="${c.tabsAria}">
        ${tabIds
          .map(
            ([tabId, panelId, ic], i) =>
              `<button type="button" id="${tabId}" role="tab" aria-controls="${panelId}" aria-selected="${i === 0}"${i ? ' tabindex="-1"' : ''}>${sym(ic)}<span>${c.tabs[i]}</span></button>`,
          )
          .join('')}
      </div>
      <span class="a7s-demo-note"><span>${c.badge}</span><span>${c.badgeNote}</span></span>
    </div>
    <div class="a7s-stage">
      <div class="a7s-intro">
        <div class="a7s-case-kicker"><span id="a7s-case-num">01</span><span>${c.kickerLabel}</span><span class="a7s-seal">${c.badge}</span></div>
        <h2 id="a7s-case-product">${first.product}</h2>
        <p id="a7s-case-pitch">${first.pitch}</p>
        <div class="a7s-pricing"><span>${c.pricingLabel}</span><b id="a7s-case-price">${first.priceTemplate.replace('{price}', `<strong>${first.priceValue}</strong>`)}</b></div>
      </div>
      <div class="a7s-request">
        <div class="a7s-by">
          <span id="a7s-case-portrait">${[0, 1, 2].map((i) => `<span data-avatar="${i}"${i ? ' hidden' : ''}>${portraitSvg(i)}</span>`).join('')}</span>
          <div><b id="a7s-case-person">${first.person}</b><small id="a7s-case-job">${first.job}</small></div>
        </div>
        <blockquote id="a7s-case-quote">${first.request}</blockquote>
        <div class="a7s-attachment" id="a7s-case-attachment">
          <span data-att-icon="0">${sym('note')}</span>
          <span data-att-icon="1" hidden>${sym('mail')}</span>
          <span data-att-icon="2" hidden>${sym('table')}</span>
          <span id="a7s-case-file">${first.file}</span>
        </div>
      </div>
      <div class="a7s-build">
        <button type="button" class="a7s-outline" data-case-copy="a7s-case-prompt">${sym('copy')}<span>${c.copyBuildBtn}</span></button>
        <details id="a7s-case-inspect">
          <summary>${c.inspectPrompt} ${sym('chev')}</summary>
          <p id="a7s-case-prompt">${initialPrompt}</p>
        </details>
      </div>

      <section class="a7s-output" id="panel-film" role="tabpanel" aria-labelledby="t-film">
        <div class="a7s-outputhead">
          <div><span class="a7s-mini">${f.mini}</span><h3>${f.title}</h3></div>
          <div class="a7s-switch" aria-label="${f.ratioAria}" role="group">
            <button type="button" data-ratio="wide" aria-pressed="true">${sym('wide')}<span>16:9</span></button>
            <button type="button" data-ratio="tall" aria-pressed="false">${sym('tall')}<span>9:16</span></button>
          </div>
        </div>
        <div id="a7s-theater">
          <div id="a7s-screen">
            <video id="a7s-movie" playsinline preload="none" aria-label="${f.videoAria}" aria-describedby="a7s-case-quote"></video>
            <picture id="a7s-poster">
              <source media="not all" srcset="${media.tallPoster}">
              <source media="(max-width: 810px)" srcset="${media.widePosterSmall}">
              <img src="${media.widePoster}" width="1280" height="720" alt="">
            </picture>
            <button type="button" id="a7s-cover" aria-label="${f.coverPlay}"><span>${sym('play')}</span></button>
            <div class="a7s-controls">
              <button type="button" id="a7s-play" aria-label="${f.play}">${sym('play')}</button>
              <span id="a7s-clock">0:00 / 0:15</span>
              <input id="a7s-scrub" aria-label="${f.scrubAria}" type="range" step="0.01" min="0" max="15" value="0">
              <button type="button" id="a7s-sound" aria-label="${f.mute}">${sym('volume')}</button>
              <button type="button" id="a7s-expand" aria-label="${f.fullscreen}">${sym('expand')}</button>
            </div>
          </div>
        </div>
        <div id="a7s-story">
          <div class="a7s-storyhead">
            <span>${sym('strip')}<span>${f.storyLabel}</span><small>${f.storyHint}</small></span>
            <button type="button" id="a7s-replay">${sym('repeat')}<span>${f.replayFromStart}</span></button>
          </div>
          <div class="a7s-frames" role="group" aria-label="${f.shotsAria}">
            ${f.shots
              .map(
                ([label, aria], i) =>
                  `<button type="button" data-time="${shotTimes[i]}" title="${aria}"${i === 0 ? ' aria-current="true"' : ''}><span><img src="${media.shots[i]}" alt="" width="480" height="270" loading="lazy"><time>${shotTimeLabels[i]}</time></span><span>${label}</span></button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="a7s-export">
          <div class="a7s-export-meta">
            <span id="a7s-quality">${f.qualityWide}</span>
            <a class="a7s-export-link" id="a7s-save-movie" href="${media.wideVideo}" download="next-stop.mp4">${sym('download')}<span>${f.download}</span></a>
          </div>
          <button type="button" class="a7s-primary" data-case-copy="a7s-case-prompt" data-case-index="0">${sym('copy')}<span>${c.buildOneBtn}</span></button>
        </div>
      </section>

      <section class="a7s-output" id="panel-offer" role="tabpanel" aria-labelledby="t-offer" hidden>
        <div class="a7s-outputhead">
          <div><span class="a7s-mini">${o.mini}</span><h3>${o.title}</h3></div>
          <button type="button" class="a7s-textbtn" id="a7s-preview">${sym('eye')}<span>${o.previewBtn}</span></button>
        </div>
        <div class="a7s-budget">
          <span>${o.budgetLabel} <strong>$2,000</strong></span>
          <div class="a7s-switch" aria-label="${o.presetsAria}" role="group">
            <button type="button" id="a7s-all" aria-pressed="true">${o.presetAll}</button>
            <button type="button" id="a7s-limited" aria-pressed="false">${o.presetLimited}</button>
          </div>
        </div>
        <div class="a7s-rows" id="a7s-rights">
          ${o.rights
            .map(([name, note], i) => {
              const inner = `<span>${name}<small>${note}</small></span><b>${initialCost(rightPrices[i])}</b>`
              return i
                ? `<label><input type="checkbox" checked data-right="${i}">${inner}</label>`
                : `<div><span class="a7s-fixed" aria-label="${o.fixedAria}">✓</span>${inner}</div>`
            })
            .join('')}
        </div>
        <div class="a7s-totals">
          <span>${o.quoteTotalLabel} <strong id="a7s-amount">${initialCost(initialTotal)}</strong></span>
          <span id="a7s-diff" role="status">${o.overBudget.replace('{diff}', initialCost(initialTotal - 2000))}</span>
        </div>
        <p id="a7s-comment">${o.commentOver}</p>
        <div class="a7s-reply">
          <div>
            <h4>${sym('mail')}<span>${o.replyTitle}</span></h4>
            <button type="button" data-case-copy="a7s-draft">${sym('copy')}<span>${o.copyReply}</span></button>
          </div>
          <p id="a7s-draft">${initialOfferDraft}</p>
        </div>
        <div class="a7s-export">
          <div class="a7s-export-meta">
            <span>${o.exportHint}</span>
            <button type="button" class="a7s-export-link" id="a7s-export-offer">${sym('download')}<span>${o.exportBtn}</span></button>
          </div>
          <button type="button" class="a7s-primary" data-case-copy="a7s-case-prompt" data-case-index="1">${sym('copy')}<span>${c.buildOneBtn}</span></button>
        </div>
      </section>

      <section class="a7s-output" id="panel-books" role="tabpanel" aria-labelledby="t-books" hidden>
        <div class="a7s-outputhead">
          <div><span class="a7s-mini">${b.mini}</span><h3>${b.title}</h3></div>
          <span class="a7s-currency">${b.period}</span>
        </div>
        <div class="a7s-metrics">
          <div><span>${b.metrics[0]}</span><b>48,640</b></div>
          <div><span>${b.metrics[1]}</span><b>40,000</b></div>
          <div><span>${b.metrics[2]}</span><b>8,640</b></div>
        </div>
        <div id="a7s-filters" role="group" aria-label="${b.filtersAria}">
          ${[
            [1, '6,400'],
            [2, '1,800'],
            [3, '440'],
          ]
            .map(([k, val]) => `<button type="button" data-filter="${k}" aria-pressed="false"><span>${b.kinds[k]}</span><b>${val}</b>${sym('go')}</button>`)
            .join('')}
        </div>
        <div class="a7s-booknav" role="group" id="a7s-pages" aria-label="${b.pagesAria}">
          ${b.pages.map((label, i) => `<button type="button" data-page="${i}" aria-pressed="${i === 0}">${label}</button>`).join('')}
        </div>
        <div id="a7s-ledger-title"><b>${b.summaryTitle.replace('{n}', '4')}</b><small>${b.clickOrderHint}</small></div>
        <div id="a7s-grid" tabindex="0" role="region" aria-label="${b.gridAria}" data-sheet="0"></div>
        <div id="a7s-proof" aria-live="polite"><b>${b.sheetHints[0][0]}</b>${b.sheetHints[0][1]}</div>
        <div class="a7s-export">
          <div class="a7s-export-meta">
            <span>${b.exportHint}</span>
            <a class="a7s-export-link" id="a7s-save-books" href="${media.workbook}" download="${b.downloadFile}">${sym('download')}<span>${b.exportBtn}</span></a>
          </div>
          <button type="button" class="a7s-primary" data-case-copy="a7s-case-prompt" data-case-index="2">${sym('copy')}<span>${c.buildOneBtn}</span></button>
        </div>
      </section>
    </div>

    <aside class="a7s-analysis">
      <div>${sym('chart')}<span>${c.analysisTitle}</span></div>
      <p id="a7s-case-question">${c.analysisPrefix}${first.question}</p>
    </aside>

    <div class="a7s-boundary">
      ${c.boundary.map(([heading, body]) => `<div><h3>${heading}</h3><p>${body}</p></div>`).join('')}
    </div>

    <p class="a7s-fineprint">${c.fineprint}</p>

    <dialog id="a7s-offer-preview" aria-label="${o.previewDialogAria}">
      <div class="a7s-dialog-bar">
        <span>${o.previewBtn}</span>
        <button type="button" id="a7s-preview-close" aria-label="${o.previewCloseAria}">${sym('close')}</button>
      </div>
      <div class="a7s-preview-sheet" id="a7s-preview-body"></div>
    </dialog>
    <div id="a7s-toast" role="status" aria-live="polite"></div>
  </section>`
}

function ledger(l, name) {
  const receipts = l.cases.map((item, i) => {
    const entries = [10, ...changes[i]]
    const balance = entries.reduce((sum, x) => sum + x)
    const rows = [l.pack, item.debit, item.result].map((label, j) => {
      const amount = entries[j]
      return `<div class="line"><span>${label}</span><strong>${amount > 0 ? '+' : ''}${String(amount).replace('-', '−')}</strong></div>`
    })
    return `<div class="receipt"${i ? ' hidden' : ''}>
      <div class="slip"><header class="row"><h3>${name}</h3><small>${l.note}</small></header>
        ${rows.join('')}
        <div class="line total"><span class="stamp">${item.stamp}</span><span>${l.balance.replace('{n}', `<strong>${balance}</strong>`)}</span></div>
      </div>
      <p>${item.detail}</p>
    </div>`
  })
  return `<section id="ledger" tabindex="-1" class="sheet section split">
    <div class="story">${kicker(2, l.kicker)}
      <h2>${l.first}<br>${l.second}</h2>
      <p>${l.story}</p><p><b>${l.where}</b></p><p>${l.lookup}</p>
      ${options(
        'case',
        l.label,
        l.cases.map((c) => c.name),
      )}
    </div>
    <div aria-live="polite">${receipts.join('')}</div>
  </section>`
}

function numbers(n, media) {
  const rows = counts.map(
    (row, i) =>
      `<tr><th scope="row">${n.rows[i]}</th>${row
        .map(
          (count, j) =>
            `<td><span class="num"><span data-count="${count}" data-share="${(100 * count) / counts[0][j]}%">${count}</span>${i === 3 && j === 1 ? circle : ''}</span></td>`,
        )
        .join('')}</tr>`,
  )
  return `<section id="numbers" tabindex="-1" class="sheet section">
    <div id="insights" class="split">
      <div class="story">${kicker(3, n.kicker)}
        <h2>${n.first}<br>${n.second}</h2>
        <p>${n.sources}</p><p>${n.buyers}<b>${n.split}</b></p><p>${n.question}</p>
        <button type="button" class="linkbtn" id="testBtn" aria-expanded="false" aria-controls="experiment">${n.expand} ↓</button>
      </div>
      <div class="chart">
        <div class="row"><b>${n.week}</b>${options('unit', n.unit, [n.people, n.share])}</div>
        <table class="data" aria-label="${n.example}"><thead><tr>${[n.action, n.search, n.group].map((head) => `<th scope="col">${head}</th>`).join('')}</tr></thead>
          <tbody aria-live="polite">${rows.join('')}</tbody>
        </table>
        <small class="note" id="metricNote">${n.countNote}</small><small class="note">${n.example}</small>
      </div>
    </div>
    <div id="experiment" hidden tabindex="-1">
      <div class="story"><h3>${n.title}</h3><p>${n.doubt}</p><p>${n.idea}</p><p>${n.check}</p>
        <a class="inline" href="#start" data-prompt="3">${n.use} ↘</a>
      </div>
      <div class="comparison">
        <figure><img src="${media.shots[0]}" alt="" width="480" height="270" loading="lazy"><figcaption>${n.before}</figcaption></figure>
        <figure><img src="${media.shots[3]}" alt="" width="480" height="270" loading="lazy"><figcaption>${n.after}</figcaption></figure>
      </div>
    </div>
  </section>`
}

function raphaelNote(copy, portrait) {
  const link = `<a href="${raphaelUrl}" target="_blank" rel="noopener noreferrer">Raphael AI</a>`
  const monthly = copy.monthly.replace('{users}', `<span>${copy.users}</span>`).replace('Raphael AI', link)
  return `<aside id="raphael" class="sheet" aria-labelledby="raphael-monthly">
    <div class="portrait"><img src="${portrait}" alt="" width="56" height="56" loading="lazy"></div>
    <p id="raphael-monthly">${monthly}</p>
    <p>${copy.architecture}</p>
  </aside>`
}

function capabilities(m) {
  return `<section class="sheet section" id="menu" tabindex="-1">
    <div id="matrix">${kicker(7, m.kicker)}<h2>${m.title}</h2>
      <div class="intro story"><p>${m.more}</p><p>${m.answer}</p></div>
      <div class="moduleHead">${options('filter', m.label, m.filters, 3)}<span class="note">${m.hint}</span></div>
      <div class="aside" id="plan" aria-live="polite">${m.plans[3]}</div>
      <div class="index">${m.items.map(([title, body], i) => `<details><summary><small>${String(i + 1).padStart(2, '0')}</small>${title}</summary><p>${body}</p></details>`).join('')}</div>
      <details class="technical" id="stack"><summary>${m.stackTitle}</summary>
        <dl>${m.stack.map(([title, body], i) => `<div><dt>${title}</dt><dd><b>${technologies[i]}</b><p>${body}</p></dd></div>`).join('')}</dl>
      </details>
    </div>
  </section>`
}

function questions(f) {
  const anchors = { 2: 'deploy', 3: 'product', 6: 'interfaces', 9: 'license' }
  return `<section class="sheet section questions" id="faq" tabindex="-1">
    <div id="access">${kicker(8, f.kicker)}<h2>${f.title}</h2></div>
    <div>${f.items.map(([q, a], i) => `<details${anchors[i] ? ` id="${anchors[i]}"` : ''}><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>`
}

export function renderHome(t, icon, prompt, raphaelPortrait, caseMedia, a7sHref) {
  const { hero: h, start, guide, controls } = t
  const safeA7sHref = a7sHref.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  const leadThird = h.lead[2].replace(
    'A7s Analytics',
    `<a class="a7s-inline-brand" href="${safeA7sHref}" target="_blank" rel="noopener">A7s Analytics</a>`,
  )
  function command(id) {
    return `<div class="a7s-cmd-box">
      <div class="a7s-cmd-say" id="${id}">${prompt}</div>
      <button type="button" class="a7s-btn-ink" data-copy="${id}">${icon('copy')}<span>${guide.copyBtn}</span></button>
    </div>
    <div class="feedback sr" role="status"></div>`
  }
  return `${caseIconDefs}
    <section class="a7s-wrap a7s-hero" id="home">
      <div class="a7s-hero-over">${h.eyebrow}<i class="a7s-license-sep"></i><a href="#license" class="a7s-license-link">${h.license}</a></div>
      <h1><span class="a7s-phrase">${h.first.trimEnd()}</span>${h.first.endsWith(' ') ? ' ' : ''}<span class="a7s-phrase">${h.second}<em>${h.accent}</em></span></h1>
      <p class="a7s-hero-lead"><span>${h.lead[0]}</span><span>${h.lead[1]}</span><br>${leadThird}</p>
      <div class="a7s-wish-wrap">${command('heroPrompt')}
        <div class="a7s-hero-hints"><span>Codex　Orca　Claude Code　Antigravity</span><a href="#start">${controls.more} ↓</a></div>
      </div>
    </section>
    ${threeCases(t.cases, caseMedia)}
    ${ledger(t.ledger, t.cases.products[0].product)}
    ${numbers(t.numbers, caseMedia)}
    ${raphaelNote(t.raphael, raphaelPortrait)}
    ${renderEngineering(t.engineering, kicker)}
    ${capabilities(t.menu)}
    ${questions(t.faq)}
    <section class="closing section sheet" id="start">
      <h2>${start.title}</h2>
      ${options('prompt', start.label, start.tabs)}
      <div class="a7s-wish-wrap">${command('command')}</div>
    </section>
    ${renderSponsors(t.sponsors)}`
}
