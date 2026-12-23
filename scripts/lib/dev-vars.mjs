import { randomBytes } from 'node:crypto'
import { lstat, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Recognizes any real local environment/secrets file while excluding shipped example templates.
 */
export function isExistingEnvFilename(name) {
  if (typeof name !== 'string' || !name) return false
  if (name === '.dev.vars') return true
  if (name.startsWith('.dev.vars.') && name !== '.dev.vars.example') return true
  if (name === '.env') return true
  if (name.startsWith('.env.') && name !== '.env.example') return true
  return false
}

/**
 * Lists any pre-existing `.dev.vars*` or `.env*` files at the project root.
 */
export async function findExistingEnvFiles(targetDir) {
  let stat
  try {
    stat = await lstat(targetDir)
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  if (!stat.isDirectory()) return []
  const entries = await readdir(targetDir)
  return entries.filter(isExistingEnvFilename).sort()
}

/**
 * Generates high-entropy, non-empty, mutually independent local secrets for `.dev.vars`.
 * Eliminates `Missing required secrets: DEMO_ACCESS_CODE, SESSION_SECRET` (and
 * `COMMERCE_AUTH_SECRET` when Commerce is installed) on local startup.
 */
export function generateLocalDevVarsContent({ withCommerce = false } = {}) {
  const used = new Set()
  const uniqueSecret = () => {
    let candidate = randomBytes(32).toString('hex')
    while (used.has(candidate)) {
      candidate = randomBytes(32).toString('hex')
    }
    used.add(candidate)
    return candidate
  }
  const lines = [
    '# Auto-generated local development secrets (gitignored). Replace before deploying.',
    `DEMO_ACCESS_CODE=${uniqueSecret()}`,
    `SESSION_SECRET=${uniqueSecret()}`,
  ]
  if (withCommerce) {
    lines.push(`COMMERCE_AUTH_SECRET=${uniqueSecret()}`)
  }
  lines.push('')
  return lines.join('\n')
}

/**
 * Writes `.dev.vars` ONLY on a brand-new project when NO `.dev.vars*` or `.env*` file exists.
 * Never creates, overwrites, or appends if any env file is already present or during incremental `--add`.
 */
export async function ensureLocalDevVars({
  target,
  fromStarter = false,
  dryRun = false,
  withCommerce = false,
  preExistingEnvFiles,
} = {}) {
  if (fromStarter || dryRun) {
    return { created: false, reason: fromStarter ? 'existing_starter' : 'dry_run', existing: preExistingEnvFiles ?? [] }
  }
  const existing = preExistingEnvFiles ?? (await findExistingEnvFiles(target))
  if (existing.length > 0) {
    return { created: false, reason: 'existing_env_files', existing }
  }
  const destination = join(target, '.dev.vars')
  try {
    await writeFile(destination, generateLocalDevVarsContent({ withCommerce }), { flag: 'wx', mode: 0o600 })
    return { created: true, path: '.dev.vars', existing: [] }
  } catch (error) {
    if (error?.code === 'EEXIST') {
      return { created: false, reason: 'existing_env_files', existing: ['.dev.vars'] }
    }
    throw error
  }
}
