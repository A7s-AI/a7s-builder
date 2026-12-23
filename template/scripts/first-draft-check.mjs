#!/usr/bin/env node
/**
 * First-draft residue scanner (`pnpm run first-draft:check`).
 *
 * Scans product.config.json, site.config.json, public READMEs, favicon,
 * marketing changelog, published blog articles, and public routes for
 * unreplaced starter sample copy.
 *
 * Exits 0 when 0 residues remain; exits 1 with actionable findings otherwise.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_NAMES = new Set(['Launch Studio'])
const DEFAULT_TAGLINES = new Set([
  'Turn a short product description into a poster, narrated 15-second film, and shareable launch kit.',
  'One sentence in. A poster, narrated 15-second film, and launch kit out.',
])
const DEFAULT_EXAMPLE_TITLES = new Set(['Focal Arc Timer', 'Luma Desk Lamp', 'Pulse Weekly Digest'])
const DEFAULT_EXAMPLE_PATTERNS = [/\bFocal Arc\b/i, /\bLuma Desk Lamp\b/i, /\bPulse Weekly Digest\b/i]
const DEV_LEAK_PATTERNS = [
  { pattern: /--add\s+marketing\b/i, label: '--add marketing' },
  { pattern: /\bCloudflare Workers\b/i, label: 'Cloudflare Workers' },
  { pattern: /\bTextProvider\b|\bImageProvider\b|\bVideoProvider\b|\bTtsProvider\b/, label: 'internal provider interface name' },
  { pattern: /Replace these sample Markdown articles/i, label: 'sample blog placeholder tip' },
]

function parseFrontmatterSimple(raw) {
  const normalized = raw.replace(/\r\n?/g, '\n')
  if (!normalized.startsWith('---\n')) return { frontmatter: {}, body: normalized }
  const end = normalized.indexOf('\n---\n', 4)
  if (end === -1) return { frontmatter: {}, body: normalized }
  const fm = {}
  for (const line of normalized.slice(4, end).split('\n')) {
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '')
    fm[key] = val
  }
  return { frontmatter: fm, body: normalized.slice(end + 5) }
}

const MEDIA_STUDIO_MODULES = new Set(['launch-assistant', 'image', 'video', 'tts', 'media'])

export function stripJsCommentsPreserveLines(source) {
  const text = String(source ?? '').replace(/\r\n?/g, '\n')
  const out = []
  let i = 0
  let state = 'code' // 'code' | 'single' | 'double' | 'template' | 'line' | 'block'
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]
    if (state === 'code') {
      if (ch === '/' && next === '/') {
        out.push(' ', ' ')
        i += 2
        state = 'line'
      } else if (ch === '/' && next === '*') {
        out.push(' ', ' ')
        i += 2
        state = 'block'
      } else if (ch === "'") {
        out.push(ch)
        i += 1
        state = 'single'
      } else if (ch === '"') {
        out.push(ch)
        i += 1
        state = 'double'
      } else if (ch === '`') {
        out.push(ch)
        i += 1
        state = 'template'
      } else {
        out.push(ch)
        i += 1
      }
    } else if (state === 'line') {
      if (ch === '\n') {
        out.push('\n')
        i += 1
        state = 'code'
      } else {
        out.push(' ')
        i += 1
      }
    } else if (state === 'block') {
      if (ch === '*' && next === '/') {
        out.push(' ', ' ')
        i += 2
        state = 'code'
      } else {
        out.push(ch === '\n' ? '\n' : ' ')
        i += 1
      }
    } else {
      // Inside string/template literal: preserve verbatim including escaped quotes
      if (ch === '\\' && i + 1 < text.length) {
        out.push(ch, next)
        i += 2
      } else if (
        (state === 'single' && ch === "'") ||
        (state === 'double' && ch === '"') ||
        (state === 'template' && ch === '`')
      ) {
        out.push(ch)
        i += 1
        state = 'code'
      } else {
        out.push(ch)
        i += 1
      }
    }
  }
  return out.join('')
}

function stripJsComments(source) {
  return stripJsCommentsPreserveLines(source)
}

const PLACEHOLDER_EMAIL_DOMAINS = new Set(['your-domain.com', 'example.com', 'example.org', 'example.net'])

function isRealSupportEmail(raw) {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, '').trim()
  if (!trimmed || trimmed.includes('[') || trimmed.includes(']')) return false
  const match = /^[^@\s<>"']+@([^@\s<>"']+\.[^@\s<>"']+)$/.exec(trimmed)
  if (!match) return false
  return !PLACEHOLDER_EMAIL_DOMAINS.has(match[1].toLowerCase())
}

function readEnvFileVar(filePath, key) {
  if (!isRegularFile(filePath)) return null
  try {
    const lines = readFileSync(filePath, 'utf8').replace(/\r\n?/g, '\n').split('\n')
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed)
      if (!match || match[1] !== key) continue
      const value = match[2].replace(/\s+#.*$/, '').trim()
      if (value) return value
    }
  } catch {
    return null
  }
  return null
}

/**
 * Checks whether the project has a real (non-placeholder) support email configured
 * via environment variables, local `.dev.vars`, `site.config.json`, or `product.config.json`.
 */
export function hasConfiguredSupportEmail(projectRoot = process.cwd(), env = process.env) {
  const root = resolve(projectRoot)
  if (isRealSupportEmail(env?.SUPPORT_EMAIL)) return true
  for (const envFile of ['.dev.vars', '.dev.vars.local']) {
    if (isRealSupportEmail(readEnvFileVar(join(root, envFile), 'SUPPORT_EMAIL'))) return true
  }
  const site = readJsonSafe(join(root, 'site.config.json'))
  if (
    isRealSupportEmail(site?.supportEmail) ||
    isRealSupportEmail(site?.legal?.supportEmail) ||
    isRealSupportEmail(site?.seo?.supportEmail) ||
    isRealSupportEmail(site?.contactEmail)
  ) {
    return true
  }
  const product = readJsonSafe(join(root, 'product.config.json'))
  if (isRealSupportEmail(product?.supportEmail) || isRealSupportEmail(product?.contactEmail)) {
    return true
  }
  return false
}

const MARKETING_MEDIA_LEAK_PATTERNS = [
  { pattern: /高清海报[、,，]\s*播音配音|15\s*秒配音短片|15\s*秒产品短片/, label: 'stock Chinese media template copy' },
  { pattern: /\b15-second\s+film\b|\bnarrated\s+short\s+film\b|\bstudio\s+poster,\s*narrated\b/i, label: 'stock English media template copy' },
  { pattern: /15-Sekunden-Film|film narré de 15 secondes|vídeo narrado de 15 segundos|15秒(?:のナレーション)?動画|15초 내레이션 영상/, label: 'stock localized media template copy' },
]

export const DEPLOY_GATE_MIN_CREATED_VERSION = '1.7.0'

// Runtime legal interpolation automatically fills brand/entity names and support email.
// Only deploy-required placeholders (dates, refund windows, governing jurisdiction) and default
// templateNotice warnings remain to be updated before production deploy.
const DEPLOY_REQUIRED_LEGAL_PLACEHOLDERS = [
  { pattern: /\[(?:生效日期|Effective Date)\]/i, label: '[生效日期] / [Effective Date]' },
  { pattern: /\[14\s*(?:天|days?)\]/i, label: '[14 天] / [14 days]' },
  { pattern: /\[5[–-]10\s*(?:个工作日|business days)\]/i, label: '[5–10 个工作日] / [5–10 business days]' },
  { pattern: /\[(?:适用司法管辖区|Your Governing Jurisdiction)\]/i, label: '[适用司法管辖区] / [Your Governing Jurisdiction]' },
]
const TEMPLATE_NOTICE_PLACEHOLDER_RE = /(?:Placeholder template:|可自定义模板提示：)/

export function parseSemver(raw) {
  if (typeof raw !== 'string') return null
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(raw.trim())
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  }
}

export function isAtLeastSemver(raw, minimum = DEPLOY_GATE_MIN_CREATED_VERSION) {
  const current = parseSemver(raw)
  const target = parseSemver(minimum)
  if (!current || !target) return false
  if (current.major !== target.major) return current.major > target.major
  if (current.minor !== target.minor) return current.minor > target.minor
  if (current.patch !== target.patch) return current.patch > target.patch
  // Any prerelease (e.g. 1.7.0-rc.1) is strictly less than the final release (1.7.0).
  if (current.prerelease && !target.prerelease) return false
  return true
}

export function resolveDeployContentGatePolicy(projectRoot = process.cwd()) {
  const root = resolve(projectRoot)
  const starter = readJsonSafe(join(root, 'starter.json'))
  const createdVersion =
    typeof starter?.createdVersion === 'string' && starter.createdVersion.trim()
      ? starter.createdVersion.trim()
      : null
  return {
    enforce: Boolean(createdVersion && isAtLeastSemver(createdVersion, DEPLOY_GATE_MIN_CREATED_VERSION)),
    createdVersion,
  }
}

function isRegularFile(filePath) {
  return Boolean(statSync(filePath, { throwIfNoEntry: false })?.isFile())
}

function componentIsMounted(code, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return (
    new RegExp(`\\bcomponent\\s*:\\s*${escaped}\\b`).test(code) ||
    new RegExp(`<${escaped}(?:\\s|\\/|>)`).test(code)
  )
}

export function resolveLocalModule(fromFile, specifier) {
  const base = resolve(dirname(fromFile), specifier)
  for (const candidate of [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    `${base}.jsx`,
    `${base}.js`,
    resolve(base, 'index.tsx'),
    resolve(base, 'index.ts'),
    resolve(base, 'index.jsx'),
    resolve(base, 'index.js'),
  ]) {
    if (isRegularFile(candidate)) return candidate
  }
  return null
}

function sourceMountsStudioApp(source) {
  const code = stripJsComments(source)
  const importsStudio =
    /import\s+(?:type\s+)?\{[^}]*\bStudioApp\b[^}]*\}\s+from\s+['"][^'"]*StudioApp(?:\.tsx?)?['"]/.test(code) ||
    /import\s+StudioApp\b[^;]*from\s+['"][^'"]*StudioApp(?:\.tsx?)?['"]/.test(code)
  if (!importsStudio) return false
  return componentIsMounted(code, 'StudioApp')
}

function sourceMountsBuildingPlaceholder(source) {
  const code = stripJsComments(source)
  if (/data-starter-building-page|<NextSteps\b/.test(code)) return true
  const importsPlaceholder =
    /import\s+(?:type\s+)?\{[^}]*\bBuildingPlaceholder\b[^}]*\}\s+from\s+['"][^'"]*BuildingPlaceholder(?:\.tsx?)?['"]/.test(code) ||
    /import\s+BuildingPlaceholder\b[^;]*from\s+['"][^'"]*BuildingPlaceholder(?:\.tsx?)?['"]/.test(code)
  if (!importsPlaceholder) return false
  return componentIsMounted(code, 'BuildingPlaceholder')
}

function fileMountsComponent(filePath, matcher, depth = 4, visited = new Set()) {
  const absPath = resolve(filePath)
  if (visited.has(absPath) || !isRegularFile(absPath)) return false
  visited.add(absPath)
  const source = readFileSync(absPath, 'utf8')
  if (matcher(source)) return true
  if (depth <= 0) return false
  const code = stripJsComments(source)
  for (const match of code.matchAll(/\bimport\s+(?!type\b)([^;'"]*?)\s+from\s+['"](\.[^'"]+)['"]/g)) {
    const clause = match[1].trim()
    const specifier = match[2].trim()
    const names = []
    const brace = clause.match(/\{([\s\S]*?)\}/)
    if (brace) {
      for (const raw of brace[1].split(',')) {
        const part = raw.trim().replace(/^type\s+/, '')
        if (!part) continue
        const as = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(part)
        names.push(as ? as[2] : part)
      }
    }
    const rest = clause.replace(/\{[\s\S]*?\}/, '').replace(/,\s*$/, '').trim()
    if (rest && !rest.startsWith('*') && /^[A-Za-z_$][\w$]*$/.test(rest.split(',')[0].trim())) {
      names.push(rest.split(',')[0].trim())
    }
    if (!names.some(name => componentIsMounted(code, name))) continue
    const next = resolveLocalModule(absPath, specifier)
    if (next && fileMountsComponent(next, matcher, depth - 1, visited)) return true
  }
  return false
}

function fileMountsStudioApp(filePath, depth = 4, visited = new Set()) {
  return fileMountsComponent(filePath, sourceMountsStudioApp, depth, visited)
}

function fileMountsBuildingPlaceholder(filePath, depth = 4, visited = new Set()) {
  const absPath = resolve(filePath)
  if (/[\\/]StudioApp(?:\.tsx?)?$/i.test(absPath)) return false
  if (visited.has(absPath) || !isRegularFile(absPath)) return false
  visited.add(absPath)
  const source = readFileSync(absPath, 'utf8')
  if (sourceMountsBuildingPlaceholder(source)) return true
  if (depth <= 0) return false
  const code = stripJsComments(source)
  for (const match of code.matchAll(/\bimport\s+(?!type\b)([^;'"]*?)\s+from\s+['"](\.[^'"]+)['"]/g)) {
    const clause = match[1].trim()
    const specifier = match[2].trim()
    const names = []
    const brace = clause.match(/\{([\s\S]*?)\}/)
    if (brace) {
      for (const raw of brace[1].split(',')) {
        const part = raw.trim().replace(/^type\s+/, '')
        if (!part) continue
        const as = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(part)
        names.push(as ? as[2] : part)
      }
    }
    const rest = clause.replace(/\{[\s\S]*?\}/, '').replace(/,\s*$/, '').trim()
    if (rest && !rest.startsWith('*') && /^[A-Za-z_$][\w$]*$/.test(rest.split(',')[0].trim())) {
      names.push(rest.split(',')[0].trim())
    }
    if (!names.some(name => componentIsMounted(code, name))) continue
    const next = resolveLocalModule(absPath, specifier)
    if (next && fileMountsBuildingPlaceholder(next, depth - 1, visited)) return true
  }
  return false
}

function expectedFaviconGlyph(name) {
  const cleaned = typeof name === 'string' ? name.replace(/[\x00-\x1f\x7f]/g, '').trim() : ''
  const chars = Array.from(cleaned)
  const glyph = chars.find(ch => /[\p{L}\p{N}]/u.test(ch)) ?? chars[0] ?? 'A'
  return /[a-z]/i.test(glyph) ? glyph.toUpperCase() : glyph
}

function listInstalledMediaModules(root) {
  const dir = join(root, 'src/features/installed')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(name => name.endsWith('.ts'))
    .map(name => name.slice(0, -3))
    .filter(name => MEDIA_STUDIO_MODULES.has(name))
}

function readJsonSafe(filePath) {
  if (!existsSync(filePath)) return null
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function formatLineList(lines) {
  if (!lines.length) return ''
  return lines.join(', ')
}

const SUPPORT_EMAIL_PLACEHOLDER = {
  pattern: /\[support@your-domain\.com\]/i,
  label: '[support@your-domain.com]',
}

const STATIC_IDENTITY_LEGAL_PLACEHOLDERS = [
  { pattern: /\[(?:你的产品名称|Your Product Name)\]/i, label: '[你的产品名称] / [Your Product Name]' },
  { pattern: /\[(?:你的公司或主体名称|Your Legal Entity)\]/i, label: '[你的公司或主体名称] / [Your Legal Entity]' },
]

function diagnoseSupportEmail(projectRoot = process.cwd(), env = process.env) {
  const root = resolve(projectRoot)
  const site = readJsonSafe(join(root, 'site.config.json'))
  const product = readJsonSafe(join(root, 'product.config.json'))
  const candidates = [
    { source: 'SUPPORT_EMAIL', value: env?.SUPPORT_EMAIL },
    { source: '.dev.vars (SUPPORT_EMAIL)', value: readEnvFileVar(join(root, '.dev.vars'), 'SUPPORT_EMAIL') },
    { source: '.dev.vars.local (SUPPORT_EMAIL)', value: readEnvFileVar(join(root, '.dev.vars.local'), 'SUPPORT_EMAIL') },
    { source: 'site.config.json supportEmail', value: site?.supportEmail },
    { source: 'site.config.json legal.supportEmail', value: site?.legal?.supportEmail },
    { source: 'site.config.json seo.supportEmail', value: site?.seo?.supportEmail },
    { source: 'site.config.json contactEmail', value: site?.contactEmail },
    { source: 'product.config.json supportEmail', value: product?.supportEmail },
    { source: 'product.config.json contactEmail', value: product?.contactEmail },
  ]
  for (const item of candidates) {
    if (isRealSupportEmail(item.value)) return null
  }
  const firstProvided = candidates.find(
    item => item.value !== undefined && item.value !== null && (typeof item.value !== 'string' || item.value.trim() !== ''),
  )
  if (!firstProvided) {
    return {
      zh: '客服邮箱（site.config.json 的 supportEmail 或 SUPPORT_EMAIL）未填写，请填入真实客服邮箱',
      en: 'supportEmail (site.config.json supportEmail or SUPPORT_EMAIL) is missing; provide a real support email',
    }
  }
  const raw = firstProvided.value
  const shown = JSON.stringify(raw)
  if (typeof raw !== 'string') {
    return {
      zh: `客服邮箱（${firstProvided.source}）当前值为 ${shown}（不是字符串），请填写有效邮箱地址`,
      en: `supportEmail (${firstProvided.source}) is currently ${shown} (not a string); provide a valid email address`,
    }
  }
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, '').trim()
  if (cleaned.includes('[') || cleaned.includes(']')) {
    return {
      zh: `客服邮箱（${firstProvided.source}）当前值为 ${shown}（仍含占位方括号），请替换为真实客服邮箱`,
      en: `supportEmail (${firstProvided.source}) is currently ${shown} (contains placeholder brackets); replace with a real email address`,
    }
  }
  const match = /^[^@\s<>"']+@([^@\s<>"']+\.[^@\s<>"']+)$/.exec(cleaned)
  if (!match) {
    return {
      zh: `客服邮箱（${firstProvided.source}）当前值为 ${shown}（邮箱格式无效），请填写有效邮箱地址（如 support@yourbrand.io）`,
      en: `supportEmail (${firstProvided.source}) is currently ${shown} (invalid email format); provide a valid email address (e.g. support@yourbrand.io)`,
    }
  }
  if (PLACEHOLDER_EMAIL_DOMAINS.has(match[1].toLowerCase())) {
    return {
      zh: `客服邮箱（${firstProvided.source}）当前值为 ${shown}（使用了示例占位域名 ${match[1]}），请替换为你的真实客服邮箱`,
      en: `supportEmail (${firstProvided.source}) is currently ${shown} (uses placeholder domain ${match[1]}); replace with your real support email`,
    }
  }
  return {
    zh: `客服邮箱（${firstProvided.source}）当前值为 ${shown}（无效），请填写有效邮箱地址`,
    en: `supportEmail (${firstProvided.source}) is currently ${shown} (invalid); provide a valid email address`,
  }
}

function hasCommerceModuleInstalled(root) {
  return (
    isRegularFile(join(root, 'src/features/installed/commerce.ts')) ||
    isRegularFile(join(root, 'src/commerce/entry.ts'))
  )
}

function isCleanLegalValue(raw) {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  return Boolean(trimmed && !trimmed.includes('[') && !trimmed.includes(']'))
}

function isValidLegalIsoDate(raw) {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const dt = new Date(Date.UTC(year, month - 1, day))
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day
}

const LEGAL_JURISDICTION_LOCALES = new Set(['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt'])

function diagnoseLegalEffectiveDate(raw) {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) {
    return {
      zh: '未填写，请填 YYYY-MM-DD 格式公历日期（如 "2026-12-28"）',
      en: 'missing; provide a valid YYYY-MM-DD calendar date (e.g. "2026-12-28")',
    }
  }
  if (typeof raw !== 'string') {
    const shown = JSON.stringify(raw)
    return {
      zh: `现在是 ${typeof raw} 类型 ${shown}，请改为 YYYY-MM-DD 字符串（如 "2026-12-28"）`,
      en: `currently ${typeof raw} ${shown}; use a YYYY-MM-DD string (e.g. "2026-12-28")`,
    }
  }
  if (!isValidLegalIsoDate(raw)) {
    const shown = JSON.stringify(raw)
    return {
      zh: `现在是无效日期 ${shown}，请改为存在的 YYYY-MM-DD 公历日期（如 "2026-12-28"）`,
      en: `currently invalid date ${shown}; use a real YYYY-MM-DD calendar date (e.g. "2026-12-28")`,
    }
  }
  return null
}

function diagnoseLegalJurisdiction(raw) {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) {
    return {
      zh: '未填写，请填地区字符串（如 "Singapore"）或含 en 的按语言对象',
      en: 'missing; provide a string (e.g. "Singapore") or per-locale object containing a valid "en" key',
    }
  }
  if (typeof raw === 'string') {
    if (isCleanLegalValue(raw)) return null
    return {
      zh: `现在是 ${JSON.stringify(raw)}（含方括号或空白），请填写真实适用司法管辖区`,
      en: `currently ${JSON.stringify(raw)} (contains brackets or blank); provide a real governing jurisdiction`,
    }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      zh: `现在是 ${JSON.stringify(raw)}，应为字符串或按语言对象（如 { "en": "Singapore", "zh": "新加坡" }）`,
      en: `currently ${JSON.stringify(raw)}; expected a string or per-locale object (e.g. { "en": "Singapore", "zh": "新加坡" })`,
    }
  }
  const entries = Object.entries(raw)
  const unknownKeys = entries
    .map(([k]) => k)
    .filter(k => !LEGAL_JURISDICTION_LOCALES.has(k.trim().toLowerCase()))
  if (unknownKeys.length > 0) {
    return {
      zh: `多语对象含不支持的语言键 ${unknownKeys.map(k => JSON.stringify(k)).join(', ')}（仅允许内置 8 种语言：en, zh, ja, ko, de, fr, es, pt）`,
      en: `per-locale object contains unknown locale key(s) ${unknownKeys.map(k => JSON.stringify(k)).join(', ')} (only the 8 built-in locales en, zh, ja, ko, de, fr, es, pt are allowed)`,
    }
  }
  if (!isCleanLegalValue(raw.en)) {
    const shownEn = raw.en === undefined ? '缺失' : JSON.stringify(raw.en)
    return {
      zh: `多语对象缺少有效的 "en" 字段（当前 en 为 ${shownEn}），请补充英文管辖地`,
      en: `per-locale object must include a valid "en" value (current en: ${raw.en === undefined ? 'missing' : JSON.stringify(raw.en)})`,
    }
  }
  for (const [k, v] of entries) {
    if (!isCleanLegalValue(v)) {
      return {
        zh: `语言键 ${JSON.stringify(k)} 当前值为 ${JSON.stringify(v)}（无效或含方括号），请改为真实地区名称`,
        en: `locale key ${JSON.stringify(k)} has invalid value ${JSON.stringify(v)}; provide a clean non-empty string`,
      }
    }
  }
  return null
}

function diagnoseLegalDaysField(raw, legacyRaw, exampleValue) {
  if (isValidPositiveDays(raw)) return null
  if ((raw === undefined || raw === null || raw === '') && isCleanLegalValue(legacyRaw)) return null
  if (raw === undefined || raw === null || raw === '') {
    return {
      zh: `未填写，请填 1–365 的正整数（如 ${exampleValue}）`,
      en: `missing; provide a positive integer from 1 to 365 (e.g. ${exampleValue})`,
    }
  }
  if (typeof raw === 'string') {
    return {
      zh: `现在是文字 ${JSON.stringify(raw)}，请去掉引号改为正整数（如 ${exampleValue}）`,
      en: `currently string ${JSON.stringify(raw)}; remove quotes and use a positive integer (e.g. ${exampleValue})`,
    }
  }
  return {
    zh: `现在是 ${JSON.stringify(raw)}，请改为 1–365 的正整数（如 ${exampleValue}）`,
    en: `currently ${JSON.stringify(raw)}; use a positive integer from 1 to 365 (e.g. ${exampleValue})`,
  }
}

function isValidPositiveDays(raw) {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 365
}

function legalRouteUsesBuiltInContent(filePath) {
  if (!isRegularFile(filePath)) return false
  const code = stripJsComments(readFileSync(filePath, 'utf8'))
  return (
    /\bLegalPage\b/.test(code) ||
    /['"][^'"]*legal\/content(?:\.tsx?)?['"]/.test(code) ||
    /['"][^'"]*legal\/LegalPage(?:\.tsx?)?['"]/.test(code)
  )
}

export function scanLegalPlaceholders(projectRoot = process.cwd(), { env = process.env } = {}) {
  const root = resolve(projectRoot)
  const site = readJsonSafe(join(root, 'site.config.json'))
  if (site?.officialDemo === true) return []
  const hasCommerce = hasCommerceModuleInstalled(root)
  const createdAtLeastV170 = resolveDeployContentGatePolicy(root).enforce
  const refundRouteActive = hasCommerce || !createdAtLeastV170
  const supportEmailIssue = diagnoseSupportEmail(root, env)
  const supportEmailReady = supportEmailIssue === null
  const findings = []
  const legalRouteFiles = [
    'src/routes/privacy.tsx',
    'src/routes/terms.tsx',
    ...(refundRouteActive ? ['src/routes/refund.tsx'] : []),
  ]
  const existingLegalRoutes = legalRouteFiles.filter(rel => isRegularFile(join(root, rel)))
  const allLegalRoutesCustom =
    existingLegalRoutes.length > 0 &&
    existingLegalRoutes.every(rel => !legalRouteUsesBuiltInContent(join(root, rel)))
  const legalFiles = [
    ...(allLegalRoutesCustom ? [] : ['src/legal/content.ts']),
    ...legalRouteFiles,
  ]
  let usesSharedLegalConfig = false

  for (const rel of legalFiles) {
    const abs = join(root, rel)
    if (!isRegularFile(abs)) continue
    const rawContent = readFileSync(abs, 'utf8')
    const isContentFile = rel === 'src/legal/content.ts'
    const hasRuntimeInterpolation = !isContentFile || /\binterpolateLegalText\b/.test(rawContent)
    if (isContentFile && /\bPublicLegalConfig\b/.test(rawContent)) {
      usesSharedLegalConfig = true
    }
    const needsManualStaticIdentity = isContentFile && !hasRuntimeInterpolation && !usesSharedLegalConfig
    const filePatterns = needsManualStaticIdentity
      ? [...DEPLOY_REQUIRED_LEGAL_PLACEHOLDERS, ...STATIC_IDENTITY_LEGAL_PLACEHOLDERS, SUPPORT_EMAIL_PLACEHOLDER]
      : supportEmailReady
        ? DEPLOY_REQUIRED_LEGAL_PLACEHOLDERS
        : [...DEPLOY_REQUIRED_LEGAL_PLACEHOLDERS, SUPPORT_EMAIL_PLACEHOLDER]
    const strippedSource = stripJsCommentsPreserveLines(rawContent)
    const rawLines = strippedSource.split('\n')
    const lineHitsByLabel = new Map()
    const templateNoticeLines = []

    rawLines.forEach((rawLine, index) => {
      const lineNo = index + 1
      const scannableLine = rawLine.replace(/\.replaceAll\(\s*['"`][^'"`]+['"`]\s*,/g, '.replaceAll(VAR,')
      for (const { pattern, label } of filePatterns) {
        if (!refundRouteActive && /14|5[–-]10/.test(label)) continue
        if (pattern.test(scannableLine)) {
          const list = lineHitsByLabel.get(label) ?? []
          list.push(lineNo)
          lineHitsByLabel.set(label, list)
        }
      }
      if (TEMPLATE_NOTICE_PLACEHOLDER_RE.test(scannableLine)) {
        templateNoticeLines.push(lineNo)
      }
    })

    const matches = [...lineHitsByLabel.entries()].map(([label, lines]) => ({ label, lines }))
    if (matches.length > 0 || templateNoticeLines.length > 0) {
      const hasUnfilledEmail = matches.some(m => m.label === SUPPORT_EMAIL_PLACEHOLDER.label)
      const hasStaticIdentity = matches.some(m =>
        STATIC_IDENTITY_LEGAL_PLACEHOLDERS.some(item => item.label === m.label),
      )
      const summaryParts = matches.map(m => `${m.label} (L${formatLineList(m.lines)})`)
      if (templateNoticeLines.length > 0) {
        summaryParts.push(`templateNotice (L${formatLineList(templateNoticeLines)})`)
      }
      const suggestion = needsManualStaticIdentity
        ? `请直接修改 ${rel} 中的中文和英文两份法律模板（此旧格式不会在运行时自动填充产品名、主体名或客服邮箱），手动替换文中的产品名、主体名、日期、条款与 [support@your-domain.com] 等所有方括号占位，并把 templateNotice 的内容改成空字符串 ""（保留这一行）。 / Update BOTH the Chinese and English legal templates directly in ${rel} (this legacy format does not auto-fill product name, legal entity, or support email at runtime): replace [Your Product Name], [Your Legal Entity], [support@your-domain.com], and all other bracketed placeholders directly in the file, and set templateNotice to an empty string "" while keeping the field.`
        : hasUnfilledEmail
          ? `请同时修改 ${rel} 中的中文和英文两份法律模板，把 templateNotice 的内容改成空字符串 ""（保留这一行），并配置真实客服邮箱（SUPPORT_EMAIL 或直接替换 [support@your-domain.com]）。 / Update BOTH the Chinese and English legal templates in ${rel}, set templateNotice to an empty string "" and keep the field, and configure a real support email (via SUPPORT_EMAIL or replacing [support@your-domain.com]).`
          : `请同时修改 ${rel} 中的中文和英文两份法律模板，把 templateNotice 的内容改成空字符串 ""（保留这一行）（产品名、主体名与已配置的客服邮箱会在运行时自动填充）。 / Update BOTH the Chinese and English legal templates in ${rel} and set templateNotice to an empty string "" while keeping the field (product/entity name and configured support email auto-populate at runtime).`
      findings.push({
        file: rel,
        location: 'legal-placeholders',
        matches,
        templateNoticeLines,
        hasUnfilledEmail,
        hasStaticIdentity,
        needsManualStaticIdentity,
        message: `${rel} 仍残留上线前必填的法律页占位符 / still contains deploy-required legal placeholder(s): ${summaryParts.join('; ')}.`,
        suggestion,
      })
    }
  }

  // Shared legal config check (`site.config.json` legal + supportEmail / SUPPORT_EMAIL):
  // Applies to sites using the shared config-driven legal pages (while respecting legacy
  // sites that hand-edited src/legal/content.ts directly without PublicLegalConfig).
  if (findings.length === 0 && usesSharedLegalConfig) {
    const legal = site?.legal && typeof site.legal === 'object' ? site.legal : {}
    const missingFields = []
    if (supportEmailIssue) {
      missingFields.push({ key: 'supportEmail', zh: supportEmailIssue.zh, en: supportEmailIssue.en })
    }
    const dateIssue = diagnoseLegalEffectiveDate(legal.effectiveDate)
    if (dateIssue) {
      missingFields.push({ key: 'legal.effectiveDate', zh: `legal.effectiveDate：${dateIssue.zh}`, en: `legal.effectiveDate: ${dateIssue.en}` })
    }
    const jurisdictionIssue = diagnoseLegalJurisdiction(legal.jurisdiction ?? legal.governingJurisdiction)
    if (jurisdictionIssue) {
      missingFields.push({ key: 'legal.jurisdiction', zh: `legal.jurisdiction：${jurisdictionIssue.zh}`, en: `legal.jurisdiction: ${jurisdictionIssue.en}` })
    }
    if (hasCommerce) {
      const refundDaysIssue = diagnoseLegalDaysField(legal.refundDays, legal.refundWindow, 14)
      if (refundDaysIssue) {
        missingFields.push({ key: 'legal.refundDays', zh: `legal.refundDays：${refundDaysIssue.zh}`, en: `legal.refundDays: ${refundDaysIssue.en}` })
      }
      const processingDaysIssue = diagnoseLegalDaysField(legal.refundProcessingDays, legal.refundProcessingWindow, 10)
      if (processingDaysIssue) {
        missingFields.push({ key: 'legal.refundProcessingDays', zh: `legal.refundProcessingDays：${processingDaysIssue.zh}`, en: `legal.refundProcessingDays: ${processingDaysIssue.en}` })
      }
    }
    if (missingFields.length > 0) {
      const keys = missingFields.map(item => item.key)
      const zhDetails = missingFields.map(item => item.zh).join('；')
      const enDetails = missingFields.map(item => item.en).join('; ')
      findings.push({
        file: 'site.config.json',
        location: 'legal-config',
        missingFields,
        hasCommerce,
        hasUnfilledEmail: !supportEmailReady,
        message: `site.config.json 法律页共用配置需要补齐或修正（${keys.join(', ')}）：${zhDetails} / deploy-required shared legal config field(s) invalid or missing (${keys.join(', ')}): ${enDetails}.`,
        suggestion: `请在 site.config.json 修正 ${keys.join(', ')}（客服邮箱也可通过 SUPPORT_EMAIL 配置），所有公开法律页会自动同步生效。 / Fix ${keys.join(', ')} in site.config.json (supportEmail may also be set via SUPPORT_EMAIL); all public legal pages read this single config automatically.`,
      })
    }
  }

  return findings
}

export function isPlaceholderHomepage(projectRoot = process.cwd(), { legacyAllowMediaStudio = false } = {}) {
  const root = resolve(projectRoot)
  const site = readJsonSafe(join(root, 'site.config.json'))
  if (site?.officialDemo === true) return false
  const homePath = join(root, 'src/routes/index.tsx')
  if (!isRegularFile(homePath)) return false
  if (fileMountsBuildingPlaceholder(homePath)) return true
  const mountsStudio = fileMountsStudioApp(homePath)
  if (!mountsStudio) return false
  if (legacyAllowMediaStudio && listInstalledMediaModules(root).length > 0) {
    return false
  }
  return true
}

/**
 * Production deployment readiness check invoked by `deploy:check` / `deploy`.
 * - New sites (`starter.json.createdVersion >= 1.7.0`): enforces blocking gate (`enforce: true`).
 * - Legacy sites (no `createdVersion` or `< 1.7.0`): prints bilingual reminder only (`enforce: false`).
 */
export function checkDeployReadiness(projectRoot = process.cwd()) {
  const root = resolve(projectRoot)
  const site = readJsonSafe(join(root, 'site.config.json'))
  const policy = resolveDeployContentGatePolicy(root)
  if (site?.officialDemo === true) {
    return { ok: true, enforce: policy.enforce, createdVersion: policy.createdVersion, issues: [] }
  }
  const issues = []
  if (isPlaceholderHomepage(root, { legacyAllowMediaStudio: !policy.enforce })) {
    issues.push({
      file: 'src/routes/index.tsx',
      location: 'homepage',
      message:
        '首页仍是默认占位页，尚未替换为真实产品界面。 / Homepage is still the unedited starter placeholder.',
      suggestion:
        '请将 src/routes/index.tsx 替换为你的真实产品首页，然后重新运行 pnpm run deploy:check。 / Replace src/routes/index.tsx with your real product UI and re-run pnpm run deploy:check.',
    })
  }
  for (const finding of scanLegalPlaceholders(root)) {
    issues.push(finding)
  }
  return {
    ok: issues.length === 0,
    enforce: policy.enforce,
    createdVersion: policy.createdVersion,
    issues,
  }
}

export function formatDeployReadinessMessage(report, { blocking = report.enforce } = {}) {
  const header = blocking
    ? `部署前检查未通过（发现 ${report.issues.length} 项上线前必须完成的修改） / Production deploy check blocked (${report.issues.length} item(s) required before going live):`
    : `上线前提醒（老站兼容模式：仅提醒，不阻断本次检查或发版） / Pre-deploy reminder (legacy site compatibility: warning only, will not block deploy):`

  const blocks = []
  let hasLegal = false
  let hasLegalConfig = false
  let legalConfigKeys = []
  let hasUnfilledEmail = false
  let hasStaticIdentity = false
  let hasHome = false

  for (const item of report.issues) {
    if (item.location === 'legal-config') {
      hasLegalConfig = true
      if (item.hasUnfilledEmail) hasUnfilledEmail = true
      legalConfigKeys = (item.missingFields ?? []).map(field => field.key)
      const detailLines = (item.missingFields ?? []).map(field => `    · ${field.zh} / ${field.en}`)
      blocks.push(
        [
          `- [${item.file} · legal-config]`,
          `  中文：${item.file} 尚未填写上线前必填的法律页共用配置：`,
          ...detailLines,
          `  English: ${item.file} is missing deploy-required shared legal settings listed above.`,
          `  怎么补 / How to fix:`,
          `    · 在 ${item.file} 中统一填写上述字段（客服邮箱也可通过 SUPPORT_EMAIL / 后台站点设置填写），无需手改法律页源码；所有公开法律页会自动读取该共用配置。`,
          `    · Fill in the fields above in ${item.file} (supportEmail may also be set via SUPPORT_EMAIL / Admin Settings); all public legal pages read this single config automatically.`,
        ].join('\n'),
      )
    } else if (item.location === 'legal-placeholders') {
      hasLegal = true
      if (item.hasUnfilledEmail) hasUnfilledEmail = true
      if (item.needsManualStaticIdentity || item.hasStaticIdentity) hasStaticIdentity = true
      const detailLines = []
      for (const match of item.matches ?? []) {
        detailLines.push(`    · ${match.label}（第 ${formatLineList(match.lines)} 行 / lines ${formatLineList(match.lines)}）`)
      }
      if ((item.templateNoticeLines ?? []).length > 0) {
        const noticeLines = formatLineList(item.templateNoticeLines)
        detailLines.push(`    · templateNotice 默认提示（第 ${noticeLines} 行 / lines ${noticeLines}）`)
      }
      const fixLines = item.needsManualStaticIdentity
        ? [
            `    · 请直接修改 ${item.file} 中的中文和英文两份法律模板（此旧格式不会在运行时自动填充产品名、主体名与客服邮箱），手动替换文中的 [你的产品名称]/[Your Product Name]、[你的公司或主体名称]/[Your Legal Entity]、[support@your-domain.com] 与日期/条款占位，并把两份模板里的 templateNotice 的内容改成空字符串 ""（保留这一行）。`,
            `    · Update BOTH the Chinese and English legal templates directly in ${item.file} (this legacy format does not auto-fill product name, legal entity, or support email at runtime): replace [Your Product Name]/[你的产品名称], [Your Legal Entity]/[你的公司或主体名称], [support@your-domain.com], and date/term placeholders directly in the file, and set templateNotice to an empty string "" while keeping the field in both templates.`,
          ]
        : item.hasUnfilledEmail
          ? [
              `    · 请同时修改 ${item.file} 中的中文和英文两份法律模板，把两份模板里的 templateNotice 的内容改成空字符串 ""（保留这一行），并配置真实客服邮箱（在站点配置 / SUPPORT_EMAIL 填入真实邮箱，或直接替换文中的 [support@your-domain.com]）。`,
              `    · Update BOTH the Chinese and English legal templates in ${item.file}, set templateNotice to an empty string "" and keep the field in both templates, and configure a real support email (via SUPPORT_EMAIL / site config or by replacing [support@your-domain.com] directly).`,
            ]
          : [
              `    · 请同时修改 ${item.file} 中的中文和英文两份法律模板，把两份模板里的 templateNotice 的内容改成空字符串 ""（保留这一行）（产品名、主体名与已配置的客服邮箱会在运行时自动填充）。`,
              `    · Update BOTH the Chinese and English legal templates in ${item.file} and set templateNotice to an empty string "" while keeping the field in both templates (product/entity name and configured support email auto-populate at runtime).`,
            ]
      blocks.push(
        [
          `- [${item.file} · legal-placeholders]`,
          `  中文：${item.file} 仍有未替换的法律页占位内容：`,
          ...detailLines,
          `  English: ${item.file} still contains unreplaced legal placeholder content at the lines listed above.`,
          `  怎么补 / How to fix:`,
          ...fixLines,
        ].join('\n'),
      )
    } else if (item.location === 'homepage') {
      hasHome = true
      blocks.push(
        [
          `- [${item.file} · homepage]`,
          `  中文：${item.file} 仍是默认占位首页，请替换为你的真实产品页面。`,
          `  English: ${item.file} still renders the unedited starter placeholder homepage.`,
          `  怎么补 / How to fix:`,
          `    · 将 ${item.file} 替换为你的产品首页组件，然后运行 pnpm run deploy:check 验证。`,
          `    · Replace ${item.file} with your real product homepage component, then run pnpm run deploy:check.`,
        ].join('\n'),
      )
    } else {
      blocks.push(`- [${item.file} · ${item.location}] ${item.message}\n  Fix: ${item.suggestion}`)
    }
  }

  const identityNoteZh = hasStaticIdentity ? '[你的产品名称]/[Your Product Name]、[你的公司或主体名称]/[Your Legal Entity]、' : ''
  const identityNoteEn = hasStaticIdentity ? '[Your Product Name]/[你的产品名称], [Your Legal Entity]/[你的公司或主体名称], ' : ''
  const emailNoteZh = hasUnfilledEmail ? '、[support@your-domain.com] 真实客服邮箱' : ''
  const emailNoteEn = hasUnfilledEmail ? ', [support@your-domain.com] real support email' : ''
  const configKeyText = legalConfigKeys.join(', ')
  const promptZh = hasLegalConfig
    ? hasHome
      ? `「请帮我把 src/routes/index.tsx 换成我的真实产品首页，并在 site.config.json 中填写法律页共用配置（${configKeyText}），改完后运行 pnpm run deploy:check 验证。」`
      : `「请帮我在 site.config.json 中填写法律页共用配置（${configKeyText}），改完后运行 pnpm run deploy:check 验证。」`
    : hasHome && hasLegal
      ? `「请帮我把 src/routes/index.tsx 换成我的真实产品首页，并同时更新 src/legal/content.ts 里的中文和英文两份法律页模板（替换${identityNoteZh}生效日期、退款期限、适用司法管辖区${emailNoteZh}，并把 templateNotice 的内容改成空字符串 ""，保留这一行），改完后运行 pnpm run deploy:check 验证。」`
      : hasLegal
        ? `「请帮我同时更新 src/legal/content.ts 里的中文和英文两份法律页模板，把 ${identityNoteZh}[生效日期]/[Effective Date]、[14 天]/[14 days]、[5–10 个工作日]/[5–10 business days]、[适用司法管辖区]/[Your Governing Jurisdiction]${emailNoteZh}替换为我的真实信息，并把两份模板里的 templateNotice 的内容改成空字符串 ""（保留这一行），改完后运行 pnpm run deploy:check 验证。」`
        : '「请帮我把 src/routes/index.tsx 替换为我的真实产品首页，改完后运行 pnpm run deploy:check 验证。」'

  const promptEn = hasLegalConfig
    ? hasHome
      ? `"Please replace src/routes/index.tsx with my real product homepage, fill in the shared legal settings (${configKeyText}) in site.config.json, then run pnpm run deploy:check."`
      : `"Please fill in the shared legal settings (${configKeyText}) in site.config.json, then run pnpm run deploy:check."`
    : hasHome && hasLegal
      ? `"Please replace src/routes/index.tsx with my real product homepage, update both the Chinese and English legal templates in src/legal/content.ts (replace ${identityNoteEn}effective date, refund window, governing jurisdiction${emailNoteEn}, and set templateNotice to an empty string "" and keep the field), then run pnpm run deploy:check."`
      : hasLegal
        ? `"Please update both the Chinese and English legal templates in src/legal/content.ts by replacing ${identityNoteEn}[Effective Date]/[生效日期], [14 days]/[14 天], [5–10 business days]/[5–10 个工作日], [Your Governing Jurisdiction]/[适用司法管辖区]${emailNoteEn} with my real details, set templateNotice to an empty string "" and keep the field in both templates, then run pnpm run deploy:check."`
        : '"Please replace src/routes/index.tsx with my real product homepage, then run pnpm run deploy:check."'

  blocks.push(
    [
      '可直接复制发给你的编程 Agent / Ready-to-copy prompt for your coding agent:',
      `  中文：${promptZh}`,
      `  English: ${promptEn}`,
    ].join('\n'),
  )

  return `${header}\n${blocks.join('\n')}`
}

export function assertDeployReadiness(
  projectRoot = process.cwd(),
  { strict = false, writeWarning = message => console.warn(message) } = {},
) {
  const report = checkDeployReadiness(projectRoot)
  if (report.ok) return report
  const shouldBlock = strict || report.enforce
  const formatted = formatDeployReadinessMessage(report, { blocking: shouldBlock })
  if (shouldBlock) {
    throw new Error(formatted)
  }
  writeWarning(formatted)
  return report
}

export function checkFirstDraft(projectRoot = process.cwd()) {
  const root = resolve(projectRoot)
  const issues = []
  const warnings = []
  let checkedFiles = 0

  const addIssue = (file, location, message, suggestion) => {
    issues.push({ file, location, message, suggestion })
  }
  const addWarning = (file, location, message, suggestion) => {
    warnings.push({ file, location, message, suggestion })
  }

  // 1. product.config.json (single source of truth)
  const productPath = join(root, 'product.config.json')
  const product = readJsonSafe(productPath)
  if (!product || typeof product !== 'object') {
    addIssue(
      'product.config.json',
      'file',
      'Missing or invalid product.config.json.',
      'Create product.config.json with your product name, tagline, audience, primaryAction, and examples.',
    )
  } else {
    checkedFiles += 1
    const name = typeof product.name === 'string' ? product.name.trim() : ''
    const tagline = typeof product.tagline === 'string' ? product.tagline.trim() : ''
    const rawBrief = typeof product.brief === 'string' ? product.brief.trim() : ''
    const audience = typeof product.audience === 'string' ? product.audience.trim() : ''
    if (!name || DEFAULT_NAMES.has(name)) {
      addIssue(
        'product.config.json',
        'name',
        `Product name is still the default placeholder (${name || 'empty'}).`,
        'Set product.config.json "name" to your actual product name.',
      )
    }
    if (!tagline || DEFAULT_TAGLINES.has(tagline)) {
      addIssue(
        'product.config.json',
        'tagline',
        'Product tagline is still the default Launch Studio description.',
        'Set product.config.json "tagline" to a concise one-line description of your product.',
      )
    } else if (
      (rawBrief && tagline === rawBrief) ||
      /^(?:请)?(?:帮我|我想|我要)(?:做|建|搭建)|不要登录|不要视频|不需要注册登录/i.test(tagline)
    ) {
      addIssue(
        'product.config.json',
        'tagline',
        'Product tagline leaks raw user prompt instructions instead of public-facing copy.',
        'Write a clean customer-facing tagline in product.config.json (never copy raw wish instructions into public copy or SEO).',
      )
    }
    if (/^(?:目标用户|Your target users)$/i.test(audience)) {
      addIssue(
        'product.config.json',
        'audience',
        `Product audience is still a generic brief placeholder ("${audience}").`,
        'Replace product.config.json "audience" with your real target audience.',
      )
    }
    if (Array.isArray(product.examples)) {
      product.examples.forEach((example, idx) => {
        const tag = typeof example?.tag === 'string' ? example.tag.trim() : ''
        const title = typeof example?.title === 'string' ? example.title.trim() : ''
        const prompt = typeof example?.prompt === 'string' ? example.prompt.trim() : ''
        if (DEFAULT_EXAMPLE_TITLES.has(title) || DEFAULT_EXAMPLE_PATTERNS.some(re => re.test(`${title} ${prompt}`))) {
          addIssue(
            'product.config.json',
            `examples[${idx}]`,
            `Example #${idx + 1} still contains default starter copy (${title || 'sample'}).`,
            'Replace with an example tailored to your product audience.',
          )
        } else if (
          /^(?:核心场景|用户视角|上线准备|目标用户|Core flow|Customer view|Launch ready)$/i.test(tag) ||
          (rawBrief && prompt === rawBrief)
        ) {
          addIssue(
            'product.config.json',
            `examples[${idx}]`,
            `Example #${idx + 1} still contains auto-derived brief placeholder copy (${tag || title}).`,
            'Replace brief-derived placeholder cards with real customer-facing examples (or remove unused examples).',
          )
        }
      })
    }
  }

  // 2. site.config.json SEO alignment & product.config.json sync check
  const sitePath = join(root, 'site.config.json')
  const site = readJsonSafe(sitePath)
  if (site && typeof site === 'object' && site.officialDemo !== true) {
    checkedFiles += 1
    const seo = site.seo && typeof site.seo === 'object' ? site.seo : {}
    const seoSiteName = String(seo.siteName ?? '').trim()
    const seoTitle = String(seo.title ?? '').trim()
    const seoDesc = String(seo.description ?? '').trim()
    const productName = typeof product?.name === 'string' ? product.name.trim() : ''
    const productTagline = typeof product?.tagline === 'string' ? product.tagline.trim() : ''

    if (DEFAULT_NAMES.has(seoSiteName)) {
      addIssue(
        'site.config.json',
        'seo.siteName',
        'seo.siteName is still "Launch Studio".',
        'Update seo.siteName to match product.config.json "name".',
      )
    } else if (productName && !DEFAULT_NAMES.has(productName) && seoSiteName && seoSiteName !== productName && seo.overrideProduct !== true) {
      addIssue(
        'site.config.json',
        'seo.siteName',
        `seo.siteName ("${seoSiteName}") drifted from product.config.json "name" ("${productName}").`,
        'Sync site.config.json seo.siteName with product.config.json "name" (or set seo.overrideProduct: true intentionally).',
      )
    }

    if (DEFAULT_NAMES.has(seoTitle)) {
      addIssue(
        'site.config.json',
        'seo.title',
        'seo.title is still "Launch Studio".',
        'Update seo.title to match product.config.json "name".',
      )
    } else if (productName && !DEFAULT_NAMES.has(productName) && seoTitle && seoTitle !== productName && seo.overrideProduct !== true) {
      addIssue(
        'site.config.json',
        'seo.title',
        `seo.title ("${seoTitle}") drifted from product.config.json "name" ("${productName}").`,
        'Sync site.config.json seo.title with product.config.json "name" (or set seo.overrideProduct: true intentionally).',
      )
    }

    if (DEFAULT_TAGLINES.has(seoDesc)) {
      addIssue(
        'site.config.json',
        'seo.description',
        'seo.description still uses the default Launch Studio description.',
        'Update seo.description to match product.config.json "tagline".',
      )
    } else if (
      (typeof product?.brief === 'string' && product.brief.trim() && seoDesc === product.brief.trim()) ||
      /^(?:请)?(?:帮我|我想|我要)(?:做|建|搭建)|不要登录|不要视频|不需要注册登录/i.test(seoDesc)
    ) {
      addIssue(
        'site.config.json',
        'seo.description',
        'seo.description leaks raw user prompt instructions into public SEO / share metadata.',
        'Replace site.config.json seo.description with clean customer-facing copy.',
      )
    } else if (productTagline && !DEFAULT_TAGLINES.has(productTagline) && seoDesc && seoDesc !== productTagline && seo.overrideProduct !== true) {
      addIssue(
        'site.config.json',
        'seo.description',
        `seo.description drifted from product.config.json "tagline".`,
        'Sync site.config.json seo.description with product.config.json "tagline".',
      )
    }
  }

  // 3. Favicon presence & content inspection
  const faviconPath = join(root, 'public/favicon.svg')
  checkedFiles += 1
  if (!existsSync(faviconPath)) {
    addIssue(
      'public/favicon.svg',
      'file',
      'Missing public/favicon.svg.',
      'Generate or add public/favicon.svg so browsers do not log 404 favicon errors.',
    )
  } else {
    const svg = readFileSync(faviconPath, 'utf8')
    const titleMatch = svg.match(/<title>([\s\S]*?)<\/title>/i)
    const svgTitle = titleMatch?.[1]?.trim() ?? ''
    const textMatch = svg.match(/<text\b[^>]*>([\s\S]*?)<\/text>/i)
    const svgGlyph = textMatch?.[1]?.trim() ?? ''
    const currentProductName = typeof product?.name === 'string' ? product.name.trim() : ''
    const isDefaultDarkL =
      svg.includes('#171717') && svgGlyph === 'L' && (!svgTitle || DEFAULT_NAMES.has(svgTitle))
    if (DEFAULT_NAMES.has(svgTitle)) {
      addIssue(
        'public/favicon.svg',
        'title',
        `Favicon SVG <title> is still "${svgTitle}".`,
        'Regenerate public/favicon.svg with your product name and brand color.',
      )
    } else if (isDefaultDarkL && currentProductName && expectedFaviconGlyph(currentProductName) !== 'L') {
      addIssue(
        'public/favicon.svg',
        'glyph',
        `Favicon SVG still shows the default dark "L" placeholder instead of "${expectedFaviconGlyph(currentProductName)}".`,
        'Replace public/favicon.svg with an icon matching your product brand.',
      )
    }
  }

  // 4. README headings & sample copy (both README.md and README.zh-CN.md)
  for (const readmeFile of ['README.md', 'README.zh-CN.md']) {
    const abs = join(root, readmeFile)
    if (!existsSync(abs)) continue
    checkedFiles += 1
    const content = readFileSync(abs, 'utf8')
    const firstLine = content.split(/\r?\n/, 1)[0]?.trim() ?? ''
    if (/^#\s+Launch Studio\s*$/i.test(firstLine)) {
      addIssue(
        readmeFile,
        'line 1',
        `${readmeFile} heading is still "# Launch Studio".`,
        'Update the heading to your product name.',
      )
    } else if (/\bLaunch Studio\b/.test(content) && !DEFAULT_NAMES.has(String(product?.name ?? '').trim())) {
      addIssue(
        readmeFile,
        'body',
        `${readmeFile} still mentions the default starter name "Launch Studio".`,
        'Replace leftover "Launch Studio" references with your product name.',
      )
    }
    if (DEFAULT_EXAMPLE_PATTERNS.some(re => re.test(content))) {
      addIssue(
        readmeFile,
        'body',
        `${readmeFile} still references default starter sample items (Focal Arc / Luma / Pulse).`,
        'Replace starter sample references in README with your own product examples.',
      )
    }
  }

  // 5. Marketing changelog (if installed)
  const changelogPath = join(root, 'src/marketing/content/changelog.md')
  if (existsSync(changelogPath)) {
    checkedFiles += 1
    const text = readFileSync(changelogPath, 'utf8')
    for (const { pattern, label } of DEV_LEAK_PATTERNS) {
      if (pattern.test(text)) {
        addIssue(
          'src/marketing/content/changelog.md',
          'body',
          `Changelog contains developer/starter phrasing (${label}).`,
          'Keep changelog entries focused on end-user product updates.',
        )
      }
    }
  }

  // 6. Published marketing blog posts (draft: true posts are ignored)
  const blogDir = join(root, 'src/marketing/content/blog')
  if (existsSync(blogDir)) {
    for (const entry of readdirSync(blogDir, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.endsWith('.md')) continue
      const rel = `src/marketing/content/blog/${entry.name}`
      const raw = readFileSync(join(blogDir, entry.name), 'utf8')
      const { frontmatter, body } = parseFrontmatterSimple(raw)
      const isDraft =
        /^(?:true|1|yes)$/i.test(String(frontmatter.draft ?? '').trim()) ||
        String(frontmatter.status ?? '').trim().toLowerCase() === 'draft'
      if (isDraft) continue
      checkedFiles += 1
      const combined = `${frontmatter.title ?? ''}\n${frontmatter.summary ?? ''}\n${body}`
      for (const { pattern, label } of DEV_LEAK_PATTERNS) {
        if (pattern.test(combined)) {
          addIssue(
            rel,
            'published post',
            `Published blog post contains developer/starter phrasing (${label}).`,
            'Mark sample articles as draft: true or replace them with your own product content.',
          )
        }
      }
    }
  }

  // 7. Homepage route check: MUST replace default building/StudioApp placeholder before shipping first draft
  const homePath = join(root, 'src/routes/index.tsx')
  let homeMountsStudio = false
  let homeMountsPlaceholder = false
  if (existsSync(homePath)) {
    checkedFiles += 1
    const homeSource = readFileSync(homePath, 'utf8')
    homeMountsStudio = fileMountsStudioApp(homePath)
    homeMountsPlaceholder = fileMountsBuildingPlaceholder(homePath)
    if (site?.officialDemo !== true && (homeMountsPlaceholder || homeMountsStudio)) {
      addIssue(
        'src/routes/index.tsx',
        'homepage',
        'Homepage still renders the unedited starter/building placeholder page instead of your real product UI.',
        'Replace src/routes/index.tsx with your product’s first real interactive screen before handing over the preview.',
      )
    }
    if (DEFAULT_EXAMPLE_PATTERNS.some(re => re.test(homeSource))) {
      addIssue(
        'src/routes/index.tsx',
        'content',
        'Homepage route contains leftover sample example copy (Focal Arc / Luma / Pulse).',
        'Replace sample example text with copy for your own product.',
      )
    }
  }

  // 8. Sample `/studio` route guard: flag leftover default StudioApp when unused or after homepage customization
  const studioPath = join(root, 'src/routes/studio.tsx')
  const installedMedia = listInstalledMediaModules(root)
  if (existsSync(studioPath) && site?.officialDemo !== true) {
    checkedFiles += 1
    const studioSource = readFileSync(studioPath, 'utf8')
    const studioMountsDefault = fileMountsStudioApp(studioPath)
    if (studioMountsDefault && installedMedia.length === 0) {
      addIssue(
        'src/routes/studio.tsx',
        'route',
        'Sample /studio route still mounts StudioApp even though no media generation module is installed.',
        'Delete src/routes/studio.tsx or replace it with your own product route.',
      )
    } else if (studioMountsDefault && existsSync(homePath) && !homeMountsStudio && !homeMountsPlaceholder) {
      addIssue(
        'src/routes/studio.tsx',
        'route',
        'Homepage was customized, but src/routes/studio.tsx still mounts the stock sample StudioApp.',
        'Delete src/routes/studio.tsx if unneeded, or replace it with your own app screen.',
      )
    }
    if (DEFAULT_EXAMPLE_PATTERNS.some(re => re.test(studioSource))) {
      addIssue(
        'src/routes/studio.tsx',
        'content',
        'src/routes/studio.tsx contains leftover sample example copy (Focal Arc / Luma / Pulse).',
        'Replace sample copy or remove src/routes/studio.tsx.',
      )
    }
  }

  // 9. 404 route localization check in __root.tsx
  const rootRoutePath = join(root, 'src/routes/__root.tsx')
  if (existsSync(rootRoutePath)) {
    checkedFiles += 1
    const rootSource = readFileSync(rootRoutePath, 'utf8')
    const hasHardcodedEnOnly404 =
      /notFoundComponent\s*:\s*\(\)\s*=>[\s\S]{0,400}>\s*Page not found\s*</.test(rootSource) &&
      !/NOT_FOUND_COPY|页面未找到/.test(rootSource)
    if (hasHardcodedEnOnly404) {
      addIssue(
        'src/routes/__root.tsx',
        'notFoundComponent',
        '404 page renders hardcoded English-only "Page not found".',
        'Localize notFoundComponent for your site languages (for example, Chinese "页面未找到").',
      )
    }
  }

  // 9b. Legal pages & copy (`src/legal/content.ts`, `src/routes/{privacy,terms,refund}.tsx`):
  // Surface a clear warning during first-draft:check (never fail first-draft exit code);
  // production deployment hard-blocks remaining legal placeholders inside `deploy:check`.
  if (site?.officialDemo !== true) {
    const legalFindings = scanLegalPlaceholders(root)
    checkedFiles += legalFindings.length > 0 ? legalFindings.length : 1
    for (const item of legalFindings) {
      addWarning(item.file, item.location, item.message, item.suggestion)
    }
  }

  // 10. Marketing locale files (`src/marketing/locales/*.ts`): catch leftover template media/starter copy
  const marketingLocalesDir = join(root, 'src/marketing/locales')
  if (existsSync(marketingLocalesDir) && site?.officialDemo !== true) {
    const hasLaunchAssistant = existsSync(join(root, 'src/features/installed/launch-assistant.ts'))
    for (const entry of readdirSync(marketingLocalesDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.ts')) continue
      const rel = `src/marketing/locales/${entry.name}`
      checkedFiles += 1
      const text = readFileSync(join(marketingLocalesDir, entry.name), 'utf8')
      if (/\bLaunch Studio\b/.test(text) && !DEFAULT_NAMES.has(String(product?.name ?? '').trim())) {
        addIssue(
          rel,
          'copy',
          `${rel} still mentions "Launch Studio".`,
          'Replace starter brand references in marketing locale copy with your product copy.',
        )
      }
      if (DEFAULT_EXAMPLE_PATTERNS.some(re => re.test(text))) {
        addIssue(
          rel,
          'copy',
          `${rel} still contains default starter sample names (Focal Arc / Luma / Pulse).`,
          'Replace starter sample references in marketing locale copy.',
        )
      }
      for (const { pattern, label } of DEV_LEAK_PATTERNS) {
        if (pattern.test(text)) {
          addIssue(
            rel,
            'copy',
            `${rel} contains developer/starter phrasing (${label}).`,
            'Remove developer/starter terms from customer-facing marketing copy.',
          )
        }
      }
      if (!hasLaunchAssistant) {
        for (const { pattern, label } of MARKETING_MEDIA_LEAK_PATTERNS) {
          if (pattern.test(text)) {
            addIssue(
              rel,
              'copy',
              `${rel} still contains stock media-studio copy (${label}) even though launch-assistant is not installed.`,
              'Replace media-studio placeholder text in src/marketing/locales/ with copy describing your actual product.',
            )
          }
        }
      }
    }
  }

  return {
    ok: issues.length === 0,
    productName: typeof product?.name === 'string' ? product.name : null,
    checkedFiles,
    remaining: issues.length,
    issues,
    warnings,
  }
}

function main() {
  const args = process.argv.slice(2)
  const asJson = args.includes('--json')
  const targetIdx = args.indexOf('--target')
  const targetDir = targetIdx >= 0 && args[targetIdx + 1] ? args[targetIdx + 1] : process.cwd()
  const report = checkFirstDraft(targetDir)

  if (asJson) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  } else if (report.ok) {
    process.stdout.write(
      `first-draft:check passed (${report.productName ?? 'custom product'}): 0 sample residues across ${report.checkedFiles} checked targets.\n`,
    )
    if (report.warnings.length > 0) {
      process.stdout.write(
        `Reminder (${report.warnings.length} item(s) to finish before production deploy / 上线部署前提醒，将在 deploy:check 强拦截):\n`,
      )
      for (const item of report.warnings) {
        process.stdout.write(`- [${item.file} · ${item.location}] ${item.message}\n  Note: ${item.suggestion}\n`)
      }
    }
  } else {
    process.stderr.write(
      `first-draft:check found ${report.remaining} sample residue(s) to replace before shipping:\n`,
    )
    for (const item of report.issues) {
      process.stderr.write(`- [${item.file} · ${item.location}] ${item.message}\n  Fix: ${item.suggestion}\n`)
    }
  }
  if (!report.ok) process.exitCode = 1
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main()
}
