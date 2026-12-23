import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { create, runCreateCli } from './create.mjs'
import { checkNodeVersion, levenshtein, suggestClosest } from './lib/cli-guard.mjs'
import { resolveDevCommand } from '../template/scripts/dev.mjs'
import { checkFfmpegAvailable, FFMPEG_INSTALL_COMMANDS, requireFfmpeg } from '../template/scripts/ffmpeg-check.mjs'
import { messages as commerceMessages } from '../modules/commerce/src/commerce/messages.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '../scripts/cf-bin.mjs' && context.parentURL?.includes('/modules/commerce/commerce/')) {
      return { url: pathToFileURL(join(root, 'template/scripts/cf-bin.mjs')).href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const {
  computeLocalMigrationStamp,
  hasLocalD1SqliteFiles,
  shouldSkipLocalMigrations,
} = await import('../modules/commerce/commerce/local.mjs')

const createScript = join(root, 'scripts/create.mjs')

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function runCreateRaw(args, env = {}) {
  return spawnSync(process.execPath, [createScript, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  })
}

test('ON-12: blocks Node < 24 before writing any files and without printing a stack trace', async t => {
  const base = await mkdtemp(join(tmpdir(), 'a7s-on12-node-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  for (const oldVersion of ['20.18.0', '22.14.0', '18.20.4']) {
    const check = checkNodeVersion({ version: oldVersion })
    assert.equal(check.ok, false)
    assert.match(check.message, /Node\.js 24\+/)
    assert.match(check.message, new RegExp(oldVersion.replaceAll('.', '\\.')))
  }
  assert.equal(checkNodeVersion({ version: '24.18.0' }).ok, true)
  assert.equal(checkNodeVersion({ version: '26.0.0' }).ok, true)

  const target = join(base, 'should-not-exist')
  let stderr = ''
  const originalWrite = process.stderr.write.bind(process.stderr)
  process.stderr.write = chunk => {
    stderr += String(chunk)
    return true
  }
  const prevExitCode = process.exitCode
  try {
    const code = await runCreateCli({ argv: ['--target', target, '--modules', 'image'], nodeVersion: '20.18.0' })
    assert.notEqual(code, 0)
  } finally {
    process.stderr.write = originalWrite
    process.exitCode = prevExitCode
  }
  assert.equal(existsSync(target), false, 'must not create target directory when Node < 24')
  assert.match(stderr, /v20\.18\.0/)
  assert.match(stderr, /Node\.js 24\+/)
  assert.doesNotMatch(stderr, /\n\s+at\s+/, 'must not leak JS stack trace')
  assert.doesNotMatch(stderr, /CliUsageError:/, 'must not print error class prefix')
})

test('ON-13: misspelled flags and values produce concise suggestions with zero JS stack trace', () => {
  assert.equal(levenshtein('--moduls', '--modules'), 1)
  assert.equal(suggestClosest('--moduls', ['--modules', '--preset']), '--modules')

  const cases = [
    { args: ['--moduls', 'image'], expectSuggest: '--modules' },
    { args: ['--preser', 'launch-assistant'], expectSuggest: '--preset' },
    { args: ['--them', 'dark'], expectSuggest: '--theme' },
    { args: ['--foobar'], expectSuggest: null },
    { args: ['--target', '/tmp/unused', '--preset', 'launch-asistant'], expectSuggest: 'launch-assistant' },
    { args: ['--target', '/tmp/unused', '--modules', 'maketing'], expectSuggest: 'marketing' },
  ]

  for (const item of cases) {
    const res = runCreateRaw(item.args)
    assert.notEqual(res.status, 0, `expected non-zero for ${item.args.join(' ')}`)
    assert.equal(res.stdout.trim(), '', `stdout should stay clean on error for ${item.args.join(' ')}`)
    assert.doesNotMatch(res.stderr, /\n\s+at\s+/, `stack frame leaked for ${item.args.join(' ')}: ${res.stderr}`)
    assert.doesNotMatch(res.stderr, /ERR_PARSE_ARGS/, `raw node error code leaked: ${res.stderr}`)
    if (item.expectSuggest) {
      assert.ok(
        res.stderr.includes(item.expectSuggest),
        `expected suggestion "${item.expectSuggest}" in stderr: ${res.stderr}`,
      )
    } else {
      assert.match(res.stderr, /--foobar/)
      assert.match(res.stderr, /--help/)
    }
  }
})

test('ON-08: fresh generation writes high-entropy .dev.vars and strictly preserves any pre-existing .dev.vars*/.env* files byte-for-byte', async t => {
  const base = await mkdtemp(join(tmpdir(), 'a7s-on08-env-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  // Fresh generation: image and commerce both get non-empty high-entropy .dev.vars
  for (const mod of ['image', 'commerce']) {
    const dir = join(base, `fresh-${mod}`)
    const res = runCreateRaw(['--target', dir, '--modules', mod])
    assert.equal(res.status, 0, res.stderr)
    const devVars = await readFile(join(dir, '.dev.vars'), 'utf8')
    const demoMatch = /^DEMO_ACCESS_CODE=([a-f0-9]{64})$/m.exec(devVars)
    const sessionMatch = /^SESSION_SECRET=([a-f0-9]{64})$/m.exec(devVars)
    assert.ok(demoMatch, `${mod} .dev.vars missing 64-hex DEMO_ACCESS_CODE`)
    assert.ok(sessionMatch, `${mod} .dev.vars missing 64-hex SESSION_SECRET`)
    assert.notEqual(demoMatch[1], sessionMatch[1], 'secrets must be mutually independent')
    if (mod === 'commerce') {
      const commMatch = /^COMMERCE_AUTH_SECRET=([a-f0-9]{64})$/m.exec(devVars)
      assert.ok(commMatch, 'commerce .dev.vars missing 64-hex COMMERCE_AUTH_SECRET')
      assert.notEqual(commMatch[1], demoMatch[1])
      assert.notEqual(commMatch[1], sessionMatch[1])
    }
    assert.doesNotMatch(devVars, /^[A-Z0-9_]+=\s*$/m, 'must never write empty env values')
    const gitignore = await readFile(join(dir, '.gitignore'), 'utf8')
    assert.match(gitignore, /^\.dev\.vars\*$/m)
  }

  // Existing env file protection on fresh create AND incremental --add
  for (const filename of ['.dev.vars', '.dev.vars.local', '.env', '.env.local']) {
    const dir = join(base, `keep-${filename.replaceAll('.', '_')}`)
    await mkdir(dir, { recursive: true })
    const sentinel = `# Owner custom ${filename}\nCUSTOM_TOKEN=preserve-me-${filename}\n`
    const filePath = join(dir, filename)
    await writeFile(filePath, sentinel)
    const beforeHash = sha256(await readFile(filePath))

    const first = runCreateRaw(['--target', dir, '--modules', 'image'])
    assert.equal(first.status, 0, first.stderr)
    assert.equal(sha256(await readFile(filePath)), beforeHash, `${filename} changed during fresh create`)
    if (filename !== '.dev.vars') {
      assert.equal(existsSync(join(dir, '.dev.vars')), false, `must not create .dev.vars when ${filename} exists`)
    }

    const second = runCreateRaw(['--target', dir, '--add', 'marketing'])
    assert.equal(second.status, 0, second.stderr)
    assert.equal(sha256(await readFile(filePath)), beforeHash, `${filename} changed during incremental --add`)
    if (filename !== '.dev.vars') {
      assert.equal(existsSync(join(dir, '.dev.vars')), false, `must not create .dev.vars during --add when ${filename} exists`)
    }
  }
})

test('ON-07: creation prints human summary + 3 next commands alongside pure JSON stdout, and --plan lists overwritten existing files', async t => {
  const base = await mkdtemp(join(tmpdir(), 'a7s-on07-output-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  const dir = join(base, 'my-demo-app')
  const created = runCreateRaw(['--target', dir, '--modules', 'image'])
  assert.equal(created.status, 0, created.stderr)

  // stdout stays pure machine-parseable JSON
  const payload = JSON.parse(created.stdout)
  assert.ok(payload.written > 0)
  assert.deepEqual(payload.modules, ['image'])

  // stderr prints human-readable summary + exact 3 copyable commands
  assert.match(created.stderr, /已创建项目/)
  assert.match(created.stderr, /cd\s+/)
  assert.match(created.stderr, /pnpm install --frozen-lockfile/)
  assert.match(created.stderr, /pnpm dev/)

  // Non-empty existing starter project --plan must list files that would be overwritten and leave them untouched
  const pkgBefore = sha256(await readFile(join(dir, 'package.json')))
  const cfBefore = sha256(await readFile(join(dir, 'cloudflare.config.ts')))
  const planRes = runCreateRaw(['--target', dir, '--add', 'commerce', '--plan'])
  assert.equal(planRes.status, 0, planRes.stderr)

  const planJson = JSON.parse(planRes.stdout)
  assert.ok(Array.isArray(planJson.wouldOverwrite) && planJson.wouldOverwrite.length > 0, 'plan JSON must list wouldOverwrite')
  assert.ok(planJson.wouldOverwrite.includes('package.json'))
  assert.ok(planJson.wouldOverwrite.includes('cloudflare.config.ts'))
  assert.match(planRes.stderr, /以下已有文件将被改写/)
  assert.match(planRes.stderr, /-\s+package\.json/)
  assert.match(planRes.stderr, /-\s+cloudflare\.config\.ts/)

  // Verify --plan did not mutate disk
  assert.equal(sha256(await readFile(join(dir, 'package.json'))), pkgBefore)
  assert.equal(sha256(await readFile(join(dir, 'cloudflare.config.ts'))), cfBefore)
})

test('ON-02: dev launcher routes Commerce to commerce/local.mjs, keeps non-Commerce lightweight, skips verified migrations, and surfaces direct commands in UI copy', async t => {
  const base = await mkdtemp(join(tmpdir(), 'a7s-on02-dev-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  // Non-Commerce project routes directly to cf dev
  const plainDir = join(base, 'plain')
  await mkdir(plainDir, { recursive: true })
  const plainPlan = resolveDevCommand({ cwd: plainDir, argv: ['--', '--port', '4173'], site: {}, resolveCf: () => '/bin/cf' })
  assert.equal(plainPlan.mode, 'cf-dev')
  assert.deepEqual(plainPlan.args, ['/bin/cf', 'dev', '--', '--port', '4173'])

  // Commerce project routes automatically to commerce/local.mjs
  const commDir = join(base, 'commerce')
  await mkdir(join(commDir, 'commerce/migrations'), { recursive: true })
  await writeFile(join(commDir, 'commerce/local.mjs'), '// local entry\n')
  await writeFile(join(commDir, 'commerce/migrations/0001_identity.sql'), 'CREATE TABLE t(id TEXT);')
  const commPlan = resolveDevCommand({ cwd: commDir, argv: ['--port', '5174'], site: {}, resolveCf: () => '/bin/cf' })
  assert.equal(commPlan.mode, 'commerce-local')
  assert.equal(commPlan.args[0], join(commDir, 'commerce', 'local.mjs'))
  assert.deepEqual(commPlan.args.slice(1), ['--port', '5174'])

  // Protected or live-media projects fall back to cf dev
  const protectedPlan = resolveDevCommand({ cwd: commDir, argv: [], site: { testProtection: true }, resolveCf: () => '/bin/cf' })
  assert.equal(protectedPlan.mode, 'cf-dev')

  // Fast-path migration skip checks
  const stamp1 = computeLocalMigrationStamp(commDir)
  assert.equal(hasLocalD1SqliteFiles(commDir), false)
  assert.equal(
    shouldSkipLocalMigrations({
      identity: { migrationStamp: stamp1, migrationOrigin: 'http://127.0.0.1:5173', migrationMode: 'test' },
      currentStamp: stamp1,
      origin: 'http://127.0.0.1:5173',
      hasSqlite: false,
    }),
    false,
    'must not skip when local D1 sqlite file is missing',
  )

  await mkdir(join(commDir, '.cloudflare/v3/d1/miniflare-D1DatabaseObject'), { recursive: true })
  await writeFile(join(commDir, '.cloudflare/v3/d1/miniflare-D1DatabaseObject/db.sqlite'), 'SQLite format 3\0')
  assert.equal(hasLocalD1SqliteFiles(commDir), true)
  assert.equal(
    shouldSkipLocalMigrations({
      identity: { migrationStamp: stamp1, migrationOrigin: 'http://127.0.0.1:5173', migrationMode: 'test' },
      currentStamp: stamp1,
      origin: 'http://127.0.0.1:5173',
      hasSqlite: true,
    }),
    true,
    'must skip migrations on repeat startup when stamp, origin, and sqlite match',
  )

  // Adding a new migration invalidates stamp -> must not skip
  await writeFile(join(commDir, 'commerce/migrations/0002_extra.sql'), 'CREATE TABLE t2(id TEXT);')
  const stamp2 = computeLocalMigrationStamp(commDir)
  assert.notEqual(stamp2, stamp1)
  assert.equal(
    shouldSkipLocalMigrations({
      identity: { migrationStamp: stamp1, migrationOrigin: 'http://127.0.0.1:5173', migrationMode: 'test' },
      currentStamp: stamp2,
      origin: 'http://127.0.0.1:5173',
      hasSqlite: true,
    }),
    false,
  )

  // Explicit --migrate-only or origin change must not skip
  assert.equal(
    shouldSkipLocalMigrations({
      identity: { migrationStamp: stamp2, migrationOrigin: 'http://127.0.0.1:5173', migrationMode: 'test' },
      currentStamp: stamp2,
      origin: 'http://127.0.0.1:5173',
      hasSqlite: true,
      migrateOnly: true,
    }),
    false,
  )

  // All 8 locales explicitly surface the runnable command directly in setupLocal copy
  for (const [lang, copy] of Object.entries(commerceMessages)) {
    assert.ok(copy.setupLocal.includes('pnpm dev'), `${lang} setupLocal should mention pnpm dev`)
    assert.ok(copy.setupLocal.includes('node commerce/local.mjs'), `${lang} setupLocal should mention node commerce/local.mjs`)
  }
})

test('ON-19: ffmpeg check only gates actual video rendering and never blocks non-rendering media tests or media-launch.test.mjs', async t => {
  let errOutput = ''
  assert.equal(checkFfmpegAvailable({ probe: () => false }), false)
  assert.equal(checkFfmpegAvailable({ probe: () => true }), true)
  const ok = requireFfmpeg({ probe: () => false, writeError: chunk => { errOutput += chunk } })
  assert.equal(ok, false)
  assert.match(errOutput, /未检测到 ffmpeg/)
  assert.ok(errOutput.includes(FFMPEG_INSTALL_COMMANDS.macos))
  assert.ok(errOutput.includes(FFMPEG_INSTALL_COMMANDS.linux))
  assert.ok(errOutput.includes(FFMPEG_INSTALL_COMMANDS.windows))

  const base = await mkdtemp(join(tmpdir(), 'a7s-on19-ffmpeg-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  // Stand-in pnpm that records invoked scripts
  const standInPnpm = join(base, 'pnpm.cjs')
  await writeFile(
    standInPnpm,
    "const { appendFileSync } = require('node:fs'); appendFileSync('calls.log', process.argv.slice(2).join(' ') + '\\n');\n",
  )

  // Isolated PATH containing ONLY `node` (zero ffmpeg / ffprobe on PATH)
  const noFfmpegBin = join(base, 'no-ffmpeg-bin')
  await mkdir(noFfmpegBin, { recursive: true })
  await symlink(process.execPath, join(noFfmpegBin, 'node'))
  const envWithoutFfmpeg = {
    ...process.env,
    PATH: noFfmpegBin,
    npm_execpath: standInPnpm,
  }

  // 1. Media project WITHOUT launch video rendering is NOT blocked by missing ffmpeg
  const mediaDir = join(base, 'with-media')
  assert.equal(runCreateRaw(['--target', mediaDir, '--modules', 'media']).status, 0)
  const mediaRun = spawnSync(process.execPath, ['scripts/test.mjs'], {
    cwd: mediaDir,
    encoding: 'utf8',
    env: envWithoutFfmpeg,
  })
  assert.equal(mediaRun.status, 0, mediaRun.stderr)
  const mediaCalls = (await readFile(join(mediaDir, 'calls.log'), 'utf8')).trim().split('\n')
  assert.ok(mediaCalls.includes('run build'))
  assert.ok(mediaCalls.includes('run test:media'))
  assert.ok(mediaCalls.includes('run test:e2e'))

  // 1b. Running actual `test:media` inside a media-only generated site passes without ffmpeg
  const realTestMedia = spawnSync(process.execPath, ['--run', 'test:media'], {
    cwd: mediaDir,
    encoding: 'utf8',
    env: { ...process.env, PATH: noFfmpegBin },
  })
  assert.equal(realTestMedia.status, 0, realTestMedia.stderr + realTestMedia.stdout)

  // 1c. Running root `scripts/media-launch.test.mjs` in the ffmpeg-free PATH passes 22/22
  const launchEnv = { ...process.env, PATH: noFfmpegBin }
  delete launchEnv.NODE_TEST_CONTEXT
  const mediaLaunchRun = spawnSync(
    process.execPath,
    ['--test', '--test-reporter=tap', join(root, 'scripts/media-launch.test.mjs')],
    {
      cwd: root,
      encoding: 'utf8',
      env: launchEnv,
    },
  )
  assert.equal(mediaLaunchRun.status, 0, mediaLaunchRun.stderr + mediaLaunchRun.stdout)
  assert.match(mediaLaunchRun.stdout, /# pass 22\b/)
  assert.match(mediaLaunchRun.stdout, /# fail 0\b/)

  // 2. Non-media project (commerce + marketing) is NOT blocked when ffmpeg is absent
  const nonMediaDir = join(base, 'no-media')
  assert.equal(runCreateRaw(['--target', nonMediaDir, '--modules', 'commerce,marketing']).status, 0)
  const nonMediaRun = spawnSync(process.execPath, ['scripts/test.mjs'], {
    cwd: nonMediaDir,
    encoding: 'utf8',
    env: envWithoutFfmpeg,
  })
  assert.equal(nonMediaRun.status, 0, nonMediaRun.stderr)
  const calls = (await readFile(join(nonMediaDir, 'calls.log'), 'utf8')).trim().split('\n')
  assert.ok(calls.includes('run build'))
  assert.ok(calls.includes('run test:commerce'))
  assert.ok(calls.includes('run test:marketing'))

  // 3. Project WITH launch video rendering runs non-rendering steps first, then fails with install instructions right before render_test.py
  const launchDir = join(base, 'with-launch-media')
  assert.equal(runCreateRaw(['--target', launchDir, '--preset', 'launch-assistant', '--add', 'media']).status, 0)
  const launchRunner = spawnSync(process.execPath, ['scripts/test.mjs'], {
    cwd: launchDir,
    encoding: 'utf8',
    env: envWithoutFfmpeg,
  })
  assert.equal(launchRunner.status, 1)
  assert.match(launchRunner.stderr, /brew install ffmpeg/)
  assert.match(launchRunner.stderr, /sudo apt install ffmpeg/)
  assert.match(launchRunner.stderr, /winget install Gyan\.FFmpeg/)
  const launchCalls = (await readFile(join(launchDir, 'calls.log'), 'utf8')).trim().split('\n')
  assert.ok(launchCalls.includes('run build'))
  assert.ok(launchCalls.includes('run test:media'))
  assert.ok(!launchCalls.includes('run test:e2e'), 'must stop before e2e once render_test.py ffmpeg check fails')

  // 4. Python render_test.py also fails fast with clear install instructions when ffmpeg is absent
  const pyBin = spawnSync('which', ['python3'], { encoding: 'utf8' }).stdout.trim()
  if (pyBin) {
    const pyRun = spawnSync(pyBin, ['tests/media/render_test.py'], {
      cwd: launchDir,
      encoding: 'utf8',
      env: { ...process.env, PATH: noFfmpegBin },
    })
    assert.equal(pyRun.status, 1)
    assert.match(pyRun.stderr, /brew install ffmpeg/)
    assert.match(pyRun.stderr, /sudo apt install ffmpeg/)
    assert.match(pyRun.stderr, /winget install Gyan\.FFmpeg/)
  }

  // Keep reference to exported create to ensure ESM API export works
  assert.equal(typeof create, 'function')
  assert.ok(typeof dirname === 'function' && typeof chmod === 'function')
})

test('setupLocal hostname isolation: only localhost/127.0.0.1 show local commands; deployed hostnames omit command block and match v1.6.0 copy across all 8 locales', async () => {
  const {
    isLoopbackSetupHostname,
    resolveSetupLocalNotice,
    LOCAL_SETUP_COMMAND,
    REMOTE_SETUP_LOCAL_COPY,
  } = await import('../modules/commerce/src/commerce/auth/setup-local-notice.ts')

  const expectedV160Copy = {
    en: 'Run the local setup command in your project and reopen this page.',
    zh: '在项目目录运行本地设置命令，然后重新打开本页。',
    ja: 'プロジェクトでローカル設定コマンドを実行し、このページを開き直してください。',
    ko: '프로젝트에서 로컬 설정 명령을 실행하고 이 페이지를 다시 여세요.',
    de: 'Führe den lokalen Einrichtungsbefehl im Projekt aus und öffne diese Seite erneut.',
    fr: 'Exécutez la commande de configuration locale dans le projet, puis rouvrez cette page.',
    es: 'Ejecuta el comando de configuración local en el proyecto y vuelve a abrir esta página.',
    pt: 'Execute o comando de configuração local no projeto e reabra esta página.',
  }

  for (const host of ['localhost', '127.0.0.1', '::1', '[::1]', 'LOCALHOST', ' 127.0.0.1 ', ' [::1] ']) {
    assert.equal(isLoopbackSetupHostname(host), true, `${host} should be loopback`)
  }
  for (const host of ['example.com', 'site.workers.dev', 'app.example.org', 'localhost.example.com', '127.0.0.1.nip.io', '127.0.0.2', '::2', '[::2]', '', null]) {
    assert.equal(isLoopbackSetupHostname(host), false, `${String(host)} must NOT be treated as local setup host`)
  }

  for (const [lang, expectedRemote] of Object.entries(expectedV160Copy)) {
    assert.equal(REMOTE_SETUP_LOCAL_COPY[lang], expectedRemote)

    // Loopback hosts (IPv4 + IPv6) show updated copy + runnable command block
    for (const host of ['localhost', '127.0.0.1', '[::1]', '::1']) {
      const localNotice = resolveSetupLocalNotice(lang, host)
      assert.equal(localNotice.message, commerceMessages[lang].setupLocal, `${lang} on ${host}`)
      assert.equal(localNotice.command, LOCAL_SETUP_COMMAND, `${lang} command on ${host}`)
      assert.ok(localNotice.message.includes('pnpm dev'))
      assert.ok(localNotice.message.includes('node commerce/local.mjs'))
    }

    // Deployed hostnames omit command block and strictly match v1.6.0 copy
    for (const host of ['example.com', 'site.workers.dev']) {
      const remoteNotice = resolveSetupLocalNotice(lang, host)
      assert.equal(remoteNotice.command, null, `${lang} on ${host} must omit command block`)
      assert.equal(remoteNotice.message, expectedRemote, `${lang} on ${host} must match exact v1.6.0 setupLocal`)
      assert.ok(!remoteNotice.message.includes('pnpm dev'))
      assert.ok(!remoteNotice.message.includes('commerce/local.mjs'))
    }
  }

  // All three routes must share the single helper and never hardcode an unguarded command block
  for (const rel of [
    'modules/commerce/src/routes/sign-in.tsx',
    'modules/commerce/src/routes/sign-up.tsx',
    'modules/commerce/src/routes/account.tsx',
  ]) {
    const src = await readFile(join(root, rel), 'utf8')
    assert.match(src, /resolveSetupLocalNotice\(language\)/, `${rel} must call resolveSetupLocalNotice(language)`)
    assert.doesNotMatch(src, /'pnpm dev\\n# or: node commerce\/local\.mjs'/, `${rel} must not hardcode command block directly`)
  }
})
