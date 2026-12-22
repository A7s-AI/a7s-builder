import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadChangesets } from './release/changeset.mjs'
import { renderUpgradingSection } from './release/changelog.mjs'
import { selectUpgradingEntries } from './upgrade.mjs'

test('the Commerce preflight link reaches both upgrade plans and the manual handoff', async () => {
  const guide = await readFile(new URL('../UPGRADING.md', import.meta.url), 'utf8')
  const entry = text => selectUpgradingEntries(text, '1.4.3', '1.5.0').find(item => item.version === '1.5.0')
  const release = entry(guide) ?? entry(renderUpgradingSection({
    version: '1.5.0',
    date: '2026-12-22',
    changesets: await loadChangesets(fileURLToPath(new URL('../.changesets/', import.meta.url))),
  }) ?? '')
  // The plan exposes only the first action, even when multiple cards have upgrade notes.
  assert.ok(release?.summary.includes('](#commerce-migration-preflight)'))
  assert.ok(release.body.split('**Manual handoff**')[1]?.includes('](#commerce-migration-preflight)'))
})
