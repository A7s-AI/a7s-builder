import { repo } from './locales.mjs'

const source = path => repo + '/blob/main/' + path
const sql = 'modules/commerce/commerce/migrations/0008_consistency_and_hardening.sql'
const references = [
  sql + '#L335',
  'modules/commerce/src/commerce/billing.ts#L308',
  'modules/commerce/src/commerce/worker.ts#L236',
  'template/src/media/service.ts',
  sql + '#L615',
  'template/src/media/entry.ts#L24',
]
const commerce = 'modules/commerce/src/commerce/'
const details = [
  [['starter_allocate_task', sql + '#L335'], ['starter_finish_task', sql + '#L361']],
  [['Waffo', commerce + 'providers/waffo.ts#L95'], ['Dodo / Stripe', commerce + 'providers/http.ts#L38'], ['starter_reclaim_batch', sql + '#L387']],
  [['Google OAuth · PKCE / JWKS', commerce + 'google.ts'], ['One Tap', 'modules/commerce/commerce/google-one-tap.md'], ['PBKDF2 · 100,000', commerce + 'password.ts#L11'], ['Turnstile · 10 s', 'template/src/turnstile.ts#L101']],
  [['callback', 'template/src/media/service.ts#L287'], ['revision', 'template/src/media/store.ts#L90'], ['Range', 'template/src/media/service.ts#L262']],
  [['audit_log_immutable', sql + '#L618'], ['starter_environment', 'template/scripts/resources.mjs#L89']],
  [['MCP · 2025-11-25', 'template/src/media/rpc.ts#L6'], ['media_api / mcp', 'template/src/rate-limit.ts#L57'], ['taskKey', 'template/src/media/service.ts#L174']],
]
const seams = [
  ['ProviderRegistry', 'template/src/media/ai/registry.ts'],
  ['PaymentAdapter', 'modules/commerce/src/commerce/providers/index.ts'],
  ['MailProvider', 'modules/commerce/src/commerce/mail/types.ts'],
  ['SandboxExecutor', 'modules/sandbox/src/sandbox/contracts.ts'],
]
const folders = ['template/', 'modules/commerce/', 'modules/marketing/', 'modules/sandbox/']
const commands = ['lint', 'typecheck', 'test:commerce', 'deploy:check', 'deploy']
const products = [
  ['A7s Builder', repo],
  ['Supastarter', 'https://supastarter.dev/'],
  ['MakerKit', 'https://makerkit.dev/pricing'],
  ['TurboStarter', 'https://www.turbostarter.dev/pricing'],
  ['ShipAny', 'https://shipany.ai/pricing'],
  ['ShipFast', 'https://shipfa.st/'],
]
const maker = 'https://makerkit.dev/docs/'
const ship = 'https://shipany.ai/'
const turbo = 'https://www.turbostarter.dev/'
const docs = [
  [source('LICENSE')],
  [source('template/cloudflare.md'), null, maker + 'void-cloudflare/installation/overview', null, ship + 'docs/shipany-tanstack'],
  [source('START.md'), 'https://supastarter.dev/docs/tanstack-start/codebase/local-development',
    maker + 'void-cloudflare/installation/overview', turbo + 'edge/docs/installation/development',
    ship + 'docs/shipany-tanstack/quick-start', 'https://shipfa.st/docs'],
  [source(sql + '#L335'), null, maker + 'next-supabase-turbo/billing/overview', turbo + 'docs/web/billing/credits', ship + 'updates'],
  [source('modules/commerce/commerce/setup.md'), null, maker + 'next-supabase-turbo/billing/overview', null, ship + 'docs/shipany-tanstack'],
  [source('template/src/media/rpc.ts'), 'https://supastarter.dev/docs/nextjs/ai/chatbot', maker + 'void-cloudflare/mcp-server/overview', null, ship + 'updates'],
  [source('guides/growth.md'), null, maker + 'next-supabase-turbo/analytics', null, ship + 'updates', 'https://shipfa.st/docs/features/analytics'],
]
const link = (url, label) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}<span aria-hidden="true">&nbsp;↗</span></a>`

// Keep the same facts in the two README tables and the localized website.
export function comparison(t) {
  const p = t.prices
  const rows = [
    [p[0], '$249–$1,499', p[1], p[2], p[3], p[4]],
    ['Workers · D1 · R2 · Queues · Containers (cf CLI)', 'Next.js / TanStack Start', 'Void · Workers + PostgreSQL', 'Edge · Workers / D1 / R2 / Queues', 'TanStack · Workers + D1', 'Next.js'],
    [...t.local, 'SQLite (TanStack)', '.env.local'],
    [...t.credits, t.unknown],
    ['Waffo Pancake / Dodo Payments / Stripe', 'Stripe / Polar / Creem / Dodo', 'Next.js + Supabase · Stripe / Lemon Squeezy', 'Core · Stripe / Polar / Dodo', 'TanStack · Stripe / Creem / Alipay / WeChat Pay', 'Stripe / Lemon Squeezy'],
    [...t.media, t.unknown],
    [...t.growth, 'PostHog / Google Analytics', 'Plausible / PostHog', t.funnel, 'DataFast'],
  ]
  return { products, docs, rows }
}

function comparisonCell(cell, url, makerMcp) {
  if (!url) return cell
  if (!makerMcp) return link(url, cell)
  // Link the documentation by product name. The endpoint is a copyable example only.
  return cell.replace('/api/mcp', '<code>&#47;api/mcp</code>').replace('Void', link(url, 'Void'))
}

function table(t) {
  const { rows } = comparison(t)
  return `<div class="a7s-scroll" role="region" tabindex="0" aria-labelledby="compare-title" aria-describedby="scroll-help">
    <table aria-label="${t.compare}">
      <thead><tr><th scope="col">${t.dimension}</th>${products.map(([name, url]) => `<th scope="col">${link(url, name)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((row, i) => `<tr><th scope="row">${t.dimensions[i]}</th>${row.map((cell, j) =>
        `<td>${comparisonCell(cell, docs[i][j], i === 5 && j === 2)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>
  </div>`
}

export function renderEngineering(t, kicker) {
  return `<ul class="sheet a7s-facts">${t.facts.map(f => `<li>${f}</li>`).join('')}</ul>
  <section class="sheet section a7s-engineering" id="architecture" aria-labelledby="architecture-title" tabindex="-1">
    ${kicker(4, t.nav)}<h2 id="architecture-title">${t.title}</h2>
    <p class="a7s-deck">${t.subtitle}</p>
    ${t.cases.map(([name, risk, guard], i) => `<article class="a7s-case-study">
      <h3>${link(source(references[i]), name)}</h3>
      <div><small>${t.risk}</small><p>${risk}</p></div>
      <div><small>${t.guard}</small><p>${i === 5 ? guard.replace('/api/v1/media/*', '<code>&#47;api/v1/media/*</code>') : guard}</p>
        <div class="a7s-references">${details[i].map(([name,path]) => link(source(path),name)).join('')}</div></div>
    </article>`).join('')}
  </section>
  <section class="sheet section a7s-engineering" id="source" aria-labelledby="source-title">
    ${kicker(5, t.source)}<h2 id="source-title">${t.sourceTitle}</h2>
    <dl class="a7s-metrics">${['37 / 26', '50+', '4', '$0'].map((number,i) =>
      `<div><dt>${t.metrics[i]}</dt><dd>${number}</dd></div>`).join('')}</dl>
    <p class="a7s-inventory">${link(source('START.md?plain=1#L1113'), t.inventory)}</p>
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
        <div class="a7s-checks"><h3>${t.gates}</h3><ol>${commands.map((command,i) =>
          `<li><code>pnpm run ${command}</code><span>${t.steps[i]}</span></li>`).join('')}</ol></div>
        <p>${t.boundary}</p>
      </div>
    </div>
  </section>
  <section class="sheet section a7s-engineering" id="comparison" aria-labelledby="compare-title">
    ${kicker(6, t.compare)}<h2 id="compare-title">${t.compareTitle}</h2>
    <p><time datetime="2026-12-17">2026-12-17</time> · ${t.snapshot}</p>
    <p id="scroll-help"><span aria-hidden="true">↔</span> ${t.scroll}</p>
    ${table(t)}
    <p class="a7s-terms">${t.terms}</p>
    <div class="split">
      <div><h3>${t.fit}</h3><p>${t.best}</p><p>${link('https://developers.cloudflare.com/workers/platform/pricing/', 'Workers Paid')} ${t.cost}</p></div>
      <div><h3>${t.other}</h3><p>${t.avoid}</p></div>
    </div>
  </section>`
}
