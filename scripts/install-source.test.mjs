import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { formatCreateSummary } from './lib/cli-output.mjs'
import { CHINA_NPM_MIRROR, suggestInstallRegistry } from './lib/install-source.mjs'

const createScript = fileURLToPath(new URL('create.mjs', import.meta.url))
const usual = '  pnpm install --frozen-lockfile'
const mirrored = `${usual} --registry=${CHINA_NPM_MIRROR}`
// What `pnpm run` exports when nobody configured a registry.
const pnpmDefault = { npm_config_registry: 'https://registry.npmjs.org/' }

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-install-source-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const home = join(dir, 'home')
  await mkdir(home)
  return { dir, home }
}

function generate({ dir, home, name, timeZone, env = {}, args = [] }) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:p?npm_config_|xdg_config_home$|localappdata$)/i.test(key)))
  const result = spawnSync(process.execPath, [createScript, '--target', join(dir, name), '--name', 'install-source', ...args], {
    encoding: 'utf8', env: { ...clean, HOME: home, USERPROFILE: home, TZ: timeZone, ...env },
  })
  assert.equal(result.status, 0, result.stderr)
  return result
}

const installLine = stderr => stderr.split('\n').find(line => line.startsWith(usual))

test('every mainland China time zone gets the mirror and other places never do', async t => {
  const { home } = await workspace(t)
  const suggest = timeZone => suggestInstallRegistry({ env: pnpmDefault, home, timeZone })
  for (const zone of ['Asia/Shanghai', 'Asia/Urumqi', 'Asia/Chongqing', 'Asia/Harbin', 'Asia/Kashgar', 'PRC']) {
    assert.equal(suggest(zone), CHINA_NPM_MIRROR, zone)
  }
  for (const zone of ['Asia/Hong_Kong', 'Asia/Macau', 'Asia/Taipei', 'Asia/Singapore', 'America/New_York', 'UTC', undefined]) {
    assert.equal(suggestInstallRegistry({ env: pnpmDefault, home, timeZone: zone ?? '' }), null, String(zone))
  }
})

test('a registry chosen by the user always wins', async t => {
  const { dir, home } = await workspace(t)
  const timeZone = 'Asia/Shanghai'
  for (const env of [
    { npm_config_registry: 'https://npm.example.test/' },
    { NPM_CONFIG_REGISTRY: CHINA_NPM_MIRROR },
    { pnpm_config_registry: 'https://npm.example.test' },
  ]) assert.equal(suggestInstallRegistry({ env, home, timeZone }), null, JSON.stringify(env))

  const target = join(dir, 'site')
  const custom = join(dir, 'custom-npmrc')
  const files = [
    [join(target, '.npmrc'), {}],
    [join(home, '.npmrc'), {}],
    [custom, { npm_config_userconfig: custom }],
    [join(home, '.config', 'pnpm', 'rc'), {}],
    [join(home, 'Library', 'Preferences', 'pnpm', 'rc'), {}],
    [join(home, 'AppData', 'Local', 'pnpm', 'config', 'rc'), {}],
  ]
  for (const [file, env] of files) {
    await mkdir(join(file, '..'), { recursive: true })
    // Login lines, scoped registries and comments are not a general download source.
    await writeFile(file, '//registry.npmjs.org/:_authToken=x\n@acme:registry=https://npm.example.test/\n# registry=https://a.example.test\n')
    assert.equal(suggestInstallRegistry({ target, env: { ...pnpmDefault, ...env }, home, timeZone }), CHINA_NPM_MIRROR, file)
    await writeFile(file, 'registry = https://registry.npmjs.org/\n')
    assert.equal(suggestInstallRegistry({ target, env: { ...pnpmDefault, ...env }, home, timeZone }), null, file)
    await rm(file)
  }
})

test('the generator changes only the install step, only for mainland China, and writes nothing about it', async t => {
  const { dir, home } = await workspace(t)
  const abroad = generate({ dir, home, name: 'abroad', timeZone: 'Europe/Berlin', env: pnpmDefault })
  const china = generate({ dir, home, name: 'china', timeZone: 'Asia/Shanghai', env: pnpmDefault })
  const chosen = generate({ dir, home, name: 'chosen', timeZone: 'Asia/Shanghai', env: { npm_config_registry: 'https://npm.example.test/' } })
  assert.equal(installLine(abroad.stderr), usual)
  assert.equal(installLine(china.stderr), mirrored)
  assert.equal(installLine(chosen.stderr), usual)

  const notes = china.stderr.split('\n').filter(line => line.includes('--registry') && !line.startsWith(usual))
  assert.equal(notes.length, 2)
  assert.match(notes[0], /同一份锁文件.*核对校验值.*去掉 --registry/)
  assert.match(notes[1], /Same lockfile.*still checked.*Remove --registry/)
  const others = (text, name) => text.split('\n').filter(line => !line.startsWith(usual) && !notes.includes(line)).join('\n').replaceAll(name, 'site')
  assert.equal(others(china.stderr, 'china'), others(abroad.stderr, 'abroad'))
  assert.deepEqual(JSON.parse(china.stdout), JSON.parse(abroad.stdout))

  const listed = execFileSync(process.execPath, ['-e', `
    const { readdirSync, readFileSync } = require('node:fs'); const { join } = require('node:path')
    for (const entry of readdirSync(process.argv[1], { recursive: true, withFileTypes: true }))
      if (entry.isFile() && readFileSync(join(entry.parentPath, entry.name), 'latin1').includes('npmmirror')) console.log(entry.name)
  `, join(dir, 'china')], { encoding: 'utf8' })
  assert.equal(listed, '')
  assert.ok(!existsSync(join(dir, 'china', '.npmrc')) && !existsSync(join(home, '.npmrc')))
  assert.deepEqual(await readFile(join(dir, 'china', 'pnpm-lock.yaml')), await readFile(join(dir, 'abroad', 'pnpm-lock.yaml')))
})

test('--plan prints exactly the same everywhere', async t => {
  const { dir, home } = await workspace(t)
  const plan = timeZone => generate({ dir, home, name: 'site', timeZone, env: pnpmDefault, args: ['--plan'] })
  const [abroad, china] = [plan('Europe/Berlin'), plan('Asia/Shanghai')]
  assert.equal(china.stdout, abroad.stdout)
  assert.equal(china.stderr, abroad.stderr)
})

test('the summary keeps its original text without a suggested registry', () => {
  const summary = formatCreateSummary({ target: '../site', productName: 'Site' })
  assert.ok(summary.includes(`\n${usual}\n  # 先把`))
  assert.ok(!summary.includes('--registry'))
})

test('the printed mirror command installs the locked packages without touching the lockfile', {
  skip: process.env.A7S_TEST_NPM_MIRROR !== '1' && 'Set A7S_TEST_NPM_MIRROR=1 to download from the real mirror.',
}, async t => {
  const { dir, home } = await workspace(t)
  const command = installLine(generate({ dir, home, name: 'site', timeZone: 'Asia/Shanghai', env: pnpmDefault }).stderr).trim()
  assert.equal(command, mirrored.trim())
  const cwd = join(dir, 'site')
  const before = await readFile(join(cwd, 'pnpm-lock.yaml'))
  // A new, empty store makes pnpm download every package again.
  const [bin, ...args] = command.split(' ')
  execFileSync(bin, [...args, '--store-dir', join(dir, 'store')], {
    cwd, stdio: 'pipe', env: { ...process.env, npm_config_cache_dir: join(dir, 'cache') }, maxBuffer: 1 << 24,
  })
  assert.deepEqual(await readFile(join(cwd, 'pnpm-lock.yaml')), before)
  execFileSync(bin, ['run', 'typecheck'], { cwd, stdio: 'pipe', maxBuffer: 1 << 24 })
})
