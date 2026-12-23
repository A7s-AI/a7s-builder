// A7s Builder — growth & CMO CLI entry.
// Guards Node.js 24+ BEFORE loading any ESM modules that rely on Node 24 APIs.
import { ensureSupportedNodeOrExit } from './lib/node-version-guard.mjs'

ensureSupportedNodeOrExit()

const { runGrowthCli } = await import('./growth-impl.mjs')
await runGrowthCli()
