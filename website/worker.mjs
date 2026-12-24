import { homePath, language, localeKey, locales, root } from './locales.mjs'
import {
  handleEventProxy,
  handleScriptProxy,
  injectA7sScriptTag,
  isValidSiteKey,
  maybeCollectBotHit,
} from './a7s-proxy.mjs'

const knownPages = new Set([''])
const LANG_COOKIE = 'a7s_builder_lang'
const nonEnLocaleGroup = Object.keys(locales).filter(k => k !== 'en').join('|')
const docsMdRe = new RegExp(`^\\/(?:(${nonEnLocaleGroup})\\/)?docs\\/([a-z0-9-]+)\\.md$`)
const docsHtmlRe = new RegExp(`^\\/(?:(${nonEnLocaleGroup})\\/)?docs(?:\\/([a-z0-9-]+))?(\\/?)$`)
const docsAnyLocaleRe = /^\/([a-z]{2}(?:[-_][a-z]{2,4})?)\/docs(\/.*)?$/i
const llmsRe = /^\/llms(?:-full|-(en|zh|ja|ko|de|es|fr|pt))\.txt$/
const searchJsonRe = new RegExp(`^\\/docs\\/search-(en|${nonEnLocaleGroup})\\.[a-f0-9]{16}\\.json$`)
const downloadRe = /^\/download\/(?:a7s-builder-(?:latest|v\d+\.\d+\.\d+(?:-[a-z0-9.]+)?)\.tar\.gz|samples\/[a-f0-9]{16}\/launch-(?:kit\.zip|film(?:-no-music)?\.mp4))$/
const docsAssetRe = /^\/assets\/docs\/[a-z0-9/_-]+\.[a-f0-9]{16}\.(webp|png|svg)$/

export function prefersMarkdown(acceptHeader = '') {
  if (typeof acceptHeader !== 'string' || !acceptHeader) return false
  let mdScore = -1
  let mdSpec = -1
  let htmlScore = -1
  let htmlSpec = -1
  for (const part of acceptHeader.split(',')) {
    const pieces = part.split(';').map(s => s.trim()).filter(Boolean)
    if (!pieces.length) continue
    const range = pieces[0].toLowerCase()
    let q = 1
    let invalidQ = false
    for (const p of pieces.slice(1)) {
      if (!/^q=/i.test(p)) continue
      const m = /^q=(0(?:\.[0-9]*)?|1(?:\.0*)?)$/i.exec(p)
      if (!m) { invalidQ = true; break }
      q = Number(m[1])
      break
    }
    if (invalidQ || !Number.isFinite(q) || q < 0 || q > 1) continue
    if (range === 'text/markdown') {
      if (2 > mdSpec || (2 === mdSpec && q > mdScore)) { mdSpec = 2; mdScore = q }
    } else if (range === 'text/*') {
      if (1 > htmlSpec || (1 === htmlSpec && q > htmlScore)) { htmlSpec = 1; htmlScore = q }
    } else if (range === '*/*') {
      if (0 > htmlSpec || (0 === htmlSpec && q > htmlScore)) { htmlSpec = 0; htmlScore = q }
    } else if (range === 'text/html') {
      if (2 > htmlSpec || (2 === htmlSpec && q > htmlScore)) { htmlSpec = 2; htmlScore = q }
    }
  }
  // Only honor explicit text/markdown with positive q strictly above effective text/html q.
  if (mdSpec < 2 || mdScore <= 0) return false
  const effectiveHtml = htmlSpec >= 0 ? htmlScore : 0
  return mdScore > effectiveHtml
}

export function parseLangCookie(cookieHeader = '') {
  if (typeof cookieHeader !== 'string' || !cookieHeader) return undefined
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    if (part.slice(0, eq).trim() !== LANG_COOKIE) continue
    const raw = part.slice(eq + 1).trim()
    if (Object.hasOwn(locales, raw)) return raw
  }
  return undefined
}

// English lives at / and non-English locales live at /:lang/.
// /start.md, /llms*.txt, and /docs/* NEVER auto-redirect on Accept-Language or Cookie.
export function route(url, acceptLang, cookie = '', accept = '') {
  const { pathname: path, searchParams } = url
  if (path === '/start.md') return { file: '/start.md', markdown: true }
  if (path === '/START.md') return { redirect: '/start.md', temporary: false }
  if (path === '/llms.txt' || llmsRe.test(path)) return { file: path, plainText: true }
  if (searchJsonRe.test(path)) return { file: path, jsonImmutable: true }
  if (downloadRe.test(path)) return { file: path, download: true }
  if (path === '/sitemap.xml' || path === '/robots.txt' || path === '/favicon.svg' ||
      /^\/assets\/[a-z0-9.-]+\.(css|js|webp|woff2|jpg|png|mp4|xlsx)$/.test(path) ||
      docsAssetRe.test(path)) {
    return { file: path }
  }
  if (path === '/favicon.ico') return { redirect: '/favicon.svg', temporary: false }

  // Normalize /en/docs/* and regional prefixes like /zh-Hans/docs/* with permanent 308.
  const anyDocsLocale = docsAnyLocaleRe.exec(path)
  if (anyDocsLocale) {
    const rawLoc = anyDocsLocale[1]
    const normLoc = localeKey(rawLoc)
    const rest = anyDocsLocale[2] ?? ''
    if (!normLoc) return { missing: localeKey(rawLoc) ?? parseLangCookie(cookie) ?? language(acceptLang) }
    if (normLoc === 'en' || rawLoc !== normLoc) {
      if (!/^(?:\/(?:[a-z0-9-]+(?:\.md|\/)?)?)?$/.test(rest)) {
        return { missing: normLoc }
      }
      const prefix = homePath(normLoc)
      const tail = rest === '' ? 'docs/' : `docs${rest}`
      const target = tail.endsWith('.md') || tail.endsWith('/') ? prefix + tail : `${prefix}${tail}/`
      return { redirect: target + url.search, temporary: false, varyLang: false }
    }
  }

  // Raw Agent Markdown routes: ALWAYS 200 text/markdown, zero Vary, zero redirect.
  const mdMatch = docsMdRe.exec(path)
  if (mdMatch) {
    const mdLang = mdMatch[1] ?? 'en'
    const mdSlug = mdMatch[2]
    const canonical = `${homePath(mdLang)}docs/${mdSlug}/`
    return { file: path, markdown: true, canonical, fallbackLang: mdLang }
  }

  // Docs HTML hub and module pages: NEVER auto-redirect on Accept-Language/Cookie.
  const docsMatch = docsHtmlRe.exec(path)
  if (docsMatch) {
    const dLang = docsMatch[1] ?? 'en'
    const dSlug = docsMatch[2]
    const trailingSlash = docsMatch[3]
    if (!trailingSlash) {
      return { redirect: `${path}/${url.search}`, temporary: false, varyLang: false }
    }
    if (dSlug && prefersMarkdown(accept)) {
      const canonical = `${homePath(dLang)}docs/${dSlug}/`
      return {
        file: `${homePath(dLang)}docs/${dSlug}.md`,
        markdown: true,
        negotiatedMarkdown: true,
        canonical,
        fallbackLang: dLang,
      }
    }
    return {
      file: dSlug ? `${homePath(dLang)}docs/${dSlug}/index.html` : `${homePath(dLang)}docs/index.html`,
      lang: dLang,
      docsPage: true,
    }
  }

  const queryLang = localeKey(searchParams.get('lang'))
  const savedLang = parseLangCookie(cookie)
  const negotiated = savedLang ?? language(acceptLang)
  const preferred = queryLang ?? negotiated
  const match = path.match(/^\/(?:([a-z]{2}(?:[-_][a-z]{2,4})?)(?:\/|$))?(guide)?\/?$/i)
  const rawLang = match?.[1]
  const lang = rawLang && localeKey(rawLang)
  const slug = match?.[2]?.toLowerCase() ?? ''
  if (!match || (rawLang && !lang)) {
    return { missing: localeKey(path.split('/')[1]) ?? preferred }
  }
  if (slug === 'guide') {
    const query = new URLSearchParams(searchParams)
    const targetLang = lang ?? preferred
    if (!lang && queryLang === 'en') {
      query.set('lang', 'en')
    } else {
      query.delete('lang')
    }
    return {
      redirect: homePath(targetLang) + (query.size ? '?' + query : '') + '#start',
      temporary: !lang,
      varyLang: !lang,
    }
  }
  if (!knownPages.has(slug)) {
    return { missing: localeKey(path.split('/')[1]) ?? preferred }
  }
  if (lang) {
    const canonical = homePath(lang)
    if (canonical !== path) {
      const query = new URLSearchParams(searchParams)
      query.delete('lang')
      return { redirect: canonical + (query.size ? '?' + query : ''), temporary: false, varyLang: false }
    }
    return { file: canonical + 'index.html', lang }
  }
  if (queryLang === 'en') {
    return { file: '/index.html', lang: 'en', varyLang: true }
  }
  if (queryLang) {
    const query = new URLSearchParams(searchParams)
    query.delete('lang')
    return { redirect: homePath(queryLang) + (query.size ? '?' + query : ''), temporary: true, varyLang: true }
  }
  if (negotiated !== 'en') {
    const query = new URLSearchParams(searchParams)
    query.delete('lang')
    return {
      redirect: homePath(negotiated) + (query.size ? '?' + query : ''),
      temporary: true,
      varyLang: true,
    }
  }
  return { file: '/index.html', lang: 'en', varyLang: true }
}

const hashedAssetPattern = /^\/assets\/.+\.[a-f0-9]{16}\.[a-z0-9]+$/

export function parseSingleByteRange(rangeHeader, total) {
  if (typeof rangeHeader !== 'string' || !Number.isSafeInteger(total) || total < 0) return { status: 416 }
  const trimmed = rangeHeader.trim()
  const unitMatch = /^bytes=(.+)$/i.exec(trimmed)
  if (!unitMatch) return { status: 416 }
  const spec = unitMatch[1].trim()
  if (spec.includes(',')) return { status: 200 }
  const match = /^(\d*)-(\d*)$/.exec(spec)
  if (!match || (!match[1] && !match[2])) return { status: 416 }
  if (total === 0) return { status: 416 }
  const [, startStr, endStr] = match
  if (!startStr) {
    const suffix = Number(endStr)
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { status: 416 }
    const start = Math.max(0, total - suffix)
    return { status: 206, start, end: total - 1 }
  }
  const start = Number(startStr)
  if (!Number.isSafeInteger(start) || start >= total) return { status: 416 }
  if (!endStr) return { status: 206, start, end: total - 1 }
  const end = Number(endStr)
  if (!Number.isSafeInteger(end) || start > end) return { status: 416 }
  return { status: 206, start, end: Math.min(end, total - 1) }
}

export function ifRangeMatches(ifRange, headers) {
  if (!ifRange) return true
  const trimmed = ifRange.trim()
  if (trimmed.startsWith('W/') || trimmed.startsWith('"')) {
    const etag = headers.get('ETag')?.trim()
    return Boolean(etag && !trimmed.startsWith('W/') && !etag.startsWith('W/') && trimmed === etag)
  }
  const lastModified = headers.get('Last-Modified')?.trim()
  return Boolean(lastModified && trimmed === lastModified)
}

export const securityHeaders = {
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'",
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
}

export function createWorker(fetchFn = fetch) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url)
      const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      if (!isLocal && url.hostname !== new URL(root).hostname) return new Response(null, { status: 404 })

      if (url.pathname === '/_a7s/s.js') {
        return handleScriptProxy(request, fetchFn, securityHeaders)
      }
      if (url.pathname === '/_a7s/e') {
        return handleEventProxy(request, env, fetchFn, securityHeaders)
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(null, { status: 405, headers: { ...securityHeaders, Allow: 'GET, HEAD' } })
      }
      const target = route(
        url,
        request.headers.get('Accept-Language'),
        request.headers.get('Cookie'),
        request.headers.get('Accept'),
      )
      if (target.redirect) {
        const vary = Boolean(target.temporary || target.varyLang)
        return new Response(null, {
          status: target.temporary ? 302 : 308,
          headers: {
            ...securityHeaders,
            Location: target.redirect,
            'Cache-Control': vary ? 'private, no-store' : 'public, max-age=3600',
            ...(vary ? { Vary: 'Accept-Language, Cookie' } : {}),
          },
        })
      }
      const isMp4 = Boolean(target.file?.endsWith('.mp4'))
      const willInjectA7s = Boolean(target.lang) && isValidSiteKey(env?.A7S_SITE_KEY)
      const get = (filePath, method = request.method, forwardRange = !isMp4, forwardConditionals = true) => {
        const headers = new Headers()
        const keys = []
        if (forwardRange) keys.push('range', 'if-range')
        if (forwardConditionals) keys.push('if-none-match', 'if-modified-since')
        for (const key of keys) {
          const val = request.headers.get(key)
          if (val) headers.set(key, val)
        }
        return env.ASSETS.fetch(new Request(new URL(filePath, url), { method, headers }))
      }
      let response = target.file && await get(target.file, request.method, !isMp4, !willInjectA7s)
      const missing = !response || response.status === 404
      const lang = target.lang ?? target.fallbackLang ?? target.missing ?? 'en'
      if (missing) response = await get(homePath(lang) + '404.html', request.method, false, false)

      const output = new Headers(response.headers)
      for (const [key, value] of Object.entries(securityHeaders)) output.set(key, value)
      if (missing) {
        output.set('X-Robots-Tag', 'noindex')
        output.set('Content-Language', locales[lang][1])
        output.set('Cache-Control', 'no-store')
        output.delete('Link')
      } else if (target.markdown) {
        output.set('Content-Type', 'text/markdown; charset=utf-8')
        output.set('Cache-Control', 'public, max-age=300, must-revalidate')
        if (target.canonical) {
          output.set('Link', `<${root}${target.canonical}>; rel="canonical"`)
        }
        if (target.negotiatedMarkdown) {
          output.set('Vary', 'Accept')
        } else {
          output.delete('Vary')
        }
      } else if (target.plainText) {
        output.set('Content-Type', 'text/plain; charset=utf-8')
        output.set('Cache-Control', 'public, max-age=300, must-revalidate')
        output.delete('Vary')
      } else if (target.download) {
        // The bytes behind a version never change. "latest" must be the new release as soon as it is live.
        output.set('Cache-Control', target.file.includes('-latest.') ? 'no-store' : 'public, max-age=31536000, immutable')
        output.set('X-Robots-Tag', 'noindex')
        if (target.file.endsWith('.tar.gz')) output.set('Content-Type', 'application/gzip')
        output.delete('Vary')
      } else if (target.jsonImmutable) {
        output.set('Content-Type', 'application/json; charset=utf-8')
        output.set('Cache-Control', 'public, max-age=31536000, immutable')
        output.delete('Vary')
      } else if (target.docsPage) {
        output.set('Content-Language', locales[lang][1])
        output.set('Cache-Control', 'public, max-age=0, must-revalidate')
        output.set('Vary', 'Accept')
      } else if (target.varyLang) {
        if (target.lang) output.set('Content-Language', locales[lang][1])
        // Browsers merge 304 headers into the cached 200. ASSETS validates the
        // selected English file only when we forward a conditional request.
        const revalidated = response.status === 304 && !willInjectA7s &&
          Boolean(request.headers.get('If-None-Match') || request.headers.get('If-Modified-Since'))
        const home = url.pathname === '/' && target.lang === 'en' && target.file === '/index.html' &&
          (response.status === 200 || revalidated)
        output.set('Cache-Control', home ? 'private, no-cache' : 'private, no-store')
        output.set('Vary', 'Accept-Language, Cookie')
      } else {
        if (target.lang) output.set('Content-Language', locales[lang][1])
        const cacheControl = !target.file.startsWith('/assets/')
          ? 'public, max-age=0, must-revalidate'
          : hashedAssetPattern.test(target.file)
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=3600, must-revalidate'
        output.set('Cache-Control', cacheControl)
      }

      if (!missing && isMp4) {
        output.set('Accept-Ranges', 'bytes')
        if (!output.get('Content-Type')) output.set('Content-Type', 'video/mp4')
        if (response.status === 304) {
          return new Response(null, { status: 304, headers: output })
        }
        if (request.method === 'HEAD') {
          if (!output.has('Content-Length')) {
            const sized = await get(target.file, 'GET', false)
            const total = (await sized.arrayBuffer()).byteLength
            output.set('Content-Length', String(total))
          }
          return new Response(null, { status: response.status, headers: output })
        }
        const rangeHeader = request.headers.get('Range')
        if (rangeHeader && response.status === 200) {
          const bytes = await response.arrayBuffer()
          const total = bytes.byteLength
          if (!ifRangeMatches(request.headers.get('If-Range'), output)) {
            output.set('Content-Length', String(total))
            return new Response(bytes, { status: 200, headers: output })
          }
          const parsed = parseSingleByteRange(rangeHeader, total)
          if (parsed.status === 416) {
            output.set('Content-Range', `bytes */${total}`)
            output.set('Content-Length', '0')
            return new Response(null, { status: 416, headers: output })
          }
          if (parsed.status === 206) {
            const slice = bytes.slice(parsed.start, parsed.end + 1)
            output.set('Content-Range', `bytes ${parsed.start}-${parsed.end}/${total}`)
            output.set('Content-Length', String(slice.byteLength))
            return new Response(slice, { status: 206, headers: output })
          }
          output.set('Content-Length', String(total))
          return new Response(bytes, { status: 200, headers: output })
        }
      }

      let finalResponse
      if (!missing && willInjectA7s && response.status === 200) {
        output.delete('Content-Length')
        output.delete('ETag')
        if (!output.get('Content-Type')) output.set('Content-Type', 'text/html; charset=utf-8')
        if (request.method === 'HEAD') {
          response.body?.cancel?.().catch(() => {})
          finalResponse = new Response(null, { status: 200, headers: output })
        } else {
          const html = await response.text()
          finalResponse = new Response(injectA7sScriptTag(html, env), { status: 200, headers: output })
        }
      } else {
        if (!missing && target.lang && !output.get('Content-Type')) {
          output.set('Content-Type', 'text/html; charset=utf-8')
        }
        finalResponse = new Response(request.method === 'HEAD' ? null : response.body, {
          status: missing ? 404 : response.status,
          headers: output,
        })
      }

      maybeCollectBotHit(request, finalResponse, env, ctx, fetchFn)
      return finalResponse
    },
  }
}

export default createWorker()
