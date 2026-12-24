import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseFrontmatter } from './gfm-markdown.mjs'
import { compareSemver, parseSemver } from '../release/semver.mjs'
import { TRUSTED_RELEASE_TREES } from '../upgrade-files.mjs'

const VERSION_TAG_RE = /^v(\d+\.\d+\.\d+)$/

export function parseVersionTag(raw) {
  if (typeof raw !== 'string') return null
  const match = VERSION_TAG_RE.exec(raw.trim())
  if (!match) return null
  return { raw: match[0], version: match[1], parsed: parseSemver(match[1]) }
}

/** Versions named by CHANGELOG.md headings and package.json, newest first. */
export function listKnownVersions(repoRoot) {
  const versions = new Set()
  const changelogPath = join(repoRoot, 'CHANGELOG.md')
  if (existsSync(changelogPath)) {
    for (const match of readFileSync(changelogPath, 'utf8').matchAll(/^##\s+\[?v?(\d+\.\d+\.\d+)\]?(?=\s|$)/gm)) versions.add(match[1])
  }
  try {
    const version = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).version
    if (typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version.trim())) versions.add(version.trim())
  } catch {
    // Missing or unreadable package.json: rely on CHANGELOG.md alone.
  }
  return [...versions].sort((a, b) => compareSemver(b, a))
}

function runGit(repoRoot, args) {
  try {
    return execFileSync('git', ['-C', repoRoot, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 16 * 1024 * 1024,
    })
  } catch {
    return null
  }
}

export function resolveBaseReleaseCommit(repoRoot, lastReleasedVer) {
  if (!lastReleasedVer || !existsSync(join(repoRoot, '.git'))) return null

  const byTag = runGit(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/tags/v${lastReleasedVer}^{commit}`])
  if (byTag && /^[a-f0-9]{40}$/.test(byTag.trim())) {
    return byTag.trim()
  }

  const expectedTree = TRUSTED_RELEASE_TREES.get(lastReleasedVer)
  if (expectedTree) {
    const log = runGit(repoRoot, ['log', '--format=%H %T', '-n', '200'])
    if (log) {
      for (const line of log.split(/\r?\n/)) {
        const [commit, tree] = line.trim().split(/\s+/)
        if (commit && tree === expectedTree) return commit
      }
    }
  }
  return null
}

function normalizeBody(markdown) {
  return parseFrontmatter(String(markdown ?? '')).body.replace(/\r\n?/g, '\n').trim()
}

/**
 * Audits frontmatter `updated` versions across all module guides:
 * 1. Always validates static SemVer syntax and `updated >= since`.
 * 2. When the previous release commit is present in git history, compares each locale's
 *    stripped Markdown body against that release. Any module whose body changed in any
 *    locale must bump `updated` above `lastReleasedVer`, while untouched historical
 *    modules may remain at their actual historical version with zero false positives.
 */
export function auditDocsUpdatedVersions({ repoRoot, parsedModules, locales }) {
  const errors = []

  for (const mod of parsedModules) {
    const sinceTag = parseVersionTag(mod.base?.since)
    const updatedTag = parseVersionTag(mod.base?.updated)
    if (!sinceTag) {
      errors.push(`[docs-version] docs/modules/${mod.dirName}/en.md has invalid "since" version: ${JSON.stringify(mod.base?.since)}`)
      continue
    }
    if (!updatedTag) {
      errors.push(`[docs-version] docs/modules/${mod.dirName}/en.md has invalid "updated" version: ${JSON.stringify(mod.base?.updated)}`)
      continue
    }
    if (compareSemver(updatedTag.version, sinceTag.version) < 0) {
      errors.push(`[docs-version] docs/modules/${mod.dirName}/en.md "updated" (${updatedTag.raw}) cannot be older than "since" (${sinceTag.raw})`)
    }
  }

  // While a release is being prepared, its version is already written down but has no tag yet.
  // Compare with the newest version that was really released.
  let lastReleasedVer = null
  let baseCommit = null
  for (const version of listKnownVersions(repoRoot)) {
    baseCommit = resolveBaseReleaseCommit(repoRoot, version)
    if (baseCommit) {
      lastReleasedVer = version
      break
    }
  }
  if (!baseCommit) {
    return { errors, checkedHistory: false, baseCommit: null, lastReleasedVer: null }
  }

  for (const mod of parsedModules) {
    const updatedTag = parseVersionTag(mod.base?.updated)
    if (!updatedTag) continue

    const changedLocales = []
    for (const lang of locales) {
      const relPath = `docs/modules/${mod.dirName}/${lang}.md`
      const absPath = join(repoRoot, relPath)
      if (!existsSync(absPath)) continue
      const currentBody = normalizeBody(readFileSync(absPath, 'utf8'))
      const baseRaw = runGit(repoRoot, ['show', `${baseCommit}:${relPath}`])
      if (baseRaw === null) {
        changedLocales.push(lang)
        continue
      }
      if (currentBody !== normalizeBody(baseRaw)) {
        changedLocales.push(lang)
      }
    }

    if (changedLocales.length > 0 && compareSemver(updatedTag.version, lastReleasedVer) <= 0) {
      errors.push(
        `[docs-version] docs/modules/${mod.dirName} body changed since v${lastReleasedVer} (changed locales: ${changedLocales.join(', ')}) ` +
          `but frontmatter "updated" is still ${updatedTag.raw}; bump all ${locales.length} locales above v${lastReleasedVer}.`,
      )
    }
  }

  return { errors, checkedHistory: true, baseCommit, lastReleasedVer }
}
