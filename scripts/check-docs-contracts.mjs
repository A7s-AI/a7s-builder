#!/usr/bin/env node
/**
 * A7s Builder v1.4.0 Docs Contract & Drift-Prevention Gate (zero dependencies).
 *
 * Enforces 8 hard invariants:
 * 1. Frontmatter completeness and byte-identical structural fields across 8 locales
 * 2. Balanced fenced code blocks across every Markdown file
 * 3. Brand, forbidden-term, zero-UTM, and Chinese anti-AI-tone guards
 * 4. 8-locale key and placeholder symmetry for website/docs-ui/*.mjs
 * 5. Real START.md anchor and link verification
 * 6. Cross-check of routes, env_vars, and commands against real repository files
 * 7. Size budgets (docs.js gzip, llms*.txt, search-<lang>.json, SVGs, WebP/PNG)
 * 8. scripts/create.mjs isolation (zero docs/ leakage into generated projects)
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { gzipSync } from 'node:zlib'
import {
  assertBalancedFences,
  parseFrontmatter,
  parseMarkdownDocument,
  stripInlineSyntax,
} from './lib/gfm-markdown.mjs'
import { auditDocsUpdatedVersions } from './lib/docs-version-audit.mjs'

export const DOC_LOCALES = Object.freeze(['en', 'zh', 'ja', 'ko', 'de', 'es', 'fr', 'pt'])
export const STRUCTURAL_FIELDS = Object.freeze([
  'slug',
  'order',
  'group',
  'since',
  'updated',
  'install',
  'verify',
  'routes',
  'env_vars',
  'commands',
  'hero_image',
  'hero_dark_image',
  'diagram',
  'start_anchor',
  'prev',
  'next',
])
export const LOCALIZED_FIELDS = Object.freeze(['title', 'nav_label', 'summary', 'hero_alt'])
export const VALID_GROUPS = new Set(['start', 'core', 'ai_runtime', 'ops'])

const GLOBAL_FORBIDDEN_CI_RE =
  /A7s\.ai 统计|\bwrangler\b|wrangler\.toml|wrangler\.jsonc|\bCursor\b|AI Gateway|launch\.a7s\.ai|Daybreak|supastarter\.dev|makerkit\.dev|turbostarter\.dev|shipany\.ai|shipfa\.st|inspired by|referenced from|参考了|借鉴自|对标/i
const CASE_SENSITIVE_FORBIDDEN_RE = /\ba7S\b/
const ZH_FORBIDDEN_RE =
  /自愿接入|由你决定是否接入|领域编排|防重积分账本|预制交互样例|合并请求|站点地图|模型密钥|用户来信|分享贴|，“|的委托|——|A7s\.ai 统计|\ba7S\b/
const UTM_RE = /utm_[a-z]+=/i
const PLACEHOLDER_ALT_RE = /^(?:img|image|screenshot|todo|tbd|placeholder)$/i

export const BUDGETS = Object.freeze({
  docsJsGzipBytes: 8 * 1024,
  docsSearchJsGzipBytes: 6 * 1024,
  llmsIndexBytes: 6 * 1024,
  llmsIndexMaxLines: 79,
  llmsFullBytes: 180 * 1024,
  searchJsonGzipBytes: 20 * 1024,
  diagramSvgBytes: 15 * 1024,
  assetWebpBytes: 180 * 1024,
  assetPngBytes: 320 * 1024,
})

function flattenStrings(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'string') out[key] = v
    else if (v && typeof v === 'object' && !Array.isArray(v)) flattenStrings(v, key, out)
    else throw new Error(`Unexpected non-string value in docs-ui at "${key}"`)
  }
  return out
}

function placeholders(str) {
  return [...String(str).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join(',')
}

function stripCodeAndUrls(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`]+`/g, ' ')
    .replace(/https?:\/\/[^\s)]+/g, ' ')
}

function collectAnchors(markdown) {
  const anchors = new Set()
  const seen = new Map()
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = line.trimStart()
    if (!inFence) {
      const m = trimmed.match(/^(`{3,}|~{3,})/)
      if (m) {
        inFence = true
        fenceChar = m[1][0]
        fenceLen = m[1].length
        continue
      }
      const h = /^#{1,6}\s+(.+)$/.exec(trimmed)
      if (h) {
        // Match GitHub/GFM heading anchors (no 64-char truncation) per START.md and site.test.mjs.
        const base = stripInlineSyntax(h[1])
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s-]/gu, '')
          .trim()
          .replace(/\s+/g, '-')
          .replace(/-+/g, '-') || 'section'
        const count = seen.get(base) ?? 0
        seen.set(base, count + 1)
        anchors.add('#' + (count === 0 ? base : `${base}-${count + 1}`))
      }
    } else if (new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`).test(trimmed)) {
      inFence = false
    }
  }
  return anchors
}

function listFiles(dir) {
  if (!existsSync(dir)) return []
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const abs = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listFiles(abs))
    else if (entry.isFile()) out.push(abs)
  }
  return out
}

function checkForbiddenCopy(text, label, lang, errors) {
  const match = GLOBAL_FORBIDDEN_CI_RE.exec(text) ?? CASE_SENSITIVE_FORBIDDEN_RE.exec(text)
  if (match) errors.push(`[forbidden] ${label} contains disallowed term "${match[0]}"`)
  if (UTM_RE.test(text)) errors.push(`[utm] ${label} must not contain utm_* parameters`)
  const prose = stripCodeAndUrls(text)
  if (/(?<!A7s )(?<![A-Za-z0-9_.-])Builder\b/.test(prose)) {
    errors.push(`[brand] ${label} contains standalone "Builder" without "A7s " prefix`)
  }
  if (lang === 'zh') {
    const zhMatch = ZH_FORBIDDEN_RE.exec(text)
    if (zhMatch) errors.push(`[zh-tone] ${label} contains disallowed Chinese AI-tone phrase "${zhMatch[0]}"`)
  } else if (lang !== 'ja' && /\p{Script=Han}/u.test(prose)) {
    errors.push(`[locale-leak] ${label} contains Han characters outside zh/ja`)
  }
}

function checkSetup(text, label, manager, errors) {
  if (/\bdeploy(?::check)?[ \t]+--(?=\s|$)/m.test(text)) {
    errors.push(`[deploy] ${label} passes an extra argument separator`)
  }
  if ((label.includes('getting-started') || text.includes('corepack enable')) && !text.includes(`npm install -g ${manager}`)) {
    errors.push(`[pnpm] ${label} needs the fallback installer for machines without Corepack`)
  }
}

function checkStarterFacts(root, start, errors) {
  const catalog = JSON.parse(readFileSync(join(root, 'template/scripts/design-catalog.json'), 'utf8'))
  const presets = readdirSync(join(root, 'template/scripts/design-curated'), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  if (catalog.total !== catalog.items.length || !isDeepStrictEqual([...catalog.curatedSlugs].sort(), presets)) {
    errors.push('[design] catalog totals and curated directories must agree')
  }
  const slugs = catalog.curatedSlugs.map(slug => '`' + slug + '`').join(', ')
  const union = [...catalog.curatedSlugs, 'design-md', 'editorial-paper'].map(slug => "'" + slug + "'").join(' | ')
  if (!start.includes(`${presets.length} offline MIT curated systems (${slugs})`) ||
      !start.includes(`${catalog.items.length} catalog entries`) || !start.includes('preset?: ' + union)) {
    errors.push('[design] refresh the START.md offline presets, catalog size and preset type')
  }
  for (const match of start.matchAll(/\b(\d+)(?:-entry `DESIGN.md`| (?:catalog (?:entries|design systems)|categorized design systems|offline MIT|Offline-Ready Curated|built-in MIT curated|curated (?:MIT|design languages)))/g)) {
    const count = /entry|catalog|categorized/.test(match[0]) ? catalog.items.length : presets.length
    if (Number(match[1]) !== count) errors.push(`[design] START.md: stale count in "${match[0]}"`)
  }
  const migrations = readdirSync(join(root, 'modules/commerce/commerce/migrations')).filter(name => /^\d{4}_.*\.sql$/.test(name)).sort()
  const range = '0001..' + migrations.at(-1).slice(0, 4)
  for (const file of ['AGENTS.md', 'template/AGENTS.md']) {
    const text = readFileSync(join(root, file), 'utf8')
    if (!text.includes(range) || [...text.matchAll(/0001\.\.\d{4}/g)].some(m => m[0] !== range)) {
      errors.push(`[migrations] ${file} should protect ${range}`)
    }
  }
}

function checkQuickStart(entries, plan, errors) {
  for (const { rel, body, frontmatter } of Object.values(entries)) {
    if (!frontmatter.hero_alt?.includes('/studio') || /\bv\d+\.\d+\.\d+\b/.test(body.split('## ')[0])) {
      errors.push(`[preview] ${rel} should describe /studio without pinning the walkthrough to a release`)
    }
    try {
      const sample = JSON.parse(body.match(/```json\s+([\s\S]*?)```/)?.[1])
      // The checkout revision varies. The name suffix is only drawn when the project is created.
      if (sample.project !== 'my-product-<random>' || !/^[a-f0-9]{40}$/.test(sample.source) ||
          !isDeepStrictEqual({ ...sample, project: plan.project, source: plan.source }, plan)) {
        errors.push(`[plan] ${rel} does not match the launch-assistant dry run`)
      }
    } catch {
      errors.push(`[plan] ${rel} needs a valid JSON example`)
    }
  }
}

export function measureMarkdownStructure(body, imageCount = 0) {
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0
  let h2Count = 0
  let tableRowCount = 0
  let codeFenceCount = 0
  for (const rawLine of body.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed)
    if (fenceMatch) {
      const ch = fenceMatch[1][0]
      const len = fenceMatch[1].length
      if (!inFence) {
        inFence = true
        fenceChar = ch
        fenceLen = len
        codeFenceCount += 1
      } else if (ch === fenceChar && len >= fenceLen && trimmed.slice(len).trim() === '') {
        inFence = false
        fenceChar = ''
        fenceLen = 0
      }
      continue
    }
    if (inFence) continue
    if (/^##\s+/.test(trimmed)) h2Count += 1
    if (/^\|.*\|$/.test(trimmed)) tableRowCount += 1
  }
  return { h2Count, tableRowCount, imageCount, codeFenceCount }
}

export async function checkDocsContracts({
  repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url))),
  checkPublic = existsSync(join(repoRoot, 'website', 'public', 'llms.txt')),
  checkCreateIsolation = true,
} = {}) {
  const errors = []
  const stats = { modules: 0, locales: DOC_LOCALES.length, docsJsGzipBytes: null, llmsBytes: null, llmsFullBytes: null, searchBudgets: {} }

  // Gate 4: 8-locale docs-ui symmetry
  const uiDir = join(repoRoot, 'website', 'docs-ui')
  const uiMaps = {}
  for (const lang of DOC_LOCALES) {
    const file = join(uiDir, `${lang}.mjs`)
    if (!existsSync(file)) {
      errors.push(`[docs-ui] Missing website/docs-ui/${lang}.mjs`)
      continue
    }
    const mod = (await import(pathToFileURL(file).href + `?v=${statSync(file).mtimeMs}`)).default
    uiMaps[lang] = flattenStrings(mod)
    checkForbiddenCopy(readFileSync(file, 'utf8').replace(/^export default /m, ''), `website/docs-ui/${lang}.mjs`, lang, errors)
  }
  if (uiMaps.en) {
    const enKeys = Object.keys(uiMaps.en).sort()
    for (const lang of DOC_LOCALES) {
      if (!uiMaps[lang]) continue
      const keys = Object.keys(uiMaps[lang]).sort()
      if (JSON.stringify(keys) !== JSON.stringify(enKeys)) {
        errors.push(`[docs-ui] Key mismatch between en and ${lang}`)
        continue
      }
      for (const k of enKeys) {
        if (!uiMaps[lang][k].trim()) errors.push(`[docs-ui] Empty string at ${lang}.${k}`)
        if (placeholders(uiMaps[lang][k]) !== placeholders(uiMaps.en[k])) {
          errors.push(`[docs-ui] Placeholder mismatch at ${lang}.${k}`)
        }
      }
    }
  }

  // Load real START.md anchors and command/route/env corpus
  const startPath = join(repoRoot, 'START.md')
  const startText = existsSync(startPath) ? readFileSync(startPath, 'utf8') : ''
  const startAnchors = collectAnchors(startText)
  const manager = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).packageManager
  checkSetup(startText, 'START.md', manager, errors)
  for (const rel of ['docs/INSTALLATION.md', 'docs/INSTALLATION.zh-CN.md']) {
    if (existsSync(join(repoRoot, rel))) checkSetup(readFileSync(join(repoRoot, rel), 'utf8'), rel, manager, errors)
  }

  const validCommands = new Set()
  for (const relPkg of ['package.json', 'template/package.json']) {
    const p = join(repoRoot, relPkg)
    if (!existsSync(p)) continue
    const pkg = JSON.parse(readFileSync(p, 'utf8'))
    for (const name of Object.keys(pkg.scripts ?? {})) validCommands.add(name)
  }

  const routeAndEnvCorpus = [startText]
  for (const dir of ['template/src', 'modules']) {
    for (const file of listFiles(join(repoRoot, dir))) {
      if (/\.(ts|tsx|mjs|js|json|sql)$/.test(file)) {
        routeAndEnvCorpus.push(readFileSync(file, 'utf8'))
      }
    }
  }
  const corpusText = routeAndEnvCorpus.join('\n')

  // Gate 1, 2, 3, 5, 6: Docs modules
  const modulesDir = join(repoRoot, 'docs', 'modules')
  const moduleDirs = existsSync(modulesDir)
    ? readdirSync(modulesDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
        .map((e) => e.name)
        .sort()
    : []
  stats.modules = moduleDirs.length
  const parsedModules = []
  const seenSlugs = new Set()

  for (const dirName of moduleDirs) {
    const dirAbs = join(modulesDir, dirName)
    const entries = {}
    for (const lang of DOC_LOCALES) {
      const fileAbs = join(dirAbs, `${lang}.md`)
      if (!existsSync(fileAbs)) {
        errors.push(`[locales] Missing ${lang}.md in docs/modules/${dirName}/`)
        continue
      }
      const raw = readFileSync(fileAbs, 'utf8')
      const rel = `docs/modules/${dirName}/${lang}.md`
      // Gate 2: balanced fences
      try {
        assertBalancedFences(raw, rel)
      } catch (err) {
        errors.push(`[fences] ${err.message}`)
        continue
      }
      // Gate 3: forbidden copy & zero utm_
      checkForbiddenCopy(raw, rel, lang, errors)
      checkSetup(raw, rel, manager, errors)

      const { frontmatter, body } = parseFrontmatter(raw)
      const parsed = parseMarkdownDocument(raw, { context: rel })
      entries[lang] = { frontmatter, body, parsed, rel }

      // Localized fields non-empty
      for (const field of LOCALIZED_FIELDS) {
        const val = frontmatter[field]
        if (typeof val !== 'string' || !val.trim()) {
          errors.push(`[frontmatter] ${rel} missing localized field "${field}"`)
        } else if (field === 'hero_alt' && PLACEHOLDER_ALT_RE.test(val.trim())) {
          errors.push(`[frontmatter] ${rel} has placeholder hero_alt "${val}"`)
        }
      }

      // Check inline markdown links
      for (const href of parsed.links) {
        if (UTM_RE.test(href)) errors.push(`[utm] ${rel} link contains utm_: ${href}`)
        if (href.startsWith('https://github.com/A7s-AI/a7s-builder/blob/main/')) {
          const [relTarget] = href.slice('https://github.com/A7s-AI/a7s-builder/blob/main/'.length).split('#')
          if (!existsSync(join(repoRoot, relTarget))) {
            errors.push(`[links] ${rel} broken GitHub blob link: ${relTarget}`)
          }
        } else if (href.startsWith('/docs/')) {
          // Verified after all slugs are collected below
        } else if (href.startsWith('https://') || href.startsWith('http://') || href.startsWith('#') || href.startsWith('/')) {
          // valid absolute or root-relative link
        } else {
          errors.push(`[links] ${rel} contains bare relative link: ${href}`)
        }
      }

      // Check asset references if present
      for (const img of parsed.images) {
        if (img.src.startsWith('/docs/diagrams/') || img.src.startsWith('/docs/assets/docs/')) {
          if (!existsSync(join(repoRoot, img.src.slice(1)))) {
            errors.push(`[assets] ${rel} missing image asset: ${img.src}`)
          }
        }
      }
    }

    const base = entries.en?.frontmatter
    if (!base) continue

    // Check required structural fields present on en and byte-identical on all other locales
    for (const field of STRUCTURAL_FIELDS) {
      if (!Object.hasOwn(base, field)) {
        errors.push(`[frontmatter] docs/modules/${dirName}/en.md missing structural field "${field}"`)
      }
    }
    const slug = base.slug
    if (typeof slug !== 'string' || !/^[a-z0-9-]+$/.test(slug)) {
      errors.push(`[frontmatter] Invalid slug "${slug}" in docs/modules/${dirName}/en.md`)
    } else if (seenSlugs.has(slug)) {
      errors.push(`[frontmatter] Duplicate slug "${slug}" in docs/modules/${dirName}/en.md`)
    } else {
      seenSlugs.add(slug)
    }
    if (!VALID_GROUPS.has(base.group)) {
      errors.push(`[frontmatter] Invalid group "${base.group}" in docs/modules/${dirName}/en.md`)
    }
    if (typeof base.start_anchor !== 'string' || !startAnchors.has(base.start_anchor)) {
      errors.push(`[anchors] docs/modules/${dirName}/en.md start_anchor not found in START.md: ${base.start_anchor}`)
    }
    for (const assetField of ['hero_image', 'hero_dark_image', 'diagram']) {
      const val = base[assetField]
      if (val !== null && val !== undefined) {
        if (typeof val !== 'string' || !existsSync(join(repoRoot, val.replace(/^\//, '')))) {
          errors.push(`[assets] docs/modules/${dirName}/en.md missing ${assetField}: ${val}`)
        }
      }
    }

    // Structural byte-identity and markdown body structure parity across locales
    const enStructure = measureMarkdownStructure(entries.en.body, entries.en.parsed.images.length)
    for (const lang of DOC_LOCALES) {
      const entry = entries[lang]
      const fm = entry?.frontmatter
      if (!fm) continue
      for (const field of STRUCTURAL_FIELDS) {
        if (JSON.stringify(fm[field]) !== JSON.stringify(base[field])) {
          errors.push(`[parity] docs/modules/${dirName}/${lang}.md field "${field}" differs from en.md`)
        }
      }
      if (lang !== 'en') {
        const curStructure = measureMarkdownStructure(entry.body, entry.parsed.images.length)
        for (const [metric, label] of [
          ['h2Count', 'H2 heading count'],
          ['tableRowCount', 'Markdown table row count'],
          ['imageCount', 'image count'],
          ['codeFenceCount', 'code fence count'],
        ]) {
          if (curStructure[metric] !== enStructure[metric]) {
            errors.push(
              `[structure] docs/modules/${dirName}/${lang}.md ${label} is ${curStructure[metric]}, expected ${enStructure[metric]} (matching en.md)`,
            )
          }
        }
      }
    }

    // Gate 6: cross-check commands, env_vars, routes
    for (const cmd of Array.isArray(base.commands) ? base.commands : []) {
      if (!validCommands.has(cmd)) {
        errors.push(`[commands] docs/modules/${dirName} references unknown script "${cmd}"`)
      }
    }
    for (const envVar of Array.isArray(base.env_vars) ? base.env_vars : []) {
      if (!corpusText.includes(envVar)) {
        errors.push(`[env] docs/modules/${dirName} references unknown env var "${envVar}"`)
      }
    }
    for (const rt of Array.isArray(base.routes) ? base.routes : []) {
      if (rt === '/') continue
      if (!corpusText.includes(rt)) {
        errors.push(`[routes] docs/modules/${dirName} references unknown route "${rt}"`)
      }
    }

    parsedModules.push({ dirName, base, entries })
  }

  const versionAudit = auditDocsUpdatedVersions({ repoRoot, parsedModules, locales: DOC_LOCALES })
  errors.push(...versionAudit.errors)
  stats.versionAudit = {
    checkedHistory: versionAudit.checkedHistory,
    lastReleasedVer: versionAudit.lastReleasedVer,
  }

  // Validate prev/next doubly-linked chain integrity and internal /docs/<slug>/ links
  const modBySlug = new Map(parsedModules.map((m) => [m.base.slug, m]))
  for (const mod of parsedModules) {
    for (const field of ['prev', 'next']) {
      const target = mod.base[field]
      if (target !== null && target !== undefined && !seenSlugs.has(target)) {
        errors.push(`[nav] docs/modules/${mod.dirName} ${field}="${target}" does not match any existing module slug`)
      }
    }
    if (mod.base.next && modBySlug.has(mod.base.next)) {
      const nextMod = modBySlug.get(mod.base.next)
      if (nextMod.base.prev !== mod.base.slug) {
        errors.push(`[nav] broken prev/next link: ${mod.base.slug}.next="${mod.base.next}" but ${mod.base.next}.prev="${nextMod.base.prev}"`)
      }
    }
    if (mod.base.prev && modBySlug.has(mod.base.prev)) {
      const prevMod = modBySlug.get(mod.base.prev)
      if (prevMod.base.next !== mod.base.slug) {
        errors.push(`[nav] broken prev/next link: ${mod.base.slug}.prev="${mod.base.prev}" but ${mod.base.prev}.next="${prevMod.base.next}"`)
      }
    }
    for (const lang of DOC_LOCALES) {
      const entry = mod.entries[lang]
      if (!entry) continue
      for (const href of entry.parsed.links) {
        const m = /^\/(?:[a-z]{2}\/)?docs\/([a-z0-9-]+)(?:\/|\.md)(?:#.*)?$/.exec(href)
        if (m && !seenSlugs.has(m[1])) {
          errors.push(`[links] ${entry.rel} links to unknown doc slug "${m[1]}" (${href})`)
        }
      }
    }
  }
  if (parsedModules.length > 0) {
    const heads = parsedModules.filter((m) => m.base.prev === null || m.base.prev === undefined)
    const tails = parsedModules.filter((m) => m.base.next === null || m.base.next === undefined)
    if (heads.length !== 1) errors.push(`[nav] expected exactly 1 head module (prev: null), found ${heads.length}`)
    if (tails.length !== 1) errors.push(`[nav] expected exactly 1 tail module (next: null), found ${tails.length}`)
    if (heads.length === 1) {
      const visited = new Set()
      let cur = heads[0]
      while (cur && !visited.has(cur.base.slug)) {
        visited.add(cur.base.slug)
        cur = cur.base.next ? modBySlug.get(cur.base.next) : null
      }
      if (visited.size !== parsedModules.length) {
        errors.push(`[nav] prev/next chain reached ${visited.size} of ${parsedModules.length} modules`)
      }
    }
  }

  // Gate 7: Asset & output budgets (prefer Vite-minified built docs.js when generated)
  const docsJsSourcePath = join(repoRoot, 'website', 'docs.js')
  const docsHtmlPath = join(repoRoot, 'website', 'public', 'docs', 'index.html')
  let docsJsCheckPath = docsJsSourcePath
  if (existsSync(docsHtmlPath)) {
    const html = readFileSync(docsHtmlPath, 'utf8')
    const match = html.match(/<script\s+defer\s+src="(\/assets\/docs\.[a-f0-9]{16}\.js)"/)
    if (match) {
      const builtPath = join(repoRoot, 'website', 'public', match[1].slice(1))
      if (existsSync(builtPath)) docsJsCheckPath = builtPath
    }
  }
  if (existsSync(docsJsCheckPath)) {
    const gzipLen = gzipSync(readFileSync(docsJsCheckPath), { level: 9 }).byteLength
    stats.docsJsGzipBytes = gzipLen
    if (gzipLen > BUDGETS.docsJsGzipBytes) {
      errors.push(`[budget] docs.js gzip is ${gzipLen}B (limit ${BUDGETS.docsJsGzipBytes}B)`)
    }
  }
  const docsSearchSourcePath = join(repoRoot, 'website', 'docs-search.js')
  if (existsSync(docsSearchSourcePath)) {
    const srcBuf = readFileSync(docsSearchSourcePath)
    if (/\.innerHTML\b/.test(srcBuf.toString('utf8'))) {
      errors.push('[security] website/docs-search.js must never use .innerHTML')
    }
    const srcGz = gzipSync(srcBuf, { level: 9 }).byteLength
    stats.docsSearchJsGzipBytes = srcGz
    if (srcGz > BUDGETS.docsSearchJsGzipBytes) {
      errors.push(`[budget] docs-search.js source gzip is ${srcGz}B (limit ${BUDGETS.docsSearchJsGzipBytes}B)`)
    }
  }
  if (existsSync(docsHtmlPath)) {
    const html = readFileSync(docsHtmlPath, 'utf8')
    const dataMatch = html.match(/<script[^>]*id="a7s-docs-data"[^>]*>([\s\S]*?)<\/script>/)
    if (dataMatch) {
      try {
        const parsedData = JSON.parse(dataMatch[1])
        if (typeof parsedData?.searchJsUrl === 'string' && parsedData.searchJsUrl.startsWith('/assets/docs-search.')) {
          const builtSearchPath = join(repoRoot, 'website', 'public', parsedData.searchJsUrl.slice(1))
          if (existsSync(builtSearchPath)) {
            const builtBuf = readFileSync(builtSearchPath)
            if (/\.innerHTML\b/.test(builtBuf.toString('utf8'))) {
              errors.push('[security] built docs-search.js must never use .innerHTML')
            }
            const builtGz = gzipSync(builtBuf, { level: 9 }).byteLength
            stats.docsSearchJsBuiltGzipBytes = builtGz
            if (builtGz > BUDGETS.docsSearchJsGzipBytes) {
              errors.push(`[budget] built docs-search.js gzip is ${builtGz}B (limit ${BUDGETS.docsSearchJsGzipBytes}B)`)
            }
          }
        }
      } catch {
        // Malformed JSON is caught by site.test.mjs.
      }
    }
  }

  for (const svgFile of listFiles(join(repoRoot, 'docs', 'diagrams'))) {
    if (extname(svgFile).toLowerCase() !== '.svg') continue
    const size = statSync(svgFile).size
    if (size > BUDGETS.diagramSvgBytes) {
      errors.push(`[budget] diagram ${svgFile} is ${size}B (limit ${BUDGETS.diagramSvgBytes}B)`)
    }
    const svgText = readFileSync(svgFile, 'utf8')
    for (const [, comment] of svgText.matchAll(/<!--([\s\S]*?)-->/g)) {
      if (comment.includes('--')) {
        errors.push(`[svg] diagram ${svgFile} contains illegal "--" inside XML comment`)
      }
    }
    if (/\b(?:purple|violet|indigo|magenta|orchid|plum)\b/i.test(svgText)) {
      errors.push(`[palette] diagram ${svgFile} contains banned purple color name`)
    }
    for (const [, hex] of svgText.matchAll(/#([0-9a-f]{6})\b/gi)) {
      const r = Number.parseInt(hex.slice(0, 2), 16) / 255
      const g = Number.parseInt(hex.slice(2, 4), 16) / 255
      const b = Number.parseInt(hex.slice(4, 6), 16) / 255
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const d = max - min
      if (d === 0) continue
      const l = (max + min) / 2
      const s = d / (1 - Math.abs(2 * l - 1))
      let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
      h = (h * 60 + 360) % 360
      if (s >= 0.15 && h >= 255 && h <= 315) {
        errors.push(`[palette] diagram ${svgFile} contains purple hue #${hex} (h=${Math.round(h)}, s=${s.toFixed(2)})`)
      }
    }
  }
  for (const imgFile of listFiles(join(repoRoot, 'docs', 'assets', 'docs'))) {
    const ext = extname(imgFile).toLowerCase()
    const size = statSync(imgFile).size
    if (ext === '.webp' && size > BUDGETS.assetWebpBytes) {
      errors.push(`[budget] asset ${imgFile} is ${size}B (limit ${BUDGETS.assetWebpBytes}B)`)
    }
    if (ext === '.png' && size > BUDGETS.assetPngBytes) {
      errors.push(`[budget] asset ${imgFile} is ${size}B (limit ${BUDGETS.assetPngBytes}B)`)
    }
  }

  // Enforce zero unreferenced assets under docs/diagrams/ and docs/assets/docs/
  if (parsedModules.length > 0) {
    const referencedAssets = new Set()
    for (const mod of parsedModules) {
      for (const field of ['hero_image', 'hero_dark_image', 'diagram']) {
        if (typeof mod.base[field] === 'string') referencedAssets.add(mod.base[field])
      }
      for (const lang of DOC_LOCALES) {
        for (const img of mod.entries[lang]?.parsed.images ?? []) referencedAssets.add(img.src)
      }
    }
    for (const svgFile of listFiles(join(repoRoot, 'docs', 'diagrams'))) {
      if (extname(svgFile).toLowerCase() !== '.svg') continue
      const key = '/' + svgFile.slice(repoRoot.length + 1).replaceAll('\\', '/')
      if (!referencedAssets.has(key)) errors.push(`[assets] Unreferenced diagram: ${key}`)
    }
    for (const imgFile of listFiles(join(repoRoot, 'docs', 'assets', 'docs'))) {
      const ext = extname(imgFile).toLowerCase()
      if (!['.webp', '.png'].includes(ext)) continue
      const key = '/' + imgFile.slice(repoRoot.length + 1).replaceAll('\\', '/')
      if (!referencedAssets.has(key)) errors.push(`[assets] Unreferenced doc image: ${key}`)
    }
  }

  if (checkPublic) {
    const pub = join(repoRoot, 'website', 'public')
    const llmsFiles = ['llms.txt', ...DOC_LOCALES.map((l) => `llms-${l}.txt`)]
    for (const name of llmsFiles) {
      const p = join(pub, name)
      if (!existsSync(p)) {
        errors.push(`[public] Missing website/public/${name}`)
        continue
      }
      const text = readFileSync(p, 'utf8')
      const bytes = Buffer.byteLength(text, 'utf8')
      const lineCount = text.replace(/\n$/, '').split('\n').length
      if (name === 'llms.txt') stats.llmsBytes = bytes
      if (bytes > BUDGETS.llmsIndexBytes) {
        errors.push(`[budget] website/public/${name} is ${bytes}B (limit ${BUDGETS.llmsIndexBytes}B)`)
      }
      if (name === 'llms.txt' && lineCount >= BUDGETS.llmsIndexMaxLines + 1) {
        errors.push(`[budget] website/public/llms.txt has ${lineCount} lines (must be < 80)`)
      }
      if (UTM_RE.test(text)) errors.push(`[utm] website/public/${name} contains utm_*`)
    }
    const llmsFullPath = join(pub, 'llms-full.txt')
    if (!existsSync(llmsFullPath)) {
      errors.push('[public] Missing website/public/llms-full.txt')
    } else {
      const text = readFileSync(llmsFullPath, 'utf8')
      const bytes = Buffer.byteLength(text, 'utf8')
      stats.llmsFullBytes = bytes
      if (bytes > BUDGETS.llmsFullBytes) {
        errors.push(`[budget] website/public/llms-full.txt is ${bytes}B (limit ${BUDGETS.llmsFullBytes}B)`)
      }
      if (UTM_RE.test(text)) errors.push('[utm] website/public/llms-full.txt contains utm_*')
    }
    const pubDocsDir = join(pub, 'docs')
    if (existsSync(pubDocsDir)) {
      const pubDocsFiles = readdirSync(pubDocsDir)
      for (const lang of DOC_LOCALES) {
        const match = pubDocsFiles.find((f) => new RegExp(`^search-${lang}\\.[a-f0-9]{16}\\.json$`).test(f))
        if (!match) {
          errors.push(`[public] Missing hashed search-${lang}.<sha16>.json in website/public/docs/`)
          continue
        }
        const buf = readFileSync(join(pubDocsDir, match))
        const gz = gzipSync(buf, { level: 9 }).byteLength
        stats.searchBudgets[lang] = { raw: buf.byteLength, gzip: gz }
        if (gz > BUDGETS.searchJsonGzipBytes) {
          errors.push(`[budget] ${match} gzip is ${gz}B (limit ${BUDGETS.searchJsonGzipBytes}B)`)
        }
        const parsedJson = JSON.parse(buf.toString('utf8'))
        for (const item of parsedJson) {
          if ('body' in item || 'html' in item) {
            errors.push(`[search] ${match} must not include body/html prose fields`)
          }
        }
      }
    } else {
      errors.push('[public] Missing website/public/docs/ directory')
    }
  }

  if (checkCreateIsolation) checkStarterFacts(repoRoot, startText, errors)

  // Gate 8: scripts/create.mjs isolation (+0 KB leaked docs/)
  if (checkCreateIsolation) {
    const tmp = mkdtempSync(join(tmpdir(), 'a7s-docs-isolation-'))
    try {
      const plan = JSON.parse(execFileSync(process.execPath, [
        join(repoRoot, 'scripts/create.mjs'), '--target', join(tmp, 'my-product'), '--preset', 'launch-assistant', '--plan',
      ], { cwd: repoRoot, encoding: 'utf8' }))
      checkQuickStart(modBySlug.get('getting-started')?.entries ?? {}, plan, errors)
      const outDir = join(tmp, 'app')
      execFileSync(
        process.execPath,
        [join(repoRoot, 'scripts', 'create.mjs'), '--target', outDir, '--preset', 'launch-assistant', '--add', 'marketing,media,credit-packs,sandbox'],
        { cwd: repoRoot, stdio: 'pipe' },
      )
      for (const forbidden of ['docs/modules', 'docs/diagrams', 'docs/assets/docs', 'website/docs-ui', 'scripts/check-docs-contracts.mjs']) {
        if (existsSync(join(outDir, forbidden))) {
          errors.push(`[isolation] Generated project leaked ${forbidden}`)
        }
      }
    } catch (err) {
      errors.push(`[isolation] scripts/create.mjs failed: ${err.message}`)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  return { ok: errors.length === 0, errors, stats }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const result = await checkDocsContracts()
  if (!result.stats.versionAudit?.checkedHistory) {
    console.warn('Note: no released version was found in git history, so stale "updated" versions in docs/modules were not checked. Fetch the release tags to check them.')
  }
  if (!result.ok) {
    for (const err of result.errors) console.error(err)
    process.exitCode = 1
  } else {
    console.log(
      'Docs contracts OK (%d module(s) x %d locales, docs.js %sB gzip).',
      result.stats.modules,
      result.stats.locales,
      result.stats.docsJsGzipBytes ?? 'n/a',
    )
  }
}
