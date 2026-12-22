import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { applyLocalMarketingMigrations } from '../local.mjs'

test('local Commerce preview applies optional waitlist migrations with isolated bookkeeping and verifies replay', async t => {
  const root = await mkdtemp(join(tmpdir(), 'commerce-local-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const calls: unknown[][] = []
  const d1 = (...args: unknown[]) => {
    calls.push(args)
    return calls.length === 1 ? [{ name: '0001_waitlist.sql' }] : []
  }
  applyLocalMarketingMigrations(d1, root)
  assert.deepEqual(calls, [])
  await mkdir(join(root, 'marketing/migrations'), { recursive: true })
  await writeFile(join(root, 'marketing/migrations/0001_waitlist.sql'), 'SELECT 1;')
  applyLocalMarketingMigrations(d1, root)
  const apply = [['migrations', 'apply'], ['--dir', 'marketing/migrations', '--table', 'starter_marketing_migrations'], true]
  assert.deepEqual(calls, [apply, apply])
  assert.throws(() => applyLocalMarketingMigrations(() => [{ name: 'pending' }], root), /replay/)
})
