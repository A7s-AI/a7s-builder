// A7s Builder — project generator CLI entry.
// Guards Node.js 24+ BEFORE loading any ESM modules that rely on Node 24 APIs (e.g. stripTypeScriptTypes).
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ensureSupportedNodeOrExit } from './lib/node-version-guard.mjs'

const isMain = Boolean(
  process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)),
)
if (isMain) {
  ensureSupportedNodeOrExit()
}

const impl = await import('./create-impl.mjs')
export const create = impl.create
export const runCreateCli = impl.runCreateCli

if (isMain) {
  await impl.runCreateCli()
}
