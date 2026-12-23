import { createHash } from 'node:crypto'
import { readdirSync, copyFileSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

/**
 * Shared read-only Commerce D1 migration preflight checks (SRP).
 * Used identically by both deployment (`scripts/resources.mjs`) and local preview (`commerce/local.mjs`)
 * so no migration entry point can bypass duplicate-owner, schema-compatibility, or overlapping-charge guards.
 */

export function assertNoDuplicateAccountOwners(queryRows) {
  const names = queryRows(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name = 'starter_members'",
  ).flat()
  if (!names.includes('starter_members')) return
  const duplicates = queryRows(
    "SELECT account_id, COUNT(*) AS owner_count FROM starter_members WHERE role = 'owner' GROUP BY account_id HAVING COUNT(*) > 1",
  )
  if (!duplicates.length) return
  const details = duplicates.map(([accountId, ownerCount]) => {
    const owners = queryRows(
      "SELECT user_id FROM starter_members WHERE account_id = ? AND role = 'owner' ORDER BY user_id",
      [String(accountId)],
    ).flat()
    const guidance = owners.map(userId =>
      `  -- Keep one confirmed owner and demote extras, e.g.:\n  UPDATE starter_members SET role = 'member' WHERE account_id = '${String(accountId)}' AND user_id = '${String(userId)}';`)
      .join('\n')
    return `Account ${String(accountId)} has ${String(ownerCount)} owners (${owners.join(', ')}):\n${guidance}`
  }).join('\n')
  throw new Error(
    'Duplicate account owners detected in starter_members. Resolve manually before applying migrations (no owner will be silently demoted):\n' +
    details,
  )
}

export function assertCompatiblePaymentEventsSchema(queryRows) {
  const names = queryRows(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name = 'starter_payment_events'",
  ).flat()
  if (!names.includes('starter_payment_events')) return
  const columns = queryRows('PRAGMA table_info(starter_payment_events)')
    .map(row => String(row[1]))
  if (columns.includes('details') || columns.length > 4) {
    throw new Error(
      `Unsupported intermediate 5-column starter_payment_events schema detected (${columns.join(', ')}). ` +
      'Before applying 0008_consistency_and_hardening.sql, migrate any non-null details into starter_payment_event_details ' +
      'and rebuild starter_payment_events to its canonical 4-column form (provider, environment, event_ref, received):\n' +
      '  CREATE TABLE IF NOT EXISTS starter_payment_event_details (provider TEXT NOT NULL, environment TEXT NOT NULL, event_ref TEXT NOT NULL, details TEXT NOT NULL, recorded_at TEXT NOT NULL, PRIMARY KEY (provider, environment, event_ref));\n' +
      "  INSERT OR IGNORE INTO starter_payment_event_details(provider, environment, event_ref, details, recorded_at) SELECT provider, environment, event_ref, details, datetime(received, 'unixepoch') FROM starter_payment_events WHERE details IS NOT NULL;\n" +
      '  ALTER TABLE starter_payment_events DROP COLUMN details;',
    )
  }
}

export function assertNoOverlappingActiveCharges(queryRows) {
  const tables = queryRows(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('starter_charges', 'starter_orders', 'starter_subscription_periods', 'd1_migrations')",
  ).flat()
  if (!tables.includes('starter_charges') || !tables.includes('starter_orders')) return
  if (tables.includes('d1_migrations')) {
    const applied = queryRows(
      "SELECT name FROM d1_migrations WHERE name = '0008_consistency_and_hardening.sql'",
    ).flat()
    if (applied.includes('0008_consistency_and_hardening.sql')) return
  }
  const hasPeriods = tables.includes('starter_subscription_periods')
  const query = hasPeriods
    ? `WITH active_sub_charges AS (
        SELECT
          c.id,
          c.order_id,
          c.payment_ref,
          COALESCE(c.period_start, p.starts) AS starts_at,
          COALESCE(c.period_end, p.expires) AS expires_at
        FROM starter_charges c
        JOIN starter_orders o ON o.id = c.order_id
        LEFT JOIN starter_subscription_periods p
          ON p.order_id = c.order_id AND p.subscription_ref = c.subscription_ref AND p.cycle_ref = c.cycle_ref
        WHERE o.kind = 'subscription'
          AND c.refunded = 0
          AND COALESCE(c.period_start, p.starts) IS NOT NULL
          AND COALESCE(c.period_end, p.expires) IS NOT NULL
          AND COALESCE(c.period_end, p.expires) > COALESCE(c.period_start, p.starts)
      )
      SELECT
        a.order_id AS order_id,
        a.payment_ref AS pay_a, a.starts_at AS start_a, a.expires_at AS end_a,
        b.payment_ref AS pay_b, b.starts_at AS start_b, b.expires_at AS end_b
      FROM active_sub_charges a
      JOIN active_sub_charges b
        ON a.order_id = b.order_id
       AND a.id < b.id
       AND a.starts_at < b.expires_at
       AND b.starts_at < a.expires_at
      ORDER BY a.order_id, a.starts_at, b.starts_at`
    : `WITH active_sub_charges AS (
        SELECT
          c.id,
          c.order_id,
          c.payment_ref,
          c.period_start AS starts_at,
          c.period_end AS expires_at
        FROM starter_charges c
        JOIN starter_orders o ON o.id = c.order_id
        WHERE o.kind = 'subscription'
          AND c.refunded = 0
          AND c.period_start IS NOT NULL
          AND c.period_end IS NOT NULL
          AND c.period_end > c.period_start
      )
      SELECT
        a.order_id AS order_id,
        a.payment_ref AS pay_a, a.starts_at AS start_a, a.expires_at AS end_a,
        b.payment_ref AS pay_b, b.starts_at AS start_b, b.expires_at AS end_b
      FROM active_sub_charges a
      JOIN active_sub_charges b
        ON a.order_id = b.order_id
       AND a.id < b.id
       AND a.starts_at < b.expires_at
       AND b.starts_at < a.expires_at
      ORDER BY a.order_id, a.starts_at, b.starts_at`
  const overlaps = queryRows(query)
  if (!overlaps.length) return
  const details = overlaps.map(([orderId, payA, startA, endA, payB, startB, endB]) =>
    `  - Order ${String(orderId)}: payment ${String(payA)} [${String(startA)}, ${String(endA)}) overlaps payment ${String(payB)} [${String(startB)}, ${String(endB)})`,
  ).join('\n')
  throw new Error(
    'Overlapping unrefunded subscription charges detected before applying 0008_consistency_and_hardening.sql. ' +
    'Reconcile or refund duplicate charges manually before migrating (historical usage will never be silently reversed):\n' +
    details,
  )
}

const MIGRATION_0001 = '0001_identity.sql'
const MIGRATION_0004 = '0004_account_settings.sql'
const MIGRATION_0005 = '0005_resources.sql'
const MIGRATION_0008 = '0008_consistency_and_hardening.sql'
const MIGRATION_0013 = '0013_read_path_indexes.sql'
const MIGRATION_0014 = '0014_account_scoped_balance_view.sql'
const MEDIA_INDEX_MIGRATION = '0002_job_indexes.sql'

const REQUIRED_TABLE_SOURCES = {
  starter_payment_event_details: MIGRATION_0008,
  starter_pending_renewals: MIGRATION_0008,
  starter_active_service_windows: MIGRATION_0008,
  starter_early_refunds: MIGRATION_0008,
}

const REQUIRED_COLUMN_SOURCES = {
  'starter_orders.revision': MIGRATION_0008,
  'starter_orders.subscription_checked_event_ref': MIGRATION_0008,
  'starter_pending_renewals.claimed_event_ref': MIGRATION_0008,
  'starter_subscription_periods.observed_at': MIGRATION_0008,
  'starter_subscription_periods.source_event_ref': MIGRATION_0008,
  'starter_subscription_periods.conflict_event_ref': MIGRATION_0008,
  'starter_subscription_periods.conflict_details': MIGRATION_0008,
}

const REQUIRED_VIEW_SOURCES = {
  starter_batch_balance: MIGRATION_0008,
}

const REQUIRED_TRIGGER_SOURCES = {
  // Core identity, session, key-history triggers (last defined in 0001 / 0004 / 0005)
  starter_member_removed: MIGRATION_0001,
  starter_session_created: MIGRATION_0004,
  starter_key_created: MIGRATION_0005,
  starter_key_revoked: MIGRATION_0005,
  // Core ledger triggers (rebuilt in 0008)
  starter_allocate_task: MIGRATION_0008,
  starter_finish_task: MIGRATION_0008,
  starter_grant_batch: MIGRATION_0008,
  starter_reclaim_batch: MIGRATION_0008,
  // Atomic CAS, deletion, active-window, batch-revision, early-refund, and audit-immutability guards (0008)
  starter_guard_order_cas: MIGRATION_0008,
  starter_guard_charge_on_ended_order: MIGRATION_0008,
  starter_guard_activate_unconsumed_pending: MIGRATION_0008,
  starter_guard_active_window_insert: MIGRATION_0008,
  starter_guard_active_window_update: MIGRATION_0008,
  starter_guard_batch_revise_in_use: MIGRATION_0008,
  starter_guard_early_refund_pending_arrived: MIGRATION_0008,
  starter_guard_deleted_pending_renewal: MIGRATION_0008,
  starter_guard_deleted_task_settle: MIGRATION_0008,
  starter_guard_admin_audit_no_update: MIGRATION_0008,
  starter_guard_admin_audit_no_delete: MIGRATION_0008,
  starter_guard_credit_adjust_no_update: MIGRATION_0008,
  starter_guard_credit_adjust_no_delete: MIGRATION_0008,
  starter_guard_user_delete_insert: MIGRATION_0008,
  starter_guard_user_delete_update: MIGRATION_0008,
  starter_guard_deleted_charge: MIGRATION_0008,
  starter_guard_deleted_batch: MIGRATION_0008,
  starter_guard_deleted_order_activation: MIGRATION_0008,
}

export const REQUIRED_0008_SCHEMA_CONTRACT = {
  migration: MIGRATION_0008,
  tables: Object.keys(REQUIRED_TABLE_SOURCES),
  columns: {
    starter_orders: ['revision', 'subscription_checked_event_ref'],
    starter_pending_renewals: ['claimed_event_ref'],
    starter_subscription_periods: ['observed_at', 'source_event_ref', 'conflict_event_ref', 'conflict_details'],
  },
  views: Object.keys(REQUIRED_VIEW_SOURCES),
  triggers: Object.keys(REQUIRED_TRIGGER_SOURCES),
  tableSources: REQUIRED_TABLE_SOURCES,
  columnSources: REQUIRED_COLUMN_SOURCES,
  viewSources: REQUIRED_VIEW_SOURCES,
  triggerSources: REQUIRED_TRIGGER_SOURCES,
}

export const REQUIRED_0009_SCHEMA_CONTRACT = {
  migration: '0009_admin_platform.sql',
  tables: [
    'starter_user_attributions',
    'starter_admin_roles',
    'starter_admin_permissions',
    'starter_admin_user_roles',
    'starter_admin_role_permissions',
    'starter_user_events',
    'starter_runtime_config',
    'starter_support_tickets',
    'starter_support_messages',
    'starter_blog_categories',
    'starter_blog_posts',
    'starter_order_refund_claims',
  ],
  triggers: ['starter_guard_last_owner_unassign'],
}

export const REQUIRED_0010_SCHEMA_CONTRACT = {
  migration: '0010_admin_agent_control_plane.sql',
  tables: [
    'starter_admin_agents',
    'starter_admin_agent_keys',
    'starter_admin_executions',
    'starter_admin_approvals',
  ],
  triggers: [
    'starter_guard_admin_agents_no_delete',
    'starter_guard_admin_agent_keys_no_delete',
    'starter_guard_admin_executions_no_delete',
    'starter_guard_admin_approvals_no_delete',
  ],
}

export const REQUIRED_0011_SCHEMA_CONTRACT = {
  migration: '0011_redeem_and_invoices.sql',
  tables: [
    'starter_redeem_batches',
    'starter_redeem_codes',
    'starter_redeem_records',
    'starter_charge_invoices',
    'starter_user_avatars',
  ],
  triggers: ['starter_guard_redeem_record_insert'],
}

export const REQUIRED_0012_SCHEMA_CONTRACT = {
  migration: '0012_disputes_signup_bonus_and_view_as.sql',
  tables: [
    'starter_payment_disputes',
    'starter_dispute_freezes',
    'starter_email_aliases',
    'starter_benefit_claims',
    'starter_admin_view_as_sessions',
  ],
  triggers: [
    'starter_guard_last_owner_status_insert',
    'starter_guard_last_owner_status_update',
    'starter_guard_last_owner_role_status',
    'starter_guard_last_owner_perm_delete',
    'starter_guard_last_owner_perm_update',
  ],
}

const POST_0008_CONTRACTS = [
  REQUIRED_0009_SCHEMA_CONTRACT,
  REQUIRED_0010_SCHEMA_CONTRACT,
  REQUIRED_0011_SCHEMA_CONTRACT,
  REQUIRED_0012_SCHEMA_CONTRACT,
]

const POST_0008_TABLE_SOURCES = Object.fromEntries(
  POST_0008_CONTRACTS.flatMap(contract => contract.tables.map(name => [name, contract.migration])),
)
const POST_0008_TRIGGER_SOURCES = Object.fromEntries(
  POST_0008_CONTRACTS.flatMap(contract => contract.triggers.map(name => [name, contract.migration])),
)

function groupMissingObjectsByMigration(report, appliedMigrations = new Set()) {
  const grouped = new Map()
  const add = (migration, objectName) => {
    const target = migration || MIGRATION_0008
    const list = grouped.get(target)
    if (list) {
      if (!list.includes(objectName)) list.push(objectName)
    } else {
      grouped.set(target, [objectName])
    }
  }
  for (const table of report.missingTables ?? []) {
    add(REQUIRED_TABLE_SOURCES[table] ?? POST_0008_TABLE_SOURCES[table], table)
  }
  for (const col of report.missingColumns ?? []) {
    add(REQUIRED_COLUMN_SOURCES[col], col)
  }
  for (const view of report.missingViews ?? []) {
    const replaced = view === 'starter_batch_balance' && appliedMigrations.has(MIGRATION_0014)
    add(replaced ? MIGRATION_0014 : REQUIRED_VIEW_SOURCES[view], view)
  }
  for (const trigger of report.missingTriggers ?? []) {
    add(REQUIRED_TRIGGER_SOURCES[trigger] ?? POST_0008_TRIGGER_SOURCES[trigger], trigger)
  }
  const sorted = {}
  for (const key of [...grouped.keys()].sort()) {
    sorted[key] = grouped.get(key)
  }
  return sorted
}

/**
 * Pure read-only SELECT verification of the complete Commerce schema contract (tables + columns + views + triggers).
 * Always enforces the core 0001..0008 baseline contract, and additionally validates 0009..0012 objects whenever
 * those migrations are recorded in `d1_migrations` or partially present in the database.
 */
export function inspectRequiredSchemaContract(queryRows) {
  const tableSet = new Set(
    queryRows("SELECT name FROM sqlite_schema WHERE type = 'table'").flat().map(String),
  )
  const viewSet = new Set(
    queryRows("SELECT name FROM sqlite_schema WHERE type = 'view'").flat().map(String),
  )
  const triggerSet = new Set(
    queryRows("SELECT name FROM sqlite_schema WHERE type = 'trigger'").flat().map(String),
  )

  const appliedMigrations = new Set()
  if (tableSet.has('d1_migrations')) {
    try {
      for (const name of queryRows('SELECT name FROM d1_migrations').flat()) {
        if (name) appliedMigrations.add(String(name))
      }
    } catch {
      // Ignore unexpected d1_migrations shape and fall back to object presence detection.
    }
  }

  const missingTables = REQUIRED_0008_SCHEMA_CONTRACT.tables.filter(name => !tableSet.has(name))
  const missingColumns = []
  for (const [table, requiredCols] of Object.entries(REQUIRED_0008_SCHEMA_CONTRACT.columns)) {
    if (!tableSet.has(table)) {
      for (const col of requiredCols) missingColumns.push(`${table}.${col}`)
      continue
    }
    const colSet = new Set(
      queryRows(`SELECT name FROM pragma_table_info('${table}')`).flat().map(String),
    )
    for (const col of requiredCols) {
      if (!colSet.has(col)) missingColumns.push(`${table}.${col}`)
    }
  }
  const missingViews = REQUIRED_0008_SCHEMA_CONTRACT.views.filter(name => !viewSet.has(name))
  const missingTriggers = REQUIRED_0008_SCHEMA_CONTRACT.triggers.filter(name => !triggerSet.has(name))

  for (const contract of POST_0008_CONTRACTS) {
    const active =
      appliedMigrations.has(contract.migration) ||
      contract.tables.some(name => tableSet.has(name)) ||
      contract.triggers.some(name => triggerSet.has(name))
    if (!active) continue
    for (const table of contract.tables) {
      if (!tableSet.has(table)) missingTables.push(table)
    }
    for (const trigger of contract.triggers) {
      if (!triggerSet.has(trigger)) missingTriggers.push(trigger)
    }
  }

  const missing = [...missingTables, ...missingColumns, ...missingViews, ...missingTriggers]
  const missingByMigration = groupMissingObjectsByMigration({
    missingTables,
    missingColumns,
    missingViews,
    missingTriggers,
  }, appliedMigrations)

  return {
    compatible: missing.length === 0,
    missingTables,
    missingColumns,
    missingViews,
    missingTriggers,
    missing,
    missingByMigration,
  }
}

export function formatRequiredSchemaContractError(report) {
  const grouped = report.missingByMigration ?? groupMissingObjectsByMigration(report)
  const sourceMigrations = Object.keys(grouped).sort()
  const includes0008 = sourceMigrations.includes(REQUIRED_0008_SCHEMA_CONTRACT.migration)
  const lines = [
    includes0008
      ? `Incompatible or incomplete ${REQUIRED_0008_SCHEMA_CONTRACT.migration} schema detected in D1 (a stale or corrupted snapshot cannot serve current Commerce webhooks safely).`
      : `Incompatible or incomplete Commerce schema detected in D1 (missing required objects defined in ${sourceMigrations.join(', ')}).`,
  ]
  if (report.missingTables.length) {
    lines.push(`  - Missing tables: ${report.missingTables.join(', ')}`)
  }
  if (report.missingColumns.length) {
    lines.push(`  - Missing columns: ${report.missingColumns.join(', ')}`)
  }
  if (report.missingViews?.length) {
    lines.push(`  - Missing views: ${report.missingViews.join(', ')}`)
  }
  if (report.missingTriggers.length) {
    lines.push(`  - Missing triggers: ${report.missingTriggers.join(', ')}`)
  }
  lines.push(
    'Remediation (preserving all existing rows): back up the database first, then either migrate data into a freshly initialized D1 database with the current migration set or extract and apply ONLY the missing CREATE/ALTER definitions from their authoritative migration file(s) below (never re-run an entire historical migration containing non-idempotent ALTER TABLE statements):',
  )
  for (const migration of sourceMigrations) {
    lines.push(`  - commerce/migrations/${migration}: ${grouped[migration].join(', ')}`)
  }
  return lines.join('\n')
}

export function assertRequiredSchemaContract(queryRows) {
  const report = inspectRequiredSchemaContract(queryRows)
  if (!report.compatible) {
    throw new Error(formatRequiredSchemaContractError(report))
  }
  return report
}

export function runCommerceMigrationPreflight(queryRows) {
  assertNoDuplicateAccountOwners(queryRows)
  assertCompatiblePaymentEventsSchema(queryRows)
  assertNoOverlappingActiveCharges(queryRows)
}

export async function assertNoDuplicateAccountOwnersAsync(queryRowsAsync) {
  const names = (await queryRowsAsync(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name = 'starter_members'",
  )).flat()
  if (!names.includes('starter_members')) return
  const duplicates = await queryRowsAsync(
    "SELECT account_id, COUNT(*) AS owner_count FROM starter_members WHERE role = 'owner' GROUP BY account_id HAVING COUNT(*) > 1",
  )
  if (!duplicates.length) return
  const details = []
  for (const [accountId, ownerCount] of duplicates) {
    const owners = (await queryRowsAsync(
      "SELECT user_id FROM starter_members WHERE account_id = ? AND role = 'owner' ORDER BY user_id",
      [String(accountId)],
    )).flat()
    const guidance = owners.map(userId =>
      `  -- Keep one confirmed owner and demote extras, e.g.:\n  UPDATE starter_members SET role = 'member' WHERE account_id = '${String(accountId)}' AND user_id = '${String(userId)}';`)
      .join('\n')
    details.push(`Account ${String(accountId)} has ${String(ownerCount)} owners (${owners.join(', ')}):\n${guidance}`)
  }
  throw new Error(
    'Duplicate account owners detected in starter_members. Resolve manually before applying migrations (no owner will be silently demoted):\n' +
    details.join('\n'),
  )
}

export async function assertCompatiblePaymentEventsSchemaAsync(queryRowsAsync) {
  const names = (await queryRowsAsync(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name = 'starter_payment_events'",
  )).flat()
  if (!names.includes('starter_payment_events')) return
  const columns = (await queryRowsAsync('PRAGMA table_info(starter_payment_events)'))
    .map(row => String(row[1]))
  if (columns.includes('details') || columns.length > 4) {
    throw new Error(
      `Unsupported intermediate 5-column starter_payment_events schema detected (${columns.join(', ')}). ` +
      'Before applying 0008_consistency_and_hardening.sql, migrate any non-null details into starter_payment_event_details ' +
      'and rebuild starter_payment_events to its canonical 4-column form (provider, environment, event_ref, received):\n' +
      '  CREATE TABLE IF NOT EXISTS starter_payment_event_details (provider TEXT NOT NULL, environment TEXT NOT NULL, event_ref TEXT NOT NULL, details TEXT NOT NULL, recorded_at TEXT NOT NULL, PRIMARY KEY (provider, environment, event_ref));\n' +
      "  INSERT OR IGNORE INTO starter_payment_event_details(provider, environment, event_ref, details, recorded_at) SELECT provider, environment, event_ref, details, datetime(received, 'unixepoch') FROM starter_payment_events WHERE details IS NOT NULL;\n" +
      '  ALTER TABLE starter_payment_events DROP COLUMN details;',
    )
  }
}

export async function assertNoOverlappingActiveChargesAsync(queryRowsAsync) {
  const tables = (await queryRowsAsync(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('starter_charges', 'starter_orders', 'starter_subscription_periods', 'd1_migrations')",
  )).flat()
  if (!tables.includes('starter_charges') || !tables.includes('starter_orders')) return
  if (tables.includes('d1_migrations')) {
    const applied = (await queryRowsAsync(
      "SELECT name FROM d1_migrations WHERE name = '0008_consistency_and_hardening.sql'",
    )).flat()
    if (applied.includes('0008_consistency_and_hardening.sql')) return
  }
  const hasPeriods = tables.includes('starter_subscription_periods')
  const query = hasPeriods
    ? `WITH active_sub_charges AS (
        SELECT
          c.id,
          c.order_id,
          c.payment_ref,
          COALESCE(c.period_start, p.starts) AS starts_at,
          COALESCE(c.period_end, p.expires) AS expires_at
        FROM starter_charges c
        JOIN starter_orders o ON o.id = c.order_id
        LEFT JOIN starter_subscription_periods p
          ON p.order_id = c.order_id AND p.subscription_ref = c.subscription_ref AND p.cycle_ref = c.cycle_ref
        WHERE o.kind = 'subscription'
          AND c.refunded = 0
          AND COALESCE(c.period_start, p.starts) IS NOT NULL
          AND COALESCE(c.period_end, p.expires) IS NOT NULL
          AND COALESCE(c.period_end, p.expires) > COALESCE(c.period_start, p.starts)
      )
      SELECT
        a.order_id AS order_id,
        a.payment_ref AS pay_a, a.starts_at AS start_a, a.expires_at AS end_a,
        b.payment_ref AS pay_b, b.starts_at AS start_b, b.expires_at AS end_b
      FROM active_sub_charges a
      JOIN active_sub_charges b
        ON a.order_id = b.order_id
       AND a.id < b.id
       AND a.starts_at < b.expires_at
       AND b.starts_at < a.expires_at
      ORDER BY a.order_id, a.starts_at, b.starts_at`
    : `WITH active_sub_charges AS (
        SELECT
          c.id,
          c.order_id,
          c.payment_ref,
          c.period_start AS starts_at,
          c.period_end AS expires_at
        FROM starter_charges c
        JOIN starter_orders o ON o.id = c.order_id
        WHERE o.kind = 'subscription'
          AND c.refunded = 0
          AND c.period_start IS NOT NULL
          AND c.period_end IS NOT NULL
          AND c.period_end > c.period_start
      )
      SELECT
        a.order_id AS order_id,
        a.payment_ref AS pay_a, a.starts_at AS start_a, a.expires_at AS end_a,
        b.payment_ref AS pay_b, b.starts_at AS start_b, b.expires_at AS end_b
      FROM active_sub_charges a
      JOIN active_sub_charges b
        ON a.order_id = b.order_id
       AND a.id < b.id
       AND a.starts_at < b.expires_at
       AND b.starts_at < a.expires_at
      ORDER BY a.order_id, a.starts_at, b.starts_at`
  const overlaps = await queryRowsAsync(query)
  if (!overlaps.length) return
  const details = overlaps.map(([orderId, payA, startA, endA, payB, startB, endB]) =>
    `  - Order ${String(orderId)}: payment ${String(payA)} [${String(startA)}, ${String(endA)}) overlaps payment ${String(payB)} [${String(startB)}, ${String(endB)})`,
  ).join('\n')
  throw new Error(
    'Overlapping unrefunded subscription charges detected before applying 0008_consistency_and_hardening.sql. ' +
    'Reconcile or refund duplicate charges manually before migrating (historical usage will never be silently reversed):\n' +
    details,
  )
}

export async function inspectRequiredSchemaContractAsync(queryRowsAsync) {
  const tableSet = new Set(
    (await queryRowsAsync("SELECT name FROM sqlite_schema WHERE type = 'table'")).flat().map(String),
  )
  const viewSet = new Set(
    (await queryRowsAsync("SELECT name FROM sqlite_schema WHERE type = 'view'")).flat().map(String),
  )
  const triggerSet = new Set(
    (await queryRowsAsync("SELECT name FROM sqlite_schema WHERE type = 'trigger'")).flat().map(String),
  )

  const appliedMigrations = new Set()
  if (tableSet.has('d1_migrations')) {
    try {
      for (const name of (await queryRowsAsync('SELECT name FROM d1_migrations')).flat()) {
        if (name) appliedMigrations.add(String(name))
      }
    } catch {
      // Ignore unexpected d1_migrations shape and fall back to object presence detection.
    }
  }

  const missingTables = REQUIRED_0008_SCHEMA_CONTRACT.tables.filter(name => !tableSet.has(name))
  const missingColumns = []
  for (const [table, requiredCols] of Object.entries(REQUIRED_0008_SCHEMA_CONTRACT.columns)) {
    if (!tableSet.has(table)) {
      for (const col of requiredCols) missingColumns.push(`${table}.${col}`)
      continue
    }
    const colSet = new Set(
      (await queryRowsAsync(`SELECT name FROM pragma_table_info('${table}')`)).flat().map(String),
    )
    for (const col of requiredCols) {
      if (!colSet.has(col)) missingColumns.push(`${table}.${col}`)
    }
  }
  const missingViews = REQUIRED_0008_SCHEMA_CONTRACT.views.filter(name => !viewSet.has(name))
  const missingTriggers = REQUIRED_0008_SCHEMA_CONTRACT.triggers.filter(name => !triggerSet.has(name))

  for (const contract of POST_0008_CONTRACTS) {
    const active =
      appliedMigrations.has(contract.migration) ||
      contract.tables.some(name => tableSet.has(name)) ||
      contract.triggers.some(name => triggerSet.has(name))
    if (!active) continue
    for (const table of contract.tables) {
      if (!tableSet.has(table)) missingTables.push(table)
    }
    for (const trigger of contract.triggers) {
      if (!triggerSet.has(trigger)) missingTriggers.push(trigger)
    }
  }

  const missing = [...missingTables, ...missingColumns, ...missingViews, ...missingTriggers]
  const missingByMigration = groupMissingObjectsByMigration({
    missingTables,
    missingColumns,
    missingViews,
    missingTriggers,
  }, appliedMigrations)

  return {
    compatible: missing.length === 0,
    missingTables,
    missingColumns,
    missingViews,
    missingTriggers,
    missing,
    missingByMigration,
  }
}

export async function assertRequiredSchemaContractAsync(queryRowsAsync) {
  const report = await inspectRequiredSchemaContractAsync(queryRowsAsync)
  if (!report.compatible) {
    throw new Error(formatRequiredSchemaContractError(report))
  }
  return report
}

export async function runCommerceMigrationPreflightAsync(queryRowsAsync) {
  await assertNoDuplicateAccountOwnersAsync(queryRowsAsync)
  await assertCompatiblePaymentEventsSchemaAsync(queryRowsAsync)
  await assertNoOverlappingActiveChargesAsync(queryRowsAsync)
}

// Keep the CLI out of the deployment import path. resources.mjs imports this
// module, so load it only after evaluation, without a circular top-level await.
const usage = 'Usage: node commerce/preflight.mjs --local-preview [--local-port <port>] [--media]\n' +
  '       node commerce/preflight.mjs (--local <absolute SQLite file> | --remote <D1 UUID> --profile <name>) --origin <origin> --mode <test|live> [--media]'

// Only messages we construct with fixed text and known option names are safe to print.
class PreflightHint extends Error {}

function validOrigin(origin) {
  if (!URL.canParse(origin)) return false
  const url = new URL(origin)
  return ['http:', 'https:'].includes(url.protocol) && origin === url.origin
}

function parseTarget() {
  const string = { type: 'string' }
  const options = {
    'local-preview': { type: 'boolean' }, 'local-port': string, local: string, remote: string, profile: string, origin: string, mode: string, media: { type: 'boolean' },
  }
  let parsed
  try {
    parsed = parseArgs({ tokens: true, options })
  } catch (error) {
    const option = Object.keys(options).find(name => error.message.startsWith("Option '--" + name))
    if (option) throw new PreflightHint(option === 'media' ? 'Use --media without a value.' : '--' + option + ' requires a value.')
    throw new PreflightHint('Remove unknown options and positional arguments.')
  }
  const { values, tokens } = parsed
  const seen = new Set()
  for (const token of tokens) {
    if (token.kind !== 'option') throw new PreflightHint('Use named options only.')
    if (seen.has(token.name)) throw new PreflightHint('Specify --' + token.name + ' only once.')
    seen.add(token.name)
  }
  if (values['local-preview'] || values['local-port'] !== undefined) {
    if (['local', 'remote', 'profile', 'origin', 'mode'].some(name => values[name] !== undefined)) {
      throw new PreflightHint('Use --local-preview alone or with --local-port.')
    }
    return values
  }
  const { local, remote, profile, origin, mode } = values
  if ((local !== undefined) === (remote !== undefined)) throw new PreflightHint('Choose exactly one target, --local or --remote.')
  if (local !== undefined) {
    if (!isAbsolute(local)) throw new PreflightHint('Set --local to the absolute path of the existing SQLite file.')
    if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(local)) throw new PreflightHint('Use a --local path without control characters or line breaks.')
    if (profile !== undefined) throw new PreflightHint('Remove --profile for a local check.')
  } else {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(remote)) {
      throw new PreflightHint('Set --remote to the D1 database UUID (DB_ID) shown in Cloudflare.')
    }
    if (!profile || !/^[\w][\w.-]{0,63}$/.test(profile)) throw new PreflightHint('Specify a valid --profile name for a single account.')
  }
  if (!validOrigin(origin)) throw new PreflightHint('Set --origin to the exact http or https origin including any port, without a path or trailing slash.')
  if (!['test', 'live'].includes(mode)) throw new PreflightHint('Set --mode to test or live as recorded in starter_environment.')
  return values
}

// Even a read-only SQLite connection can create -shm beside a WAL database.
// Inspect a private snapshot of a stopped database and its committed WAL.
export async function localReader(file, scratch) {
  const { DatabaseSync } = await import('node:sqlite')
  const snapshot = join(scratch, 'copy.sqlite')
  const stamp = path => {
    const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false })
    if (!stat) return null
    if (!stat.isFile() || stat.nlink !== 1n) throw new PreflightHint('Use a regular file for --local. Check for a directory or symbolic link at the SQLite or WAL path.')
    return [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/')
  }
  const before = stamp(file)
  if (!before) throw new PreflightHint('Local SQLite file not found. Check the absolute --local path under the existing D1 state directory.')
  if (basename(file).toLowerCase() === 'metadata.sqlite') throw new PreflightHint('Select the Commerce database file in the D1 state directory. Exclude metadata.sqlite.')
  stamp(file + '-shm')
  const wal = stamp(file + '-wal')
  if (!wal && !lstatSync(file).size) throw new PreflightHint('Empty SQLite file. Verify the existing database path and backup before continuing.')
  if (stamp(file + '-journal')) throw new PreflightHint('A rollback journal exists. Stop writers and verify recovery on a copy before checking again.')
  copyFileSync(file, snapshot)
  if (wal) copyFileSync(file + '-wal', snapshot + '-wal')
  if (before !== stamp(file) || wal !== stamp(file + '-wal') || stamp(file + '-journal')) {
    throw new PreflightHint('The database changed during the check. Stop local writers and retry with a consistent snapshot.')
  }
  const db = new DatabaseSync(snapshot, { readOnly: true })
  return {
    db,
    unchanged: () => before === stamp(file) && wal === stamp(file + '-wal') && !stamp(file + '-journal'),
    close: () => db.close(),
    read: args => {
      const sql = args[args.indexOf('--sql') + 1]
      const params = args.slice(args.indexOf('--sql') + 2).filter((_, i) => i % 2 === 1)
      const rows = db.prepare(sql).all(...params).map(Object.values)
      return [{ success: true, results: { rows } }]
    },
  }
}

// Locate only stopped local preview databases. Never open the original
// SQLite file, even in read-only mode, since SQLite can create sidecars.
export async function locateLocalShard(state, origin, mode, scratch, optional = false) {
  const dir = join(state, 'v3/d1/miniflare-D1DatabaseObject')
  if (realpathSync(dir) !== dir) throw new PreflightHint('Use the original state directory without symbolic links.')
  const matches = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.sqlite') || name === 'metadata.sqlite') continue
    const file = join(dir, name)
    const temp = mkdtempSync(join(scratch, 'inspect-'))
    let reader
    try {
      reader = await localReader(file, temp)
      const db = reader.db
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='starter_environment'").get()) continue
      const rows = db.prepare('SELECT origin, mode FROM starter_environment WHERE slot=1').all()
      if (rows.length !== 1) throw new Error()
      if (rows[0].origin === origin && rows[0].mode === mode) matches.push(file)
    } catch {
      throw new PreflightHint('Stop writers and verify the SQLite files, WAL and environment markers.')
    } finally {
      reader?.close()
      rmSync(temp, { force: true, recursive: true })
    }
  }
  if (!matches.length && optional) return
  if (matches.length !== 1) throw new PreflightHint('Expected one unique local shard for the selected origin and mode.')
  return matches[0]
}

export async function localPreview(target, requested, scratch) {
  const config = join(target, '.cloudflare')
  if (!lstatSync(config, { throwIfNoEntry: false })?.isDirectory()) throw new PreflightHint('No local preview state. Select an existing local preview.')
  const allPorts = readdirSync(config)
    .map(name => /^commerce-preview-([1-9]\d{0,4})\.json$/.exec(name)?.[1])
    .filter(port => port && Number(port) <= 65535)
  const ports = allPorts.filter(port => requested === undefined || requested === port)
  const state = join(config, 'state')
  const candidates = []
  const mismatchedPorts = []
  for (const port of ports) {
    const path = join(config, 'commerce-preview-' + port + '.json')
    let id
    try {
      if (!lstatSync(path).isFile()) throw new Error()
      id = JSON.parse(readFileSync(path, 'utf8')).database
      if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw new Error()
    } catch { throw new PreflightHint('Verify the local preview identity file.') }
    const origin = 'http://127.0.0.1:' + port
    const local = await locateLocalShard(state, origin, 'test', scratch, requested === undefined)
    if (!local) {
      mismatchedPorts.push(port)
      continue
    }
    candidates.push({ port, origin, mode: 'test', localId: id, state, local })
  }
  if (candidates.length === 1) return candidates[0]
  if (candidates.length > 1) {
    throw new PreflightHint('Multiple previews. Choose --local-port ' + candidates.map(entry => entry.port).join(' or '))
  }
  if (mismatchedPorts.length) {
    throw new PreflightHint(
      'Local database origin or mode does not match the selected preview (' +
        mismatchedPorts.map(port => 'http://127.0.0.1:' + port).join(', ') +
        ', test). Check starter_environment or pass --local-id, --local-state, --origin, and --mode.',
    )
  }
  if (requested !== undefined && allPorts.length) {
    throw new PreflightHint('No preview configuration for port ' + requested + '. Available preview ports: ' + allPorts.join(', ') + '.')
  }
  throw new PreflightHint('No matching preview. Check --local-port and the existing state directory.')
}

function mediaCommand({ local, remote, profile, origin, mode }) {
  // POSIX shells and PowerShell both accept literal single-quoted arguments.
  const quote = value => "'" + value.replaceAll("'", process.platform === 'win32' ? "''" : "'\\''") + "'"
  const selector = local ? '--local ' + quote(local) : '--remote ' + quote(remote) + ' --profile ' + quote(profile)
  return 'node commerce/preflight.mjs ' + selector + ' --origin ' + quote(origin) + ' --mode ' + quote(mode) + ' --media'
}

function checkNumbers(group, applied) {
  const numbers = new Map()
  const released = group.table === 'd1_migrations'
    ? [MIGRATION_0001, '0002_billing.sql', '0003_dodo_portal.sql', MIGRATION_0004, MIGRATION_0005,
        '0006_auth_and_audit.sql', '0007_integrity_and_verification.sql', MIGRATION_0008,
        ...POST_0008_CONTRACTS.map(contract => contract.migration), MIGRATION_0013, MIGRATION_0014, settlement]
    : ['0001_media_jobs.sql', MEDIA_INDEX_MIGRATION]
  for (const file of [...released, ...group.files, ...applied]) {
    const number = /^(\d{4})_/.exec(file)?.[1]
    if (!number) continue
    if (numbers.has(number) && numbers.get(number) !== file) {
      const expected = released.find(name => name.startsWith(number + '_'))
      throw new PreflightHint('Migration history conflict at ' + number + ' in ' + group.table + '.' +
        (expected ? ' The release expects ' + expected + '.' : '') +
        ' Reconcile the project files with the ledger and preserve applied SQL.')
    }
    numbers.set(number, file)
  }
}

// A pending history can still hide a missing legacy table, a half-applied
// ALTER or a locally customized balance view that 0014 would replace.
function checkHistory(group, tables, rows) {
  const applied = tables.has(group.table) ? rows('SELECT name FROM ' + group.table + ' ORDER BY id').flat() : []
  const commerce = group.table === 'd1_migrations'
  if (!applied.length && (commerce || group.tables.some(name => tables.has(name)))) throw new Error('Missing history')
  if (!group.files.includes(commerce ? MIGRATION_0014 : MEDIA_INDEX_MIGRATION) ||
      group.files.some((file, i) => Number(file.slice(0, 4)) !== i + 1) ||
      applied.some(file => !group.files.includes(file))) throw new Error('Check migration numbers')
  const source = file => readFileSync(join(group.dir, file), 'utf8')
  const normalize = sql => sql.replace('IF NOT EXISTS ', '').replace(/\s+/g, ' ').trim()
  for (const file of applied) {
    for (const [, name] of source(file).matchAll(/CREATE TABLE IF NOT EXISTS (starter_\w+)\s*\(/gi)) {
      if (!tables.has(name)) throw new PreflightHint('Schema is missing table ' + name + '. Compare the applied migration with a verified backup.')
    }
  }
  if (commerce && POST_0008_CONTRACTS.some(contract => !applied.includes(contract.migration) &&
      contract.tables.some(table => tables.has(table)))) {
    throw new PreflightHint('Schema objects exist ahead of the Commerce history. Reconcile partial migrations before retrying.')
  }
  if (commerce && applied.includes(MIGRATION_0008)) {
    for (const table of ['starter_login_links', 'starter_email_verifications']) {
      const columns = rows("SELECT name FROM pragma_table_info('" + table + "')").flat()
      const done = applied.includes(REQUIRED_0012_SCHEMA_CONTRACT.migration)
      if (!columns.length || ['email_canon_hash', 'email_disposable'].some(name => columns.includes(name) !== done)) {
        throw new Error('Partial 0012')
      }
    }
    const view = applied.includes(MIGRATION_0014) ? MIGRATION_0014 : MIGRATION_0008
    const expected = source(view).match(/CREATE VIEW (?:IF NOT EXISTS )?starter_batch_balance AS[^;]+/i)?.[0]
    const actual = rows("SELECT sql FROM sqlite_schema WHERE type = 'view' AND name = 'starter_batch_balance'")[0]?.[0]
    if (!actual || !expected || normalize(actual) !== normalize(expected)) throw new Error('Unexpected balance view')
  }
  // IF NOT EXISTS would silently skip a same-name index with a different definition.
  const indexFile = commerce ? MIGRATION_0013 : MEDIA_INDEX_MIGRATION
  const indexes = new Map(rows("SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND sql IS NOT NULL"))
  for (const [definition, name] of source(indexFile).matchAll(/CREATE INDEX IF NOT EXISTS (starter_\w+)[^;]+/gi)) {
    const actual = indexes.get(name)
    if (applied.includes(indexFile) ? !actual || normalize(actual) !== normalize(definition) : actual) {
      throw new Error('Check index ownership and migration history')
    }
  }
  return { table: group.table, applied, pending: group.files.filter(name => !applied.includes(name)) }
}

const settlement = '0015_payment_settlement.sql'

// This release always requires both files, even when the ledger ends at 0014.
// Check the staged SQL before deriving the pending set from the directory.
function requireSettlementFiles() {
  const checker = new URL('./settlement-preflight.mjs', import.meta.url)
  const migration = new URL('./migrations/' + settlement, import.meta.url)
  const digest = file => {
    try {
      if (lstatSync(file).isFile()) return createHash('sha256').update(readFileSync(file)).digest('hex')
    } catch { /* Missing or unreadable release files must block the check. */ }
  }
  const expected = 'b4f825a210f787093e1802d534785982972acefd1bfbf33fee2ef2b8219fd36a'
  if (digest(checker) !== 'bf88edec6c7031a324e5cf6481edee5f5cbb6e9198c25667d0cedb4809c36d84' ||
      digest(migration) !== expected || digest(join('commerce/migrations', settlement)) !== expected) {
    throw new PreflightHint('Restore commerce/migrations/0015_payment_settlement.sql and commerce/settlement-preflight.mjs from the matching verified release. Do not edit or replay applied SQL.')
  }
  return checker
}

async function checkSettlement(checker, group, queryRows) {
  try {
    const { assertSettlementSchema } = await import(checker.href)
    assertSettlementSchema(queryRows, group.applied, group.pending)
  } catch {
    throw new PreflightHint('Verify the original 0015 schema, protection triggers and history against a trusted backup.')
  }
}

// Both entry points share the exact same read-only checks. Only sanitized
// hints cross the boundary, including when the caller supplied a cf reader.
export async function inspectCommerceTarget(target, resources, reader) {
  const { local, remote, origin, mode, media } = target
  const plan = { db: local ?? remote, origin, mode, resource: media }
  const options = { local: Boolean(local) }
  let failure = 'Check the upgraded project files and migration history.'
  try {
    const checker = requireSettlementFiles()
    const groups = await resources.histories(plan)
    let readFailed = false
    const cf = args => {
      const sql = args[args.indexOf('--sql') + 1]
      if (args[0] !== 'd1' || args[1] !== 'raw' || args[2] !== plan.db || !args.includes('--sql') ||
          !/^\s*(?:SELECT\s|WITH\s|PRAGMA table_info\(starter_payment_events\)$)/i.test(sql) || sql.includes(';')) {
        throw new Error('Unsupported preflight query')
      }
      let result
      try {
        result = reader.read(args)
        if (result?.length !== 1 || !result[0]?.success || !Array.isArray(result[0].results?.rows)) throw new Error()
      } catch (error) {
        readFailed = true
        failure = local ? 'Check the local SQLite schema and file permissions against a verified backup.'
          : 'D1 query failed. Verify DB_ID, profile read permissions and the database schema.'
        if (local && [11, 26].includes(error.errcode)) {
          failure = 'Invalid SQLite database or corrupt snapshot. Verify the file and its WAL against a trusted backup.'
        }
        throw new Error('Read failed')
      }
      // Diagnose the same marker read used by databaseStatus, without a second
      // query or including either the stored or supplied tenant values.
      if (sql === 'SELECT origin, mode FROM starter_environment WHERE slot = 1') {
        const rows = result[0].results.rows
        if (rows.length) {
          const [actualOrigin, actualMode] = Array.isArray(rows[0]) ? rows[0] : []
          if (rows.length !== 1 || !validOrigin(actualOrigin) || !['test', 'live'].includes(actualMode)) {
            throw new PreflightHint('Invalid starter_environment marker. Check the schema and slot 1 against a trusted backup.')
          }
          const mismatch = [actualOrigin !== origin && '--origin', actualMode !== mode && '--mode'].filter(Boolean)
          if (mismatch.length) {
            const fields = mismatch.map(flag => flag === '--origin' ? 'STARTER_COMMERCE_ORIGIN' : 'STARTER_COMMERCE_MODE')
            failure = 'Mismatch for ' + mismatch.join(' and ') + '. Check ' + fields.join(' and ') +
              ' against starter_environment at slot 1 in the intended database.'
          }
        }
      }
      // databaseStatus reads these ledgers only after verifying the marker.
      const group = groups.find(g => sql === 'SELECT name FROM ' + g.table + ' ORDER BY id')
      if (group) {
        const applied = result[0].results.rows.flat()
        checkNumbers(group, applied)
        if (applied.length === group.files.length) {
          const missing = group.tables.find(name => !tables.has(name))
          if (missing) throw new PreflightHint('Schema is missing table ' + missing + '. Check ' + group.table + ' against a verified backup.')
        }
      }
      return result
    }
    failure = 'Check the Commerce schema against the applied migrations and a verified backup.'
    const rows = sql => cf(['d1', 'raw', plan.db, ...(local ? ['--local'] : []), '--sql', sql])[0].results.rows
    const tables = new Set(rows("SELECT name FROM sqlite_schema WHERE type = 'table'").flat())
    if (tables.has('starter_owner_migrations') || tables.has('starter_media_owner_sessions') || tables.has('starter_media_owner_run')) {
      throw new PreflightHint('Keep the separate Owner history out of the Commerce database.')
    }
    const status = await resources.databaseStatus(cf, plan, options)
    if (readFailed) throw new Error('Read failed')
    const problems = []
    if (!status.schemaCompatible) {
      // These names are taken from the required contract, never from user rows.
      const missing = ['Tables', 'Columns', 'Views', 'Triggers'].flatMap(kind =>
        status['missing' + kind].map(name => 'missing ' + kind.slice(0, -1).toLowerCase() + ' ' + name))
      problems.push('Commerce schema is incomplete (' + missing.join(', ') + '). Verify the applied migrations and restore missing definitions from a trusted backup.')
    }
    // An empty jobs table still belongs to Media. Listing migrations can
    // leave an empty ledger in a Commerce-only database.
    if (!media && (tables.has('starter_media_jobs') || (tables.has('starter_media_migrations') &&
        rows('SELECT 1 FROM starter_media_migrations LIMIT 1').length))) {
      problems.push('Shared Media detected in this Commerce database. Include its migration history by running\n' + mediaCommand(target))
    }
    if (problems.length) throw new PreflightHint(problems.join('\n'))
    const histories = groups.map(group => checkHistory(group, tables, rows))
    await checkSettlement(checker, histories.find(group => group.table === 'd1_migrations'),
      (sql, params = []) => cf(['d1', 'raw', plan.db, ...(local ? ['--local'] : []), '--sql', sql,
        ...params.flatMap(value => ['--params', value])])[0].results.rows)
    resources.assertNoDuplicateAccountOwners(cf, plan, options)
    resources.assertCompatiblePaymentEventsSchema(cf, plan, options)
    resources.assertNoOverlappingActiveCharges(cf, plan, options)
    if (media && tables.has('starter_media_jobs') &&
        rows('SELECT 1 FROM starter_media_jobs WHERE NOT json_valid(details) LIMIT 1').length) {
      failure = 'Resolve invalid Media job JSON before building the Media indexes.'
      throw new Error('Invalid Media data')
    }
    return histories
  } catch (error) {
    // The shared assertions include account identifiers and remediation SQL.
    // Never echo their raw errors, database rows or cf output in CLI logs.
    if (error instanceof PreflightHint) failure = error.message
    if (error.message.startsWith('D1 is unmarked')) failure = 'Missing starter_environment marker. Check for slot 1 in the intended Commerce database. Do not initialize it.'
    if (error.message.startsWith('Keep Commerce and owner')) failure = 'Found an Owner marker table. Select the separate Commerce database.'
    if (error.message.startsWith('Unexpected D1 history') || ['Missing history', 'Check migration numbers'].includes(error.message)) {
      failure = 'Verify migration history and order against the original numbered files. Do not replay or edit applied SQL.'
    }
    if (error.message.startsWith('Duplicate account owners')) failure = 'Resolve duplicate account owners before migrating.'
    if (error.message.startsWith('Unsupported intermediate')) failure = 'Reconcile the starter_payment_events schema before migrating.'
    if (error.message.startsWith('Overlapping')) failure = 'Reconcile overlapping active charges before migrating.'
    if (error.message.startsWith('Check index')) failure = 'Check index ownership and migration history against the released SQL.'
    if (error.message.startsWith('Unexpected balance')) failure = 'Compare the balance view schema with the original before replacing it.'
    if (error.message.startsWith('Partial 0012')) failure = 'Reconcile the schema and history before applying 0012. Do not replay partial SQL.'
    throw new PreflightHint(failure)
  }
}

async function preflightCli() {
  let target
  try {
    target = parseTarget()
  } catch (error) {
    if (error instanceof PreflightHint) console.error(error.message)
    console.error(usage)
    process.exitCode = 1
    return
  }
  if (target['local-preview'] || target['local-port'] !== undefined) {
    const scratch = mkdtempSync(join(tmpdir(), 'commerce-locate-'))
    try {
      Object.assign(target, await localPreview(process.cwd(), target['local-port'], scratch))
      const { client } = await import('../scripts/cloudflare.mjs')
      const { discoverLocalShardFilename } = await import('../scripts/db-pull/shadow-builder.mjs')
      const cf = await client('offline')
      const cwd = process.cwd()
      try {
        process.chdir(scratch)
        const name = discoverLocalShardFilename(cf, target.localId, join(scratch, 'probe'))
        if (name !== basename(target.local)) throw new PreflightHint('Preview database ID and shard do not match.')
      } finally { process.chdir(cwd) }
    } catch (error) {
      console.error(error instanceof PreflightHint ? error.message : 'Check the stopped local preview and state directory.')
      process.exitCode = 1
      return
    } finally { rmSync(scratch, { recursive: true, force: true }) }
  }
  const { local, remote, profile, origin, mode } = target
  let failure = 'Check the upgraded project files and run from the project root.'
  let reader
  let scratch
  try {
    if (realpathSync('commerce/preflight.mjs') !== fileURLToPath(import.meta.url)) throw new Error('Wrong project')
    const resources = await import('../scripts/resources.mjs')
    scratch = mkdtempSync(join(tmpdir(), 'commerce-preflight-'))
    if (local) {
      failure = 'Check read access to the stopped SQLite database and its WAL, and space for a private temporary copy.'
      reader = await localReader(local, scratch)
    } else {
      failure = 'Check the installed project cf CLI and --profile configuration.'
      const { client, verifyProfile } = await import('../scripts/cloudflare.mjs')
      const cf = await client(profile)
      failure = 'Could not verify --profile. Check sign-in and single-account access without credential overrides.'
      verifyProfile(cf, profile)
      failure = 'Could not verify DB_ID. Check the D1 database UUID in Cloudflare and confirm profile read access.'
      resources.findDatabase(cf, undefined, remote)
      // Keep project configuration and .env files out of remote query discovery.
      reader = { read(args) {
        const cwd = process.cwd()
        try {
          process.chdir(scratch)
          return cf(args)
        } finally {
          process.chdir(cwd)
        }
      } }
    }
    const histories = await inspectCommerceTarget(target, resources, reader)
    console.log(JSON.stringify({ target: local ? { local } : { remote, profile }, origin, mode, histories,
      result: histories.some(h => h.pending.length) ? 'Ready to apply pending migrations after backup' : 'No pending migrations',
    }, null, 2))
  } catch (error) {
    if (error instanceof PreflightHint) failure = error.message
    console.error('Preflight blocked. ' + failure)
    process.exitCode = 1
  } finally {
    reader?.close?.()
    if (scratch) rmSync(scratch, { recursive: true, force: true })
  }
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  preflightCli().catch(() => {
    console.error('Preflight failed. Check local file access and temporary storage.')
    process.exitCode = 1
  })
}
