import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('readiness checks the protected loopback session directly and fails closed on bad config', async t => {
  const replacement = 'data:text/javascript,export const request = {}'
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === '@playwright/test') return { url: replacement, shortCircuit: true }
      return next(id, context)
    },
  })
  t.after(() => hooks.deregister())
  const { request } = await import(replacement)
  const { default: ready } = await import('../template/tests/fixture-ready.ts')
  const origin = 'http://127.0.0.1:45678'
  const code = 'fixture-test'
  const previous = process.env
  process.env = { ...previous, STUDIO_FIXTURE_PORT: '45678', STUDIO_TEST_CODE: code }
  t.after(() => { process.env = previous })

  const config = { mode: 'demo', access: 'code', protected: true, signedIn: false }
  const signed = { ...config, signedIn: true }
  const calls = []
  let replies
  request.newContext = async options => {
    assert.equal(options.baseURL, origin)
    assert.equal(options.maxRedirects, 0)
    return {
      get(path) { calls.push(path); return replies.shift() },
      post(path, data) {
        calls.push(path)
        assert.deepEqual(data, { headers: { Origin: origin }, data: { code } })
        return replies.shift()
      },
      dispose() { calls.push('dispose') },
    }
  }
  const reply = (body, status = 200) => ({ ok: () => status === 200, status: () => status, json: () => JSON.parse(body) })
  const ok = data => reply(JSON.stringify(data))
  replies = [ok(config), ok({}), ok(signed)]
  await ready()
  assert.deepEqual(calls, ['/api/config', '/api/session', '/api/config', 'dispose'])
  for (const [responses, error] of [
    [[reply('', 503)], /HTTP 503/],
    [[reply('<html>')], SyntaxError],
    [[ok(signed)], /signed-out/],
    [[ok({ ...config, protected: false })], /signed-out/],
    [[ok({ ...config, mode: 'live' })], /signed-out/],
    [[ok({ ...config, access: 'local' })], /signed-out/],
    [[ok({ ...config, canAdmin: true })], /signed-out/],
    [[ok(config), reply('', 302)], /HTTP 302/],
    [[ok(config), ok({}), reply('', 500)], /HTTP 500/],
    [[ok(config), ok({}), ok(config)], /signed demo session/],
    [[ok(config), ok({}), ok({ ...signed, media: { requested: true } })], /signed demo session/],
  ]) {
    calls.length = 0
    replies = responses
    await assert.rejects(ready, error)
    assert.equal(calls.at(-1), 'dispose')
    assert.equal(replies.length, 0)
  }
})

test('waitForDevToolsEndpoint waits through missing, empty, and half-written port files until two valid lines exist', async t => {
  const replacement = 'data:text/javascript,export const chromium = {}; export const expect = {}; export const test = { extend: () => ({}) }; export const request = {}'
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === '@playwright/test') return { url: replacement, shortCircuit: true }
      if (id === './fixture-ready' && context.parentURL?.includes('/template/tests/')) {
        return next('./fixture-ready.ts', context)
      }
      return next(id, context)
    },
  })
  t.after(() => hooks.deregister())
  const { parseDevToolsEndpoint, waitForDevToolsEndpoint } = await import('../template/tests/fixtures.ts')

  assert.equal(parseDevToolsEndpoint(''), null)
  assert.equal(parseDevToolsEndpoint('9222\n'), null)
  assert.equal(parseDevToolsEndpoint('not-a-port\n/devtools/browser/abc\n'), null)
  assert.equal(parseDevToolsEndpoint('99999\n/devtools/browser/abc\n'), null)
  assert.equal(parseDevToolsEndpoint('9222\ninvalid-path\n'), null)
  assert.equal(
    parseDevToolsEndpoint('9222\r\n/devtools/browser/abc-123\r\n'),
    'ws://127.0.0.1:9222/devtools/browser/abc-123',
  )

  const dir = await mkdtemp(join(tmpdir(), 'devtools-port-race-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const portFile = join(dir, 'DevToolsActivePort')

  // Simulate Chromium creating the file empty, writing only the port line, then finishing the second line.
  const waiting = waitForDevToolsEndpoint(portFile, 3000, 15)
  await new Promise(resolve => setTimeout(resolve, 40))
  await writeFile(portFile, '')
  await new Promise(resolve => setTimeout(resolve, 40))
  await writeFile(portFile, '43123\n')
  await new Promise(resolve => setTimeout(resolve, 40))
  await writeFile(portFile, '43123\n/devtools/browser/test-id\n')

  assert.equal(await waiting, 'ws://127.0.0.1:43123/devtools/browser/test-id')

  const stuckFile = join(dir, 'HalfWrittenPort')
  await writeFile(stuckFile, '43123\n')
  await assert.rejects(() => waitForDevToolsEndpoint(stuckFile, 60, 15), /Timed out waiting for complete DevToolsActivePort/)
})
