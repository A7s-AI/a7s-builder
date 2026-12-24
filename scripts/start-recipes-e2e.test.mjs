import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { previewPort, startPreview } from '../modules/marketing/tests/marketing/preview.mjs'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const createScript = fileURLToPath(new URL('create.mjs', import.meta.url))
const startMdPath = join(repoRoot, 'START.md')

function extractSection(text, headingStart) {
  const idx = text.indexOf(headingStart)
  assert.ok(idx >= 0, `START.md missing section: ${headingStart}`)
  return text.slice(idx)
}

function extractFencedBlock(section, lang, requiredSubstring) {
  const re = new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n\\s*```', 'g')
  for (const match of section.matchAll(re)) {
    const code = match[1]
    if (code.includes(requiredSubstring)) {
      const lines = code.split('\n')
      const indent = Math.min(...lines.filter(l => l.trim()).map(l => l.match(/^\s*/)[0].length))
      return lines.map(l => l.slice(indent)).join('\n')
    }
  }
  assert.fail(`Could not extract \`\`\`${lang} block containing "${requiredSubstring}" from START.md`)
}

function insertIntoCloudflareEnv(source, linesToAdd) {
  const marker = '      SESSION_SECRET: bindings.secret(),'
  assert.ok(source.includes(marker), 'cloudflare.config.ts missing SESSION_SECRET anchor')
  return source.replace(marker, `${marker}\n${linesToAdd.map(l => `      ${l}`).join('\n')}`)
}

function insertIntoServerEnv(source, fieldsToAdd) {
  const marker = '  SESSION_SECRET?: string'
  assert.ok(source.includes(marker), 'src/server.ts missing SESSION_SECRET Env anchor')
  return source.replace(marker, `${marker}\n${fieldsToAdd.map(f => `  ${f}`).join('\n')}`)
}

function insertIntoServerApi(source, handlerCode) {
  const marker = "  if (path === '/api/version' && request.method === 'GET') {"
  assert.ok(source.includes(marker), 'src/server.ts missing /api/version anchor inside api()')
  const indented = handlerCode
    .split('\n')
    .map(l => (l.trim() ? `  ${l}` : ''))
    .join('\n')
  return source.replace(marker, `${indented}\n${marker}`)
}

function insertRequestImport(source, name) {
  const marker = "import { json, jsonHeaders, readJson } from './request'"
  assert.ok(source.includes(marker), 'src/server.ts missing ./request import anchor')
  return source.replace(marker, `import { json, jsonHeaders, readJson, ${name} } from './request'`)
}

test('START.md copy-paste recipe: "Let AI Read Photos" uses withRequestBodyLimit (6MB), VISION_API_KEY, same-origin + rate limit, 413 oversize, and 502 non-JSON fallback', async t => {
  const startMd = await readFile(startMdPath, 'utf8')
  const visionSec = extractSection(startMd, '### Vision & Photo Understanding')

  // Guard: template/src/request.ts readJson() must remain capped at 8192 bytes
  const requestTs = await readFile(join(repoRoot, 'template/src/request.ts'), 'utf8')
  assert.match(requestTs, /if \(total > 8192\)\s*\{\s*await reader\.cancel\(\)\s*return null\s*\}/, 'readJson() must keep its 8192-byte limit intact')

  // Extract verbatim declarations and route snippet from START.md
  assert.ok(visionSec.includes('VISION_API_KEY: bindings.secret(),'), 'START.md must declare VISION_API_KEY: bindings.secret(), for cloudflare.config.ts')
  assert.ok(visionSec.includes('VISION_API_KEY?: string'), 'START.md must declare VISION_API_KEY?: string for src/server.ts Env')
  assert.ok(visionSec.includes('withRequestBodyLimit'), 'START.md must use withRequestBodyLimit for photo uploads')
  assert.ok(visionSec.includes("checkRateLimit(request, 'media_api', env)"), 'START.md must rate-limit /api/analyze-photo with media_api')
  assert.ok(visionSec.includes('Missing Worker secret'), 'START.md must warn that omitting declared secrets works for local preview only')
  assert.match(visionSec, /before public launch, require sign-in or apply stricter per-user rate limits/i, 'START.md must include public-launch abuse protection notice')
  const visionHandler = extractFencedBlock(visionSec, 'ts', "path === '/api/analyze-photo'")
  const browserPhotoHelper = extractFencedBlock(visionSec, 'ts', 'async function toPhotoDataUrl(file: File)')

  const cwd = await mkdtemp(join(tmpdir(), 'a7s-recipe-vision-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))

  execFileSync(process.execPath, [createScript, '--target', cwd], { stdio: 'pipe' })

  // Start a local mock OpenAI-compatible vision endpoint supporting normal JSON and non-JSON modes
  const seenRequests = []
  let mockMode = 'ok'
  const mockServer = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => { chunks.push(chunk) })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const parsedBody = raw ? JSON.parse(raw) : null
      seenRequests.push({
        url: req.url,
        method: req.method,
        auth: req.headers.authorization,
        bodyBytes: Buffer.byteLength(raw, 'utf8'),
        model: parsedBody?.model,
        imageUrlLength: parsedBody?.messages?.[0]?.content?.[1]?.image_url?.url?.length ?? 0,
      })
      if (mockMode === 'raw-non-json') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end('<html><body>Upstream gateway returned plain HTML</body></html>')
        return
      }
      if (mockMode === 'content-non-json') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          choices: [{ message: { content: 'Not valid JSON from vision model' } }],
        }))
        return
      }
      if (mockMode === 'empty-summary') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ summary: '   ', tags: ['coffee'] }) } }],
        }))
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'Ceramic pour-over mug on oak table',
                tags: ['coffee', 'ceramic'],
              }),
            },
          },
        ],
      }))
    })
  })
  await new Promise(resolve => mockServer.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => mockServer.close(resolve)))
  const mockAddr = mockServer.address()
  const mockBaseUrl = `http://127.0.0.1:${mockAddr.port}`

  // Apply START.md verbatim snippets into generated project
  const cfPath = join(cwd, 'cloudflare.config.ts')
  let cfSrc = await readFile(cfPath, 'utf8')
  cfSrc = insertIntoCloudflareEnv(cfSrc, [
    'VISION_API_KEY: bindings.secret(),',
    "VISION_BASE_URL: bindings.text(process.env.VISION_BASE_URL?.trim() || 'https://api.bf16.ai'),",
  ])
  await writeFile(cfPath, cfSrc)

  const serverPath = join(cwd, 'src/server.ts')
  let serverSrc = await readFile(serverPath, 'utf8')
  serverSrc = insertRequestImport(serverSrc, 'withRequestBodyLimit')
  serverSrc = insertIntoServerEnv(serverSrc, ['VISION_API_KEY?: string', 'VISION_BASE_URL?: string'])
  serverSrc = insertIntoServerApi(serverSrc, visionHandler)
  await writeFile(serverPath, serverSrc)
  // Also typecheck the verbatim step 5 browser helper (toPhotoDataUrl + analyzePhoto)
  await writeFile(join(cwd, 'src/photo-client.ts'), `${browserPhotoHelper}\nexport { toPhotoDataUrl, analyzePhoto }\n`)

  execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd, stdio: 'pipe' })
  execFileSync('pnpm', ['run', 'typecheck'], { cwd, stdio: 'pipe' })

  // Allow loopback fetch in workerd solely for this local mock HTTP test (production keeps global_fetch_strictly_public)
  await writeFile(cfPath, cfSrc.replace(", 'global_fetch_strictly_public'", ''))

  const tinyPngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0ioAAAAASUVORK5CYII='
  const threeMbPhotoDataUrl = `data:image/jpeg;base64,${'A'.repeat(3 * 1024 * 1024)}`
  const createOversizedStream = () => {
    const chunk = new TextEncoder().encode('B'.repeat(128 * 1024))
    let remaining = 50 // ~6.4 MiB > 6 MiB withRequestBodyLimit cap
    let phase = 0
    return new ReadableStream({
      pull(controller) {
        if (phase === 0) {
          phase = 1
          controller.enqueue(new TextEncoder().encode('{"dataUrl":"data:image/jpeg;base64,'))
          return
        }
        if (remaining > 0) {
          remaining -= 1
          controller.enqueue(chunk)
          return
        }
        controller.enqueue(new TextEncoder().encode('"}'))
        controller.close()
      },
    })
  }

  // 1. Without VISION_API_KEY: honest sample preview response (and cross-origin rejected with 403)
  await writeFile(join(cwd, '.dev.vars'), `VISION_BASE_URL=${mockBaseUrl}\n`)
  execFileSync('pnpm', ['run', 'build'], {
    cwd,
    stdio: 'pipe',
    env: { ...process.env, VISION_BASE_URL: mockBaseUrl },
  })
  const samplePreview = await startPreview(cwd, await previewPort())
  try {
    const crossOriginRes = await fetch(`${samplePreview.url}/api/analyze-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ dataUrl: tinyPngDataUrl }),
      signal: AbortSignal.timeout(15_000),
    })
    assert.equal(crossOriginRes.status, 403)

    const res = await fetch(`${samplePreview.url}/api/analyze-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: samplePreview.url },
      body: JSON.stringify({ dataUrl: tinyPngDataUrl }),
      signal: AbortSignal.timeout(15_000),
    })
    assert.equal(res.status, 200)
    const data = await res.json()
    assert.equal(data.isSample, true)
    assert.match(data.summary, /VISION_API_KEY/)
    assert.equal(seenRequests.length, 0)
  } finally {
    await samplePreview.close()
  }

  // 2. With VISION_API_KEY configured in .dev.vars:
  //    (a) ~3 MB photo reaches local mock endpoint and succeeds
  //    (b) >6 MB payload returns HTTP 413 without hitting upstream
  //    (c) upstream raw non-JSON & non-JSON model content both return HTTP 502 safely
  await writeFile(join(cwd, '.dev.vars'), `VISION_API_KEY=test-vision-secret\nVISION_BASE_URL=${mockBaseUrl}\n`)
  const livePreview = await startPreview(cwd, await previewPort())
  try {
    // (a) ~3 MB photo request (> 8192 B readJson limit) succeeds through withRequestBodyLimit
    mockMode = 'ok'
    const bigRes = await fetch(`${livePreview.url}/api/analyze-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: livePreview.url },
      body: JSON.stringify({ dataUrl: threeMbPhotoDataUrl }),
      signal: AbortSignal.timeout(30_000),
    })
    assert.equal(bigRes.status, 200)
    const bigData = await bigRes.json()
    assert.equal(bigData.isSample, false)
    assert.equal(bigData.summary, 'Ceramic pour-over mug on oak table')
    assert.deepEqual(bigData.tags, ['coffee', 'ceramic'])
    assert.equal(seenRequests.length, 1)
    assert.equal(seenRequests[0].url, '/v1/chat/completions')
    assert.equal(seenRequests[0].auth, 'Bearer test-vision-secret')
    assert.equal(seenRequests[0].model, 'deepseek/deepseek-v4.1-flash-uncensored')
    assert.ok(seenRequests[0].imageUrlLength > 3 * 1024 * 1024, `expected ~3 MB image payload, got ${seenRequests[0].imageUrlLength}`)

    // (b1) dataUrl.length > 5_500_000 (within 6 MB body limit) returns HTTP 413 body_too_large without hitting upstream
    const overDataUrlCap = `data:image/jpeg;base64,${'C'.repeat(5_550_000)}`
    const overCapRes = await fetch(`${livePreview.url}/api/analyze-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: livePreview.url },
      body: JSON.stringify({ dataUrl: overDataUrlCap }),
      signal: AbortSignal.timeout(30_000),
    })
    assert.equal(overCapRes.status, 413)
    const overCapBody = await overCapRes.json()
    assert.equal(overCapBody.error, 'body_too_large')
    assert.equal(seenRequests.length, 1)

    // (b2) >6 MB streaming request fails fast with HTTP 413 and never hits upstream
    const tooLargeRes = await fetch(`${livePreview.url}/api/analyze-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: livePreview.url },
      body: createOversizedStream(),
      duplex: 'half',
      signal: AbortSignal.timeout(30_000),
    })
    assert.equal(tooLargeRes.status, 413)
    const tooLargeBody = await tooLargeRes.json()
    assert.equal(tooLargeBody.error, 'body_too_large')
    assert.equal(seenRequests.length, 1)

    // (c1) Upstream returns raw non-JSON HTML -> HTTP 502
    mockMode = 'raw-non-json'
    const rawNonJsonRes = await fetch(`${livePreview.url}/api/analyze-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: livePreview.url },
      body: JSON.stringify({ dataUrl: tinyPngDataUrl }),
      signal: AbortSignal.timeout(15_000),
    })
    assert.equal(rawNonJsonRes.status, 502)

    // (c2) Upstream returns JSON envelope whose message.content is non-JSON text -> HTTP 502
    mockMode = 'content-non-json'
    const contentNonJsonRes = await fetch(`${livePreview.url}/api/analyze-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: livePreview.url },
      body: JSON.stringify({ dataUrl: tinyPngDataUrl }),
      signal: AbortSignal.timeout(15_000),
    })
    assert.equal(contentNonJsonRes.status, 502)

    // (c3) Upstream returns valid JSON with blank summary -> HTTP 502 (never returns empty result)
    mockMode = 'empty-summary'
    const emptySummaryRes = await fetch(`${livePreview.url}/api/analyze-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: livePreview.url },
      body: JSON.stringify({ dataUrl: tinyPngDataUrl }),
      signal: AbortSignal.timeout(15_000),
    })
    assert.equal(emptySummaryRes.status, 502)
    const emptySummaryBody = await emptySummaryRes.json()
    assert.equal(emptySummaryBody.error, 'vision_upstream_failed')
  } finally {
    await livePreview.close()
  }
})

test('START.md VISION_API_KEY passes deploy:check on a media site using non-BF16 text provider (OpenRouter)', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'a7s-recipe-vision-deploy-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))

  execFileSync(process.execPath, [createScript, '--target', cwd, '--modules', 'agent-api,media,commerce'], { stdio: 'pipe' })

  const starter = JSON.parse(await readFile(join(cwd, 'starter.json'), 'utf8'))
  const sitePath = join(cwd, 'site.config.json')
  const site = JSON.parse(await readFile(sitePath, 'utf8'))
  site.testProtection = false
  site.supportEmail = 'support@vision-openrouter-test.io'
  site.legal = {
    effectiveDate: '2026-12-23',
    jurisdiction: 'State of Delaware, United States',
    refundDays: 14,
    refundProcessingDays: 10,
    productType: 'digital',
  }
  site.media = {
    enabled: true,
    textProvider: 'openrouter',
    openrouterModel: 'openai/gpt-4.1-mini',
    units: { 'agent-api': 1 },
  }
  await writeFile(sitePath, `${JSON.stringify(site, null, 2)}\n`)

  // Add VISION_API_KEY secret binding per START.md (must not conflict with OpenRouter text provider)
  const cfPath = join(cwd, 'cloudflare.config.ts')
  let cfSrc = await readFile(cfPath, 'utf8')
  cfSrc = insertIntoCloudflareEnv(cfSrc, ['VISION_API_KEY: bindings.secret(),'])
  await writeFile(cfPath, cfSrc)

  execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd, stdio: 'pipe' })
  const out = execFileSync('pnpm', ['run', 'deploy:check'], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      STARTER_COMMERCE_ACTIVE: 'true',
      STARTER_COMMERCE_MODE: 'live',
      STARTER_COMMERCE_DB_ID: '11111111-2222-4333-8444-555555555555',
      STARTER_COMMERCE_ORIGIN: `https://${starter.name}.example.workers.dev`,
      STARTER_SKIP_DEPLOY_CONTENT_CHECK: '1',
    },
  })
  assert.match(out, /Bindings require:.*OPENROUTER_API_KEY/)
  assert.match(out, /Bindings require:.*VISION_API_KEY/)
  assert.match(out, /Build and cf deploy --dry-run passed/)
})

test('START.md copy-paste recipe: shared multi-user data (APP_DB without commerce) passes typecheck, migrates locally, and reads/writes entries', async t => {
  const startMd = await readFile(startMdPath, 'utf8')
  const sharedSec = extractSection(startMd, 'Shared multi-user data without `commerce`')

  // Extract verbatim SQL, binding, migration command, Env type, and route handler from START.md
  const migrationSql = extractFencedBlock(sharedSec, 'sql', 'CREATE TABLE IF NOT EXISTS app_entries')
  const migrationCmd = extractFencedBlock(sharedSec, 'sh', 'cf d1 migrations apply 00000000-0000-4000-8000-000000000000 --local')
  const entriesHandler = extractFencedBlock(sharedSec, 'ts', "path === '/api/entries'")
  const ownerHandler = extractFencedBlock(sharedSec, 'ts', "path === '/api/entries/all'")
  assert.ok(sharedSec.includes("APP_DB?: import('./kernel/runtime-config').D1DatabaseLike"), 'START.md must use import(\'./kernel/runtime-config\').D1DatabaseLike instead of nonexistent D1Database')
  assert.ok(sharedSec.includes('--add commerce') && sharedSec.includes('separate database'), 'START.md must clarify APP_DB stays separate after --add commerce')
  assert.ok(sharedSec.includes('"$APP_DB_ID"'), 'START.md must instruct replacing all-zero local ID with "$APP_DB_ID" before production deploy')

  const cwd = await mkdtemp(join(tmpdir(), 'a7s-recipe-shared-db-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))

  // Base app only (no commerce module)
  execFileSync(process.execPath, [createScript, '--target', cwd], { stdio: 'pipe' })

  await mkdir(join(cwd, 'app-migrations'), { recursive: true })
  await writeFile(join(cwd, 'app-migrations/0001_entries.sql'), `${migrationSql}\n`)
  const seatHandler = extractFencedBlock(sharedSec, 'ts', 'changedRows(seat)')
  const eventsTable = /`app_events (\(.+?\)\))`/.exec(sharedSec)?.[1]
  const changedRowsImport = /`(import \{ changedRows \}[^`]+)`/.exec(sharedSec)?.[1]
  assert.ok(eventsTable && changedRowsImport, 'START.md must show the seats table and the changedRows import')
  await writeFile(join(cwd, 'app-migrations/0002_events.sql'), `CREATE TABLE app_events ${eventsTable};\nINSERT INTO app_events VALUES ('main', 2);\n`)

  const cfPath = join(cwd, 'cloudflare.config.ts')
  let cfSrc = await readFile(cfPath, 'utf8')
  cfSrc = insertIntoCloudflareEnv(cfSrc, [
    "APP_DB: bindings.d1({ id: process.env.APP_DB_ID?.trim() || '00000000-0000-4000-8000-000000000000' }),",
  ])
  await writeFile(cfPath, cfSrc)

  const serverPath = join(cwd, 'src/server.ts')
  let serverSrc = await readFile(serverPath, 'utf8')
  serverSrc = insertIntoServerEnv(serverSrc, ["APP_DB?: import('./kernel/runtime-config').D1DatabaseLike"])
  const insertLine = entriesHandler.split('\n').find(line => line.includes('INSERT INTO app_entries'))
  assert.ok(insertLine, 'The seats block replaces the INSERT line')
  serverSrc = insertIntoServerApi(serverSrc, `${entriesHandler.replace(insertLine, () => seatHandler)}\n${ownerHandler}`)
  await writeFile(serverPath, `${changedRowsImport}\n${serverSrc}`)

  execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd, stdio: 'pipe' })
  execFileSync('pnpm', ['run', 'typecheck'], { cwd, stdio: 'pipe' })

  // `pnpm dev` applies the files through the real cf once, and recognizes the finished database on the next start.
  const { ensureLocalAppDb } = await import('../template/scripts/local-setup.mjs')
  const prepare = () => ensureLocalAppDb({ cwd, env: { ...process.env, CI: '' }, resolveCf: () => join(cwd, 'node_modules/cf/bin/cf'), log: () => {} })
  assert.equal(await prepare(), 'applied')
  assert.equal(await prepare(), 'ready')

  // The verbatim Step 3 local migration command from START.md still works and has nothing left to do
  execFileSync('sh', ['-c', migrationCmd.trim()], { cwd, stdio: 'pipe' })

  // Build and verify real local read/write through the Worker preview
  execFileSync('pnpm', ['run', 'build'], { cwd, stdio: 'pipe' })
  const preview = await startPreview(cwd, await previewPort())
  try {
    const initial = await fetch(`${preview.url}/api/entries`, { signal: AbortSignal.timeout(15_000) })
    assert.equal(initial.status, 200)
    const initialBody = await initial.json()
    assert.deepEqual(initialBody.items, [])

    for (const headers of [{}, { Origin: 'https://evil.example' }]) {
      const refused = await fetch(`${preview.url}/api/entries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ name: 'Mallory' }),
        signal: AbortSignal.timeout(15_000),
      })
      assert.equal(refused.status, 403)
    }

    const created = await fetch(`${preview.url}/api/entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: preview.url },
      body: JSON.stringify({ name: 'Lin', note: 'Bring two posters' }),
      signal: AbortSignal.timeout(15_000),
    })
    assert.equal(created.status, 201)
    const createdBody = await created.json()
    assert.equal(createdBody.name, 'Lin')
    assert.equal(createdBody.note, 'Bring two posters')
    assert.ok(typeof createdBody.id === 'string' && createdBody.id.length >= 8)

    const after = await fetch(`${preview.url}/api/entries`, { signal: AbortSignal.timeout(15_000) })
    assert.equal(after.status, 200)
    const afterBody = await after.json()
    assert.equal(afterBody.items.length, 1)
    assert.equal(afterBody.items[0].id, createdBody.id)
    assert.equal(afterBody.items[0].name, 'Lin')
    assert.equal(afterBody.items[0].note, 'Bring two posters')

    // Owner-only list: closed to visitors, open after the built-in access code.
    assert.equal((await fetch(`${preview.url}/api/entries/all`, { signal: AbortSignal.timeout(15_000) })).status, 401)
    const code = /^DEMO_ACCESS_CODE=(.+)$/m.exec(await readFile(join(cwd, '.dev.vars'), 'utf8'))?.[1].trim()
    assert.ok(code, '.dev.vars must hold the access code')
    const signIn = value => fetch(`${preview.url}/api/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: preview.url },
      body: JSON.stringify({ code: value }),
      signal: AbortSignal.timeout(15_000),
    })
    assert.equal((await signIn('wrong-code')).status, 401)
    const session = await signIn(code)
    assert.equal(session.status, 200)
    const owner = await fetch(`${preview.url}/api/entries/all`, {
      headers: { Cookie: session.headers.get('set-cookie').split(';')[0] }, signal: AbortSignal.timeout(15_000),
    })
    assert.equal(owner.status, 200)
    assert.equal((await owner.json()).items.length, 1)

    // One seat is left: 20 people ask for it at the same moment.
    const rush = await Promise.all(Array.from({ length: 20 }, (_, index) => fetch(`${preview.url}/api/entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: preview.url },
      body: JSON.stringify({ name: `Guest ${index}` }),
      signal: AbortSignal.timeout(30_000),
    }).then(response => response.status)))
    assert.deepEqual(rush.sort(), [201, ...Array(19).fill(409)])
    const full = await fetch(`${preview.url}/api/entries`, { signal: AbortSignal.timeout(15_000) })
    assert.equal((await full.json()).items.length, 2)
  } finally {
    await preview.close()
  }
})
