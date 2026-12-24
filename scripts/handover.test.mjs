import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { DEV_INSTANCE_LOCK_RELATIVE_PATH, inspectActiveDevInstance, writeDevInstanceLock } from '../template/scripts/dev-instance-lock.mjs'
import { ensureLocalAppDb, ensureLocalSecrets, localD1File, readAppDbId } from '../template/scripts/local-setup.mjs'
import { changedRows } from '../template/src/kernel/runtime-config.ts'
import { renderProjectReadme } from './lib/project-readme.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const localId = '00000000-0000-4000-8000-000000000000'
const recipeLine = `APP_DB: bindings.d1({ id: process.env.APP_DB_ID?.trim() || '${localId}' }),`

function folder(t, files = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'a7s-handover-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, name)), { recursive: true })
    writeFileSync(join(cwd, name), content)
  }
  return cwd
}

function secrets(cwd, options = {}) {
  const lines = []
  const result = ensureLocalSecrets({ cwd, env: {}, log: line => lines.push(line), ...options })
  return { ...result, text: lines.join('\n') }
}

test('a cloned project gets one .dev.vars, and the second start changes nothing', t => {
  const cwd = folder(t, { '.dev.vars.example': '# DEMO_ACCESS_CODE=\n' })
  const first = secrets(cwd)
  assert.equal(first.created, true)
  const path = join(cwd, '.dev.vars')
  const content = readFileSync(path, 'utf8')
  const values = [...content.matchAll(/^(DEMO_ACCESS_CODE|SESSION_SECRET)=([0-9a-f]{64})$/gm)].map(match => match[2])
  assert.equal(new Set(values).size, 2)
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600)
  for (const value of values) assert.ok(!first.text.includes(value), 'the terminal must not show a secret')
  assert.deepEqual([secrets(cwd).reason, readFileSync(path, 'utf8')], ['ready', content])

  const paid = folder(t)
  secrets(paid, { withCommerce: true })
  assert.match(readFileSync(join(paid, '.dev.vars'), 'utf8'), /^COMMERCE_AUTH_SECRET=[0-9a-f]{64}$/m)
})

test('existing secret files stay byte for byte, and only the missing names are printed', t => {
  for (const [name, content, missing] of [
    ['.dev.vars', 'VISION_API_KEY=private-value\n', ['DEMO_ACCESS_CODE', 'SESSION_SECRET']],
    ['.dev.vars', 'DEMO_ACCESS_CODE=private-value\nSESSION_SECRET=\n', ['SESSION_SECRET']],
    ['.dev.vars.local', 'DEMO_ACCESS_CODE=a\nSESSION_SECRET=b\n', ['DEMO_ACCESS_CODE', 'SESSION_SECRET']], // cf dev does not read this one
    ['.env', 'export SESSION_SECRET="private-value"\r\n', ['DEMO_ACCESS_CODE']],
    ['.env.local', '', ['DEMO_ACCESS_CODE', 'SESSION_SECRET']],
  ]) {
    const cwd = folder(t, { [name]: content })
    const result = secrets(cwd)
    assert.deepEqual([result.created, result.missing], [false, missing], name)
    assert.deepEqual(readdirSync(cwd), [name])
    assert.equal(readFileSync(join(cwd, name), 'utf8'), content)
    assert.ok(!result.text.includes('private-value'))
  }
  const whole = 'DEMO_ACCESS_CODE=a\nSESSION_SECRET=b\n'
  for (const files of [{ '.dev.vars': whole }, { '.dev.vars.development': whole }, { '.env': whole }]) {
    const result = secrets(folder(t, files))
    assert.deepEqual([result.reason, result.text], ['ready', ''])
  }
  assert.equal(secrets(folder(t, { '.dev.vars': whole, '.dev.vars.staging': 'A=1\n' }), { mode: 'staging' }).reason, 'missing_lines')
})

test('no secrets file in CI, on protected sites, with exported secrets, or where git would commit it', t => {
  for (const options of [
    { env: { CI: 'true' } }, { env: { CI: '1' } }, { site: { testProtection: true } }, { site: { officialDemo: true } },
    { env: { DEMO_ACCESS_CODE: 'a', SESSION_SECRET: 'b' } }, { env: { DEMO_ACCESS_CODE: 'a' } },
  ]) {
    const cwd = folder(t)
    assert.equal(secrets(cwd, options).created, false)
    assert.deepEqual(readdirSync(cwd), [], JSON.stringify(options))
  }
  const cwd = folder(t)
  execFileSync('git', ['init', '-q'], { cwd })
  assert.equal(secrets(cwd).reason, 'not_ignored')
  assert.equal(existsSync(join(cwd, '.dev.vars')), false)
  writeFileSync(join(cwd, '.gitignore'), '.dev.vars*\n')
  assert.equal(secrets(cwd).created, true)
})

test('secrets exported in the terminal keep working: no .dev.vars switches them off', t => {
  const config = `env: {\n  DEMO_ACCESS_CODE: bindings.secret(),\n  SESSION_SECRET: bindings.secret(),\n  VISION_API_KEY: bindings.secret(),\n  ${recipeLine}\n  SHOP_NAME: bindings.text(process.env.SHOP_NAME ?? ''),\n}`
  const mediaFiles = {
    'cloudflare.config.ts': config,
    'media/config.ts': readFileSync(join(root, 'template/media/config.ts'), 'utf8'),
    'media/text-provider.ts': readFileSync(join(root, 'template/media/text-provider.ts'), 'utf8'),
  }
  const live = { ...mediaFiles, 'src/features/installed/media.ts': '' }
  const units = { image: 30, 'agent-api': 1 }
  const on = { media: { enabled: true, units } }
  for (const [files, env, site] of [
    [{ 'cloudflare.config.ts': config }, { VISION_API_KEY: 'private-value' }],
    [live, { EVOLINK_API_KEY: 'private-value' }, on],
    [live, { BF16_API_KEY: 'private-value' }, on],
    [live, { OPENROUTER_API_KEY: 'private-value' }, { media: { enabled: true, units, textProvider: 'openrouter' } }],
  ]) {
    const cwd = folder(t, files)
    const result = secrets(cwd, { env, site })
    assert.deepEqual([result.created, result.reason, result.missing], [false, 'exported', ['DEMO_ACCESS_CODE', 'SESSION_SECRET']], JSON.stringify(env))
    assert.equal(existsSync(join(cwd, '.dev.vars')), false)
    assert.match(result.text, /终端里的密钥就不再生效[\s\S]*switch the exported ones off/)
    assert.ok(!result.text.includes('private-value'))
    // Once both are exported as well, there is nothing to say.
    assert.deepEqual([secrets(cwd, { env: { ...env, DEMO_ACCESS_CODE: 'a', SESSION_SECRET: 'b' }, site }).reason], ['ready'])
  }

  // Settings that are not secrets, empty values, and keys exported for other tools change nothing.
  for (const [files, env, site] of [
    [{ 'cloudflare.config.ts': config }, { APP_DB_ID: '11111111-2222-4333-8444-555555555555' }],
    [{ 'cloudflare.config.ts': config }, { SHOP_NAME: 'Koma', CLOUDFLARE_API_TOKEN: 'x', UNRELATED_API_KEY: 'x' }],
    [{ 'cloudflare.config.ts': config }, { VISION_API_KEY: '  ' }],
    [mediaFiles, { BF16_API_KEY: 'x', EVOLINK_API_KEY: 'x', OPENROUTER_API_KEY: 'x' }],
    [live, { BF16_API_KEY: 'x', EVOLINK_API_KEY: 'x' }, { media: { enabled: false, units } }],
    [live, { BF16_API_KEY: 'x' }, { media: { enabled: true, units: { image: 30 } } }],
    [{}, { VISION_API_KEY: 'x' }],
  ]) {
    const cwd = folder(t, files)
    assert.equal(secrets(cwd, { env, site }).created, true, JSON.stringify(env))
    assert.equal(existsSync(join(cwd, '.dev.vars')), true)
  }
})

test('a preview whose first page is still rendering is reused, and its record stays', async t => {
  const start = async handler => {
    const server = createServer(handler).listen(0, '127.0.0.1')
    await new Promise(resolve => server.once('listening', resolve))
    t.after(() => { server.closeAllConnections(); server.close() })
    const { port } = server.address()
    const cwd = folder(t)
    writeDevInstanceLock({ cwd, port, url: `http://127.0.0.1:${port}/`, state: 'listening' })
    return { cwd, port, record: readFileSync(join(cwd, DEV_INSTANCE_LOCK_RELATIVE_PATH), 'utf8') }
  }
  const slow = await start(() => {}) // accepts the request and does not answer yet
  const found = await inspectActiveDevInstance({ cwd: slow.cwd })
  assert.deepEqual([found.active, found.record?.port], [true, slow.port])
  assert.equal(readFileSync(join(slow.cwd, DEV_INSTANCE_LOCK_RELATIVE_PATH), 'utf8'), slow.record)

  // Something that hangs up instead of answering is not a preview.
  const broken = await start(request => request.socket.destroy())
  assert.equal((await inspectActiveDevInstance({ cwd: broken.cwd })).active, false)
  assert.equal(existsSync(join(broken.cwd, DEV_INSTANCE_LOCK_RELATIVE_PATH)), false)
})

test('only pnpm dev prepares secrets and tables; build, preview, and deploy do not', () => {
  const users = readdirSync(join(root, 'template/scripts')).filter(name => name.endsWith('.mjs') && name !== 'local-setup.mjs' &&
    readFileSync(join(root, 'template/scripts', name), 'utf8').includes('local-setup'))
  assert.deepEqual(users, ['dev-impl.mjs'])
  const { scripts } = JSON.parse(readFileSync(join(root, 'template/package.json'), 'utf8'))
  assert.deepEqual(Object.keys(scripts).filter(name => scripts[name].includes('scripts/dev.mjs')), ['dev'])
})

test('APP_DB: the recipe line is found, other shapes are left alone', t => {
  const read = (line, env = {}) => readAppDbId({ cwd: folder(t, { 'cloudflare.config.ts': line }), env })
  assert.equal(read(recipeLine), localId)
  assert.equal(read(recipeLine, { APP_DB_ID: ' 11111111-2222-4333-8444-555555555555 ' }), '11111111-2222-4333-8444-555555555555')
  assert.equal(read(`APP_DB: bindings.d1({ id: "${localId}" })`), localId)
  for (const line of [`// ${recipeLine}`, `OTHER_DB: bindings.d1({ id: '${localId}' })`, 'APP_DB: bindings.d1({ id: readId() })', '']) assert.equal(read(line), null, line)
})

test('APP_DB: new files run once, and a database made another way is never touched', async t => {
  const cwd = folder(t, { 'cloudflare.config.ts': recipeLine, 'app-migrations/0001_a.sql': 'CREATE TABLE app_a (id TEXT);' })
  const file = localD1File(localId, cwd)
  assert.match(file, /faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb\.sqlite$/, 'the file name Miniflare uses')
  const calls = []
  const lines = []
  const write = sql => {
    mkdirSync(dirname(file), { recursive: true })
    const db = new DatabaseSync(file)
    db.exec(sql)
    db.close()
  }
  const start = (options = {}) => ensureLocalAppDb({ cwd, env: {}, resolveCf: () => 'cf', log: line => lines.push(line), apply: async call => { calls.push(call.id) }, ...options })

  assert.equal(await start({ env: { CI: 'true' } }), 'ci')
  assert.equal(await start(), 'applied')
  write("CREATE TABLE app_migrations (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO app_migrations(name) VALUES ('0001_a.sql')")
  assert.equal(await start(), 'ready')
  writeFileSync(join(cwd, 'app-migrations/0002_b.sql'), 'CREATE TABLE app_b (id TEXT);')
  assert.equal(await start(), 'applied')
  assert.deepEqual(calls, [localId, localId])

  assert.equal(await start({ apply: async () => { throw new Error('near "CREAT": syntax error') } }), 'failed')
  assert.match(lines.at(-1), /syntax error/)
  write('DROP TABLE app_migrations; CREATE TABLE app_a (id TEXT)')
  assert.equal(await start({ apply: () => assert.fail('must not run') }), 'foreign')
  assert.match(lines.at(-1), /--local --dir app-migrations --table app_migrations/)
  assert.equal(await ensureLocalAppDb({ cwd: folder(t, { 'cloudflare.config.ts': recipeLine }), env: {} }), 'none')
})

test('changedRows reads D1 results and treats everything else as no change', () => {
  assert.equal(changedRows({ success: true, meta: { changes: 1 } }), 1)
  for (const value of [undefined, null, 1, [], {}, { meta: null }, { meta: { changes: '1' } }, { meta: { changes: -1 } }]) assert.equal(changedRows(value), 0)
})

test('both READMEs explain the handover', () => {
  assert.match(renderProjectReadme({ lang: 'zh' }), /## 交给别人怎么跑[\s\S]*pnpm dev[\s\S]*另外交接/)
  assert.match(renderProjectReadme({ lang: 'en' }), /## Handing the code to someone else[\s\S]*pnpm dev[\s\S]*separately/)
})

test('secrets and tables are prepared once, only for a preview that really starts', async t => {
  const { runDevProcessWithPortRetry } = await import('../template/scripts/dev-impl.mjs')
  const { readDevInstanceLock } = await import('../template/scripts/dev-instance-lock.mjs')
  const server = createServer((_, response) => response.end('ok')).listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  t.after(() => server.close())
  const { port } = server.address()

  const run = async (cwd, options = {}) => {
    const steps = []
    const code = await runDevProcessWithPortRetry({
      command: 'cf', baseArgs: ['dev'], cwd, useInstanceLock: true, sleep: async () => {},
      prepare: async () => { steps.push(`prepare while ${readDevInstanceLock(cwd)?.state}`) },
      spawnChild: () => {
        steps.push('start')
        const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill() {} })
        setImmediate(() => { child.exitCode = 0; child.emit('exit', 0, null); child.emit('close', 0, null) })
        return child
      },
      writeStdout: text => { if (/第一次启动会久一点/.test(text)) steps.push('first-start notice') },
      writeStderr: () => {}, ...options,
    })
    return { code, steps }
  }

  // A second `pnpm dev` sees the starting record while the first one still prepares.
  assert.deepEqual(await run(folder(t)), { code: 0, steps: ['first-start notice', 'prepare while starting', 'start'] })
  // The port is taken and must not change: nothing is created.
  assert.deepEqual(await run(folder(t), { strictPort: true, initialPreviewPort: port, explicitPreviewPort: true }), { code: 1, steps: ['first-start notice'] })
  // Ctrl-C while preparing never starts a server afterwards.
  assert.deepEqual(await run(folder(t), { prepare: async () => { process.emit('SIGINT') } }), { code: 0, steps: ['first-start notice'] })

  const busy = folder(t)
  writeDevInstanceLock({ cwd: busy, port, url: `http://127.0.0.1:${port}/`, state: 'listening' })
  assert.deepEqual(await run(busy), { code: 0, steps: [] }, 'the running preview is reused')
  assert.deepEqual(await run(busy, { initialPreviewPort: port === 65535 ? port - 1 : port + 1, explicitPreviewPort: true }), { code: 0, steps: ['start'] }, 'a side-by-side preview shares what is there')
})
