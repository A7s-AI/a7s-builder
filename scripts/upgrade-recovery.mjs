import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { appendFile, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, unlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { localPreview, localReader } from '../modules/commerce/commerce/preflight.mjs'
import { compareSemver } from './release/semver.mjs'
import { checkPath, install } from './upgrade-files.mjs'

const DEFAULT_BUILDER_ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)))
const PROFILE_NAME_RE = /^[A-Za-z0-9._-]+$/

const hash = data => createHash('sha256').update(data).digest('hex')
const realHome = () => realpath(homedir())
const store = async () => join(await realHome(), '.a7s-builder', 'upgrades')
const inside = (base, path) => {
  const rel = relative(base, path)
  return !rel || (!rel.startsWith('..' + sep) && rel !== '..' && resolve(base, rel) === path && !/^[A-Za-z]:/.test(rel))
}

export function command(...args) {
  const quote = value => /^[a-zA-Z0-9._/:=-]+$/.test(value) ? value :
    "'" + value.replaceAll("'", process.platform === 'win32' ? "''" : "'\\''") + "'"
  if (args.some(value => /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value))) throw new Error('Use printable project paths.')
  return args.map(quote).join(' ')
}

const UUID_RE = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const COMMERCE_MIGRATION_PATH_RE = /^commerce\/migrations\/(\d{4}_.+\.sql)$/
const MEDIA_MIGRATION_PATH_RE = /^media\/migrations\/(\d{4}_.+\.sql)$/

function baselineCommerceMigrationNumber(fromVersion) {
  if (!fromVersion || typeof fromVersion !== 'string') return 14
  try {
    if (compareSemver(fromVersion, '1.2.0') < 0) return 8
    if (compareSemver(fromVersion, '1.3.0') < 0) return 11
    if (compareSemver(fromVersion, '1.5.0') < 0) return 12
    if (compareSemver(fromVersion, '1.6.0') < 0) return 14
    return 15
  } catch {
    return 14
  }
}

export function readBuilderPackageVersion(repoRoot = DEFAULT_BUILDER_ROOT) {
  const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
  return String(pkg.version).trim()
}

export function formatRestoreBackupHint({
  toolDir = DEFAULT_BUILDER_ROOT,
  targetDir,
  backupDir,
  version = readBuilderPackageVersion(toolDir),
}) {
  const cleanVersion = String(version).trim().replace(/^v/i, '')
  const resolvedToolDir = resolve(toolDir)
  const resolvedTargetDir = resolve(targetDir)
  const resolvedBackupDir = resolve(backupDir)
  const cloneCommand = command(
    'git',
    'clone',
    '--depth',
    '1',
    '--branch',
    `v${cleanVersion}`,
    'https://github.com/A7s-AI/a7s-builder',
    'a7s-restore',
  )
  const restoreCommand = command(
    'node',
    'a7s-restore/scripts/upgrade.mjs',
    '--target',
    resolvedTargetDir,
    '--restore-files',
    resolvedBackupDir,
  )
  return {
    toolDir: resolvedToolDir,
    targetDir: resolvedTargetDir,
    backupDir: resolvedBackupDir,
    version: cleanVersion,
    cloneCommand,
    restoreCommand,
    en: [
      `Keep the current tool directory while upgrading: ${resolvedToolDir}`,
      `If this temporary directory is later cleaned by the OS, your backup at ${resolvedBackupDir} remains intact. Run these commands outside your site directory (${resolvedTargetDir}) to re-download the same version (no dependency install needed) and restore:`,
      `  ${cloneCommand}`,
      `  ${restoreCommand}`,
    ].join('\n'),
    zh: [
      `升级期间请先保留当前工具目录：${resolvedToolDir}`,
      `如果该临时目录后续被系统清理，备份目录 ${resolvedBackupDir} 依然完整保留；请在站点目录（${resolvedTargetDir}）之外运行以下命令重新下载同一版本（无需安装依赖）即可直接恢复：`,
      `  ${cloneCommand}`,
      `  ${restoreCommand}`,
    ].join('\n'),
  }
}

function formatSqlStringList(names) {
  return names.map(name => `'${String(name).replaceAll("'", "''")}'`).join(', ')
}

function buildReadOnlyMigrationSql(expected) {
  const commerce = Array.isArray(expected?.commerce) ? expected.commerce.filter(Boolean) : []
  const media = Array.isArray(expected?.media) ? expected.media.filter(Boolean) : []
  if (commerce.length > 0) {
    return `SELECT name FROM d1_migrations WHERE name IN (${formatSqlStringList(commerce)})`
  }
  if (media.length > 0) {
    return `SELECT name FROM starter_media_migrations WHERE name IN (${formatSqlStringList(media)})`
  }
  return "SELECT name FROM d1_migrations WHERE name IN ('0015_payment_settlement.sql')"
}

async function detectSingleLocalPreviewTarget(realTarget) {
  const cfDir = join(realTarget, '.cloudflare')
  const cfStat = await lstat(cfDir).catch(() => null)
  if (!cfStat?.isDirectory() || cfStat.isSymbolicLink()) return null
  const entries = await readdir(cfDir).catch(() => [])
  const previewFiles = entries
    .filter(name => /^commerce-preview-([1-9]\d{0,4})\.json$/.test(name))
    .sort()
  if (previewFiles.length !== 1) return null
  const rel = join('.cloudflare', previewFiles[0])
  try {
    await checkPath(realTarget, rel)
    const full = join(realTarget, rel)
    const stat = await lstat(full)
    if (!stat.isFile() || stat.isSymbolicLink()) return null
    const parsed = JSON.parse(await readFile(full, 'utf8'))
    if (typeof parsed?.database === 'string' && UUID_RE.test(parsed.database)) {
      return { dbId: parsed.database, persistTo: '.cloudflare/state' }
    }
  } catch {
    // Ignore invalid local preview identity files.
  }
  return null
}

async function resolveExpectedUpgradeMigrations(target, options = {}) {
  const commerce = new Set(
    Array.isArray(options.expectedCommerceMigrations) ? options.expectedCommerceMigrations.filter(Boolean) : [],
  )
  const media = new Set(
    Array.isArray(options.expectedMediaMigrations) ? options.expectedMediaMigrations.filter(Boolean) : [],
  )
  const manifestEntries = Array.isArray(options.manifest?.entries) ? options.manifest.entries : []
  for (const entry of manifestEntries) {
    if (entry.before !== null || typeof entry.file !== 'string') continue
    const cm = COMMERCE_MIGRATION_PATH_RE.exec(entry.file)
    if (cm) commerce.add(cm[1])
    const mm = MEDIA_MIGRATION_PATH_RE.exec(entry.file)
    if (mm) media.add(mm[1])
  }
  if (commerce.size === 0 && media.size === 0) {
    const baseline = baselineCommerceMigrationNumber(options.fromVersion ?? options.manifest?.fromVersion ?? null)
    const candidateDirs = [
      join(target, 'commerce/migrations'),
      join(DEFAULT_BUILDER_ROOT, 'modules/commerce/commerce/migrations'),
    ]
    for (const dir of candidateDirs) {
      const files = await readdir(dir).catch(() => [])
      for (const file of files) {
        const m = /^(\d{4})_.+\.sql$/.exec(file)
        if (m && Number(m[1]) > baseline) commerce.add(file)
      }
      if (commerce.size > 0) break
    }
    if (commerce.size === 0 && baseline < 15) {
      commerce.add('0015_payment_settlement.sql')
    }
  }
  return { commerce: [...commerce].sort(), media: [...media].sort() }
}

/**
 * Pure read-only inspection of the target site's actual local D1 migration history.
 * Never persists or trusts stale project-level state files, and never modifies any database.
 *
 * Returns `{ status, reason, verifyCommand }` where `status` is:
 * - `'not_applicable'`: site does not use Commerce/Media SQL migrations.
 * - `'not_migrated'`: local D1 was read cleanly and none of the upgrade's new migrations appear in `d1_migrations`.
 * - `'migrated'`: local D1 was read cleanly and at least one of the upgrade's new migrations is already recorded.
 * - `'unknown'`: remote D1 deployment or local D1 unreadable/missing/ambiguous — NEVER guesses.
 */
export async function inspectTargetDatabaseMigrationStatus(target, options = {}) {
  const realTarget = await realpath(target)
  const manifestEntries = Array.isArray(options.manifest?.entries) ? options.manifest.entries : []
  const hasCommerceEntry = Boolean(
    (await lstat(join(realTarget, 'src/commerce/entry.ts')).catch(() => null))?.isFile() ||
      (await lstat(join(realTarget, 'commerce/migrations')).catch(() => null))?.isDirectory() ||
      manifestEntries.some(e => typeof e.file === 'string' && COMMERCE_MIGRATION_PATH_RE.test(e.file)),
  )
  const hasMediaModule = Boolean(
    (await lstat(join(realTarget, 'src/features/installed/media.ts')).catch(() => null))?.isFile(),
  )
  if (!hasCommerceEntry && !hasMediaModule) {
    return { status: 'not_applicable', reason: 'no_database', verifyCommand: null }
  }

  const expected = await resolveExpectedUpgradeMigrations(realTarget, options)
  const readOnlySql = buildReadOnlyMigrationSql(expected)

  // Remote deployed site receipt present: never guess from local preview state.
  const remoteReceiptRel = '.cloudflare/starter-resources.json'
  const remoteReceiptStat = await lstat(join(realTarget, remoteReceiptRel)).catch(() => null)
  if (remoteReceiptStat) {
    let dbId = 'DB_ID'
    let profile = 'PROFILE_NAME'
    try {
      await checkPath(realTarget, remoteReceiptRel)
      if (remoteReceiptStat.isFile()) {
        const receipt = JSON.parse(await readFile(join(realTarget, remoteReceiptRel), 'utf8'))
        if (typeof receipt?.db === 'string' && UUID_RE.test(receipt.db)) dbId = receipt.db
        if (typeof receipt?.profile === 'string' && PROFILE_NAME_RE.test(receipt.profile)) {
          profile = receipt.profile
        }
      }
    } catch {
      // Fall back to shell-safe DB_ID / PROFILE_NAME placeholders (never angle brackets).
    }
    if (profile === 'PROFILE_NAME' && typeof options.profile === 'string' && PROFILE_NAME_RE.test(options.profile)) {
      profile = options.profile
    }
    const verifyCommand = `pnpm exec cf d1 raw ${dbId} --profile ${profile} --sql "${readOnlySql}"`
    return { status: 'unknown', reason: 'remote', verifyCommand }
  }

  const scratch = await mkdtemp(join(tmpdir(), 'a7s-db-check-'))
  let reader
  try {
    const preview = await localPreview(realTarget, undefined, scratch)
    reader = await localReader(preview.local, scratch)
    const db = reader.db
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
        .all()
        .map(row => String(row.name)),
    )
    if (hasCommerceEntry && !tables.has('d1_migrations')) {
      const persistArg = preview.state === join(realTarget, '.cloudflare/state')
        ? '.cloudflare/state'
        : command(preview.state)
      const verifyCommand =
        typeof preview.localId === 'string' && UUID_RE.test(preview.localId)
          ? `pnpm exec cf d1 raw ${preview.localId} --local --persist-to ${persistArg} --sql "${readOnlySql}"`
          : null
      return {
        status: 'unknown',
        reason: verifyCommand ? 'missing_migration_table' : 'local_db_id_unknown',
        verifyCommand,
      }
    }
    const appliedCommerce = tables.has('d1_migrations')
      ? new Set(
          db
            .prepare('SELECT name FROM d1_migrations')
            .all()
            .map(row => String(row.name)),
        )
      : new Set()
    const appliedMedia = tables.has('starter_media_migrations')
      ? new Set(
          db
            .prepare('SELECT name FROM starter_media_migrations')
            .all()
            .map(row => String(row.name)),
        )
      : new Set()

    const commerceMigrated = expected.commerce.some(name => appliedCommerce.has(name))
    const mediaMigrated = expected.media.some(name => appliedMedia.has(name))
    if (commerceMigrated || mediaMigrated) {
      return { status: 'migrated', reason: 'local_verified', verifyCommand: null }
    }
    return { status: 'not_migrated', reason: 'local_verified', verifyCommand: null }
  } catch {
    const localHint = await detectSingleLocalPreviewTarget(realTarget)
    if (localHint) {
      const verifyCommand = `pnpm exec cf d1 raw ${localHint.dbId} --local --persist-to ${localHint.persistTo} --sql "${readOnlySql}"`
      return { status: 'unknown', reason: 'local_unreadable', verifyCommand }
    }
    // Never print a placeholder local `cf d1 raw` command when DB_ID is unknown — running a placeholder locally can create an empty SQLite file.
    return { status: 'unknown', reason: 'local_db_id_unknown', verifyCommand: null }
  } finally {
    try {
      reader?.close?.()
    } catch {
      // Ignore close error on temporary read-only snapshot.
    }
    await rm(scratch, { recursive: true, force: true }).catch(() => {})
  }
}

export function formatRestoreVersionGuidance(fromVersion, options = {}) {
  let migrationStatus = options?.databaseMigrationStatus
  if (!migrationStatus) {
    if (options?.databaseMigrated === true) migrationStatus = 'migrated'
    else if (options?.databaseMigrated === false) migrationStatus = 'not_migrated'
    else migrationStatus = 'unknown'
  }
  const verifyCommand = typeof options?.verifyCommand === 'string' && options.verifyCommand.trim()
    ? options.verifyCommand.trim()
    : null
  if (migrationStatus === 'not_applicable' || migrationStatus === 'not_migrated') {
    return {
      databaseMigrated: false,
      databaseMigrationStatus: migrationStatus,
      databaseRestoreRequired: false,
      en: 'No database migration has been applied yet — restoring files alone is sufficient.',
      zh: '本次尚未执行数据库迁移，只需恢复文件即可。',
    }
  }
  if (migrationStatus === 'unknown') {
    const olderThan13 = (() => {
      if (!fromVersion || typeof fromVersion !== 'string') return true
      try {
        return compareSemver(fromVersion, '1.3.0') < 0
      } catch {
        return true
      }
    })()
    const checkEn = verifyCommand
      ? ` Read-only check (run from site root): ${verifyCommand} — How to read the output: returned migration filename(s) = those migrations were already applied (possibly only part of the set); empty result (0 rows) = those migrations have not been applied; command error (including no such table) = status is uncertain (never treat errors as unmigrated; verify DB_ID, storage path, and permissions first).`
      : ' Local D1 DB_ID could not be identified automatically, so no executable command is printed (avoiding empty local database creation). Confirm the real DB_ID and local state path in your site configuration (starter.json, cloudflare.config.ts, or .cloudflare/commerce-preview-*.json) or Cloudflare settings, then verify manually per UPGRADING.md.'
    const checkZh = verifyCommand
      ? ` 只读核实命令（在站点根目录运行）：${verifyCommand}。结果解读：返回了迁移文件名 = 数据库已应用过其中列出的迁移（也可能只完成一部分）；返回为空（0 行）= 数据库未应用这些迁移；命令报错（包括 no such table）= 状态不确定（绝不能当成未迁移！请先核对 DB_ID、存储路径与权限）。`
      : ' 未能自动识别本地 D1 的 DB_ID，为避免照抄占位符在本地创建出空数据库文件，此处不打印可执行命令；请先在站点配置（starter.json / cloudflare.config.ts / .cloudflare/commerce-preview-*.json）或 Cloudflare 配置中确认真实 DB_ID 与存储路径，再按文档手动核实。'
    return {
      databaseMigrated: false,
      databaseMigrationStatus: 'unknown',
      databaseRestoreRequired: olderThan13,
      ...(verifyCommand ? { verifyCommand } : {}),
      en:
        'Cannot confirm whether database migrations have already been applied. Please verify whether database migrations were applied before restoring or restarting the site' +
        (olderThan13 && fromVersion
          ? ` (if migrated from v${fromVersion}, earlier than v1.3.0, restore the database backup alongside the files; v1.1.4 cannot restore files alone and v1.2.x is untested and treated as requiring database restore).`
          : '.') +
        checkEn +
        ' Warning: restoring the database will lose any new orders and credits created after the upgrade — export any new orders and credits first before restoring the database, then reapply them manually afterward. No database was modified automatically.',
      zh:
        '无法读取目标数据库的迁移记录，请先确认数据库是否迁移过' +
        (olderThan13 && fromVersion
          ? `（若已从 v${fromVersion}（早于 v1.3.0）迁移过，需一并恢复数据库备份；v1.1.4 不能仅恢复文件，v1.2.x 未实测按需一并恢复处理）`
          : '') +
        '。' +
        checkZh +
        ' 注意：恢复数据库会丢掉升级后新产生的订单和积分（恢复前请先导出升级后产生的新订单和积分，退回后再手工补上）；本工具绝不会自动覆盖数据库。',
    }
  }
  if (!fromVersion || typeof fromVersion !== 'string') {
    return {
      databaseMigrated: true,
      databaseMigrationStatus: 'migrated',
      databaseRestoreRequired: true,
      en: 'Database migration has already run. Check whether the database backup needs to be restored alongside the files. Warning: restoring the database will lose any new orders and credits created after the upgrade — export them first before restoring the database, then reapply them manually afterward.',
      zh: '数据库已完成迁移。请确认是否需要一并恢复数据库备份。注意：恢复数据库会丢掉升级后新产生的订单和积分（恢复前请先导出升级后产生的新订单和积分，退回后再手工补上）。',
    }
  }
  try {
    if (compareSemver(fromVersion, '1.3.0') >= 0) {
      return {
        databaseMigrated: true,
        databaseMigrationStatus: 'migrated',
        databaseRestoreRequired: false,
        en: `Database migration has already run. Restoring from v${fromVersion} (v1.3.0 or later) only requires restoring files (old code works with the upgraded database with no differences for normal payments, refunds, and disputes). Note: if you choose to restore the database backup anyway, any new orders and credits created after the upgrade will be lost — export them first before restoring the database, then reapply them manually afterward.`,
        zh: `数据库已完成迁移。从 v${fromVersion}（v1.3.0 及以上）升级只需恢复文件即可（旧代码配新数据库对正常的付款、退款和争议没有差异）。注意：如果恢复数据库备份，将会丢掉升级后新产生的订单和积分（恢复前请先导出升级后产生的新订单和积分，退回后再手工补上）。`,
      }
    }
    return {
      databaseMigrated: true,
      databaseMigrationStatus: 'migrated',
      databaseRestoreRequired: true,
      en: `Database migration has already run. Restoring from v${fromVersion} (earlier than v1.3.0; v1.1.4 cannot restore files alone and v1.2.x is untested and treated as requiring database restore) requires restoring the database backup together with the files. Warning: restoring the database will lose any new orders and credits created after the upgrade — export them first before restoring the database, then reapply them manually afterward.`,
      zh: `数据库已完成迁移。从 v${fromVersion}（早于 v1.3.0；v1.1.4 不能只恢复文件，v1.2.x 未实测按需一并恢复处理）升级除恢复文件外，数据库也需要一并恢复。注意：恢复数据库会丢掉升级后新产生的订单和积分（恢复前请先导出升级后产生的新订单和积分，退回后再手工补上）。`,
    }
  } catch {
    return null
  }
}

async function createArea(target, prefix = 'files-') {
  const realTarget = await realpath(target)
  const home = await realHome()
  const parent = join(home, '.a7s-builder', 'upgrades')
  if (inside(realTarget, parent)) throw new Error('Backups must live outside the project.')
  await checkPath(home, '.a7s-builder/upgrades')
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const realParent = await realpath(parent)
  if (inside(realTarget, realParent)) throw new Error('Unsafe recovery directory.')
  return realpath(await mkdtemp(join(realParent, prefix)))
}

const put = async (path, data) => {
  await writeFile(path, data, { flag: 'wx', mode: 0o600, flush: true })
  if (hash(await readFile(path)) !== hash(data)) throw new Error('Backup verification failed.')
}

const isSafeRelativePath = file =>
  typeof file === 'string' &&
  file.length > 0 &&
  !/[\\:\p{Cc}]/u.test(file) &&
  !file.startsWith('/') &&
  !file.split('/').some(part => !part || ['.', '..', '.git'].includes(part.toLowerCase()))

/**
 * Loads an existing verified backup directory so a subsequent step (such as `--migrate`
 * writing `starter.json`) can inherit all prior pre-upgrade snapshots into ONE unified backup.
 */
export async function loadVerifiedBackup(target, backupDir) {
  if (!backupDir) return null
  const realTarget = await realpath(target)
  const realStore = await realpath(await store()).catch(() => resolve(join(homedir(), '.a7s-builder', 'upgrades')))
  const stat = await lstat(backupDir).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)))
  if (!stat?.isDirectory() || stat.isSymbolicLink()) return null
  const realBackup = await realpath(backupDir)
  if (dirname(realBackup) !== realStore || inside(realTarget, realBackup)) return null
  try {
    const manifest = await readVerifiedManifest(realBackup, realTarget)
    const listedTemps = await readListedTempPaths(realBackup, manifest)
    return { directory: realBackup, manifest, listedTemps }
  } catch {
    return null
  }
}

/**
 * Creates a verified external backup directory for `changes`.
 * When `options.inheritFrom` supplies one or more prior backups from an interrupted or
 * multi-step upgrade chain (ordered oldest-to-newest), the new backup inherits every
 * earliest pre-upgrade `before` snapshot so ONE final `--restore-files` command cleanly
 * reverts the entire upgrade (safe files + auto-merged + manual merges + metadata).
 */
export async function backupFiles(target, changes, options = {}) {
  const inheritFrom = Array.isArray(options.inheritFrom) ? options.inheritFrom.filter(Boolean) : []
  const manualSnapshots = Array.isArray(options.manualSnapshots) ? options.manualSnapshots.filter(Boolean) : []
  const generatedSnapshots = Array.isArray(options.generatedSnapshots) ? options.generatedSnapshots.filter(Boolean) : []
  const merged = new Map()
  let fromVersion = options.fromVersion ?? null
  let databaseMigrated = Boolean(options.databaseMigrated)

  for (const prev of inheritFrom) {
    const prevDir = prev.directory
    if (!fromVersion && typeof prev.manifest?.fromVersion === 'string') {
      fromVersion = prev.manifest.fromVersion
    }
    if (prev.manifest?.databaseMigrated) {
      databaseMigrated = true
    }
    const prevEntries = prev.manifest?.entries ?? []
    for (const [index, entry] of prevEntries.entries()) {
      if (!isSafeRelativePath(entry.file)) throw new Error('Invalid inherited backup path.')
      const existing = merged.get(entry.file)
      if (!existing) {
        let beforeBytes = null
        if (entry.before !== null) {
          await checkPath(prevDir, String(index))
          beforeBytes = await readFile(join(prevDir, String(index)))
          if (hash(beforeBytes) !== entry.before) {
            throw new Error('Damaged interrupted backup. No changes applied.')
          }
        }
        const afters = new Set([entry.after, ...(Array.isArray(entry.afters) ? entry.afters : [])].filter(Boolean))
        merged.set(entry.file, {
          file: entry.file,
          before: entry.before,
          beforeBytes,
          after: entry.after,
          afters,
          kind: entry.kind ?? null,
        })
      } else {
        // Keep earliest pre-upgrade `before` snapshot, record latest intermediate `after` hashes.
        if (entry.after) {
          existing.after = entry.after
          existing.afters.add(entry.after)
        }
        if (Array.isArray(entry.afters)) {
          for (const a of entry.afters) if (a) existing.afters.add(a)
        }
        if (entry.kind === 'manual') existing.kind = 'manual'
        else if (entry.kind === 'generated' && !existing.kind) existing.kind = 'generated'
      }
    }
  }

  for (const { file, before, after } of changes) {
    if (before?.equals(after)) continue
    const afterHash = hash(after)
    const existing = merged.get(file)
    if (existing) {
      existing.after = afterHash
      existing.afters.add(afterHash)
    } else {
      merged.set(file, {
        file,
        before: before ? hash(before) : null,
        beforeBytes: before ?? null,
        after: afterHash,
        afters: new Set([afterHash]),
        kind: null,
      })
    }
  }

  for (const snap of manualSnapshots) {
    const { file, beforeBytes, afterBytes } = snap
    if (!isSafeRelativePath(file)) throw new Error('Invalid manual backup path.')
    const afterHash = afterBytes ? hash(afterBytes) : null
    const existing = merged.get(file)
    if (existing) {
      existing.kind = 'manual'
      if (afterHash) {
        existing.after = afterHash
        existing.afters.add(afterHash)
      }
    } else if (beforeBytes) {
      const beforeHash = hash(beforeBytes)
      merged.set(file, {
        file,
        before: beforeHash,
        beforeBytes,
        after: afterHash ?? beforeHash,
        afters: new Set([afterHash ?? beforeHash]),
        kind: 'manual',
      })
    }
  }

  for (const snap of generatedSnapshots) {
    const { file, beforeBytes, afterBytes } = snap
    if (!isSafeRelativePath(file)) throw new Error('Invalid generated backup path.')
    const afterHash = afterBytes ? hash(afterBytes) : null
    const existing = merged.get(file)
    if (existing) {
      if (!existing.kind) existing.kind = 'generated'
      if (afterHash) {
        existing.after = afterHash
        existing.afters.add(afterHash)
      }
    } else if (beforeBytes) {
      const beforeHash = hash(beforeBytes)
      merged.set(file, {
        file,
        before: beforeHash,
        beforeBytes,
        after: afterHash ?? beforeHash,
        afters: new Set([afterHash ?? beforeHash]),
        kind: 'generated',
      })
    }
  }

  if (merged.size === 0) return undefined

  const realTarget = await realpath(target)
  const backup = await createArea(realTarget, 'files-')
  const entries = []
  for (const item of merged.values()) {
    const afters = [...item.afters]
    const record = {
      file: item.file,
      before: item.before,
      after: item.after,
      ...(afters.length > 1 ? { afters } : {}),
      ...(item.kind ? { kind: item.kind } : {}),
    }
    if (item.beforeBytes !== null) await put(join(backup, String(entries.length)), item.beforeBytes)
    entries.push(record)
  }
  const manifest = JSON.stringify(
    {
      target: realTarget,
      ...(fromVersion ? { fromVersion } : {}),
      databaseMigrated,
      entries,
    },
    null,
    2,
  ) + '\n'
  await put(join(backup, 'manifest.json'), manifest)
  await put(join(backup, 'manifest.sha256'), hash(manifest))
  await writeFile(join(backup, 'journal.jsonl'), '', { flag: 'wx', mode: 0o600, flush: true })
  return backup
}

export async function appendBackupJournal(backupDir, record) {
  if (!backupDir) return
  await appendFile(join(backupDir, 'journal.jsonl'), JSON.stringify({ ...record, at: Date.now() }) + '\n', {
    mode: 0o600,
    flush: true,
  })
}

export async function markBackupCompleted(backupDir, extra = {}) {
  if (!backupDir) return
  const donePath = join(backupDir, 'completed.json')
  await writeFile(donePath, JSON.stringify({ completedAt: new Date().toISOString(), ...extra }) + '\n', {
    flag: 'w',
    mode: 0o600,
    flush: true,
  })
}

async function readVerifiedManifest(backupDir, expectedTarget) {
  await checkPath(backupDir, 'manifest.json')
  await checkPath(backupDir, 'manifest.sha256')
  const bytes = await readFile(join(backupDir, 'manifest.json'))
  if (hash(bytes) !== (await readFile(join(backupDir, 'manifest.sha256'), 'utf8'))) {
    throw new Error('Changed backup manifest.')
  }
  const manifest = JSON.parse(bytes)
  if (manifest.target !== expectedTarget || !Array.isArray(manifest.entries)) {
    throw new Error('Backup belongs to another project.')
  }
  return manifest
}

export async function readListedTempPaths(backupDir, manifest) {
  const allowedFiles = new Set(manifest.entries.map(entry => entry.file).filter(isSafeRelativePath))
  const temps = new Set()
  const journalPath = join(backupDir, 'journal.jsonl')
  const stat = await lstat(journalPath).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)))
  if (!stat?.isFile()) return []
  const raw = await readFile(journalPath, 'utf8')
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      const item = JSON.parse(line)
      if (item.type !== 'temp' || typeof item.file !== 'string' || typeof item.tempRel !== 'string') continue
      if (!allowedFiles.has(item.file) || !isSafeRelativePath(item.tempRel)) continue
      if (!item.tempRel.startsWith(item.file + '.upgrade-')) continue
      temps.add(item.tempRel)
    } catch {
      // Ignore a truncated final journal line left by SIGKILL mid-flush.
    }
  }
  return [...temps]
}

export async function cleanListedTempFiles(target, tempRelPaths) {
  const cleaned = []
  for (const rel of tempRelPaths) {
    if (!isSafeRelativePath(rel) || !rel.includes('.upgrade-')) continue
    await checkPath(target, rel)
    const full = join(target, rel)
    const stat = await lstat(full).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)))
    if (!stat) continue
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
      throw new Error('Refusing to remove unexpected temporary path: ' + rel)
    }
    await unlink(full)
    cleaned.push(rel)
  }
  return cleaned
}

/**
 * Finds all incomplete backup directories for `target`, ordered oldest-to-newest
 * so consecutive interruptions can merge their full original snapshot chain.
 */
export async function findIncompleteBackups(target, { includeAwaitingMerge = false } = {}) {
  const realTarget = await realpath(target)
  const parent = await store()
  const parentStat = await lstat(parent).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)))
  if (!parentStat?.isDirectory()) return []
  const entries = await readdir(parent, { withFileTypes: true })
  const candidates = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('files-')) continue
    const dir = join(parent, entry.name)
    const donePath = join(dir, 'completed.json')
    const doneStat = await lstat(donePath).catch(error =>
      error.code === 'ENOENT' ? null : Promise.reject(error),
    )
    let awaitingMerge = false
    let pendingManualFiles = []
    if (doneStat) {
      if (!includeAwaitingMerge) continue
      try {
        const meta = JSON.parse(await readFile(donePath, 'utf8'))
        if (!meta?.awaitingMerge) continue
        awaitingMerge = true
        pendingManualFiles = Array.isArray(meta.pendingManualFiles) ? meta.pendingManualFiles : []
      } catch {
        continue
      }
    }
    try {
      const manifest = await readVerifiedManifest(dir, realTarget)
      const dirStat = await lstat(dir)
      const listedTemps = await readListedTempPaths(dir, manifest)
      candidates.push({
        directory: dir,
        manifest,
        listedTemps,
        mtimeMs: dirStat.mtimeMs,
        awaitingMerge,
        pendingManualFiles,
      })
    } catch {
      // Skip unrelated or damaged backups belonging to other projects.
    }
  }
  candidates.sort((a, b) => a.mtimeMs - b.mtimeMs || a.directory.localeCompare(b.directory))
  return candidates
}

export async function findLatestIncompleteBackup(target) {
  const all = await findIncompleteBackups(target)
  return all.length ? all[all.length - 1] : null
}

/**
 * Clears all saved upgrade confirmation, baseline, auto-merge, and session records
 * belonging to `realTarget` under `~/.a7s-builder/upgrades/reviews-*` upon restore.
 */
export async function clearReviewRecordsForTarget(target) {
  const realTarget = await realpath(target)
  const parent = await store()
  const parentStat = await lstat(parent).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)))
  if (!parentStat?.isDirectory()) return 0
  const entries = await readdir(parent, { withFileTypes: true })
  let cleared = 0
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('reviews-')) continue
    const dir = join(parent, entry.name)
    const markerPath = join(dir, 'scope.json')
    try {
      const markerStat = await lstat(markerPath)
      if (!markerStat.isFile()) continue
      const marker = JSON.parse(await readFile(markerPath, 'utf8'))
      if (marker?.target !== realTarget) continue
      await rm(dir, { recursive: true, force: true })
      cleared++
    } catch {
      // Skip records belonging to other projects or missing markers.
    }
  }
  return cleared
}

export async function saveUpgradeReport(target, kind, payload) {
  const realTarget = await realpath(target)
  const home = await realHome()
  const reportsDir = join(home, '.a7s-builder', 'upgrades', 'reports')
  if (inside(realTarget, reportsDir)) throw new Error('Reports must live outside the project.')
  await checkPath(home, '.a7s-builder/upgrades')
  await mkdir(reportsDir, { recursive: true, mode: 0o700 })
  const realDir = await realpath(reportsDir)
  if (inside(realTarget, realDir)) throw new Error('Unsafe report directory.')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = join(realDir, `${kind}-${stamp}-${randomUUID().slice(0, 8)}.json`)
  await put(file, JSON.stringify(payload, null, 2) + '\n')
  return file
}

const TOOL_TEMP_UUID_SUFFIX_RE =
  /\.upgrade-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Discovers any leftover tool-generated `<manifestFile>.upgrade-<uuid>` temp files
 * left behind if a previous upgrade or `--restore-files` run was SIGKILLed mid-write.
 * Strictly scopes to files listed in the verified backup manifest and exact UUID suffixes,
 * so unrelated owner files are NEVER touched.
 */
async function discoverManifestToolTemps(target, manifest) {
  const byDir = new Map()
  for (const entry of manifest.entries) {
    if (!isSafeRelativePath(entry.file)) continue
    const relDir = dirname(entry.file)
    const names = byDir.get(relDir) ?? new Set()
    names.add(basename(entry.file))
    byDir.set(relDir, names)
  }
  const found = []
  for (const [relDir, expectedBases] of byDir.entries()) {
    const fullDir = relDir === '.' ? target : join(target, relDir)
    const dirEntries = await readdir(fullDir, { withFileTypes: true }).catch(error =>
      error.code === 'ENOENT' ? [] : Promise.reject(error),
    )
    for (const item of dirEntries) {
      if (!item.isFile() || item.isSymbolicLink()) continue
      if (!TOOL_TEMP_UUID_SUFFIX_RE.test(item.name)) continue
      const baseName = item.name.replace(TOOL_TEMP_UUID_SUFFIX_RE, '')
      if (!expectedBases.has(baseName)) continue
      const rel = relDir === '.' ? item.name : `${relDir}/${item.name}`
      if (isSafeRelativePath(rel)) found.push(rel)
    }
  }
  return found
}

export async function preserveManualEditsCopy(target, file, bytes, options = {}) {
  if (typeof options.preserveFn === 'function') {
    const copyPath = await options.preserveFn({ target, file, bytes })
    if (!copyPath || typeof copyPath !== 'string') {
      throw new Error(`Failed to preserve later edits for ${file}: no copy path returned.`)
    }
    return copyPath
  }
  const area = await createArea(target, 'preserved-')
  const dest = join(area, file)
  await mkdir(dirname(dest), { recursive: true, mode: 0o700 })
  await put(dest, bytes)
  const verified = await readFile(dest)
  if (hash(verified) !== hash(bytes)) {
    throw new Error(`Failed to verify preserved copy for ${file}.`)
  }
  return dest
}

export async function restoreFiles(targetArg, directory, options = {}) {
  if (!(await lstat(targetArg)).isDirectory()) throw new Error('Use the original project directory, without links.')
  const target = await realpath(targetArg)
  const backup = resolve(directory)
  const realStore = await realpath(await store()).catch(() => resolve(join(homedir(), '.a7s-builder', 'upgrades')))
  const backupStat = await lstat(backup).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)))
  if (!backupStat?.isDirectory() || backupStat.isSymbolicLink()) {
    throw new Error('Use the original external backup directory for this project.')
  }
  const realBackup = await realpath(backup)
  if (dirname(realBackup) !== realStore || inside(target, realBackup)) {
    throw new Error('Use the original external backup directory for this project.')
  }
  const manifest = await readVerifiedManifest(realBackup, target)
  const listedTemps = await readListedTempPaths(realBackup, manifest)
  const discoveredTemps = await discoverManifestToolTemps(target, manifest)
  const allTempsToClean = [...new Set([...listedTemps, ...discoveredTemps])]
  const restore = []
  const remove = []
  const manualEditsToPreserve = []
  const seen = new Set()
  for (const [index, entry] of manifest.entries.entries()) {
    const { file, before, after, afters } = entry
    if (!isSafeRelativePath(file) || seen.has(file)) throw new Error('Invalid backup path.')
    seen.add(file)
    await checkPath(target, file)
    const path = join(target, file)
    const stat = await lstat(path).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!stat && before === null) continue
    if (!stat && before !== null) {
      // Owner deleted a file that existed before the upgrade; restore it directly from the verified backup.
      await checkPath(realBackup, String(index))
      const original = await readFile(join(realBackup, String(index)))
      if (hash(original) !== before) throw new Error('Damaged backup. No changes applied.')
      restore.push({ file, before: null, after: original })
      continue
    }
    if (!stat.isFile() || stat.nlink !== 1) throw new Error('Restore stopped at changed path: ' + file)
    const current = await readFile(path)
    const currentHash = hash(current)
    if (currentHash === before) continue
    const validAfters = new Set([after, ...(Array.isArray(afters) ? afters : [])].filter(Boolean))
    if (!validAfters.has(currentHash)) {
      // Any post-backup owner edit (manually merged, auto-updated, OR generated like `src/routeTree.gen.ts`)
      // is ALWAYS preserved as a verified copy before restoring (aborting immediately if saving fails).
      manualEditsToPreserve.push({ file, bytes: current })
    }
    if (before === null) remove.push({ file, expectedHash: currentHash })
    else {
      await checkPath(realBackup, String(index))
      const original = await readFile(join(realBackup, String(index)))
      if (hash(original) !== before) throw new Error('Damaged backup. No changes applied.')
      restore.push({ file, before: current, after: original })
    }
  }

  // Persist and verify copies of any post-merge manual edits BEFORE touching ANY file in the site.
  // If saving a copy fails, abort immediately with zero files modified.
  const preservedCopies = []
  for (const item of manualEditsToPreserve) {
    try {
      const copyPath = await preserveManualEditsCopy(target, item.file, item.bytes, options)
      preservedCopies.push({ file: item.file, copyPath })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(
        `Restore aborted: could not save a preserved copy of your post-upgrade edits in ${item.file} (${reason}). Original files were NOT modified.\n` +
          `恢复已中止：无法另存你在 ${item.file} 中的后续手动修改（${reason}），原文件一字未动。`,
      )
    }
  }

  const cleanedTemps = await cleanListedTempFiles(target, allTempsToClean)
  const restored = await install(target, restore, {
    onTempCreated: (file, tempRel) => appendBackupJournal(realBackup, { type: 'temp', file, tempRel }),
  })
  for (const { file, expectedHash } of remove) {
    await checkPath(target, file)
    const path = join(target, file)
    if (hash(await readFile(path)) !== expectedHash) throw new Error('File changed while restoring: ' + file)
    await unlink(path)
    restored.push(file)
  }
  await markBackupCompleted(realBackup)
  // Also mark any earlier awaitingMerge/incomplete backups for this project completed and clear ALL
  // saved review confirmations so the next upgrade always re-checks and re-prompts from scratch.
  const leftover = await findIncompleteBackups(target, { includeAwaitingMerge: true })
  for (const inc of leftover) {
    await markBackupCompleted(inc.directory)
  }
  // Directly inspect the target site's actual local D1 migration history (pure read-only)
  // instead of trusting any external state file or stale backup flag.
  const effectiveFromVersion = manifest.fromVersion ?? null
  const dbInspection = await inspectTargetDatabaseMigrationStatus(target, {
    manifest,
    fromVersion: effectiveFromVersion,
  })
  const effectiveDbStatus = dbInspection.status
  const clearedReviewScopes = await clearReviewRecordsForTarget(target)
  const versionGuidance = formatRestoreVersionGuidance(effectiveFromVersion, {
    databaseMigrationStatus: effectiveDbStatus,
    verifyCommand: dbInspection.verifyCommand,
  })
  return {
    restored,
    cleanedTemps,
    ...(preservedCopies.length ? { preservedCopies } : {}),
    clearedReviewScopes,
    ...(effectiveFromVersion ? { fromVersion: effectiveFromVersion } : {}),
    databaseMigrated: effectiveDbStatus === 'migrated',
    databaseMigrationStatus: effectiveDbStatus,
    ...(dbInspection.verifyCommand ? { databaseVerifyCommand: dbInspection.verifyCommand } : {}),
    ...(versionGuidance ? { restoreGuidance: versionGuidance } : {}),
    next: versionGuidance
      ? versionGuidance.en
      : 'Review the restored project and database history separately before retrying.',
  }
}

// Never execute a merge driver, filter or script from the target worktree.
export async function previewMerges(state, root) {
  const { target, report, outputs, historical, composed } = state
  if (!report.needsAgentMerge.length) return []
  const area = await createArea(target, 'files-')
  const merges = []
  for (const file of report.needsAgentMerge) {
    const folder = join(area, String(merges.length + 1))
    await mkdir(folder, { mode: 0o700 })
    await checkPath(target, file)
    const mine = await readFile(join(target, file)).catch(error => {
      if (error.code !== 'ENOENT') throw error
      return Buffer.alloc(0)
    })
    const theirs = outputs.get(file)
    const oid = historical.get(file)
    const base = composed.get(file) ?? (oid && execFileSync('git', ['-C', root, '--no-replace-objects', 'cat-file', 'blob', oid],
      { maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } }))
    await put(join(folder, 'owner'), mine)
    await put(join(folder, 'upstream'), theirs)
    const item = { file, folder, status: 'path collision' }
    if (base) {
      await put(join(folder, 'base'), base)
      const run = args => spawnSync('git', args, { cwd: folder, maxBuffer: 32 * 1024 * 1024 })
      const result = run(['merge-file', '-p', '--diff3', 'owner', 'base', 'upstream'])
      if (result.status >= 0 && result.status < 128 && result.status !== null) {
        item.status = result.status ? 'conflict' : 'review'
        item.result = join(folder, 'proposed')
        await put(item.result, result.stdout)
        const mergedDiff = run(['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--', 'owner', 'proposed'])
        if ([0, 1].includes(mergedDiff.status)) await put(join(folder, 'merged.diff'), mergedDiff.stdout)
      } else item.status = 'manual comparison'
      // Show old baseline -> new template in changes.diff so owner additions (e.g. extra dependencies)
      // never look like deletions.
      const upstreamDiff = run(['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--', 'base', 'upstream'])
      if ([0, 1].includes(upstreamDiff.status)) await put(join(folder, 'changes.diff'), upstreamDiff.stdout)
    } else {
      const diff = spawnSync('git', ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--', 'owner', 'upstream'],
        { cwd: folder, maxBuffer: 32 * 1024 * 1024 })
      if ([0, 1].includes(diff.status)) await put(join(folder, 'changes.diff'), diff.stdout)
    }
    // Item 10: direct copy-paste commands per file to view the diff and apply the proposed result.
    item.diffCommand = command('cat', join(folder, 'changes.diff'))
    item.applyProposedCommand = command('cp', item.result ?? join(folder, 'upstream'), join(target, file))
    merges.push(item)
  }
  await put(join(area, 'review.json'), JSON.stringify(merges, null, 2) + '\n')
  report.agentInstructions = 'Compare base, owner and upstream in ' + area +
    '. Inspect changes.diff (old baseline -> new template) and merged.diff / proposed. Keep owner changes, resolve any conflicts manually, and recheck before migration.'
  return merges
}
