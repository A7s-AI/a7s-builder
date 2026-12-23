/**
 * Zero-dependency ESM GFM Markdown engine for A7s Builder dual-readable docs.
 * Single source of truth producing semantic, XSS-safe HTML for humans and pure
 * GFM Markdown for coding agents.
 */

const CALLOUT_MAP = Object.freeze({
  NOTE: 'note',
  TIP: 'tip',
  WARNING: 'warn',
  CAUTION: 'danger',
})

const DEFAULT_CALLOUT_LABELS = Object.freeze({
  note: 'Note',
  tip: 'Tip',
  warn: 'Warning',
  danger: 'Caution',
})

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/

export function escapeHtml(input) {
  return String(input)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function safeHref(raw) {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed || trimmed.includes('\\') || /[\x00-\x1f\x7f]/.test(trimmed)) {
    return { href: '#', external: false, isA7s: false }
  }
  if (trimmed.startsWith('//')) {
    return { href: '#', external: false, isA7s: false }
  }
  if (/^(https?:\/\/|\/|#|mailto:)/i.test(trimmed)) {
    const external = /^https?:\/\//i.test(trimmed)
    const isA7s = external && /^https:\/\/a7s\.ai(?:\/|\?|#|$)/i.test(trimmed)
    return {
      href: escapeHtml(trimmed),
      external,
      isA7s,
    }
  }
  return { href: '#', external: false, isA7s: false }
}

function safeImageSrc(raw) {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed || trimmed.length > 2048 || trimmed.includes('\\') || /[\x00-\x1f\x7f]/.test(trimmed)) {
    return null
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null
    return parsed.href
  } catch {
    return null
  }
}

export function stripInlineSyntax(text) {
  return String(text ?? '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim()
}

export function slugifyHeading(rawText, seen = new Map()) {
  const plain = stripInlineSyntax(rawText)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 64)
  const base = plain || 'section'
  const count = seen.get(base) ?? 0
  seen.set(base, count + 1)
  return count === 0 ? base : `${base}-${count + 1}`
}

export function estimateReadingMinutes(markdown) {
  const stripped = String(markdown ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`]+`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~|`-]/g, ' ')
  const cjkChars = (stripped.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) ?? []).length
  const nonCjkText = stripped.replace(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g, ' ')
  const latinWords = nonCjkText.split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.round(cjkChars / 320 + latinWords / 200))
}

function updateFenceState(line, activeFence) {
  const trimmed = line.trimStart()
  if (!activeFence) {
    const open = trimmed.match(/^(`{3,}|~{3,})/)
    if (!open) return null
    const char = open[1][0]
    const len = open[1].length
    if (char === '`' && trimmed.slice(len).includes('`')) return null
    return { char, len, info: trimmed.slice(len).trim() }
  }
  const closeRe =
    activeFence.char === '`'
      ? new RegExp(`^\`{${activeFence.len},}[ \\t]*$`)
      : new RegExp(`^~{${activeFence.len},}[ \\t]*$`)
  return closeRe.test(trimmed) ? null : activeFence
}

/**
 * Throws if any fenced code block (``` or ~~~) is left unclosed.
 */
export function assertBalancedFences(markdown, context = 'markdown content') {
  const normalized = String(markdown ?? '').replace(/\r\n?/g, '\n')
  let activeFence = null
  for (const line of normalized.split('\n')) {
    activeFence = updateFenceState(line, activeFence)
  }
  if (activeFence !== null) {
    throw new Error(
      `Unclosed fenced code block (${activeFence.char.repeat(activeFence.len)}) in ${context}.`,
    )
  }
}

function parseQuotedScalar(raw) {
  const quote = raw[0]
  let out = ''
  for (let i = 1; i < raw.length; i++) {
    const ch = raw[i]
    if (quote === '"' && ch === '\\' && i + 1 < raw.length) {
      const next = raw[++i]
      if (next === 'n') out += '\n'
      else if (next === 't') out += '\t'
      else if (next === 'r') out += '\r'
      else out += next
      continue
    }
    if (quote === "'" && ch === "'" && raw[i + 1] === "'") {
      out += "'"
      i++
      continue
    }
    if (ch === quote) return out
    out += ch
  }
  return raw.slice(1)
}

function parseFrontmatterValue(rawValue) {
  const trimmed = rawValue.trim()
  if (!trimmed || trimmed === 'null' || trimmed === '~') return null
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1).trim()
    if (!inner) return []
    const items = []
    let current = ''
    let quote = null
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i]
      if (quote) {
        current += ch
        if (quote === '"' && ch === '\\' && i + 1 < inner.length) {
          current += inner[++i]
        } else if (ch === quote) {
          if (quote === "'" && inner[i + 1] === "'") {
            current += inner[++i]
          } else {
            quote = null
          }
        }
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        current += ch
        continue
      }
      if (ch === ',') {
        const token = current.trim()
        if (token) items.push(parseFrontmatterScalar(token))
        current = ''
        continue
      }
      current += ch
    }
    const last = current.trim()
    if (last) items.push(parseFrontmatterScalar(last))
    return items
  }
  return parseFrontmatterScalar(trimmed)
}

function parseFrontmatterScalar(token) {
  if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) {
    return parseQuotedScalar(token)
  }
  return token
}

/**
 * Parses YAML frontmatter supporting scalars, quoted strings, single-line `[a, b]` arrays, and `null`.
 */
export function parseFrontmatter(raw) {
  const normalized = String(raw ?? '').replace(/\r\n?/g, '\n')
  if (!normalized.startsWith('---\n')) {
    return { frontmatter: {}, body: normalized.trim() }
  }
  let end = normalized.indexOf('\n---\n', 4)
  let bodyOffset = end + 5
  if (end < 0 && normalized.endsWith('\n---')) {
    end = normalized.length - 4
    bodyOffset = normalized.length
  }
  if (end < 0) {
    return { frontmatter: {}, body: normalized.trim() }
  }
  const header = normalized.slice(4, end)
  const body = normalized.slice(bodyOffset).trim()
  const frontmatter = {}
  for (const line of header.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const colon = line.indexOf(':')
    if (colon <= 0) continue
    const key = line.slice(0, colon).trim()
    if (!key) continue
    frontmatter[key] = parseFrontmatterValue(line.slice(colon + 1))
  }
  return { frontmatter, body }
}

const JS_KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'default',
  'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'from',
  'function', 'if', 'import', 'in', 'instanceof', 'interface', 'let', 'new', 'null',
  'of', 'readonly', 'return', 'static', 'switch', 'this', 'throw', 'true', 'try',
  'type', 'typeof', 'undefined', 'var', 'void', 'while',
])

const SH_KEYWORDS = new Set([
  'cd', 'do', 'done', 'echo', 'elif', 'else', 'esac', 'exit', 'export', 'fi', 'for',
  'git', 'if', 'in', 'mkdir', 'node', 'npm', 'npx', 'pnpm', 'rm', 'set', 'then', 'while',
])

const SQL_KEYWORDS = new Set([
  'ABORT', 'ADD', 'ALTER', 'AND', 'AS', 'ASC', 'BEFORE', 'BEGIN', 'BY', 'CHECK',
  'COLUMN', 'COMMIT', 'CONSTRAINT', 'CREATE', 'DEFAULT', 'DELETE', 'DESC', 'DISTINCT',
  'DROP', 'END', 'EXISTS', 'FOREIGN', 'FROM', 'GROUP', 'HAVING', 'IF', 'IN', 'INDEX',
  'INNER', 'INSERT', 'INTEGER', 'INTO', 'IS', 'JOIN', 'KEY', 'LEFT', 'LIMIT', 'NOT',
  'NULL', 'ON', 'OR', 'ORDER', 'PRIMARY', 'RAISE', 'REFERENCES', 'SELECT', 'SET',
  'TABLE', 'TEXT', 'TRIGGER', 'UNIQUE', 'UPDATE', 'VALUES', 'VIEW', 'WHEN', 'WHERE',
])

function span(cls, text) {
  return `<span class="a7s-tok-${cls}">${escapeHtml(text)}</span>`
}

function normalizeLang(lang) {
  const clean = String(lang ?? '').trim().toLowerCase()
  if (['sh', 'bash', 'shell', 'zsh'].includes(clean)) return 'sh'
  if (['ts', 'tsx', 'js', 'mjs', 'cjs', 'jsx', 'typescript', 'javascript'].includes(clean)) return 'js'
  if (clean === 'json' || clean === 'jsonc') return 'json'
  if (clean === 'sql' || clean === 'sqlite') return 'sql'
  if (clean === 'yaml' || clean === 'yml') return 'yaml'
  if (clean === 'md' || clean === 'markdown') return 'md'
  return ''
}

function highlightWithPattern(code, re, classify) {
  let out = ''
  let last = 0
  re.lastIndex = 0
  for (let match = re.exec(code); match !== null; match = re.exec(code)) {
    if (match.index > last) out += escapeHtml(code.slice(last, match.index))
    const cls = classify(match)
    out += cls ? span(cls, match[0]) : escapeHtml(match[0])
    last = match.index + match[0].length
  }
  if (last < code.length) out += escapeHtml(code.slice(last))
  return out
}

/**
 * Single-pass, XSS-safe editorial syntax highlighter using `--a7s-code-*` variables.
 * Covers sh/bash, ts/tsx/js/mjs, json, sql, yaml, and md without external dependencies.
 */
export function highlightCode(code, lang = '') {
  const text = String(code ?? '')
  const kind = normalizeLang(lang)
  if (!kind) return escapeHtml(text)

  if (kind === 'json') {
    const re = /\/\/[^\n]*|"(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|\b(?:true|false|null)\b/g
    return highlightWithPattern(text, re, (m) => {
      const tok = m[0]
      if (tok.startsWith('//')) return 'com'
      if (tok.startsWith('"')) {
        const after = text.slice(m.index + tok.length)
        return /^\s*:/.test(after) ? 'key' : 'str'
      }
      if (/^(?:true|false|null)$/.test(tok)) return 'kw'
      return 'num'
    })
  }

  if (kind === 'js') {
    const re = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b/g
    return highlightWithPattern(text, re, (m) => {
      const tok = m[0]
      if (tok.startsWith('//') || tok.startsWith('/*')) return 'com'
      if (tok[0] === '"' || tok[0] === "'" || tok[0] === '`') return 'str'
      if (/^\d/.test(tok)) return 'num'
      return JS_KEYWORDS.has(tok) ? 'kw' : ''
    })
  }

  if (kind === 'sh') {
    const re = /#[^\n]*|"(?:\\.|[^"\\])*"|'[^']*'|\$[A-Za-z_][A-Za-z0-9_]*|\$\{[^}]+\}|--[a-zA-Z0-9-]+|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_-]*\b/g
    return highlightWithPattern(text, re, (m) => {
      const tok = m[0]
      if (tok.startsWith('#')) {
        const before = text[m.index - 1]
        if (before && !/[\s;&|(]/.test(before)) return ''
        return 'com'
      }
      if (tok[0] === '"' || tok[0] === "'") return 'str'
      if (tok.startsWith('$') || tok.startsWith('--')) return 'key'
      if (/^\d/.test(tok)) return 'num'
      return SH_KEYWORDS.has(tok) ? 'kw' : ''
    })
  }

  if (kind === 'sql') {
    const re = /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b/g
    return highlightWithPattern(text, re, (m) => {
      const tok = m[0]
      if (tok.startsWith('--') || tok.startsWith('/*')) return 'com'
      if (tok[0] === "'") return 'str'
      if (/^\d/.test(tok)) return 'num'
      return SQL_KEYWORDS.has(tok.toUpperCase()) ? 'kw' : ''
    })
  }

  if (kind === 'yaml') {
    return text
      .split('\n')
      .map((line) => {
        const trimmed = line.trimStart()
        if (trimmed.startsWith('#')) return span('com', line)
        const kv = /^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(:)(\s*)(.*)$/.exec(line)
        if (!kv) return escapeHtml(line)
        const [, indent, key, colon, space, rest] = kv
        let renderedRest = escapeHtml(rest)
        if (rest) {
          if (/^("(?:\\.|[^"\\])*"|'[^']*')$/.test(rest)) renderedRest = span('str', rest)
          else if (/^(?:true|false|null|~)$/.test(rest)) renderedRest = span('kw', rest)
          else if (/^-?\d+(?:\.\d+)?$/.test(rest)) renderedRest = span('num', rest)
        }
        return escapeHtml(indent) + span('key', key) + escapeHtml(colon + space) + renderedRest
      })
      .join('\n')
  }

  // Markdown
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*#{1,6}\s/.test(line)) return span('kw', line)
      if (/^\s*>\s?\[!(?:NOTE|TIP|WARNING|CAUTION)\]/i.test(line)) return span('kw', line)
      if (/^\s*```|^\s*~~~/.test(line)) return span('com', line)
      if (/^\s*[-*]\s/.test(line)) return highlightWithPattern(line, /`[^`]+`|\[[^\]]+\]\([^)]+\)/g, (m) => (m[0][0] === '`' ? 'str' : 'key'))
      return highlightWithPattern(line, /`[^`]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*/g, (m) => {
        if (m[0][0] === '`') return 'str'
        if (m[0][0] === '[') return 'key'
        return 'num'
      })
    })
    .join('\n')
}

function findClosingDelimiter(input, delimiter, from) {
  let cursor = from
  while (cursor < input.length) {
    if (input[cursor] === '`') {
      const endCode = input.indexOf('`', cursor + 1)
      if (endCode > cursor) {
        cursor = endCode + 1
        continue
      }
    }
    if (input.startsWith(delimiter, cursor)) {
      if (delimiter === '*' && input[cursor + 1] === '*') {
        cursor += 2
        continue
      }
      return cursor
    }
    cursor++
  }
  return -1
}

function parseLink(input, start) {
  let depth = 0
  let closeBracket = -1
  for (let i = start; i < input.length; i++) {
    if (input[i] === '`') {
      const endCode = input.indexOf('`', i + 1)
      if (endCode > i) {
        i = endCode
        continue
      }
    }
    if (input[i] === '[') depth++
    else if (input[i] === ']') {
      depth--
      if (depth === 0) {
        closeBracket = i
        break
      }
    }
  }
  if (closeBracket < 0 || input[closeBracket + 1] !== '(') return null

  let parenDepth = 0
  let closeParen = -1
  for (let i = closeBracket + 1; i < input.length; i++) {
    const ch = input[i]
    if (ch === '(') parenDepth++
    else if (ch === ')') {
      parenDepth--
      if (parenDepth === 0) {
        closeParen = i
        break
      }
    }
  }
  if (closeParen < 0) return null

  const label = input.slice(start + 1, closeBracket)
  const href = input.slice(closeBracket + 2, closeParen)
  if (!href) return null
  return { label, href, end: closeParen + 1 }
}

function splitTableRow(line) {
  const raw = line.trim()
  let body = raw.startsWith('|') ? raw.slice(1) : raw
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1)
  const cells = []
  let current = ''
  let inCode = false
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch === '\\' && body[i + 1] === '|') {
      current += '|'
      i++
      continue
    }
    if (ch === '`') inCode = !inCode
    if (ch === '|' && !inCode) {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  cells.push(current.trim())
  return cells
}

function joinParagraphLines(lines) {
  let out = ''
  for (const line of lines) {
    if (!out) {
      out = line
      continue
    }
    const prev = out.at(-1) ?? ''
    const next = line.at(0) ?? ''
    const cjkBoundary = CJK_RE.test(prev) && CJK_RE.test(next)
    out += (cjkBoundary ? '' : ' ') + line
  }
  return out
}

function parseTableAlignments(separatorLine, columnCount) {
  const cells = splitTableRow(separatorLine)
  if (cells.length !== columnCount || cells.length === 0) return null
  const alignments = []
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null
    if (cell.startsWith(':') && cell.endsWith(':')) alignments.push('center')
    else if (cell.endsWith(':')) alignments.push('right')
    else alignments.push('left')
  }
  return alignments
}

/**
 * Extracts pure Markdown for a single h2/h3 heading section (inclusive of the heading line)
 * up to the next heading of equal or higher level, ignoring headings inside code fences.
 */
export function extractSectionMarkdown(body, headingId) {
  if (!headingId) return null
  const lines = String(body ?? '').replace(/\r\n?/g, '\n').split('\n')
  const seen = new Map()
  let activeFence = null
  let start = -1
  let targetLevel = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const nextFence = updateFenceState(line, activeFence)
    if (activeFence !== null || nextFence !== null) {
      activeFence = nextFence
      continue
    }
    const m = /^(#{1,4})\s+(.+)$/.exec(line.trim())
    if (!m) continue
    const level = m[1].length
    if (start >= 0 && level <= targetLevel) {
      return lines.slice(start, i).join('\n').trim()
    }
    if (level === 2 || level === 3) {
      const id = slugifyHeading(m[2], seen)
      if (start < 0 && id === headingId) {
        start = i
        targetLevel = level
      }
    }
  }
  return start >= 0 ? lines.slice(start).join('\n').trim() : null
}

/**
 * Formats the canonical Agent Markdown output with the fixed 6-line semantic header
 * followed by the pure original GFM body (zero HTML/JSX).
 */
export function renderAgentMarkdown({ frontmatter = {}, body = '', canonicalUrl = '', rawUrl = '', startUrl = '' }) {
  const since = frontmatter.since ?? 'v1.0.0'
  const updated = frontmatter.updated ?? since
  const appliesTo = `A7s Builder ${since} (updated ${updated})`
  const install = frontmatter.install ?? 'pnpm create:starter --target ../my-app'
  const verify = frontmatter.verify ?? 'pnpm run test:core'
  const header = [
    `Canonical: ${canonicalUrl}`,
    `Raw Markdown: ${rawUrl}`,
    `Back to Start: ${startUrl}`,
    `Applies To: ${appliesTo}`,
    `Install: ${install}`,
    `Verify: ${verify}`,
  ].join('\n')
  return `${header}\n\n${String(body ?? '').replace(/\r\n?/g, '\n').trim()}\n`
}

function renderBlocks(markdown, ctx, options, isNested = false) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let activeFence = null
  let codeLines = []
  let listType = null
  let listItems = []
  let paragraph = []

  const copyCodeLabel = options.labels?.copyCode ?? 'Copy'
  const copyLinkLabel = options.labels?.copyLink ?? 'Copy link'
  const copySectionLabel = options.labels?.copySection ?? 'Copy section'

  function renderInline(line) {
    const parts = []
    let plainStart = 0
    let cursor = 0

    const flushPlain = (end) => {
      if (end > plainStart) parts.push(escapeHtml(line.slice(plainStart, end)))
    }

    while (cursor < line.length) {
      const ch = line[cursor]

      if (ch === '`') {
        const close = line.indexOf('`', cursor + 1)
        if (close > cursor + 1) {
          flushPlain(cursor)
          parts.push(`<code>${escapeHtml(line.slice(cursor + 1, close))}</code>`)
          cursor = close + 1
          plainStart = cursor
          continue
        }
      }

      if (ch === '!' && line[cursor + 1] === '[') {
        const img = parseLink(line, cursor + 1)
        if (img) {
          const cleanSrc = safeImageSrc(img.href)
          flushPlain(cursor)
          if (cleanSrc) {
            ctx.images.push({ src: cleanSrc, alt: img.label })
            const resolved = options.resolveImageSrc ? options.resolveImageSrc(cleanSrc, img.label) : cleanSrc
            const zoomLabel = options.labels?.zoomImage ?? 'Zoom image'
            const wrapZoom = (href, imgTag) =>
              options.zoomImages
                ? `<a class="a7s-zoom" href="${escapeHtml(href)}" aria-label="${escapeHtml(`${zoomLabel}: ${img.label}`)}">${imgTag}</a>`
                : imgTag
            if (typeof resolved === 'string') {
              parts.push(
                wrapZoom(
                  resolved,
                  `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(img.label)}" loading="lazy" decoding="async" class="a7s-doc-img" />`,
                ),
              )
            } else if (resolved && resolved.src) {
              const dims =
                resolved.width && resolved.height
                  ? ` width="${escapeHtml(resolved.width)}" height="${escapeHtml(resolved.height)}"`
                  : ''
              parts.push(
                wrapZoom(
                  resolved.src,
                  `<img src="${escapeHtml(resolved.src)}" alt="${escapeHtml(img.label)}"${dims} loading="lazy" decoding="async" class="a7s-doc-img" />`,
                ),
              )
            } else {
              parts.push(escapeHtml(img.label))
            }
          } else {
            parts.push(escapeHtml(img.label))
          }
          cursor = img.end
          plainStart = cursor
          continue
        }
      }

      if (ch === '[') {
        const link = parseLink(line, cursor)
        if (link?.label) {
          flushPlain(cursor)
          ctx.links.push(link.href.trim())
          const { href, external, isA7s } = safeHref(link.href)
          const relAttr = isA7s
            ? ' target="_blank" rel="noopener"'
            : external
              ? ' target="_blank" rel="noopener noreferrer"'
              : ''
          parts.push(`<a href="${href}"${relAttr}>${renderInline(link.label)}</a>`)
          cursor = link.end
          plainStart = cursor
          continue
        }
      }

      if (ch === '~' && line[cursor + 1] === '~') {
        const close = findClosingDelimiter(line, '~~', cursor + 2)
        if (close > cursor + 2) {
          flushPlain(cursor)
          parts.push(`<del>${renderInline(line.slice(cursor + 2, close))}</del>`)
          cursor = close + 2
          plainStart = cursor
          continue
        }
      }

      if (ch === '*' && line[cursor + 1] === '*') {
        const close = findClosingDelimiter(line, '**', cursor + 2)
        if (close > cursor + 2) {
          flushPlain(cursor)
          parts.push(`<strong>${renderInline(line.slice(cursor + 2, close))}</strong>`)
          cursor = close + 2
          plainStart = cursor
          continue
        }
      }

      if (ch === '*' && line[cursor + 1] !== '*') {
        const close = findClosingDelimiter(line, '*', cursor + 1)
        if (close > cursor + 1) {
          flushPlain(cursor)
          parts.push(`<em>${renderInline(line.slice(cursor + 1, close))}</em>`)
          cursor = close + 1
          plainStart = cursor
          continue
        }
      }

      cursor++
    }

    flushPlain(line.length)
    return parts.join('')
  }

  const flushParagraph = () => {
    if (!paragraph.length) return
    blocks.push(`<p>${renderInline(joinParagraphLines(paragraph))}</p>`)
    paragraph = []
  }

  const flushList = () => {
    if (!listItems.length || !listType) return
    const itemsHtml = listItems
      .map((item) => {
        const task = /^\[( |x|X)\]\s+([\s\S]*)$/.exec(item)
        if (task) {
          const checked = task[1].toLowerCase() === 'x'
          return `<li class="a7s-task"><span class="a7s-check${checked ? ' is-done' : ''}" aria-hidden="true">${checked ? '✓' : ''}</span><span>${renderInline(task[2])}</span></li>`
        }
        return `<li>${renderInline(item)}</li>`
      })
      .join('')
    blocks.push(`<${listType}>${itemsHtml}</${listType}>`)
    listItems = []
    listType = null
  }

  const emitCodeBlock = (info) => {
    const rawLang = String(info ?? '').trim().split(/\s+/)[0] ?? ''
    const safeLang = /^[a-z0-9_+-]{1,24}$/i.test(rawLang) ? rawLang.toLowerCase() : ''
    const code = codeLines.join('\n')
    ctx.codeFences.push({ lang: safeLang, code })
    const highlighter = options.highlight === undefined ? highlightCode : options.highlight
    const bodyHtml = typeof highlighter === 'function' ? highlighter(code, safeLang) : escapeHtml(code)
    const classAttr = safeLang ? ` class="language-${escapeHtml(safeLang)}"` : ''
    const langAttr = safeLang ? ` data-lang="${escapeHtml(safeLang)}"` : ''
    const copyCodeLabel = options.labels?.copyCode ?? 'Copy'
    const mermaidSourceLabel = options.labels?.mermaidSource ?? 'Mermaid source'
    let blockHtml
    if (options.codeCopyButtons !== false) {
      const label = safeLang || 'text'
      blockHtml = `<div class="a7s-code-block"${langAttr}><div class="a7s-code-bar"><span class="a7s-code-lang">${escapeHtml(label)}</span><button type="button" class="a7s-copy-code" aria-label="${escapeHtml(copyCodeLabel)}">${escapeHtml(copyCodeLabel)}</button></div><pre tabindex="0"><code${classAttr}>${bodyHtml}</code></pre></div>`
    } else {
      blockHtml = `<pre${langAttr}><code${classAttr}>${bodyHtml}</code></pre>`
    }
    if (options.foldMermaid && safeLang === 'mermaid') {
      blocks.push(
        `<details class="a7s-doc-mermaid-src"><summary>${escapeHtml(mermaidSourceLabel)}</summary>${blockHtml}</details>`,
      )
    } else {
      blocks.push(blockHtml)
    }
    codeLines = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()

    if (activeFence !== null) {
      const nextFence = updateFenceState(line, activeFence)
      if (nextFence === null) {
        emitCodeBlock(activeFence.info)
        activeFence = null
      } else {
        codeLines.push(line)
      }
      continue
    }

    const maybeOpen = updateFenceState(line, null)
    if (maybeOpen !== null) {
      flushParagraph()
      flushList()
      activeFence = maybeOpen
      codeLines = []
      continue
    }

    if (!trimmed) {
      flushParagraph()
      flushList()
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushParagraph()
      flushList()
      blocks.push('<hr />')
      continue
    }

    // Headings
    const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed)
    if (heading && !isNested) {
      flushParagraph()
      flushList()
      const level = heading[1].length
      const rawText = heading[2]
      if (level === 2 || level === 3) {
        const id = slugifyHeading(rawText, ctx.seenSlugs)
        const headingIdx = ctx.toc.length
        ctx.toc.push({
          id,
          level,
          text: stripInlineSyntax(rawText),
          markdown: extractSectionMarkdown(ctx.rootBody, id) ?? '',
        })
        const idAttr = options.headingIds !== false ? ` id="${escapeHtml(id)}"` : ''
        const headingHtml = `<h${level}${idAttr}>${renderInline(rawText)}</h${level}>`
        if (options.sectionCopyButtons && options.headingIds !== false) {
          blocks.push(
            `<div class="a7s-h-wrap a7s-h${level}-wrap">${headingHtml}<div class="a7s-h-actions"><button type="button" class="a7s-h-btn" data-copy-link="${escapeHtml(id)}" title="${escapeHtml(copyLinkLabel)}" aria-label="${escapeHtml(copyLinkLabel)}">${escapeHtml(copyLinkLabel)}</button><button type="button" class="a7s-h-btn" data-copy-section="${escapeHtml(id)}" data-heading-idx="${headingIdx}" title="${escapeHtml(copySectionLabel)}" aria-label="${escapeHtml(copySectionLabel)}">${escapeHtml(copySectionLabel)}</button></div></div>`,
          )
        } else {
          blocks.push(headingHtml)
        }
      } else {
        blocks.push(`<h${level}>${renderInline(rawText)}</h${level}>`)
      }
      continue
    }

    // GFM Table
    if (trimmed.includes('|') && i + 1 < lines.length) {
      const headerCells = splitTableRow(trimmed)
      const alignments = parseTableAlignments(lines[i + 1], headerCells.length)
      if (alignments) {
        flushParagraph()
        flushList()
        const bodyRows = []
        let rowIdx = i + 2
        while (rowIdx < lines.length) {
          const candidate = lines[rowIdx].trim()
          if (!candidate || !candidate.includes('|')) break
          const cells = splitTableRow(candidate)
          if (cells.length === 0) break
          bodyRows.push(cells)
          rowIdx++
        }
        const alignClass = (align) => (align === 'center' ? ' class="a7s-align-center"' : align === 'right' ? ' class="a7s-align-right"' : '')
        const thead = `<thead><tr>${headerCells
          .map((cell, idx) => `<th scope="col"${alignClass(alignments[idx])}>${renderInline(cell)}</th>`)
          .join('')}</tr></thead>`
        const tbody =
          bodyRows.length > 0
            ? `<tbody>${bodyRows
                .map(
                  (row) =>
                    `<tr>${headerCells
                      .map((_, idx) => `<td${alignClass(alignments[idx])}>${renderInline(row[idx] ?? '')}</td>`)
                      .join('')}</tr>`,
                )
                .join('')}</tbody>`
            : ''
        const tableHtml = `<table>${thead}${tbody}</table>`
        blocks.push(options.wrapWideTables !== false ? `<div class="a7s-table-wrap" tabindex="0">${tableHtml}</div>` : tableHtml)
        i = rowIdx - 1
        continue
      }
    }

    // Blockquote & native GFM Callouts (> [!NOTE], > [!TIP], > [!WARNING], > [!CAUTION])
    if (/^>\s?/.test(trimmed)) {
      flushParagraph()
      flushList()
      const qLines = []
      while (i < lines.length && /^>\s?/.test(lines[i].trimStart())) {
        qLines.push(lines[i].trimStart().replace(/^>\s?/, ''))
        i++
      }
      i--
      const marker = /^\[!(NOTE|TIP|WARNING|CAUTION)\](?:\s+(.*))?$/i.exec(qLines[0]?.trim() ?? '')
      if (marker) {
        const type = CALLOUT_MAP[marker[1].toUpperCase()]
        const customTitle = (marker[2] ?? '').trim()
        const label =
          customTitle ||
          (typeof options.resolveCalloutLabel === 'function'
            ? options.resolveCalloutLabel(type)
            : DEFAULT_CALLOUT_LABELS[type])
        const rest = qLines.slice(1).join('\n').trim()
        const innerHtml = rest ? renderBlocks(rest, ctx, { ...options, sectionCopyButtons: false }, true) : ''
        blocks.push(
          `<aside class="a7s-callout a7s-callout-${type}" role="note"><p class="a7s-callout-title">${escapeHtml(label)}</p>${innerHtml}</aside>`,
        )
      } else {
        const innerHtml = renderBlocks(qLines.join('\n'), ctx, { ...options, sectionCopyButtons: false }, true)
        blocks.push(`<blockquote>${innerHtml}</blockquote>`)
      }
      continue
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      flushParagraph()
      if (listType && listType !== 'ul') flushList()
      listType = 'ul'
      listItems.push(trimmed.replace(/^[-*]\s+/, ''))
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      flushParagraph()
      if (listType && listType !== 'ol') flushList()
      listType = 'ol'
      listItems.push(trimmed.replace(/^\d+\.\s+/, ''))
      continue
    }

    flushList()
    paragraph.push(trimmed)
  }

  if (activeFence !== null) {
    throw new Error(`Unclosed fenced code block (${activeFence.char.repeat(activeFence.len)}) in ${options.context ?? 'markdown document'}.`)
  }
  flushParagraph()
  flushList()
  return blocks.join('\n')
}

/**
 * Parses a full Markdown document with frontmatter into HTML + TOC + extracted assets/links/fences.
 */
export function parseMarkdownDocument(raw, options = {}) {
  const { frontmatter, body } = parseFrontmatter(raw)
  assertBalancedFences(body, options.context ?? 'markdown document')
  const ctx = {
    rootBody: body,
    toc: [],
    seenSlugs: new Map(),
    images: [],
    links: [],
    codeFences: [],
  }
  const html = renderBlocks(body, ctx, options, false)
  return {
    frontmatter,
    body,
    html,
    toc: ctx.toc,
    readingMinutes: estimateReadingMinutes(body),
    images: ctx.images,
    links: ctx.links,
    codeFences: ctx.codeFences,
  }
}
