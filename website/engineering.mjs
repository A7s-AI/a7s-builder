import { repo } from './locales.mjs'

export const SCHEMA_INVENTORY = Object.freeze({
  commerceTables: 67,
  triggers: 39,
  creditTriggers: 5,
  sqlTables: 72,
  totalTables: 73,
  views: 1,
})

const source = path => repo + '/blob/main/' + path
const sql = 'modules/commerce/commerce/migrations/0008_consistency_and_hardening.sql'
const references = [
  [sql, ['starter_allocate_task', 'starter_finish_task']],
  ['modules/commerce/src/commerce/billing.ts', ['Waffo Pancake', 'Dodo / Stripe', 'starter_reclaim_batch']],
  ['modules/commerce/src/commerce/worker.ts', ['Google OAuth · PKCE / JWKS', 'One Tap', 'PBKDF2 · 100,000', 'Turnstile · 10 s']],
  ['template/src/media/service.ts', ['callback', 'revision', 'Range']],
  [sql, ['audit_log_immutable']],
  ['template/src/media/entry.ts', ['MCP · 2025-11-25', 'media_api / mcp']],
]
const seams = [
  ['ProviderRegistry', 'template/src/media/ai/registry.ts'],
  ['PaymentAdapter', 'modules/commerce/src/commerce/providers/index.ts'],
  ['MailProvider', 'modules/commerce/src/commerce/mail/types.ts'],
  ['SandboxExecutor', 'modules/sandbox/src/sandbox/contracts.ts'],
]
const folders = ['template/', 'modules/commerce/', 'modules/marketing/', 'modules/sandbox/']
const commands = ['lint', 'typecheck', 'test:commerce', 'deploy:check', 'deploy']
const products = ['A7s Builder', 'Supastarter', 'MakerKit', 'TurboStarter', 'ShipAny', 'ShipFast']
const link = (url, label) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`

// Keep the same facts in the two README tables and the localized website.
export function comparison(t) {
  const plans = ['Solo / Startup / Agency', 'Pro / Teams', 'Core / AI / Edge', 'TanStack / Premium', 'Starter / All-in']
  const rows = [
    [t.facts[0], ...plans.map(plan => `${t.commercial} · ${plan}`)],
    ['Workers · D1 · R2 · Queues · Containers (cf CLI)', 'Next.js / TanStack Start', 'Void · Workers + PostgreSQL', 'Edge · Workers / D1 / R2 / Queues', 'TanStack · Workers + D1', 'Next.js'],
    [...t.local, 'SQLite (TanStack)', '.env.local'],
    t.credits,
    ['Waffo Pancake / Dodo Payments / Stripe', 'Stripe / Polar / Creem / Dodo', 'Next.js + Supabase · Stripe / Lemon Squeezy', 'Core · Stripe / Polar / Dodo', 'TanStack · Stripe / Creem / Alipay / WeChat Pay', 'Stripe / Lemon Squeezy'],
    t.media,
    [...t.growth, 'PostHog / Google Analytics', 'Plausible / PostHog', 'DataAny', 'DataFast'],
  ]
  return { products, rows }
}

// One table for both layouts. Native radios work with keyboard, touch and no script.
function table(t) {
  const { rows } = comparison(t)
  return `<fieldset class="settings a7s-picker">
    <legend class="sr">${t.compareTitle}</legend>
    ${products.slice(1).map((name, i) =>
      `<label><input type="radio" name="starter" value="${name}" aria-controls="starters"${i === 0 ? ' checked' : ''}><span>${name}</span></label>`).join('')}
  </fieldset>
  <table id="starters" aria-label="${t.compare}">
    <thead><tr><th scope="col">${t.dimension}</th>${products.map((name, i) =>
      `<th scope="col" id="starter-${i}">${name}${i === 0 ? `<small>${t.badge}</small>` : ''}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row, i) => `<tr><th scope="row" id="dimension-${i}">${t.dimensions[i]}</th>${row.map((cell, j) =>
      `<td headers="dimension-${i} starter-${j}">${cell.replace('/api/mcp', '<code>&#47;api/mcp</code>')}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>`
}

function safeguards(text) {
  return text.replace(/409 scope_changed|starter_environment|POST \/mcp|taskKey|\/api\/v1\/media\/\*/g,
    token => token.startsWith('/') ? '<code>&#47;api/v1/media/*</code>' : `<span class="a7s-token">${token}</span>`)
}

export function renderEngineering(t, kicker) {
  return `<ul class="sheet a7s-facts">${t.facts.map(f => `<li>${f}</li>`).join('')}</ul>
  <section class="sheet section a7s-engineering" id="architecture" aria-labelledby="architecture-title" tabindex="-1">
    ${kicker(4, t.nav)}<h2 id="architecture-title">${t.title}</h2>
    <p class="a7s-deck">${t.subtitle}</p>
    <details class="a7s-fold" id="architecture-details">
      <summary>${t.expandArch}</summary>
      <div class="a7s-fold-body">
        <div class="a7s-case-head" aria-hidden="true"><span>${t.scenario}</span><span>${t.risk}</span><span>${t.guard}</span></div>
        ${t.cases.map(([name, risk, guard], i) => `<article class="a7s-case-study">
          <h3><i aria-hidden="true">${String(i + 1).padStart(2, '0')}</i>${name}</h3>
          <div><small>${t.risk}</small><p>${risk}</p></div>
          <div><small>${t.guard}</small><p>${safeguards(guard)}</p>
            <div class="a7s-references">${references[i][1].map(label => `<span class="a7s-token">${label}</span>`).join('')}
              <a href="${source(references[i][0])}" target="_blank" rel="noopener noreferrer" aria-label="${t.code} · ${name}">${t.code} ↗</a>
            </div>
          </div>
        </article>`).join('')}
      </div>
    </details>
  </section>
  <section class="sheet section a7s-engineering" id="source" tabindex="-1" aria-labelledby="source-title">
    ${kicker(5, t.source)}<h2 id="source-title">${t.sourceTitle}</h2>
    <dl class="a7s-metrics">${[`${SCHEMA_INVENTORY.commerceTables} / ${SCHEMA_INVENTORY.triggers}`, '50+', '4', '$0'].map((number,i) =>
      `<div><dt>${t.metrics[i]}</dt><dd>${number}</dd></div>`).join('')}</dl>
    <p class="a7s-inventory">${t.inventory}</p>
    <details class="a7s-fold" id="source-details">
      <summary>${t.expandSource}</summary>
      <div class="a7s-fold-body">
        <div class="split">
          <div><h3>${t.modules}</h3>
            <dl class="a7s-files">${folders.map((path,i) => `<div><dt>${link(repo + '/tree/main/' + path, path)}</dt><dd>${t.folders[i]}</dd></div>`).join('')}</dl>
            <p>${t.add}</p>
            <h3>${t.interfaces}</h3>
            <dl class="a7s-files">${seams.map(([name,path],i) => `<div><dt>${link(source(path), name)}</dt><dd>${t.adapters[i]}</dd></div>`).join('')}</dl>
          </div>
          <div><h3>${t.rules}</h3>
            <p>${['START.md', 'template/AGENTS.md', 'template/CLAUDE.md'].map(path => link(source(path), path.split('/').pop())).join(' · ')}</p>
            <p>${t.instructions}</p>
            <div class="a7s-checks">
              <div class="a7s-check-head"><h3>${t.gates}</h3><button type="button" hidden>${t.copyAll}</button></div>
              <p class="a7s-warning">${t.warning}</p>
              <p role="status"></p>
              <pre tabindex="0" hidden></pre>
              <ol>${commands.map((command,i) =>
                `<li><i aria-hidden="true">✓</i><code>pnpm run ${command}</code><span>${t.steps[i]}</span></li>`).join('')}</ol></div>
            <p>${t.boundary}</p>
          </div>
        </div>
      </div>
    </details>
  </section>
  <section class="sheet section a7s-engineering" id="comparison" tabindex="-1" aria-labelledby="compare-title">
    ${kicker(6, t.compare)}<h2 id="compare-title">${t.compareTitle}</h2>
    ${table(t)}
    <p class="a7s-terms">${t.snapshot}</p>
  </section>`
}
