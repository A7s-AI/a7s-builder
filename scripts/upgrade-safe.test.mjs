import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
function save(dir) {
  git(dir, 'add', '-A')
  git(dir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Snapshot')
}

function fixture(t, revision) {
  const dir = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'upgrade-safe-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const target = join(dir, 'project')
  let builder = '.'
  if (revision) {
    builder = join(dir, 'release')
    mkdirSync(builder)
    const archive = join(dir, 'snapshot.tar')
    git('.', 'archive', '-o', archive, revision, 'scripts', 'template', 'modules', 'package.json')
    execFileSync('tar', ['-xf', archive, '-C', builder])
  }
  execFileSync(process.execPath, [join(builder, 'scripts/create.mjs'), '--target', target, '--modules', 'commerce,media,marketing'])
  const path = file => join(target, file)
  if (revision) {
    const json = JSON.parse(readFileSync(path('starter.json')))
    json.source = revision
    const text = JSON.stringify(json, null, 2) + '\n'
    writeFileSync(path('starter.json'), text)
    writeFileSync(path('src/starter-meta.ts'), 'export const starter = ' + text)
  }
  git(target, 'init', '-q')
  const run = (...args) => spawnSync(process.execPath, ['scripts/upgrade.mjs', '--target', target, '--json', ...args],
    { encoding: 'utf8', env: { ...process.env, HOME: dir, USERPROFILE: dir } })
  return { target, run, path }
}

test('safe apply requires a clean root, preserves hand edits and rejects ambiguous operations', t => {
  const { target, run, path } = fixture(t)
  const marker = readFileSync(path('starter.json'))
  const file = 'scripts/bundle-budget.mjs'
  const custom = 'src/analytics.ts'
  const original = readFileSync(path(file))
  rmSync(path(file))
  writeFileSync(path(custom), readFileSync(path(custom), 'utf8').replace(/^import /, '/* owner */ import '))
  const bytes = readFileSync(path(custom))
  save(target)
  for (const args of [['--plan', '--apply-safe'], ['--apply-safe', '--apply-safe'], ['--apply-safe', '--to', '9.9.9']]) {
    assert.equal(run(...args).status, 1)
  }
  writeFileSync(path('dirty'), '')
  assert.match(run('--apply-safe').stderr, /clean/i)
  rmSync(path('dirty'))
  const result = run('--apply-safe')
  assert.equal(result.status, 1)
  assert.deepEqual(JSON.parse(result.stdout).needsAgentMerge, [custom])
  assert.deepEqual(readFileSync(path(file)), original)
  assert.deepEqual(readFileSync(path(custom)), bytes)
  assert.deepEqual(readFileSync(path('starter.json')), marker)
  save(target)
  assert.deepEqual(JSON.parse(run('--apply-safe').stdout).written, [])
  assert.equal(git(target, 'status', '--porcelain'), '')
})

test('a forged source and a linked output fail before any safe files are written', t => {
  const { target, run, path } = fixture(t)
  rmSync(path('scripts/bundle-budget.mjs'))
  const original = readFileSync(path('starter.json'))
  writeFileSync(path('starter.json'), original.toString().replace(/"source": "[^"]+"/, '"source": "' + 'a'.repeat(40) + '"'))
  save(target)
  assert.match(run('--apply-safe').stderr, /source|history/i)
  assert.equal(git(target, 'status', '--porcelain'), '')
  writeFileSync(path('starter.json'), original)
  rmSync(path('src/analytics.ts'))
  symlinkSync('server.ts', path('src/analytics.ts'))
  save(target)
  assert.match(run('--apply-safe').stderr, /symbolic/i)
  assert.equal(git(target, 'status', '--porcelain'), '')
})

test('released 1.1.4 composed files fast-forward while a customization blocks migration and metadata', t => {
  const revision = git('.', 'log', '--format=%H %T').split('\n').find(line =>
    line.endsWith(' 9897d8657774cafed6d57e4b7d8f5c08f65a2b80'))?.split(' ')[0]
  if (!revision) return t.skip('Release tree unavailable')
  const { target, path, run } = fixture(t, revision)
  const custom = 'src/admin/auth.ts'
  appendFileSync(path(custom), '\n// Owner\n')
  appendFileSync(path('src/routes/index.tsx'), '\n// Landing\n')
  save(target)
  const plan = JSON.parse(run('--plan').stdout)
  assert.deepEqual(plan.needsAgentMerge, [custom])
  assert.equal(git(target, 'status', '--porcelain'), '')
  // Interrupt a real batch between two final renames, without adding a
  // production bypass or asking the tool to reset the owner's worktree.
  const interrupt = join(dirname(target), 'interrupt.mjs')
  writeFileSync(interrupt, `
    import fs from 'node:fs/promises'
    import { syncBuiltinESMExports } from 'node:module'
    const rename = fs.rename
    let count = 0
    fs.rename = async (...args) => {
      if (++count === 2) throw new Error('simulated interruption')
      return rename(...args)
    }
    syncBuiltinESMExports()
  `)
  const interrupted = spawnSync(process.execPath,
    ['--import', interrupt, 'scripts/upgrade.mjs', '--target', target, '--json', '--apply-safe'], { encoding: 'utf8', env: { ...process.env, HOME: dirname(target), USERPROFILE: dirname(target) } })
  assert.equal(interrupted.status, 1)
  assert.match(interrupted.stderr, /simulated interruption/)
  // An unrelated edit alongside an interrupted batch must block and print the restore command.
  writeFileSync(path('unrelated.txt'), 'owner note\n')
  const blockedByEdit = run('--apply-safe')
  assert.equal(blockedByEdit.status, 1)
  assert.match(blockedByEdit.stderr, /interrupted upgrade/i)
  assert.match(blockedByEdit.stderr, /--restore-files/)
  rmSync(path('unrelated.txt'))
  // Without unrelated edits, rerunning the exact same command safely resumes and finishes the batch.
  assert.equal(git(target, 'diff', '--', custom, 'src/routes/index.tsx', 'src/starter-meta.ts', 'starter.json'), '')
  assert.doesNotMatch(git(target, 'status', '--porcelain'), /\.upgrade-/)
  const result = run('--apply-safe')
  assert.equal(result.status, 1)
  const report = JSON.parse(result.stdout)
  assert.ok(report.resumedFrom)
  assert.deepEqual(report.needsAgentMerge, [custom])
  assert.ok(report.written.includes('package.json') || readFileSync(path('package.json'), 'utf8').includes('"name"'))
  assert.equal(JSON.parse(readFileSync(path('starter.json'))).version, '1.1.4')
  assert.equal(git(target, 'diff', '--', custom, 'src/routes/index.tsx', 'src/starter-meta.ts'), '')
  save(target)
  // A manual merge keeps the site-specific behavior in the owner entry.
  appendFileSync(path('src/routes/index.tsx'), '\n// Owner\n')
  writeFileSync(path(custom), readFileSync('template/' + custom))
  save(target)
  const retry = run('--apply-safe')
  assert.equal(retry.status, 0, retry.stderr + retry.stdout)
  assert.match(JSON.parse(retry.stdout).next, /--migrate/)
  assert.match(readFileSync(path('src/routes/index.tsx'), 'utf8'), /Landing[\s\S]*Owner/)
  assert.equal(git(target, 'status', '--porcelain'), '')
})

test('a regenerated owner page is treated as generated and never blocks safe upgrades', t => {
  if (!existsSync('template/node_modules/@tanstack/router-generator/package.json')) {
    return t.skip('Install the pinned Builder template dependencies for real route generation')
  }
  const { target, path, run } = fixture(t)
  writeFileSync(path('src/routes/owner-page.tsx'), '')
  execFileSync(process.execPath, [join(process.cwd(), 'template/scripts/generate-routes.mjs')], { cwd: target })
  const tree = 'src/routeTree.gen.ts'
  writeFileSync(path('src/routes/another-page.tsx'), '')
  save(target)
  const before = readFileSync(path(tree))
  assert.match(before.toString(), /OwnerPageRoute/)
  assert.deepEqual(JSON.parse(run('--apply-safe').stdout).needsAgentMerge, [])
  appendFileSync(path(tree), ' ')
  save(target)
  const retry = run('--apply-safe')
  assert.equal(retry.status, 0, retry.stderr)
  assert.deepEqual(JSON.parse(retry.stdout).needsAgentMerge, [])
})

test('an ignored metadata file cannot be replaced without a tracked recovery point', t => {
  const { target, run, path } = fixture(t)
  appendFileSync(path('.gitignore'), '\nsrc/starter-meta.ts\n')
  rmSync(path('scripts/bundle-budget.mjs'))
  save(target)
  const result = run('--apply-safe')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /tracked/i)
  assert.equal(git(target, 'status', '--porcelain'), '')
})

test('upgrade install and typecheck use 15-minute timeouts, stream live progress, and emit clear timeout guidance', async () => {
  const {
    INSTALL_DEPENDENCIES_TIMEOUT_MS,
    TYPECHECK_TIMEOUT_MS,
    runStreamingCommand,
    formatUpgradeStepFailure,
  } = await import('./upgrade.mjs')

  assert.equal(INSTALL_DEPENDENCIES_TIMEOUT_MS, 900_000)
  assert.equal(TYPECHECK_TIMEOUT_MS, 900_000)

  const chunks = []
  const timedOut = await runStreamingCommand(
    process.execPath,
    ['-e', 'process.stdout.write("Progress: resolved 42\\n"); setTimeout(() => {}, 5000)'],
    { cwd: process.cwd(), timeoutMs: 250, streamToStderr: false, onChunk: chunk => chunks.push(chunk) },
  )
  assert.equal(timedOut.ok, false)
  assert.equal(timedOut.timedOut, true)
  assert.match(chunks.join(''), /Progress: resolved 42/)
  assert.match(timedOut.output, /Progress: resolved 42/)

  const installTimeout = formatUpgradeStepFailure('install', { timedOut: true })
  assert.match(installTimeout.en ?? installTimeout.message, /timed out after 15 minutes/i)
  assert.match(installTimeout.message, /re-run/i)
  assert.match(installTimeout.messageZh, /超过 15 分钟已超时/)
  assert.match(installTimeout.messageZh, /再跑一次/)
  assert.doesNotMatch(installTimeout.messageZh, /请先检查网络/)

  const typecheckTimeout = formatUpgradeStepFailure('typecheck', { timedOut: true })
  assert.match(typecheckTimeout.message, /timed out after 15 minutes/i)
  assert.match(typecheckTimeout.message, /re-run/i)
  assert.match(typecheckTimeout.messageZh, /超过 15 分钟已超时/)
  assert.match(typecheckTimeout.messageZh, /再跑一次/)

  // Keep the trailing error instead of truncating after early progress lines.
  const tailFailure = await runStreamingCommand(
    process.execPath,
    [
      '-e',
      [
        'for (let i = 1; i <= 400; i++) process.stdout.write(`Progress line ${String(i).padStart(4, "0")}: resolving packages ${".".repeat(40)}\\n`)',
        'process.stderr.write("ERROR TS2345: REAL_TRAILING_FAILURE_SIGNAL\\n")',
        'process.exit(1)',
      ].join(';'),
    ],
    { cwd: process.cwd(), timeoutMs: 10_000, streamToStderr: false },
  )
  assert.equal(tailFailure.ok, false)
  assert.equal(tailFailure.timedOut, false)
  assert.equal(tailFailure.status, 1)
  assert.ok(tailFailure.output.length <= 4000)
  assert.match(tailFailure.output, /REAL_TRAILING_FAILURE_SIGNAL/)

  // Resolve promptly after force-kill even when a grandchild keeps stdout open and ignores signals.
  let grandchildPid = null
  const startedAt = Date.now()
  const grandchildTimeout = await runStreamingCommand(
    process.execPath,
    [
      '-e',
      [
        'const { spawn } = require("node:child_process")',
        'const g = spawn(process.execPath, ["-e", "setTimeout(() => {}, 15000)"], { stdio: ["ignore", process.stdout, process.stderr], detached: true })',
        'process.stdout.write(`GRANDCHILD_PID=${g.pid}\\n`)',
        'setTimeout(() => {}, 15000)',
      ].join(';'),
    ],
    {
      cwd: process.cwd(),
      timeoutMs: 250,
      forceKillDelayMs: 250,
      streamToStderr: false,
      onChunk: chunk => {
        const m = chunk.match(/GRANDCHILD_PID=(\d+)/)
        if (m) grandchildPid = Number(m[1])
      },
    },
  )
  const elapsedMs = Date.now() - startedAt
  if (grandchildPid) {
    try {
      process.kill(grandchildPid, 'SIGKILL')
    } catch {
      // Ignore if already exited.
    }
  }
  assert.equal(grandchildTimeout.ok, false)
  assert.equal(grandchildTimeout.timedOut, true)
  assert.equal(grandchildTimeout.status, null)
  assert.ok(elapsedMs < 5000, `Expected timeout with lingering grandchild to resolve quickly, took ${elapsedMs}ms`)
})
