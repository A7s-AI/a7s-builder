import { spawn, spawnSync } from 'node:child_process'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createSlowStepHeartbeat, listAppMigrationFiles } from './dev-ports.mjs'

// Local preview only: these helpers run from `pnpm dev`, never from build, deploy, or CI.

/** Recognizes any real local environment/secrets file while excluding shipped example templates. */
export function isExistingEnvFilename(name) {
  if (typeof name !== 'string' || !name) return false
  if (name === '.dev.vars' || name === '.env') return true
  if (name.startsWith('.dev.vars.')) return name !== '.dev.vars.example'
  return name.startsWith('.env.') && name !== '.env.example'
}

/**
 * Generates high-entropy, non-empty, mutually independent local secrets for `.dev.vars`.
 * Eliminates `Missing required secrets: DEMO_ACCESS_CODE, SESSION_SECRET` (and
 * `COMMERCE_AUTH_SECRET` when Commerce is installed) on local startup.
 */
export function generateLocalDevVarsContent({ withCommerce = false } = {}) {
  const secret = () => randomBytes(32).toString('hex')
  return [
    '# Auto-generated local development secrets (gitignored). Replace before deploying.',
    `DEMO_ACCESS_CODE=${secret()}`,
    `SESSION_SECRET=${secret()}`,
    ...(withCommerce ? [`COMMERCE_AUTH_SECRET=${secret()}`] : []),
    '',
  ].join('\n')
}

const isCi = env => Boolean(env.CI) && env.CI !== 'false' && env.CI !== '0'
const filled = value => typeof value === 'string' && value.trim().length > 0

function definedNames(path) {
  const names = new Set()
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const [, name, value] = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=\s*(.*?)\s*$/.exec(line) ?? []
    if (name && value && !value.startsWith('#') && !/^(?:""|''|``)/.test(value)) names.add(name)
  }
  return names
}

/** Secrets this project declares that the owner already exports in the terminal. */
function exportedSecrets(cwd, env, site) {
  const names = new Set()
  // Every project carries `media/config.ts`, but it declares keys only when live media is switched on. Otherwise
  // a key that is exported for other tools would count as this project's own.
  const media = site.media?.enabled === true && existsSync(join(cwd, 'src/features/installed/media.ts'))
  if (media && (site.media.units?.['launch-assistant'] || site.media.units?.['agent-api'])) {
    names.add(String(site.media.textProvider ?? '').trim().toLowerCase() === 'openrouter' ? 'OPENROUTER_API_KEY' : 'BF16_API_KEY')
  }
  for (const file of ['cloudflare.config.ts', 'src/admin/bindings.ts', 'commerce/bindings.ts', ...(media ? ['media/config.ts'] : [])]) {
    if (!existsSync(join(cwd, file))) continue
    for (const [, name] of readFileSync(join(cwd, file), 'utf8').matchAll(/\b([A-Za-z_]\w*)\s*:\s*bindings\.secret\(/g)) names.add(name)
  }
  return [...names].filter(name => filled(env[name]))
}

/** `cf dev` reads one `.dev.vars` file, and falls back to `.env*` only when there is none. */
function loadedFiles(files, mode) {
  const devVars = [`.dev.vars.${mode}`, '.dev.vars'].find(name => files.includes(name))
  return devVars ? [devVars] : [`.env.${mode}.local`, `.env.${mode}`, '.env.local', '.env'].filter(name => files.includes(name))
}

/**
 * A cloned project has no `.dev.vars` because it is gitignored. Creates one with random local secrets,
 * or only names the missing lines when the owner already keeps any `.dev.vars*` / `.env*` file.
 */
export function ensureLocalSecrets({
  cwd = process.cwd(),
  env = process.env,
  site = {},
  mode = 'development',
  withCommerce = false,
  log = message => process.stderr.write(`${message}\n`),
} = {}) {
  if (isCi(env)) return { created: false, reason: 'ci' }
  if (site.testProtection === true || site.officialDemo === true) return { created: false, reason: 'protected' }
  const required = ['DEMO_ACCESS_CODE', 'SESSION_SECRET']
  const files = readdirSync(cwd).filter(isExistingEnvFilename).sort()
  const known = new Set(required.filter(name => filled(env[name])))
  for (const file of loadedFiles(files, mode)) {
    try {
      for (const name of definedNames(join(cwd, file))) known.add(name)
    } catch {
      return { created: false, reason: 'unreadable', files }
    }
  }
  const missing = required.filter(name => !known.has(name))
  if (missing.length === 0) return { created: false, reason: 'ready', files }

  // `cf dev` ignores every exported secret as soon as a `.dev.vars` file exists, so do not create one here.
  const exported = files.length === 0 ? exportedSecrets(cwd, env, site) : []
  if (exported.length > 0) {
    log(
      `[dev] 本机预览缺少密钥 ${missing.join('、')}，访问码登录会返回 503。你的其他密钥来自终端环境变量，请用同样的方式设置缺少的几项（至少 32 位的随机字符）；没有创建 .dev.vars，因为有了它，终端里的密钥就不再生效。\n` +
        `[dev] Local preview is missing ${missing.join(', ')}, so access-code sign-in returns 503. Your other secrets come from environment variables, so export these the same way (32+ random characters). No .dev.vars was created, because it would switch the exported ones off.`,
    )
    return { created: false, reason: 'exported', missing, files }
  }

  // Never leave a new secret where `git add -A` would pick it up.
  const ignored = spawnSync('git', ['check-ignore', '-q', '.dev.vars'], { cwd, stdio: 'ignore' }).status !== 1
  if (files.length > 0 || missing.length < required.length || !ignored) {
    const target = loadedFiles(files, mode)[0] ?? '.dev.vars'
    log(
      `[dev] 本机预览缺少密钥 ${missing.join('、')}，访问码登录会返回 503。请在 ${target} 里各补一行 \`名称=至少 32 位的随机字符\`${ignored ? '' : '，并先把 .dev.vars* 加进 .gitignore'}；已有的文件没有改动。\n` +
        `[dev] Local preview is missing ${missing.join(', ')}, so access-code sign-in returns 503. Add one \`NAME=<32+ random characters>\` line for each to ${target}${ignored ? '' : ', after adding .dev.vars* to .gitignore'}. No existing file was changed.`,
    )
    return { created: false, reason: ignored ? 'missing_lines' : 'not_ignored', missing, files }
  }
  try {
    writeFileSync(join(cwd, '.dev.vars'), generateLocalDevVarsContent({ withCommerce }), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    log(`[dev] 无法创建 .dev.vars（${error.code ?? error.message}）。 / Could not create .dev.vars (${error.code ?? error.message}).`)
    return { created: false, reason: 'write_failed', missing, files }
  }
  log(
    '[dev] 已生成本机预览用的随机密钥 .dev.vars（不进 git，与线上无关）；登录访问码是其中 DEMO_ACCESS_CODE 那一行。\n' +
      '[dev] Created .dev.vars with random secrets for this computer only (gitignored, unrelated to the live site). The access code is its DEMO_ACCESS_CODE line.',
  )
  return { created: true, reason: 'created', missing, files }
}

/** Reads the D1 ID from the `APP_DB` line of the START.md shared-data recipe. */
export function readAppDbId({ cwd = process.cwd(), env = process.env } = {}) {
  const path = join(cwd, 'cloudflare.config.ts')
  if (!existsSync(path)) return null
  const source = readFileSync(path, 'utf8').replace(/^\s*\/\/.*$/gm, '')
  const [, fromEnv, literal] =
    /\bAPP_DB\s*:\s*bindings\.d1\(\s*\{\s*id\s*:\s*(?:process\.env\.(\w+)(?:\?\.trim\(\))?\s*(?:\|\||\?\?)\s*)?['"]([0-9a-f-]{36})['"]/i.exec(source) ?? []
  return (fromEnv && env[fromEnv]?.trim()) || literal || null
}

/** The local SQLite file Miniflare uses for one D1 ID. */
export function localD1File(id, cwd = process.cwd()) {
  const key = createHash('sha256').update('miniflare-D1DatabaseObject').digest()
  const sign = value => createHmac('sha256', key).update(value).digest().subarray(0, 16)
  const name = sign(id)
  const file = Buffer.concat([name, sign(name)]).toString('hex')
  return join(cwd, '.cloudflare/state/v3/d1/miniflare-D1DatabaseObject', `${file}.sqlite`)
}

async function appDbState(file, expected) {
  if (!existsSync(file)) return 'empty'
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => String(row.name))
    if (!tables.includes('app_migrations')) {
      return tables.some(name => !/^(?:_cf_|sqlite_)/.test(name)) ? 'foreign' : 'empty'
    }
    const applied = new Set(db.prepare('SELECT name FROM app_migrations').all().map(row => String(row.name)))
    return expected.every(name => applied.has(name)) ? 'ready' : 'pending'
  } finally {
    db.close()
  }
}

function runLocalMigrations({ cf, id, cwd, env, timeoutMs = 180_000 }) {
  return new Promise((resolve, reject) => {
    const args = [cf, 'd1', 'migrations', 'apply', id, '--local', '--dir', 'app-migrations', '--table', 'app_migrations']
    const childEnv = { ...env, CI: 'true', CF_SEND_TELEMETRY: env.CF_SEND_TELEMETRY ?? 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false' }
    delete childEnv.CLOUDFLARE_API_TOKEN
    const child = spawn(process.execPath, args, { cwd, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs })
    const heartbeat = createSlowStepHeartbeat({ label: 'app-migrations' })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-4000) })
    child.once('error', error => { heartbeat.stop(); reject(error) })
    child.once('close', code => {
      heartbeat.stop()
      if (code === 0) resolve()
      else reject(new Error(output.trim().split('\n').slice(-12).join('\n') || `exit code ${code}`))
    })
  })
}

/**
 * Applies pending `app-migrations/*.sql` to the local `APP_DB` of a project without Commerce.
 * Always passes `--local`, never touches a database whose tables were created another way, and never blocks startup.
 */
export async function ensureLocalAppDb({
  cwd = process.cwd(),
  env = process.env,
  resolveCf,
  apply = runLocalMigrations,
  log = message => process.stderr.write(`${message}\n`),
} = {}) {
  if (isCi(env)) return 'ci'
  const files = listAppMigrationFiles(cwd)
  const id = files.length > 0 ? readAppDbId({ cwd, env }) : null
  if (!id) return 'none'
  const command = `CI=true pnpm exec cf d1 migrations apply ${id} --local --dir app-migrations --table app_migrations`
  try {
    const file = localD1File(id, cwd)
    const state = await appDbState(file, files)
    if (state === 'ready') return state
    if (state === 'foreign') {
      log(
        `[dev] 本地 APP_DB 里已有表，但没有 app_migrations 记录，为避免重复执行没有自动建表。需要时手动运行：${command}\n` +
          `[dev] The local APP_DB has tables but no app_migrations history, so nothing was applied automatically. If needed, run: ${command}`,
      )
      return state
    }
    await apply({ cf: resolveCf(), id, cwd, env })
    log('[dev] 已把 app-migrations/ 应用到本机数据库 APP_DB（只在本机）。 / Applied app-migrations/ to the local APP_DB (this computer only).')
    return 'applied'
  } catch (error) {
    log(
      `[dev] 本机建表没有完成，预览会继续启动。改好后重跑 pnpm dev，或手动运行：${command}\n` +
        `[dev] Local tables were not created; the preview still starts. Fix the cause and rerun pnpm dev, or run: ${command}\n${error instanceof Error ? error.message : String(error)}`,
    )
    return 'failed'
  }
}
