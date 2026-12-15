// First-party A7s.ai reverse proxy, AI crawler server-side collection, and runtime script injection.
// Pure dependency-injected helpers (SOLID DIP) for 100% offline unit testing.

export const UPSTREAM_ORIGIN = 'https://a7s.ai'
export const UPSTREAM_SCRIPT_URL = `${UPSTREAM_ORIGIN}/js/a7s-privacy.js`
export const UPSTREAM_EVENT_URL = `${UPSTREAM_ORIGIN}/api/event`
export const UPSTREAM_COLLECT_URL = `${UPSTREAM_ORIGIN}/api/collect`

export const MAX_EVENT_BODY_BYTES = 8192
export const MAX_SCRIPT_BODY_BYTES = 512 * 1024
export const BODY_READ_TIMEOUT_MS = 10_000
export const UPSTREAM_TIMEOUT_MS = 5_000

export const FORWARDED_EVENT_STATUSES = new Set([202, 400, 401, 408, 413, 429, 503])
export const SITE_KEY_PATTERN = /^s_[A-Za-z0-9_-]{4,128}$/
export const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/
export const EXCLUDED_COUNTRY_CODES = new Set(['XX', 'T1'])

// Explicit AI crawlers, AI assistants, known search/social crawlers, and programmatic HTTP clients.
// Deliberately avoids bare "bot" substring matching so regular browsers or UAs containing
// "robot", "bottom", "cubot", etc. are never misclassified as automated crawlers.
export const AUTOMATED_UA_PATTERN =
  /\b(?:GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-Web|Claude-User|Anthropic-AI|PerplexityBot|Perplexity-User|Google-Extended|GoogleOther|Applebot|Bingbot|Bytespider|CCBot|DuckDuckBot|Meta-ExternalAgent|Meta-ExternalFetcher|MistralAI-User|Cohere-AI|DeepSeek|Googlebot|YandexBot|Baiduspider|Slurp|Sogou|Exabot|Facebot|Twitterbot|LinkedInBot|Discordbot|TelegramBot|AhrefsBot|SemrushBot|PetalBot|Amazonbot|YouBot|Diffbot|ia_archiver|HeadlessChrome|python-requests|python-httpx|Go-http-client|undici)\b|\b(?:curl|wget|httpx|okhttp|axios)\/|(?<![a-z])(?:crawler|spider)(?![a-z])/i

const COLLECTIBLE_EXACT_PATHS = new Set(['/start.md', '/llms.txt', '/robots.txt', '/sitemap.xml'])
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/g
const PERCENT_PAIR_RE = /%[0-9a-fA-F]{2}/

function sanitizeHeaderValue(value) {
  if (typeof value !== 'string') return ''
  return value.replace(CONTROL_CHARS_RE, '').trim()
}

/**
 * Normalizes raw Cloudflare geo strings (`request.cf.region` / `request.cf.city`) for single-encoded ASCII headers:
 * 1. Strips all C0/DEL control characters (including `\t`, `\r`, `\n`) before encoding.
 * 2. If the value already contains valid percent-encoding (e.g. `New%20York`), decodes once, strips any
 *    decoded control characters, and re-encodes once so `New%20York` never double-encodes to `New%2520York`.
 */
export function encodeCfGeoHeader(raw) {
  if (typeof raw !== 'string') return ''
  let cleaned = raw.replace(CONTROL_CHARS_RE, '').trim()
  if (!cleaned) return ''
  if (PERCENT_PAIR_RE.test(cleaned)) {
    try {
      const decoded = decodeURIComponent(cleaned).replace(CONTROL_CHARS_RE, '').trim()
      if (!decoded) return ''
      cleaned = decoded
    } catch {
      // Malformed percent sequence; keep stripped raw value and encode once below.
    }
  }
  return encodeURIComponent(cleaned)
}

export function isValidSiteKey(siteKey) {
  return typeof siteKey === 'string' && SITE_KEY_PATTERN.test(siteKey.trim())
}

export function buildA7sScriptTag(siteKey) {
  const key = typeof siteKey === 'string' ? siteKey.trim() : ''
  if (!SITE_KEY_PATTERN.test(key)) return ''
  return `<script defer data-site="${key}" data-api="/_a7s/e" data-scroll-depth data-outbound-links data-url-privacy="standard" referrerpolicy="no-referrer" src="/_a7s/s.js"></script>`
}

export function injectA7sScriptTag(html, env) {
  if (typeof html !== 'string' || !isValidSiteKey(env?.A7S_SITE_KEY)) return html
  if (html.includes('src="/_a7s/s.js"')) return html
  const idx = html.indexOf('</head>')
  if (idx === -1) return html
  const tag = buildA7sScriptTag(env.A7S_SITE_KEY)
  return `${html.slice(0, idx)}  ${tag}\n${html.slice(idx)}`
}

function parseIpv4Octets(ip) {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  const octets = []
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null
    const value = Number(part)
    if (value < 0 || value > 255) return null
    octets.push(value)
  }
  return octets
}

// Strict IANA IPv4 Special-Purpose Address Registry global reachability check.
function isGloballyReachableIpv4([a, b, c, d]) {
  if (a === 0) return false // 0.0.0.0/8 ("This network")
  if (a === 10) return false // 10.0.0.0/8 (Private-Use RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return false // 100.64.0.0/10 (Shared Address Space RFC 6598)
  if (a === 127) return false // 127.0.0.0/8 (Loopback)
  if (a === 169 && b === 254) return false // 169.254.0.0/16 (Link-Local RFC 3927)
  if (a === 172 && b >= 16 && b <= 31) return false // 172.16.0.0/12 (Private-Use RFC 1918)
  if (a === 192 && b === 0 && c === 0) {
    // 192.0.0.0/24 (IETF Protocol Assignments): only 192.0.0.9/32 and 192.0.0.10/32 are Globally Reachable.
    return d === 9 || d === 10
  }
  if (a === 192 && b === 0 && c === 2) return false // 192.0.2.0/24 (Documentation TEST-NET-1)
  if (a === 192 && b === 88 && c === 99) return false // 192.88.99.0/24 (Deprecated 6to4 / 6a44-relay)
  if (a === 192 && b === 168) return false // 192.168.0.0/16 (Private-Use RFC 1918)
  if (a === 198 && (b === 18 || b === 19)) return false // 198.18.0.0/15 (Benchmarking RFC 2544)
  if (a === 198 && b === 51 && c === 100) return false // 198.51.100.0/24 (Documentation TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return false // 203.0.113.0/24 (Documentation TEST-NET-3)
  if (a >= 224) return false // 224.0.0.0/4 (Multicast) & 240.0.0.0/4 (Reserved / Limited Broadcast)
  return true
}

function parseIpv6Groups(ip) {
  if (!ip.includes(':') || ip.includes('%') || ip.includes('[') || ip.includes(']')) return null
  const doubleColonParts = ip.split('::')
  if (doubleColonParts.length > 2) return null

  const parseSegmentList = (raw, allowEmbeddedIpv4) => {
    if (!raw) return []
    const tokens = raw.split(':')
    const groups = []
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (!token) return null
      if (token.includes('.')) {
        if (!allowEmbeddedIpv4 || i !== tokens.length - 1) return null
        const octets = parseIpv4Octets(token)
        if (!octets) return null
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3])
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(token)) return null
        groups.push(Number.parseInt(token, 16))
      }
    }
    return groups
  }

  if (doubleColonParts.length === 1) {
    const groups = parseSegmentList(doubleColonParts[0], true)
    return groups && groups.length === 8 ? groups : null
  }

  const left = parseSegmentList(doubleColonParts[0], false)
  const right = parseSegmentList(doubleColonParts[1], true)
  if (!left || !right) return null
  const missing = 8 - (left.length + right.length)
  if (missing < 1) return null
  return [...left, ...new Array(missing).fill(0), ...right]
}

// Strict IANA IPv6 Special-Purpose Address Registry global reachability check:
// - IPv4-mapped IPv6 (::ffff:0:0/96): recursively delegates to `isGloballyReachableIpv4` on the embedded IPv4
//   so dual-stack edges mapping real public IPv4 (e.g. ::ffff:1.1.1.1) pass while private/doc/benchmark mappings
//   (e.g. ::ffff:127.0.0.1, ::ffff:192.0.2.1, ::ffff:198.18.0.1) are strictly rejected.
// - NAT64 Well-Known Prefix (64:ff9b::/96, IANA Globally Reachable = True; RFC 6052 §3.1): recursively delegates
//   to `isGloballyReachableIpv4` on the embedded IPv4 so globally reachable targets pass while private/doc targets
//   (e.g. 64:ff9b::10.0.0.1, 64:ff9b::192.0.2.1) and Local-Use NAT64 (64:ff9b:1::/48) are rejected.
// - All other non-2000::/3 space (::, ::1, ::/96, 64:ff9b:1::/48, 100::/64, 100:0:0:1::/64, 5f00::/16,
//   fc00::/7, fe80::/10, ff00::/8, and unallocated unicast) is rejected.
// - Inside 2000::/3, special non-globally-reachable blocks (2001::/23 except explicit IANA Globally Reachable
//   exceptions, 2001:db8::/32, 2002::/16, and 3fff::/20) are rejected.
function isGloballyReachableIpv6(g) {
  const isAllZeroPrefix = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0

  // IPv4-mapped IPv6 (::ffff:0:0/96): check mapped IPv4 with identical IPv4 global reachability rules.
  if (isAllZeroPrefix && g[5] === 0xffff) {
    const octets = [(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff]
    return isGloballyReachableIpv4(octets)
  }

  // NAT64 Well-Known Prefix (64:ff9b::/96, RFC 6052 §3.1): globally reachable only for globally reachable embedded IPv4.
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    const octets = [(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff]
    return isGloballyReachableIpv4(octets)
  }

  // Reject everything outside Global Unicast 2000::/3 (covers ::, ::1, ::/96, 64:ff9b:1::/48,
  // 100::/64, 100:0:0:1::/64, 5f00::/16, fc00::/7, fe80::/10, fec0::/10, ff00::/8, and unallocated space).
  if ((g[0] & 0xe000) !== 0x2000) return false

  // 2001::/23 (IETF Protocol Assignments): Globally Reachable = False except explicit IANA True exceptions.
  if (g[0] === 0x2001 && (g[1] & 0xfe00) === 0x0000) {
    const isAnycastHost =
      g[1] === 0x0001 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && g[6] === 0 &&
      (g[7] === 0x0001 || g[7] === 0x0002 || g[7] === 0x0003) // 2001:1::{1,2,3}/128
    if (isAnycastHost) return true
    if (g[1] === 0x0003) return true // 2001:3::/32 (AMT)
    if (g[1] === 0x0004 && g[2] === 0x0112) return true // 2001:4:112::/48 (AS112-v6)
    if ((g[1] & 0xfff0) === 0x0020) return true // 2001:20::/28 (ORCHIDv2)
    if ((g[1] & 0xfff0) === 0x0030) return true // 2001:30::/28 (Drone Remote ID)
    return false
  }

  if (g[0] === 0x2001 && g[1] === 0x0db8) return false // 2001:db8::/32 (Documentation)
  if (g[0] === 0x2002) return false // 2002::/16 (6to4)
  if (g[0] === 0x3fff && (g[1] & 0xf000) === 0x0000) return false // 3fff::/20 (Documentation RFC 9637)

  return true
}

export function isValidPublicIp(raw) {
  if (typeof raw !== 'string' || !raw || raw.includes(',') || /\s/.test(raw) || CONTROL_CHARS_RE.test(raw)) {
    return false
  }
  if (raw.includes(':')) {
    const groups = parseIpv6Groups(raw)
    return Boolean(groups && isGloballyReachableIpv6(groups))
  }
  const octets = parseIpv4Octets(raw)
  return Boolean(octets && isGloballyReachableIpv4(octets))
}

export function extractPublicClientIp(request) {
  const raw = request?.headers?.get('cf-connecting-ip')
  if (typeof raw !== 'string') return null
  return isValidPublicIp(raw) ? raw : null
}

function createUpstreamSignal(requestSignal, timeoutMs) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const signal = requestSignal ? AbortSignal.any([requestSignal, timeoutSignal]) : timeoutSignal
  return { signal, timeoutSignal }
}

function isTimeoutError(error, timeoutSignal) {
  return Boolean(timeoutSignal?.aborted || error?.name === 'TimeoutError')
}

async function readBoundedStream(body, {
  maxBytes,
  timeoutMs,
  timeoutSignal,
  abortSignal,
  contentLengthHeader,
  tooLargeStatus = 413,
  timeoutStatus = 408,
  readErrorStatus = 400,
}) {
  if (contentLengthHeader !== null && contentLengthHeader !== undefined) {
    const parsedLength = Number(String(contentLengthHeader).trim())
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      body?.cancel?.().catch(() => {})
      return { ok: false, reason: 'too_large', status: tooLargeStatus }
    }
  }

  if (!body) {
    return { ok: true, bytes: new Uint8Array(0) }
  }

  const reader = body.getReader()
  const chunks = []
  let total = 0
  let settled = false
  let failureResult = null
  let timer = null
  let onAbort = null
  let onTimeoutSignal = null

  const raceFailure = new Promise((resolve) => {
    const fail = (result) => {
      if (settled) return
      settled = true
      failureResult = result
      resolve(result)
      reader.cancel().catch(() => {})
    }

    if (timeoutSignal) {
      if (timeoutSignal.aborted) {
        fail({ ok: false, reason: 'timeout', status: timeoutStatus })
        return
      }
      onTimeoutSignal = () => fail({ ok: false, reason: 'timeout', status: timeoutStatus })
      timeoutSignal.addEventListener('abort', onTimeoutSignal, { once: true })
    } else if (typeof timeoutMs === 'number') {
      timer = setTimeout(() => {
        fail({ ok: false, reason: 'timeout', status: timeoutStatus })
      }, timeoutMs)
    }

    if (abortSignal) {
      if (abortSignal.aborted) {
        fail({ ok: false, reason: 'aborted', status: 499 })
        return
      }
      onAbort = () => fail({ ok: false, reason: 'aborted', status: 499 })
      abortSignal.addEventListener('abort', onAbort, { once: true })
    }
  })

  try {
    while (true) {
      const outcome = await Promise.race([
        reader.read().then((step) => ({ kind: 'read', step })),
        raceFailure.then((failure) => ({ kind: 'failure', failure })),
      ])

      if (failureResult) return failureResult
      if (outcome.kind === 'failure') return outcome.failure

      const { done, value } = outcome.step
      if (done) break
      if (!value || value.byteLength === 0) continue

      total += value.byteLength
      if (total > maxBytes) {
        settled = true
        reader.cancel().catch(() => {})
        return { ok: false, reason: 'too_large', status: tooLargeStatus }
      }
      chunks.push(value)
    }

    if (failureResult) return failureResult
    settled = true
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    return { ok: true, bytes }
  } catch (error) {
    if (failureResult) return failureResult
    if (isTimeoutError(error, timeoutSignal)) return { ok: false, reason: 'timeout', status: timeoutStatus }
    if (abortSignal?.aborted) return { ok: false, reason: 'aborted', status: 499 }
    return { ok: false, reason: 'read_error', status: readErrorStatus }
  } finally {
    settled = true
    if (timer !== null) clearTimeout(timer)
    if (timeoutSignal && onTimeoutSignal) timeoutSignal.removeEventListener('abort', onTimeoutSignal)
    if (abortSignal && onAbort) abortSignal.removeEventListener('abort', onAbort)
    try {
      reader.releaseLock()
    } catch {}
  }
}

export function readBoundedBody(request, { maxBytes = MAX_EVENT_BODY_BYTES, timeoutMs = BODY_READ_TIMEOUT_MS } = {}) {
  return readBoundedStream(request.body, {
    maxBytes,
    timeoutMs,
    abortSignal: request.signal,
    contentLengthHeader: request.headers.get('content-length'),
    tooLargeStatus: 413,
    timeoutStatus: 408,
    readErrorStatus: 400,
  })
}

export async function handleScriptProxy(request, fetchFn = fetch, securityHeaders = {}, options = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {
      status: 405,
      headers: { ...securityHeaders, Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
    })
  }

  const upstreamHeaders = new Headers()
  const ifNoneMatch = sanitizeHeaderValue(request.headers.get('if-none-match'))
  if (ifNoneMatch) upstreamHeaders.set('if-none-match', ifNoneMatch)
  const ifModifiedSince = sanitizeHeaderValue(request.headers.get('if-modified-since'))
  if (ifModifiedSince) upstreamHeaders.set('if-modified-since', ifModifiedSince)

  const timeoutMs = options.upstreamTimeoutMs ?? UPSTREAM_TIMEOUT_MS
  const { signal, timeoutSignal } = createUpstreamSignal(request.signal, timeoutMs)

  let upstream
  try {
    upstream = await fetchFn(UPSTREAM_SCRIPT_URL, {
      method: request.method,
      headers: upstreamHeaders,
      redirect: 'manual',
      signal,
    })
  } catch (error) {
    if (isTimeoutError(error, timeoutSignal)) {
      return new Response(null, {
        status: 504,
        headers: { ...securityHeaders, 'Cache-Control': 'no-store' },
      })
    }
    if (request.signal?.aborted) {
      return new Response(null, { status: 499, headers: { ...securityHeaders, 'Cache-Control': 'no-store' } })
    }
    return new Response(null, {
      status: 502,
      headers: { ...securityHeaders, 'Cache-Control': 'no-store' },
    })
  }

  const outHeaders = new Headers(securityHeaders)
  const etag = sanitizeHeaderValue(upstream.headers?.get('etag'))
  const cacheControl = sanitizeHeaderValue(upstream.headers?.get('cache-control'))
  if (etag) outHeaders.set('ETag', etag)
  outHeaders.set('Cache-Control', cacheControl || 'public, max-age=3600')

  if (upstream.status === 304) {
    upstream.body?.cancel?.().catch(() => {})
    return new Response(null, { status: 304, headers: outHeaders })
  }

  if (upstream.status === 200) {
    outHeaders.set('Content-Type', 'application/javascript; charset=utf-8')
    if (request.method === 'HEAD') {
      upstream.body?.cancel?.().catch(() => {})
      return new Response(null, { status: 200, headers: outHeaders })
    }

    const bodyResult = await readBoundedStream(upstream.body, {
      maxBytes: options.maxScriptBytes ?? MAX_SCRIPT_BODY_BYTES,
      timeoutSignal,
      abortSignal: request.signal,
      contentLengthHeader: upstream.headers?.get('content-length'),
      tooLargeStatus: 502,
      timeoutStatus: 504,
      readErrorStatus: 502,
    })
    if (!bodyResult.ok) {
      return new Response(null, {
        status: bodyResult.status,
        headers: { ...securityHeaders, 'Cache-Control': 'no-store' },
      })
    }

    outHeaders.set('Content-Length', String(bodyResult.bytes.byteLength))
    return new Response(bodyResult.bytes, { status: 200, headers: outHeaders })
  }

  upstream.body?.cancel?.().catch(() => {})
  return new Response(null, {
    status: 502,
    headers: { ...securityHeaders, 'Cache-Control': 'no-store' },
  })
}

export async function handleEventProxy(request, env, fetchFn = fetch, securityHeaders = {}, options = {}) {
  if (request.method !== 'POST') {
    return new Response(null, {
      status: 405,
      headers: { ...securityHeaders, Allow: 'POST', 'Cache-Control': 'no-store' },
    })
  }

  const token = typeof env?.A7S_PROXY_TOKEN === 'string' ? env.A7S_PROXY_TOKEN.trim() : ''
  if (!token) {
    request.body?.cancel?.().catch(() => {})
    return new Response(null, {
      status: 204,
      headers: { ...securityHeaders, 'Cache-Control': 'no-store' },
    })
  }

  const bodyResult = await readBoundedBody(request, {
    maxBytes: options.maxBytes ?? MAX_EVENT_BODY_BYTES,
    timeoutMs: options.bodyTimeoutMs ?? BODY_READ_TIMEOUT_MS,
  })
  if (!bodyResult.ok) {
    return new Response(null, {
      status: bodyResult.status,
      headers: { ...securityHeaders, 'Cache-Control': 'no-store' },
    })
  }

  const forwardHeaders = new Headers({
    'Content-Type': sanitizeHeaderValue(request.headers.get('content-type')) || 'text/plain; charset=utf-8',
    'X-A7s-Proxy-Token': token,
  })

  const userAgent = sanitizeHeaderValue(request.headers.get('user-agent'))
  if (userAgent) forwardHeaders.set('User-Agent', userAgent)

  const clientIp = extractPublicClientIp(request)
  if (clientIp) forwardHeaders.set('X-A7s-Client-IP', clientIp)

  const cf = request?.cf && typeof request.cf === 'object' ? request.cf : null
  const rawCountry = typeof cf?.country === 'string' ? cf.country : ''
  const country = rawCountry.toUpperCase()
  if (COUNTRY_CODE_PATTERN.test(country) && !EXCLUDED_COUNTRY_CODES.has(country)) {
    forwardHeaders.set('X-A7s-Country', country)
  }

  const region = encodeCfGeoHeader(cf?.region)
  if (region) forwardHeaders.set('X-A7s-Region', region)

  const city = encodeCfGeoHeader(cf?.city)
  if (city) forwardHeaders.set('X-A7s-City', city)

  const timeoutMs = options.upstreamTimeoutMs ?? UPSTREAM_TIMEOUT_MS
  const { signal, timeoutSignal } = createUpstreamSignal(request.signal, timeoutMs)

  let upstream
  try {
    upstream = await fetchFn(UPSTREAM_EVENT_URL, {
      method: 'POST',
      headers: forwardHeaders,
      body: bodyResult.bytes,
      redirect: 'manual',
      signal,
    })
  } catch (error) {
    if (request.signal?.aborted && !isTimeoutError(error, timeoutSignal)) {
      return new Response(null, { status: 499, headers: { ...securityHeaders, 'Cache-Control': 'no-store' } })
    }
    return new Response(null, {
      status: 502,
      headers: { ...securityHeaders, 'Cache-Control': 'no-store' },
    })
  }

  upstream.body?.cancel?.().catch(() => {})

  if (FORWARDED_EVENT_STATUSES.has(upstream.status)) {
    const outHeaders = new Headers({ ...securityHeaders, 'Cache-Control': 'no-store' })
    const retryAfter = upstream.status === 429 ? sanitizeHeaderValue(upstream.headers?.get('retry-after')) : ''
    if (retryAfter) outHeaders.set('Retry-After', retryAfter)
    return new Response(null, { status: upstream.status, headers: outHeaders })
  }

  return new Response(null, {
    status: 502,
    headers: { ...securityHeaders, 'Cache-Control': 'no-store' },
  })
}

export function isCollectibleTarget(pathname, response) {
  if (COLLECTIBLE_EXACT_PATHS.has(pathname)) return true
  if (pathname.startsWith('/_a7s/') || pathname.startsWith('/assets/')) return false
  const contentType = response?.headers?.get('content-type') || ''
  return /\btext\/html\b/i.test(contentType)
}

const ALLOWED_UTM_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']

function minimizeCollectUrl(url) {
  const clean = new URL(url.origin + url.pathname)
  for (const key of ALLOWED_UTM_PARAMS) {
    const val = url.searchParams.get(key)
    if (val) clean.searchParams.set(key, val)
  }
  return clean.toString()
}

function minimizeReferer(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin
    }
  } catch {}
  return ''
}

export function maybeCollectBotHit(request, response, env, ctx, fetchFn = fetch, options = {}) {
  const secretKey = typeof env?.A7S_SECRET_KEY === 'string' ? env.A7S_SECRET_KEY.trim() : ''
  if (!secretKey) return false
  if (request.method !== 'GET' && request.method !== 'HEAD') return false
  if (!response || response.status !== 200) return false

  let url
  try {
    url = new URL(request.url)
  } catch {
    return false
  }
  if (!isCollectibleTarget(url.pathname, response)) return false

  const ua = request.headers.get('user-agent') || ''
  if (!ua || !AUTOMATED_UA_PATTERN.test(ua)) return false

  const ip = extractPublicClientIp(request)
  if (!ip) return false

  const event = {
    t: Math.floor((options.nowMs ?? Date.now()) / 1000),
    u: minimizeCollectUrl(url),
    ua,
    ip,
    r: minimizeReferer(request.headers.get('referer')),
    st: response.status,
  }

  const signatureAgent = sanitizeHeaderValue(request.headers.get('signature-agent'))
  if (signatureAgent) {
    event.sa = signatureAgent.slice(0, 256)
  }

  const timeoutMs = options.upstreamTimeoutMs ?? UPSTREAM_TIMEOUT_MS
  const task = Promise.resolve()
    .then(() =>
      fetchFn(UPSTREAM_COLLECT_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ events: [event] }),
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      }),
    )
    .then((res) => {
      res?.body?.cancel?.().catch(() => {})
    })
    .catch(() => {})

  if (typeof ctx?.waitUntil === 'function') {
    ctx.waitUntil(task)
  }
  return true
}
