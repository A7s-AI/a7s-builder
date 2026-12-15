import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  AUTOMATED_UA_PATTERN,
  encodeCfGeoHeader,
  extractPublicClientIp,
  handleEventProxy,
  handleScriptProxy,
  injectA7sScriptTag,
  isValidPublicIp,
  isValidSiteKey,
  maybeCollectBotHit,
  UPSTREAM_COLLECT_URL,
  UPSTREAM_EVENT_URL,
  UPSTREAM_SCRIPT_URL,
} from '../a7s-proxy.mjs'
import { createWorker, securityHeaders } from '../worker.mjs'

const parse = (path) => new URL(path, 'https://builder.a7s.ai')

function createAssetsEnv(extra = {}) {
  return {
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname
        try {
          const data = readFileSync(new URL('../public' + path, import.meta.url))
          const headers = new Headers({ ETag: '"etag-1"', 'Content-Length': String(data.byteLength) })
          if (path.endsWith('.html')) headers.set('Content-Type', 'text/html; charset=utf-8')
          return new Response(request.method === 'HEAD' ? null : data, { status: 200, headers })
        } catch {
          return new Response(null, { status: 404 })
        }
      },
    },
    ...extra,
  }
}

test('isValidPublicIp enforces IANA IPv4/IPv6 global reachability, exceptions, mapped addresses, and rejects surrounding whitespace', () => {
  for (const valid of [
    '1.1.1.1',
    '8.8.8.8',
    '20.171.207.1',
    '192.0.0.9',
    '192.0.0.10',
    '192.31.196.1',
    '192.52.193.1',
    '192.175.48.1',
    '2606:4700:4700::1111',
    '2001:4860:4860::8888',
    '2001:1::1',
    '2001:1::2',
    '2001:1::3',
    '2001:3::1',
    '2001:4:112::1',
    '2001:20::1',
    '2001:30::1',
    '::ffff:1.1.1.1',
    '::ffff:8.8.8.8',
    '64:ff9b::1.1.1.1',
    '64:ff9b::808:808',
  ]) {
    assert.equal(isValidPublicIp(valid), true, `expected globally reachable IP: ${valid}`)
  }

  for (const invalid of [
    '',
    ' ',
    ' 1.1.1.1 ',
    '1.1.1.1 ',
    ' 1.1.1.1',
    '\t1.1.1.1',
    ' 2606:4700:4700::1111 ',
    '1.1.1.1, 8.8.8.8',
    '1.1.1.1 8.8.8.8',
    '010.0.0.1',
    '999.1.1.1',
    '0.0.0.0',
    '0.12.34.56',
    '10.0.0.1',
    '10.255.255.254',
    '100.64.0.1',
    '100.127.255.254',
    '127.0.0.1',
    '127.0.1.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.254',
    '192.0.0.1',
    '192.0.0.8',
    '192.0.0.170',
    '192.0.2.1',
    '192.88.99.1',
    '192.88.99.2',
    '192.168.0.1',
    '192.168.255.254',
    '198.18.0.1',
    '198.19.255.254',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '100::1',
    '100:0:0:1::1',
    '2001::1',
    '2001:2::1',
    '2001:10::1',
    '2001:db8::1',
    '2002:c000:0201::1',
    '3fff::1',
    '3fff:0fff::1',
    '4000::1',
    '5f00::1',
    '64:ff9b::10.0.0.1',
    '64:ff9b::192.0.2.1',
    '64:ff9b::c000:201',
    '64:ff9b:1::1',
    'fc00::1',
    'fd12:3456:789a::1',
    'fe80::1',
    'febf::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.5',
    '::ffff:172.16.0.9',
    '::ffff:192.0.2.1',
    '::ffff:192.168.1.2',
    '::ffff:198.18.0.1',
    '::ffff:198.51.100.1',
    '::ffff:203.0.113.1',
    '::ffff:169.254.169.254',
    '::127.0.0.1',
    '::1.1.1.1',
    'fe80::1%en0',
    '[2606:4700:4700::1111]',
    'not-an-ip',
  ]) {
    assert.equal(isValidPublicIp(invalid), false, `expected invalid/non-globally-reachable IP: ${JSON.stringify(invalid)}`)
  }

  // Raw header extraction must not silently trim surrounding whitespace
  assert.equal(extractPublicClientIp({ headers: { get: () => ' 1.1.1.1 ' } }), null)
  assert.equal(extractPublicClientIp({ headers: { get: () => '\t2606:4700:4700::1111' } }), null)
  assert.equal(extractPublicClientIp({ headers: { get: () => '1.1.1.1' } }), '1.1.1.1')
})

test('encodeCfGeoHeader strips control characters and avoids double-encoding pre-encoded inputs', () => {
  assert.equal(encodeCfGeoHeader('New%20York'), 'New%20York')
  assert.equal(encodeCfGeoHeader('New%09York'), 'NewYork')
  assert.equal(encodeCfGeoHeader('Tōkyō\tMetropolis\r\n'), encodeURIComponent('TōkyōMetropolis'))
  assert.equal(encodeCfGeoHeader('São Paulo/Centro'), encodeURIComponent('São Paulo/Centro'))
  assert.equal(encodeCfGeoHeader('100% Real'), '100%25%20Real')
  assert.equal(encodeCfGeoHeader('\t\r\n   '), '')
  assert.equal(encodeCfGeoHeader(null), '')
})

test('handleScriptProxy proxies GET/HEAD /_a7s/s.js with bounded body reads, slow-body 504, oversized 502, 304, and 405 guard', async () => {
  const calls = []
  const okFetch = async (url, init) => {
    calls.push({ url, init })
    return new Response('/* a7s */', {
      status: 200,
      headers: { ETag: '"v1"', 'Cache-Control': 'public, max-age=600' },
    })
  }

  const getRes = await handleScriptProxy(
    new Request(parse('/_a7s/s.js'), { headers: { 'If-None-Match': '"old"' } }),
    okFetch,
    securityHeaders,
  )
  assert.equal(getRes.status, 200)
  assert.equal(getRes.headers.get('content-type'), 'application/javascript; charset=utf-8')
  assert.equal(getRes.headers.get('etag'), '"v1"')
  assert.equal(getRes.headers.get('cache-control'), 'public, max-age=600')
  assert.equal(getRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
  assert.equal(await getRes.text(), '/* a7s */')
  assert.equal(calls[0].url, UPSTREAM_SCRIPT_URL)
  assert.equal(calls[0].init.redirect, 'manual')
  assert.equal(calls[0].init.headers.get('if-none-match'), '"old"')

  const headRes = await handleScriptProxy(new Request(parse('/_a7s/s.js'), { method: 'HEAD' }), okFetch, securityHeaders)
  assert.equal(headRes.status, 200)
  assert.equal(headRes.headers.get('content-type'), 'application/javascript; charset=utf-8')
  assert.equal(await headRes.text(), '')

  const notModRes = await handleScriptProxy(
    new Request(parse('/_a7s/s.js'), { headers: { 'If-None-Match': '"v1"' } }),
    async () => new Response(null, { status: 304, headers: { ETag: '"v1"', 'Cache-Control': 'public, max-age=600' } }),
    securityHeaders,
  )
  assert.equal(notModRes.status, 304)
  assert.equal(notModRes.headers.get('etag'), '"v1"')
  assert.equal(await notModRes.text(), '')

  const redirectUpstream = await handleScriptProxy(
    new Request(parse('/_a7s/s.js')),
    async () => new Response('secret upstream body', { status: 302, headers: { Location: 'https://evil.example/' } }),
    securityHeaders,
  )
  assert.equal(redirectUpstream.status, 502)
  assert.equal(await redirectUpstream.text(), '')

  const errorUpstream = await handleScriptProxy(
    new Request(parse('/_a7s/s.js')),
    async () => new Response('internal stack trace', { status: 500 }),
    securityHeaders,
  )
  assert.equal(errorUpstream.status, 502)
  assert.equal(await errorUpstream.text(), '')

  // Headers timeout => 504
  const timeoutRes = await handleScriptProxy(
    new Request(parse('/_a7s/s.js')),
    (_url, init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason || new DOMException('Timed out', 'TimeoutError')))
      }),
    securityHeaders,
    { upstreamTimeoutMs: 25 },
  )
  assert.equal(timeoutRes.status, 504)
  assert.equal(await timeoutRes.text(), '')

  // 200 headers arrive immediately, then body stalls past shared timeout => 504
  const stalledScriptBody = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('/* partial'))
    },
  })
  const slowBodyRes = await handleScriptProxy(
    new Request(parse('/_a7s/s.js')),
    async () => new Response(stalledScriptBody, { status: 200 }),
    securityHeaders,
    { upstreamTimeoutMs: 35 },
  )
  assert.equal(slowBodyRes.status, 504)
  assert.equal(await slowBodyRes.text(), '')

  // Oversized streamed script body exceeding maxScriptBytes => 502
  const hugeScriptStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(600))
      controller.enqueue(new Uint8Array(600))
      controller.close()
    },
  })
  const oversizedRes = await handleScriptProxy(
    new Request(parse('/_a7s/s.js')),
    async () => new Response(hugeScriptStream, { status: 200 }),
    securityHeaders,
    { maxScriptBytes: 1024 },
  )
  assert.equal(oversizedRes.status, 502)
  assert.equal(await oversizedRes.text(), '')

  const methodRes = await handleScriptProxy(new Request(parse('/_a7s/s.js'), { method: 'POST' }), okFetch, securityHeaders)
  assert.equal(methodRes.status, 405)
  assert.equal(methodRes.headers.get('allow'), 'GET, HEAD')
})

test('handleEventProxy enforces POST-only, 204 graceful degradation, 8KiB cap (413), body timeout (408), strict IP & geo headers, and status allowlist', async () => {
  // Non-POST => 405
  const getRes = await handleEventProxy(new Request(parse('/_a7s/e'), { method: 'GET' }), { A7S_PROXY_TOKEN: 'a7s_px_123' }, async () => {
    throw new Error('must not call upstream')
  }, securityHeaders)
  assert.equal(getRes.status, 405)
  assert.equal(getRes.headers.get('allow'), 'POST')

  // Missing or empty token => silent 204
  for (const env of [{}, { A7S_PROXY_TOKEN: '' }, { A7S_PROXY_TOKEN: '   ' }]) {
    const res = await handleEventProxy(
      new Request(parse('/_a7s/e'), { method: 'POST', body: '{"n":"pageview"}' }),
      env,
      async () => {
        throw new Error('must not call upstream when token missing')
      },
      securityHeaders,
    )
    assert.equal(res.status, 204)
  }

  // > 8192 bytes by Content-Length => 413
  const bigBody = 'x'.repeat(8193)
  const tooLargeByHeader = await handleEventProxy(
    new Request(parse('/_a7s/e'), { method: 'POST', body: bigBody }),
    { A7S_PROXY_TOKEN: 'a7s_px_123' },
    async () => {
      throw new Error('must not forward oversized body')
    },
    securityHeaders,
  )
  assert.equal(tooLargeByHeader.status, 413)

  // Streamed body exceeding 8192 without Content-Length => 413
  const oversizedStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(5000))
      controller.enqueue(new Uint8Array(4000))
      controller.close()
    },
  })
  const tooLargeStreamRes = await handleEventProxy(
    new Request(parse('/_a7s/e'), { method: 'POST', body: oversizedStream, duplex: 'half' }),
    { A7S_PROXY_TOKEN: 'a7s_px_123' },
    async () => {
      throw new Error('must not forward oversized stream')
    },
    securityHeaders,
  )
  assert.equal(tooLargeStreamRes.status, 413)

  // Stalled body read timeout => 408
  const stalledStream = new ReadableStream({ start() {} })
  const timeoutBodyRes = await handleEventProxy(
    new Request(parse('/_a7s/e'), { method: 'POST', body: stalledStream, duplex: 'half' }),
    { A7S_PROXY_TOKEN: 'a7s_px_123' },
    async () => {
      throw new Error('must not forward timed-out body')
    },
    securityHeaders,
    { bodyTimeoutMs: 30 },
  )
  assert.equal(timeoutBodyRes.status, 408)

  // Globally reachable public IP + geo control-char stripping & single encoding + exact 8192 bytes allowed
  let captured
  const reqWithCf = new Request(parse('/_a7s/e'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 TestBrowser',
      'cf-connecting-ip': '1.1.1.1',
      Cookie: 'secret=1',
    },
    body: 'a'.repeat(8192),
  })
  Object.defineProperty(reqWithCf, 'cf', {
    value: { country: 'jp', region: 'Tōkyō\tMetropolis\r\n', city: 'New%20York' },
  })
  const okRes = await handleEventProxy(
    reqWithCf,
    { A7S_PROXY_TOKEN: 'a7s_px_live' },
    async (url, init) => {
      captured = { url, init }
      return new Response('accepted', { status: 202 })
    },
    securityHeaders,
  )
  assert.equal(okRes.status, 202)
  assert.equal(captured.url, UPSTREAM_EVENT_URL)
  assert.equal(captured.init.redirect, 'manual')
  assert.equal(captured.init.headers.get('x-a7s-proxy-token'), 'a7s_px_live')
  assert.equal(captured.init.headers.get('x-a7s-client-ip'), '1.1.1.1')
  assert.equal(captured.init.headers.get('x-a7s-country'), 'JP')
  assert.equal(captured.init.headers.get('x-a7s-region'), encodeURIComponent('TōkyōMetropolis'))
  assert.equal(captured.init.headers.get('x-a7s-city'), 'New%20York')
  assert.equal(captured.init.headers.get('content-type'), 'application/json')
  assert.equal(captured.init.headers.get('user-agent'), 'Mozilla/5.0 TestBrowser')
  assert.equal(captured.init.headers.get('cookie'), null)
  assert.equal(captured.init.body.byteLength, 8192)

  // Non-public / documentation / internal-whitespace / multi-value IP + invalid/excluded country codes must be omitted
  for (const [badIp, badCountry] of [
    ['10.0.0.1', 'XX'],
    ['127.0.0.1', 'T1'],
    ['192.0.2.1', 'USA'],
    ['203.0.113.1', 'US\t'],
    ['1.1.1.1, 8.8.8.8', '12'],
    ['1.1.1.1 8.8.8.8', 'xx'],
    ['::ffff:192.0.2.1', 'T1'],
    ['2001:db8::1', ''],
  ]) {
    let seenHeaders
    const req = new Request(parse('/_a7s/e'), {
      method: 'POST',
      headers: { 'cf-connecting-ip': badIp },
      body: '{}',
    })
    Object.defineProperty(req, 'cf', { value: { country: badCountry, region: '\t\n', city: '   ' } })
    const res = await handleEventProxy(
      req,
      { A7S_PROXY_TOKEN: 'a7s_px_live' },
      async (_u, init) => {
        seenHeaders = init.headers
        return new Response(null, { status: 202 })
      },
      securityHeaders,
    )
    assert.equal(res.status, 202)
    assert.equal(seenHeaders.get('x-a7s-client-ip'), null, badIp)
    assert.equal(seenHeaders.get('x-a7s-country'), null, badCountry)
    assert.equal(seenHeaders.get('x-a7s-region'), null)
    assert.equal(seenHeaders.get('x-a7s-city'), null)
  }

  // Status allowlist pass-through vs 502 scrub
  for (const allowed of [202, 400, 401, 408, 413, 429, 503]) {
    const res = await handleEventProxy(
      new Request(parse('/_a7s/e'), { method: 'POST', body: '{}' }),
      { A7S_PROXY_TOKEN: 'a7s_px_live' },
      async () => new Response('sensitive upstream error detail', { status: allowed }),
      securityHeaders,
    )
    assert.equal(res.status, allowed)
    assert.equal(await res.text(), '')
  }

  for (const blocked of [200, 302, 403, 404, 500, 504]) {
    const res = await handleEventProxy(
      new Request(parse('/_a7s/e'), { method: 'POST', body: '{}' }),
      { A7S_PROXY_TOKEN: 'a7s_px_live' },
      async () => new Response('upstream secret stack', { status: blocked }),
      securityHeaders,
    )
    assert.equal(res.status, 502)
    assert.equal(await res.text(), '')
  }

  const netErr = await handleEventProxy(
    new Request(parse('/_a7s/e'), { method: 'POST', body: '{}' }),
    { A7S_PROXY_TOKEN: 'a7s_px_live' },
    async () => {
      throw new Error('network down')
    },
    securityHeaders,
  )
  assert.equal(netErr.status, 502)
})

test('AUTOMATED_UA_PATTERN matches target AI crawlers/assistants and rejects standard browsers plus robot/bottom substrings', () => {
  for (const botUa of [
    'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)',
    'OAI-SearchBot/1.0; +https://openai.com/searchbot',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
    'ClaudeBot/1.0; +claudebot@anthropic.com',
    'Claude-User/1.0; +Claude-User@anthropic.com',
    'PerplexityBot/1.0; +https://perplexity.ai/perplexitybot',
    'Perplexity-User/1.0; +https://perplexity.ai/perplexity-user',
    'curl/8.7.1',
    'python-requests/2.32.0',
    'httpx/0.27.0',
    'Go-http-client/2.0',
  ]) {
    assert.equal(AUTOMATED_UA_PATTERN.test(botUa), true, `expected automated UA match: ${botUa}`)
  }

  for (const humanUa of [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) RobotApp/1.0 Safari/537.36',
    'Mozilla/5.0 (Linux; Android 14; CUBOT X70) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) BottomBarBrowser/2.0 Chrome/131.0.0.0 Safari/537.36',
  ]) {
    assert.equal(AUTOMATED_UA_PATTERN.test(humanUa), false, `expected human UA to NOT match: ${humanUa}`)
  }
})

test('maybeCollectBotHit dispatches via waitUntil for AI crawlers/assistants only, swallows errors silently, and follows /api/collect schema', async () => {
  const collected = []
  const waitPromises = []
  const ctx = { waitUntil: (p) => waitPromises.push(p) }
  const mockFetch = async (url, init) => {
    collected.push({ url, init, body: JSON.parse(init.body) })
    return new Response(JSON.stringify({ accepted: 1, dropped: 0 }), { status: 202 })
  }

  const botReq = new Request('https://builder.a7s.ai/llms.txt?utm_source=a7s&secret=dropme', {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)',
      'cf-connecting-ip': '20.171.207.1',
      Referer: 'https://a7s.ai/docs/server-side?token=strip',
      'Signature-Agent': '"https://openai.com"',
    },
  })
  const okTextRes = new Response('# a7S Builder', { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })

  assert.equal(maybeCollectBotHit(botReq, okTextRes, { A7S_SECRET_KEY: 'a7s_sk_test' }, ctx, mockFetch, { nowMs: 1796720000000 }), true)
  await Promise.all(waitPromises)
  assert.equal(collected.length, 1)
  assert.equal(collected[0].url, UPSTREAM_COLLECT_URL)
  assert.equal(collected[0].init.headers.Authorization, 'Bearer a7s_sk_test')
  assert.equal(collected[0].init.headers['Content-Type'], 'application/json')
  assert.deepEqual(collected[0].body, {
    events: [
      {
        t: 1796720000,
        u: 'https://builder.a7s.ai/llms.txt?utm_source=a7s',
        ua: 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)',
        ip: '20.171.207.1',
        r: 'https://a7s.ai',
        st: 200,
        sa: '"https://openai.com"',
      },
    ],
  })

  // Claude-User and Perplexity-User assistants also trigger collection
  for (const assistantUa of ['Claude-User/1.0', 'Perplexity-User/1.0']) {
    const req = new Request('https://builder.a7s.ai/start.md', {
      headers: { 'User-Agent': assistantUa, 'cf-connecting-ip': '1.1.1.1' },
    })
    assert.equal(maybeCollectBotHit(req, okTextRes, { A7S_SECRET_KEY: 'a7s_sk_test' }, ctx, mockFetch), true, assistantUa)
  }
  await Promise.all(waitPromises)
  assert.equal(collected.length, 3)

  // Silent failure when upstream rejects
  const failWait = []
  assert.equal(
    maybeCollectBotHit(
      botReq,
      okTextRes,
      { A7S_SECRET_KEY: 'a7s_sk_test' },
      { waitUntil: (p) => failWait.push(p) },
      async () => {
        throw new Error('upstream down')
      },
    ),
    true,
  )
  await assert.doesNotReject(() => Promise.all(failWait))

  // Must NOT send for human browsers (including robot/bottom substrings), missing secret key, non-200, assets, or non-public/doc IP
  const htmlRes = new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  for (const humanUa of [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 RobotApp/1.0 Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64) BottomBarBrowser/2.0 Chrome/131.0.0.0 Safari/537.36',
  ]) {
    const req = new Request('https://builder.a7s.ai/', {
      headers: { 'User-Agent': humanUa, 'cf-connecting-ip': '20.171.207.1' },
    })
    assert.equal(maybeCollectBotHit(req, htmlRes, { A7S_SECRET_KEY: 'a7s_sk_test' }, ctx, mockFetch), false, humanUa)
  }
  assert.equal(maybeCollectBotHit(botReq, okTextRes, {}, ctx, mockFetch), false)
  assert.equal(maybeCollectBotHit(botReq, new Response(null, { status: 404 }), { A7S_SECRET_KEY: 'a7s_sk_test' }, ctx, mockFetch), false)
  assert.equal(
    maybeCollectBotHit(
      new Request('https://builder.a7s.ai/assets/site.1234567890abcdef.js', {
        headers: { 'User-Agent': 'ClaudeBot/1.0', 'cf-connecting-ip': '20.171.207.1' },
      }),
      new Response('', { status: 200, headers: { 'Content-Type': 'application/javascript' } }),
      { A7S_SECRET_KEY: 'a7s_sk_test' },
      ctx,
      mockFetch,
    ),
    false,
  )
  for (const nonPublicIp of ['127.0.0.1', '192.0.2.1', '203.0.113.88', '2001:db8::1', '1.1.1.1 8.8.8.8']) {
    assert.equal(
      maybeCollectBotHit(
        new Request('https://builder.a7s.ai/start.md', {
          headers: { 'User-Agent': 'ClaudeBot/1.0', 'cf-connecting-ip': nonPublicIp },
        }),
        okTextRes,
        { A7S_SECRET_KEY: 'a7s_sk_test' },
        ctx,
        mockFetch,
      ),
      false,
      nonPublicIp,
    )
  }
})

test('injectA7sScriptTag and worker integration enforce strict siteKey, zero CSP relaxation, /llms.txt, UTM redirects, and waitUntil bot collection', async () => {
  assert.equal(isValidSiteKey('s_ab12cd34'), true)
  assert.equal(isValidSiteKey('s_bad"onclick=1'), false)
  assert.equal(isValidSiteKey('bad_prefix_1234'), false)
  assert.equal(isValidSiteKey('s_1'), false)

  const sampleHtml = '<!doctype html><html><head><title>x</title></head><body>ok</body></html>'
  assert.equal(injectA7sScriptTag(sampleHtml, {}), sampleHtml)
  assert.equal(injectA7sScriptTag(sampleHtml, { A7S_SITE_KEY: 'invalid<script>' }), sampleHtml)
  const injected = injectA7sScriptTag(sampleHtml, { A7S_SITE_KEY: 's_builder_prod01' })
  assert.ok(
    injected.includes(
      '<script defer data-site="s_builder_prod01" data-api="/_a7s/e" data-scroll-depth data-outbound-links data-url-privacy="standard" referrerpolicy="no-referrer" src="/_a7s/s.js"></script>\n</head>',
    ),
  )

  const upstreamCalls = []
  const testWorker = createWorker(async (url, init) => {
    upstreamCalls.push({ url, init })
    if (url === UPSTREAM_SCRIPT_URL) {
      return new Response('window.a7s=function(){};', { status: 200, headers: { ETag: '"s1"' } })
    }
    return new Response(null, { status: 202 })
  })

  // Without A7S_SITE_KEY: HTML untouched, CSP unchanged, Referrer-Policy strict-origin-when-cross-origin
  const plainRes = await testWorker.fetch(new Request(parse('/')), createAssetsEnv())
  assert.equal(plainRes.status, 200)
  assert.equal(plainRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
  assert.equal(
    plainRes.headers.get('content-security-policy'),
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'",
  )
  const plainHtml = await plainRes.text()
  assert.ok(!plainHtml.includes('/_a7s/s.js'))

  // With valid A7S_SITE_KEY: injects single external script tag without inline JS
  const trackedRes = await testWorker.fetch(
    new Request(parse('/zh/')),
    createAssetsEnv({ A7S_SITE_KEY: 's_builder_prod01' }),
  )
  assert.equal(trackedRes.status, 200)
  assert.equal(trackedRes.headers.get('content-security-policy'), securityHeaders['Content-Security-Policy'])
  const trackedHtml = await trackedRes.text()
  assert.ok(trackedHtml.includes('data-site="s_builder_prod01" data-api="/_a7s/e"'))
  assert.ok(trackedHtml.includes('src="/_a7s/s.js"'))

  // /llms.txt returns 200 text/plain; charset=utf-8 regardless of Accept-Language or Cookie, and triggers AI bot collection
  const botWaits = []
  const llmsRes = await testWorker.fetch(
    new Request(parse('/llms.txt'), {
      headers: {
        'Accept-Language': 'zh-CN,zh;q=0.9',
        Cookie: 'a7s_builder_lang=zh',
        'User-Agent': 'PerplexityBot/1.0',
        'cf-connecting-ip': '8.8.8.8',
      },
    }),
    createAssetsEnv({ A7S_SECRET_KEY: 'a7s_sk_live' }),
    { waitUntil: (p) => botWaits.push(p) },
  )
  assert.equal(llmsRes.status, 200)
  assert.equal(llmsRes.headers.get('content-type'), 'text/plain; charset=utf-8')
  assert.equal(llmsRes.headers.get('vary'), null)
  const llmsBody = await llmsRes.text()
  assert.ok(llmsBody.includes('https://builder.a7s.ai/start.md'))
  assert.ok(llmsBody.includes('https://a7s.ai/llms.txt'))
  assert.ok(llmsBody.includes('https://a7s.ai/agent.md'))
  assert.ok(llmsBody.includes('https://a7s.ai/mcp'))
  assert.doesNotMatch(llmsBody, /utm_/i)
  await Promise.all(botWaits)
  assert.ok(upstreamCalls.some((c) => c.url === UPSTREAM_COLLECT_URL))

  // End-to-end UTM preservation across 302 and 308 redirects
  const utm = 'utm_source=a7s&utm_medium=nav&utm_campaign=flywheel&utm_content=hero'
  for (const [reqPath, headers, expectedStatus, expectedLoc] of [
    [`/?${utm}`, { 'Accept-Language': 'zh-CN,zh;q=0.9' }, 302, `/zh/?${utm}`],
    [`/?lang=ja&${utm}`, { 'Accept-Language': 'en-US' }, 302, `/ja/?${utm}`],
    [`/en/?${utm}`, { 'Accept-Language': 'zh-CN' }, 308, `/?${utm}`],
    [`/en/guide/?${utm}`, { 'Accept-Language': 'zh-CN' }, 308, `/?${utm}#start`],
    [`/guide?${utm}`, { 'Accept-Language': 'zh-CN' }, 302, `/zh/?${utm}#start`],
    [`/guide?lang=en&${utm}`, { 'Accept-Language': 'zh-CN' }, 302, `/?lang=en&${utm}#start`],
  ]) {
    const res = await testWorker.fetch(new Request(parse(reqPath), { headers }), createAssetsEnv())
    assert.equal(res.status, expectedStatus, reqPath)
    assert.equal(res.headers.get('location'), expectedLoc, reqPath)
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', reqPath)
  }

  // Proxy endpoints wired in worker.fetch
  const scriptRes = await testWorker.fetch(new Request(parse('/_a7s/s.js')), createAssetsEnv())
  assert.equal(scriptRes.status, 200)
  assert.equal(scriptRes.headers.get('content-type'), 'application/javascript; charset=utf-8')
  assert.equal(await scriptRes.text(), 'window.a7s=function(){};')

  const eventRes = await testWorker.fetch(
    new Request(parse('/_a7s/e'), { method: 'POST', body: '{"n":"pageview"}' }),
    createAssetsEnv(),
  )
  assert.equal(eventRes.status, 204)
})
