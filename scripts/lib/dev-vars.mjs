import { lstat, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { generateLocalDevVarsContent, isExistingEnvFilename } from '../../template/scripts/local-setup.mjs'

export { generateLocalDevVarsContent, isExistingEnvFilename }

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
