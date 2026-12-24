import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, lstatSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import { backup } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { inspectCommerceTarget, localReader, localPreview, locateLocalShard } from '../modules/commerce/commerce/preflight.mjs'
import { activeVersion, client, verifyProfile } from '../template/scripts/cloudflare.mjs'
import { resolveCfBinOrThrow } from '../template/scripts/cf-bin.mjs'
import { discoverLocalShardFilename } from '../template/scripts/db-pull/shadow-builder.mjs'
import { uuid } from '../template/scripts/deployment.mjs'
import * as resources from '../template/scripts/resources.mjs'
import { checkPath } from './upgrade-files.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const SQL_MIGRATION_FILE_RE = /\b(\d{3,4}_[A-Za-z0-9_.-]+\.sql)\b/

export function extractFailingSqlFilename(error, pendingFiles = [], appliedAfter = []) {
  const sources = [error?.message, error?.stderr, error?.stdout]
  for (const raw of sources) {
    if (raw === undefined || raw === null) continue
    const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw)
    const match = SQL_MIGRATION_FILE_RE.exec(text)
    if (match) return match[1]
  }
  if (Array.isArray(pendingFiles) && pendingFiles.length > 0) {
    const appliedSet = new Set(Array.isArray(appliedAfter) ? appliedAfter : [])
    const firstUnapplied = pendingFiles.find(file => !appliedSet.has(file))
    if (firstUnapplied) return firstUnapplied
    return pendingFiles[0]
  }
  return null
}

export function selection(options) {
  const { remote, profile, origin, mode, 'local-port': port, 'local-id': localId, 'local-state': state } = options
  if (options['remote-config']) {
    if (options.local || [port, localId, state, remote, mode, origin].some(value => value !== undefined)) {
      throw new Error('Use --remote-config with a single authorized deployment profile.')
    }
    const env = process.env
    if (!env.STARTER_COMMERCE_DB_ID || !env.STARTER_COMMERCE_ORIGIN || !env.STARTER_COMMERCE_MODE || !(profile ?? env.CF_PROFILE)) {
      throw new Error('Set STARTER_COMMERCE_DB_ID, STARTER_COMMERCE_ORIGIN, STARTER_COMMERCE_MODE and CF_PROFILE or --profile for the authorized deployment.')
    }
    return { ...selection({
      remote: env.STARTER_COMMERCE_DB_ID, profile: profile ?? env.CF_PROFILE,
      origin: env.STARTER_COMMERCE_ORIGIN, mode: env.STARTER_COMMERCE_MODE,
    }), configured: true }
  }
  if (options.local || port !== undefined) {
    if ([remote, profile, origin, mode, localId, state].some(value => value !== undefined) ||
        (port !== undefined && (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535))) {
      throw new Error('Use --local or --local-port for a stopped loopback test preview.')
    }
    return { port, preview: true }
  }
  if (!origin || !URL.canParse(origin) || new URL(origin).origin !== origin ||
      !/^https?:\/\//.test(origin) || !['test', 'live'].includes(mode)) {
    throw new Error('Select --local, --local-port or --remote-config with the authorized origin, mode, database ID and profile.')
  }
  if (remote !== undefined) {
    if (!uuid.test(remote) || !profile || !/^[\w][\w.-]{0,63}$/.test(profile) || localId !== undefined || state !== undefined) {
      throw new Error('Supply only --remote <UUID> and --profile <name> with --origin and --mode.')
    }
    return { remote, profile, origin, mode }
  }
  if (profile !== undefined || !uuid.test(localId) || !state || resolve(state) !== state) {
    throw new Error('Use --local-id <UUID> --local-state <absolute directory> or --local.')
  }
  return { origin, mode, localId, state }
}

async function checkReceipt(target, identity, worker) {
  const path = '.cloudflare/starter-resources.json'
  await checkPath(target, path)
  const file = join(target, path)
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat && !identity.configured) return
  const expected = createHash('sha256').update(JSON.stringify([identity.account, worker, identity.origin, identity.mode])).digest('hex')
  try {
    if (!stat?.isFile()) throw new Error()
    const receipt = JSON.parse(readFileSync(file, 'utf8'))
    if (receipt.db !== identity.remote || receipt.identity !== expected || receipt.initializing) throw new Error()
  } catch {
    throw new Error('Verify the saved deployment receipt, profile, site, database ID, origin and mode. No fallback is allowed.')
  }
}

function compatibility(histories) {
  for (const group of histories) {
    const commerce = group.table === 'd1_migrations'
    const dir = commerce ? 'commerce/migrations' : 'media/migrations'
    const expected = commerce ? '5b8c77523e493176b873a36c5a88e66d5c51b71b4a0d6cc906fc95e46977f84b'
      : '49a71b03c3f9acb50845e9e72fa6d117b9fe7368778502f14d2c114f4cbd2b20'
    const digest = createHash('sha256')
    for (const file of [...group.applied, ...group.pending].sort()) {
      // The additional settlement migration and checker are independently
      // pinned and checked against actual database objects by preflight.
      if (commerce && file === '0015_payment_settlement.sql') continue
      digest.update(file).update('\0').update(readFileSync(join(dir, file))).update('\0')
    }
    if (digest.digest('hex') !== expected) throw new Error('Unrecognized migration set. Cannot determine compatibility. Stop for manual review.')
  }
  const ledger = histories.find(group => group.table === 'd1_migrations')
  if (!histories.some(group => group.pending.length)) return 'No pending migrations. Verify the deployed code before switching.'
  if (ledger.applied.length < 8) throw new Error('Cannot infer compatibility for earlier histories. Stop and review the old writers.')
  if (ledger.pending.includes('0015_payment_settlement.sql')) {
    return 'Pause affected writers and switch promptly at low traffic. Keep payment webhook endpoints enabled at Stripe, Dodo Payments, and Waffo Pancake during maintenance (do not disable or delete endpoints; any maintenance page must return HTTP 503 to payment webhooks, never 200). Keep historical decisions disabled until all old writers are drained and ownership is verified.'
  }
  return ledger.applied.length < 12
    ? 'Use a low-traffic window and switch promptly. Older sign-in writers may be incompatible. Pause any incompatible writers.'
    : 'Compatible stock writers can stay online during index and view updates at low traffic. Check custom writers separately. Local writers must remain stopped.'
}

async function confirm(options) {
  if (options.yes) return true
  if (!process.stdin.isTTY || !process.stderr.isTTY) return false
  const prompt = createInterface({ input: process.stdin, output: process.stderr })
  try { return (await prompt.question('Back up and apply the displayed changes? Type yes to continue: ')).trim() === 'yes' }
  finally { prompt.close() }
}

// Work exclusively from Builder SQL. Each group has an independent ledger.
// Keep project configuration and .env files out of cf command discovery.
function stage(media, outputs) {
  for (const [dir, base] of [['commerce/migrations', 'modules/commerce'], ['media/migrations', 'template']]) {
    if (!media && dir.startsWith('media')) continue
    mkdirSync(dir, { recursive: true })
    const source = join(root, base, dir)
    for (const file of readdirSync(source).filter(file => file.endsWith('.sql'))) {
      const path = dir + '/' + file
      const sql = outputs ? outputs.get(path) : readFileSync(join(source, file))
      if (!sql) throw new Error('Missing verified SQL. Rerun the upgrade plan.')
      writeFileSync(path, sql, { flag: 'wx' })
    }
  }
}

function isInsideDirectory(base, candidate) {
  const realBase = realpathSync(base)
  const realCandidate = realpathSync(candidate)
  return realCandidate === realBase || realCandidate.startsWith(realBase + sep)
}

function recoveryDirectory(parent, target) {
  mkdirSync(parent, { mode: 0o700, recursive: true })
  const stat = lstatSync(parent)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Choose private backup storage.')
  const realParent = realpathSync(parent)
  if (target && isInsideDirectory(target, realParent)) throw new Error('Use private backup storage outside the project.')
  return mkdtempSync(join(realParent, 'upgrade-'))
}

async function saveRecovery(parent, target, identity, histories, reader, cf, worker, scratch) {
  const directory = recoveryDirectory(parent, target)
  const record = { ...identity, histories, created: new Date().toISOString() }
  if (reader) {
    const path = join(directory, 'database.sqlite')
    if (!reader.unchanged()) throw new Error('Local database changed before backup.')
    await backup(reader.db, path)
    chmodSync(path, 0o600)
    const copy = await localReader(path, mkdtempSync(join(scratch, 'verify-')))
    try {
      if (copy.db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
          !same(await inspectCommerceTarget({ ...identity, local: path }, resources, copy), histories) ||
          !reader.unchanged()) throw new Error('Local backup failed verification.')
    } finally { copy.close() }
  } else {
    const info = cf(['d1', 'get', identity.remote])
    if (info.uuid !== identity.remote || info.version !== 'production') {
      throw new Error('Cannot verify Time Travel storage. Arrange a verified backup separately.')
    }
    record.worker = worker
    record.deployment = activeVersion(cf, worker)
    const { bookmark } = cf(['d1', 'time-travel', 'get-bookmark', identity.remote])
    if (typeof bookmark !== 'string' || !bookmark.trim()) throw new Error('Missing recovery bookmark.')
    record.bookmark = bookmark
  }
  const receipt = join(directory, 'recovery.json')
  const text = JSON.stringify(record, null, 2) + '\n'
  writeFileSync(receipt, text, { mode: 0o600, flag: 'wx', flush: true })
  if (readFileSync(receipt, 'utf8') !== text) throw new Error('Recovery receipt verification failed.')
  return directory
}

export async function upgradeDatabase({ target, options, apply, media, worker, outputs, beforeWrite, cf: injected,
  backupRoot = join(homedir(), '.a7s-builder', 'upgrade-backups') }) {
  const chosen = selection(options)
  const local = !chosen.remote
  const scratch = mkdtempSync(join(tmpdir(), 'builder-d1-'))
  const cwd = process.cwd()
  let recovery
  try {
    process.chdir(scratch)
    stage(media, outputs)
    if (!injected) {
      const resolved = resolveCfBinOrThrow()
      const expected = join(root, 'template/node_modules/cf/package.json')
      if (resolved.version !== '1.0.0' || realpathSync(resolved.manifest) !== realpathSync(expected)) {
        throw new Error('Install the pinned Builder template cf CLI.')
      }
    }
    const cf = injected ?? await client(chosen.profile ?? 'offline')
    if (chosen.preview) Object.assign(chosen, await localPreview(target, chosen.port, scratch))
    const identity = { ...chosen, media }
    let state
    let id = chosen.remote
    if (local) {
      id = chosen.localId
      const rawState = chosen.state
      const stateStat = lstatSync(rawState, { throwIfNoEntry: false })
      if (!stateStat?.isDirectory() || stateStat.isSymbolicLink()) throw new Error('Verify the original local state directory.')
      state = realpathSync(rawState)
      if (chosen.preview) await checkPath(target, '.cloudflare/state')
      identity.localId = id
      identity.state = state
      identity.local = chosen.local ? realpathSync(chosen.local) : await locateLocalShard(state, chosen.origin, chosen.mode, scratch)
      const name = discoverLocalShardFilename(cf, id, join(scratch, 'probe'))
      if (name !== basename(identity.local)) throw new Error('Local D1 identity does not match the selected shard.')
    } else {
      identity.account = verifyProfile(cf, chosen.profile)
      await checkReceipt(target, identity, worker)
      resources.findDatabase(cf, undefined, id)
    }

    async function check(save = false) {
      let reader
      if (local) {
        const preview = chosen.preview && await localPreview(target, chosen.port, scratch)
        const expectedLocal = preview ? realpathSync(preview.local) : await locateLocalShard(state, chosen.origin, chosen.mode, scratch)
        if ((preview && preview.localId !== id) || expectedLocal !== identity.local) {
          throw new Error('Local identity changed. Stop and verify the intended shard.')
        }
        reader = await localReader(identity.local, mkdtempSync(join(scratch, 'check-')))
      } else if (verifyProfile(cf, chosen.profile) !== identity.account || resources.findDatabase(cf, undefined, id) !== id) {
        throw new Error('Remote identity changed. Verify the account and database.')
      }
      if (!local) await checkReceipt(target, identity, worker)
      try {
        const histories = await inspectCommerceTarget(identity, resources, reader ?? { read: cf })
        if (save && histories.some(group => group.pending.length)) {
          if (!injected) await checkPath(realpathSync(homedir()), '.a7s-builder/upgrade-backups')
          recovery = await saveRecovery(backupRoot, target, identity, histories, reader, cf, worker, scratch)
        }
        if (reader && !reader.unchanged()) throw new Error('Local database changed during preflight.')
        return histories
      } finally { reader?.close() }
    }

    let histories = await check()
    const transition = compatibility(histories)
    const selector = chosen.preview ? ['--local-port', chosen.port]
      : chosen.configured ? ['--remote-config', '--profile', chosen.profile]
        : [...(local ? ['--local-id', id, '--local-state', state] : ['--remote', id, '--profile', chosen.profile]),
          '--origin', chosen.origin, '--mode', chosen.mode]
    const summary = { location: local ? 'local' : 'remote', origin: chosen.origin, mode: chosen.mode,
      database: id, profile: chosen.profile, histories, transition }
    if (apply) {
      const pendingList = histories.flatMap(group => group.pending)
      console.error([
        `Database target: ${summary.location} (${summary.mode}) · ${summary.origin}`,
        `Pending migrations: ${pendingList.length ? pendingList.join(', ') : 'none'}`,
        `Note: ${transition}`,
      ].join('\n'))
      if (!await confirm(options)) return { ...summary, selector, confirmed: false, databaseMigrated: false, result: 'Preview only. No changes applied.' }
      if (!same(histories, await check(true))) throw new Error('Migration history changed. Recheck before resuming.')
      await beforeWrite?.({ databaseMigrated: histories.some(group => group.pending.length > 0) })
    }
    const before = histories
    for (const group of before) {
      if (!group.pending.length) continue
      if (!apply) throw new Error('Pending migrations. Review the histories and backup requirements before authorizing --migrate.')
      if (!recovery || !same(histories, await check())) throw new Error('Migration history changed. Check recovery and retry after it stabilizes.')
      const dir = group.table === 'd1_migrations' ? 'commerce/migrations' : 'media/migrations'
      const args = ['d1', 'migrations', 'apply', id, '--dir', dir, '--table', group.table]
      if (local) args.push('--local', '--persist-to', state)
      try { cf(args) }
      catch (error) {
        let appliedAfter = []
        try {
          const afterHistories = await check()
          appliedAfter = afterHistories.find(entry => entry.table === group.table)?.applied ?? []
        } catch {
          // Best-effort read-only check to pinpoint the first unapplied SQL file.
        }
        const failedFile = extractFailingSqlFilename(error, group.pending, appliedAfter)
        const location = failedFile ? `${dir}/${failedFile}` : dir
        throw new Error(
          `Migration interrupted at ${location}. Verify recovery and stable history before retrying. Do not replay SQL manually.`,
        )
      }
      const expected = histories.map(entry => entry.table === group.table
        ? { ...entry, applied: [...entry.applied, ...entry.pending], pending: [] } : entry)
      histories = await check()
      if (!same(histories, expected)) throw new Error('Unexpected post-migration history. Stop and verify the recovery point.')
    }
    const databaseRecovery = recovery
      ? local
        ? {
            location: 'local',
            directory: recovery,
            databaseFile: join(recovery, 'database.sqlite'),
            receiptFile: join(recovery, 'recovery.json'),
            targetShard: identity.local,
            restoreSteps: [
              '1. Stop any running local preview or Worker process.',
              `2. Remove stale WAL/SHM sidecars if present: rm -f '${identity.local}-wal' '${identity.local}-shm'`,
              `3. Copy the verified backup back: cp '${join(recovery, 'database.sqlite')}' '${identity.local}'`,
            ],
          }
        : {
            location: 'remote',
            directory: recovery,
            receiptFile: join(recovery, 'recovery.json'),
            restoreSteps: [
              `1. Read the saved Time Travel bookmark privately from '${join(recovery, 'recovery.json')}'.`,
              `2. Restore with: pnpm exec cf d1 time-travel restore ${id} --bookmark <BOOKMARK> --profile ${chosen.profile}`,
            ],
          }
      : undefined
    return { ...summary, selector, histories, recovery, ...(databaseRecovery ? { databaseRecovery } : {}), databaseMigrated: Boolean(apply && recovery), confirmed: apply }
  } catch (error) {
    if (recovery) throw new Error(error.message + ' Recovery: ' + recovery)
    throw error
  } finally {
    process.chdir(cwd)
    rmSync(scratch, { recursive: true, force: true })
  }
}
