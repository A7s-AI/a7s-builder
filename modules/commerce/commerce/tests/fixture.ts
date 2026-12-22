import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { digest, type Database, type SqlValue } from '../../src/commerce/db.ts'
import type { BillingEnv, Product } from '../../src/commerce/billing.ts'

export const origin = 'https://starter.example.test'

const directory = new URL('../migrations/', import.meta.url)
export const commerceMigrations = readdirSync(directory).filter(file => file.endsWith('.sql')).sort()
const migrations = commerceMigrations.map(file => readFileSync(new URL(file, directory), 'utf8'))

export function applyMediaMigrations(sqlite: DatabaseSync) {
  const media = new URL('../../media/migrations/', import.meta.url)
  for (const file of readdirSync(media).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(file, media), 'utf8'))
  }
}

const BATCH_QUERY_KIND = Symbol('batchQueryKind')

function returnsRowsSql(query: string): boolean {
  const normalized = query.trimStart().toUpperCase()
  return (
    normalized.startsWith('SELECT') ||
    normalized.startsWith('WITH') ||
    normalized.startsWith('PRAGMA') ||
    /\bRETURNING\b/.test(normalized)
  )
}

export function fixture({ beforeResources = false } = {}) {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  // The first six scripts support replay. All subsequent migrations run once in order.
  const repeatable = migrations.slice(0, beforeResources ? 4 : 6)
  for (const migration of repeatable) sqlite.exec(migration)
  for (const migration of repeatable) sqlite.exec(migration)
  if (!beforeResources) for (const migration of migrations.slice(6)) sqlite.exec(migration)
  sqlite.prepare("INSERT INTO starter_environment VALUES (1, ?, 'test')").run(origin)
  let transaction = Promise.resolve()
  const db: Database = {
    prepare(query) {
      const isRead = returnsRowsSql(query)
      return {
        bind(...values: SqlValue[]) {
          const statement = sqlite.prepare(query)
          const bound = {
            bind: () => { throw new Error('already_bound') },
            first: async <T>() => (statement.get(...values) ?? null) as T | null,
            all: async <T>() => ({ results: statement.all(...values) as T[] }),
            run: async () => ({ meta: { changes: Number(statement.run(...values).changes) } }),
            [BATCH_QUERY_KIND]: isRead ? 'read' : 'write',
          }
          return bound
        },
        first: async () => { throw new Error('not_bound') },
        all: async () => { throw new Error('not_bound') },
        run: async () => { throw new Error('not_bound') },
      }
    },
    batch(statements) {
      const result = transaction.then(async () => {
        sqlite.exec('BEGIN')
        try {
          const results = []
          for (const statement of statements) {
            const kind = (statement as unknown as Record<symbol, unknown>)[BATCH_QUERY_KIND]
            if (kind === 'read') {
              const allRes = await statement.all()
              results.push({ results: allRes.results, meta: { changes: 0 } })
            } else {
              const runRes = await statement.run()
              results.push({ results: [], meta: runRes.meta })
            }
          }
          sqlite.exec('COMMIT')
          return results
        } catch (error) {
          sqlite.exec('ROLLBACK')
          throw error
        }
      })
      transaction = result.then(() => undefined, () => undefined)
      return result
    },
  }
  const passwordless: { to?: string; text: string; subject: string; html?: string }[] = []
  const env: BillingEnv = {
    COMMERCE_DB: db, COMMERCE_MODE: 'test', DEMO_MODE: 'false', COMMERCE_ORIGIN: origin,
    COMMERCE_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(), COMMERCE_TEAMS: 'true', COMMERCE_AGENT: 'true',
    COMMERCE_EMAIL_FROM: 'login@example.test',
    COMMERCE_EMAIL: { async send({ to, text, subject, html }) { passwordless.push({ to, text, subject, html }) } },
  }
  return { sqlite, db, env, passwordless }
}

export const request = (path: string, form?: object, cookie?: string, scope?: string) =>
  new Request(origin + '/api/commerce/' + path, {
    method: form ? 'POST' : 'GET',
    headers: {
      Origin: origin, ...(form ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...(scope ? { 'X-Account-Scope': scope } : {}),
    },
    body: form ? JSON.stringify(form) : undefined,
  })

export async function seedIdentity(sqlite: DatabaseSync, suffix: string) {
  const userId = `user-${suffix}`
  const accountId = crypto.randomUUID()
  const direct = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
  const credential = await digest(direct)
  const columns = (sqlite.prepare('PRAGMA table_info(starter_users)').all() as { name: string }[]).map(col => col.name)
  if (columns.includes('email_verified')) {
    sqlite.prepare('INSERT INTO starter_users(id, login_hash, email_verified) VALUES (?, ?, 1)').run(userId, `hash-${suffix}`)
  } else {
    sqlite.prepare('INSERT INTO starter_users(id, login_hash) VALUES (?, ?)').run(userId, `hash-${suffix}`)
  }
  sqlite.prepare("INSERT INTO starter_accounts VALUES (?, 'personal', ?)").run(accountId, userId)
  sqlite.prepare("INSERT INTO starter_members VALUES (?, ?, 'owner')").run(accountId, userId)
  sqlite.prepare('INSERT INTO starter_sessions VALUES (?, ?, ?, 0, unixepoch() + 3600)').run(credential, userId, accountId)
  return {
    context: { userId, accountId, credential, scopeVersion: 0, kind: 'personal' as const, role: 'owner' as const, source: 'session' as const },
    cookie: `starter_account=${direct}`,
  }
}

export function setting(overrides: Partial<Product> = {}): Product {
  return { sku: 'pack', kind: 'pack', amount: 1000, currency: 'USD', units: 100,
    refs: { stripe: 'price_pack', dodo: 'pdt_pack', waffo: 'PROD_pack' }, ...overrides }
}
