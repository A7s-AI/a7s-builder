// Local preview entry — checks Node.js 24+ BEFORE loading ESM modules.
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ensureSupportedNodeOrExit } from './node-version-guard.mjs'

const isMain = Boolean(
  process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)),
)
if (isMain) {
  ensureSupportedNodeOrExit()
}

const impl = await import('./dev-impl.mjs')
export const DevCliError = impl.DevCliError
export const formatDevHelp = impl.formatDevHelp
export const parseDevArgs = impl.parseDevArgs
export const detectCustomCommerceDbId = impl.detectCustomCommerceDbId
export const resolveDevCommand = impl.resolveDevCommand
export const attachCleanShutdown = impl.attachCleanShutdown
export const runDevCli = impl.runDevCli

if (isMain) {
  await impl.runDevCli()
}
