import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  assertBuilder,
  blobId,
  blobs,
  checkPath,
  GENERATED_EXEMPT_FILES,
  inspectGitWorktree,
  install,
  metadataChanges,
  requireClean,
  requireTracked,
  trustedRelease,
} from './upgrade-files.mjs'
import { CROSS_PLATFORM_APPLY_COMMAND } from '../template/src/admin/updates.ts'
import {
  buildConfirmationState,
  inspectMerges,
  loadAutoMergeState,
  loadUpgradeSessionState,
  LOCKFILE_REFRESH_TIMEOUT_MS,
  saveAutoMergeState,
  saveReviews,
  saveUpgradeSessionState,
  tryAutoRefreshLockfile,
} from './upgrade-merge.mjs'
import {
  appendBackupJournal,
  backupFiles,
  cleanListedTempFiles,
  command,
  findIncompleteBackups,
  formatRestoreBackupHint,
  formatRestoreVersionGuidance,
  inspectTargetDatabaseMigrationStatus,
  loadVerifiedBackup,
  markBackupCompleted,
  preserveManualEditsCopy,
  previewMerges,
  restoreFiles,
  saveUpgradeReport,
} from './upgrade-recovery.mjs'
import { checkCommerceMigrationPairing, planSharedBaseUpgrades } from './base-upgrade.mjs'
import { assertSupportedNodeVersion } from './lib/cli-guard.mjs'
import { needsStudioRoute, stripStudioFromRouteTree } from './lib/studio-route.mjs'
import { combinedEntry, combinedFile, configureMediaTypes, configureModules } from './media-install.mjs'
import { configureProjectChecks, syncModuleLock } from './project-checks.mjs'
import { compareSemver, parseSemver } from './release/semver.mjs'

export const EXIT_NOT_CHECKED_YET = 3
export const MIN_SUPPORTED_UPGRADE_VERSION = '1.1.4'
export const INSTALL_DEPENDENCIES_TIMEOUT_MS = 15 * 60 * 1000
export const TYPECHECK_TIMEOUT_MS = 15 * 60 * 1000

const DEFAULT_ROOT = fileURLToPath(new URL('../', import.meta.url))
const SUPPORTED_GENERATORS = new Set(['a7s-builder', 'a7s-starter'])
const ALLOWED_DOT_DIRS = new Set(['.github', '.agents', '.claude'])
const RENDER_ONLY_FILES = new Set([
  'media/render.py',
  'media/Dockerfile',
  'media/.dockerignore',
  'tests/media/render_test.py',
])
// Exact stock TanStack outputs after route generation and build. Never trust
// a generated header alone or run a target project's code to identify it.
const GENERATED_ROUTE_TREES = new Set([
  // Base
  '9fc870406472a60a3d7bf53f411d16d8bae66720dd70c291cb7f99eb52bc6d4b',
  // Media
  '1167d21e849c11c3de1c4287b91b8dcfa803c24794fdeab8108025d597c2713a',
  '35916873d2506561dac05dfb9b21a3e4fe0f786a0a5f911182a7ec1583ccefb5',
  // Commerce
  'bd31cce96d0629499e5577198120eac0d88bacd669e7a1c2a5d12014d523be47',
  'e4eba3872f376484f86883a826d4114f93955ef08e7f3d1691e4ad7414f81fc1',
  // Media + Commerce
  'dd52a229b99336961992c96ae00cc7c613f2bea70216ed4c8dee7593ed5cd42c',
  'ab0e5b43a474c69b0b0488279a899ebdc2bdeaeff0549eb33ec75c2bd43005f2',
  // Marketing
  'e4566e534b246de751f5c30a5fe500280d99d307c4632201c411906eb780764f',
  '6226ae9d37f35a8c183e16cad1c48773626b03e253ef3985d3d1aafa48e56116',
  // Media + Marketing
  '8a94b7255451ba3c5fa555fb5888b6a63999fa6950fbef3c8904afc4ecd124b2',
  '081268e560d8c8d97b31757d4459014196d4c8c8452dfccc486c170b8f41fa50',
  // Commerce + Marketing
  '1c1c421c758b8b6fa581d541d1427ce3c5e9f1a6f4173669505097217c1cbd23',
  'a928c34318aa126f6774e31d37f83cb464329282e0495c31ab89c3dfa9b0afd4',
  // Media + Commerce + Marketing
  'd008a217c48bf28e2388c97ffa6d33ce5d0ac214656d79d6998010750e957f03',
  '6a2d2cec40db67c2e57c0d883373841c5e6e9a69aeea899c706ef984a7d8f37e',
])
const ACCOUNT_CUSTOM = 'src/commerce/account-custom.tsx'
const USER_OWNED_PATHS = new Set([
  'product.config.json',
  'site.config.json',
  'public/favicon.svg',
  'DESIGN.md',
  'src/styles/design-tokens.css',
  'src/routes/index.tsx',
  'src/legal/content.ts',
  ACCOUNT_CUSTOM,
  'README.md',
  'README.zh-CN.md',
  'LICENSE',
])
// The JPEG is identical across v1.0.0–v1.4.2. Responsive posters first shipped in v1.4.2.
const RELEASED_JPEG = 'd5773862d4827691c691d35aff8aef20971cf6e72eef601057bf27b24760edcc'
const RELEASED_WEBP = new Map([
  [640, '6aec08836a3a45e080cad0e7195b3aa5fa7188ce862b44b95f2cba0b8852f8c0'],
  [960, '2aedee3b00246dd9bdcc9dca98110f4ef60cc4e96ea162326e6b509c6f58194f'],
  [1280, '13aaa55c50194be6efb068590ae40079ab6af59d24bb476d7b5dd7e302bd0196'],
])
const posterPath = width => `/sample/poster-${width}.webp`
const MARKETING_POSTERS = new Set([...RELEASED_WEBP.keys()].map(width => 'public' + posterPath(width)))
export const marketingPosterFiles = ['poster.jpg', ...Array.from(MARKETING_POSTERS, file => posix.basename(file))]
const HERO = 'src/blocks/hero.tsx'
const HERO_TEST = 'tests/marketing/navigation.spec.ts'
const CREATE_IF_MISSING_USER_OWNED = new Set([
  'product.config.json',
  'src/styles/design-tokens.css',
  ACCOUNT_CUSTOM,
  ...MARKETING_POSTERS,
])
const USER_OWNED_PREFIXES = [
  'public/sample/',
  'app-migrations/',
  'src/routes/app/',
  'src/marketing/content/',
  'src/marketing/locales/',
]

async function safeLstat(filePath) {
  try {
    return await lstat(filePath)
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    throw error
  }
}

async function posterKind(target, path, releasedHash) {
  await checkPath(target, path)
  const file = join(target, path)
  const stat = await safeLstat(file)
  if (!stat) return 'missing'
  if (!stat.isFile()) throw new Error(`Expected a regular file: ${path}`)
  return createHash('sha256').update(await readFile(file)).digest('hex') === releasedHash ? 'stock' : 'custom'
}

export async function inspectMarketingPosters(target) {
  const custom = []
  let stock = 0
  for (const [width, hash] of RELEASED_WEBP) {
    const kind = await posterKind(target, 'public' + posterPath(width), hash)
    if (kind === 'custom') custom.push(width)
    if (kind === 'stock') stock++
  }
  const jpeg = await posterKind(target, 'public/sample/poster.jpg', RELEASED_JPEG)
  return posterPolicy(jpeg, custom, stock)
}

function posterPolicy(jpeg, custom, stock) {
  if (!custom.length && jpeg !== 'custom') return null

  // A browser can pick any width. Never mix an owner's artwork with sample candidates.
  const src = jpeg === 'custom' ? '/sample/poster.jpg' : posterPath(custom.at(-1))
  const srcSet = custom.map(width => `${posterPath(width)} ${width}w`).join(', ')
  const warning = stock === RELEASED_WEBP.size
    ? 'An existing default hero shows the official WebP samples instead of your JPEG. Keep that selection unless you choose to switch back. '
    : stock ? 'The default hero can select an official WebP at some widths. ' : ''
  const note = 'Keeping custom posters. Check the hero image currentSrc on /landing at mobile and desktop sizes. ' +
    warning + `Create or merge ${HERO} from the marketing module, preserving custom edits. ` +
    `To show your artwork, set src="${src}" and ` +
    (srcSet
      ? `use only srcSet="${srcSet}". Keep sizes. On error remove srcSet once to fall back to src without retrying. `
      : 'remove srcSet and sizes so the browser loads the JPEG directly. ') +
    `Use the same src for any video poster. Adjust the image selector and expected URL in ${HERO_TEST} accordingly. ` +
    'Keep all existing files. For responsive images, export your original locally to a separate directory at 640, 960 and 1280 pixels wide ' +
    'as poster-<width>.webp, verify each image, then install only missing sizes and reference only your own files.'
  return { src, srcSet, widths: custom, note, complete: custom.length === RELEASED_WEBP.size }
}

async function filesUnder(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      ((entry.name.startsWith('.') && !ALLOWED_DOT_DIRS.has(entry.name)) ||
        ['node_modules', 'dist', 'test-results', 'playwright-report', '__pycache__'].includes(entry.name))
    ) {
      continue
    }
    if (
      entry.name === '.DS_Store' ||
      (entry.name.startsWith('.dev.vars') && entry.name !== '.dev.vars.example') ||
      entry.name.startsWith('.env') ||
      entry.name.endsWith('.secrets.json')
    ) {
      continue
    }
    const relative = posix.join(prefix, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await filesUnder(join(directory, entry.name), relative)))
    } else if (entry.isFile()) {
      files.push(relative)
    }
  }
  return files.sort()
}

// Reproduce the generated file from filenames only. No project config,
// route code, virtual route modules or project dependencies run here.
async function regeneratedTree(target, root, current, notes) {
  const scratch = await mkdtemp(join(tmpdir(), 'builder-routes-'))
  try {
    let tools = join(root, 'template')
    const dependency = 'node_modules/@tanstack/router-generator/package.json'
    const pin = JSON.parse(await readFile(join(tools, 'package.json'))).devDependencies['@tanstack/router-generator']
    if (!await safeLstat(join(tools, dependency))) {
      // Old download commands remove their checkout as soon as the plan
      // finishes. Prepare only trusted tools in a disposable directory.
      if (!hasOfficialOrigin(root) || historyGit(root, ['rev-parse', '--is-shallow-repository']) !== 'true') {
        throw new Error('Missing trusted generator')
      }
      const tracked = await assertBuilder(root)
      tools = join(scratch, 'tools')
      await mkdir(join(tools, 'scripts'), { recursive: true })
      for (const name of ['package.json', 'pnpm-lock.yaml', 'scripts/generate-routes.mjs']) {
        const bytes = await readFile(join(root, 'template', name))
        if (blobId(bytes) !== tracked.get('template/' + name)) throw new Error('Unverified dependency input')
        await writeFile(join(tools, name), bytes, { flag: 'wx' })
      }
      const installArgs = ['install', '--ignore-scripts', '--frozen-lockfile']
      const windows = process.platform === 'win32'
      execFileSync(windows ? 'cmd.exe' : 'pnpm', windows ? ['/d', '/c', 'pnpm', ...installArgs] : installArgs,
        { cwd: tools, stdio: 'ignore', timeout: 120_000 })
    }
    if (JSON.parse(await readFile(join(tools, dependency))).version !== pin) throw new Error('Unexpected router generator')
    // A just-staged release may have added routes after the last build.
    // Reproduce precisely the imported subset, still requiring real files.
    const imports = new Set(Array.from(current.toString('utf8').matchAll(
      /^import \{ Route as \w+ \} from '\.\/routes\/([^'\n]+)'$/gm,
    ), match => match[1]))
    for (const file of await filesUnder(join(target, 'src/routes'))) {
      if (!/\.[jt]sx?$/.test(file) || !imports.has(file.replace(/\.[jt]sx?$/, ''))) continue
      if (file.split('/').some(part => part.startsWith('__virtual.'))) return false
      const path = join(scratch, 'src/routes', file)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, '', { flag: 'wx' })
    }
    execFileSync(process.execPath, [join(tools, 'scripts/generate-routes.mjs')], {
      cwd: scratch, stdio: 'ignore', timeout: 15_000,
    })
    const generated = await readFile(join(scratch, 'src/routeTree.gen.ts'))
    const footer = Buffer.from(`
import type { getRouter } from './router.tsx'
import type { createStart } from '@tanstack/react-start'
declare module '@tanstack/react-start' {
  interface Register {
    ssr: true
    router: Awaited<ReturnType<typeof getRouter>>
  }
}
`)
    return current.equals(generated) || current.equals(Buffer.concat([generated, footer]))
  } catch {
    notes.push('Could not reproduce src/routeTree.gen.ts. Install the pinned Builder template tools and review before merging.')
    return false
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

function currentBuilderRevision(repoRoot) {
  try {
    return execFileSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return 'archive'
  }
}

const KNOWN_RELEASE_COMMITS = {
  '1.0.5': 'a730565',
  '1.0.6': '028afaf',
  '1.0.7': 'c01e6bc',
  '1.0.8': 'd0f5599',
  '1.0.9': '68d4c0c',
  '1.0.10': 'c621793',
  '1.0.11': 'aa6c11a',
  '1.0.12': 'abbdcee',
  '1.1.0': 'f9f4842',
  '1.1.1': '8fe5490',
  '1.1.2': '8069fc8',
  '1.1.3': 'a4aa4dc',
  '1.1.4': 'b4df3da',
  '1.2.0': 'fc3a397',
}

const PUBLIC_REPO = 'https://github.com/A7s-AI/a7s-builder'
const PUBLIC_BUILDER = PUBLIC_REPO + '.git'
const OFFICIAL_ORIGINS = new Set([PUBLIC_REPO, PUBLIC_REPO + '/', PUBLIC_BUILDER, PUBLIC_BUILDER + '/'])

function historyGit(repoRoot, args, timeout = 10_000) {
  return execFileSync('git', ['-C', repoRoot, '--no-replace-objects', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' },
    timeout,
  }).replace(/\r?\n$/, '')
}

function hasOfficialOrigin(repoRoot) {
  // Check both the configured clone URL and Git's effective URLs after insteadOf rewrites.
  const origin = historyGit(repoRoot, ['config', '--get-all', 'remote.origin.url'])
  return OFFICIAL_ORIGINS.has(origin) &&
    historyGit(repoRoot, ['remote', 'get-url', 'origin']) === origin &&
    historyGit(repoRoot, ['ls-remote', '--get-url', PUBLIC_BUILDER]) === PUBLIC_BUILDER
}

function localRelease(repoRoot, ref, version) {
  try {
    const sha = historyGit(repoRoot, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
    const marker = JSON.parse(historyGit(repoRoot, ['show', `${sha}:template/starter.json`]))
    return marker.version === version && SUPPORTED_GENERATORS.has(marker.generator) ? sha : null
  } catch {
    return null
  }
}

async function resolveHistoricalCommit(repoRoot, starterMeta, fromVersion, notes) {
  const source = typeof starterMeta.source === 'string' ? starterMeta.source.trim() : ''
  const tag = `refs/tags/v${fromVersion}`
  const candidates = []
  if (/^[0-9a-f]{7,40}$/i.test(source)) candidates.push(source)
  if (/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(fromVersion)) {
    candidates.push(tag)
    if (Object.hasOwn(KNOWN_RELEASE_COMMITS, fromVersion)) candidates.push(KNOWN_RELEASE_COMMITS[fromVersion])
  }
  for (const ref of candidates) {
    const sha = localRelease(repoRoot, ref, fromVersion)
    if (sha) return sha
  }

  // Never send a project-supplied SHA to a remote. Resolve just the published
  // release tag (including annotated tags) on the official HTTPS endpoint.
  let reason = 'local release history is missing'
  try {
    const releases = await readFile(join(repoRoot, 'CHANGELOG.md'), 'utf8')
    if (starterMeta.version === fromVersion && /^\d+\.\d+\.\d+$/.test(fromVersion) &&
        releases.split(/\r?\n/).includes(`## v${fromVersion}`) &&
        historyGit(repoRoot, ['rev-parse', '--is-shallow-repository']) === 'true' &&
        hasOfficialOrigin(repoRoot)) {
      reason = 'the official release could not be fetched or verified'
      const opts = ['-c', 'http.followRedirects=false']
      const peeled = tag + '^{}'
      const listing = historyGit(repoRoot, [...opts, 'ls-remote', '--tags', PUBLIC_BUILDER, tag, peeled], 15_000)
      const refs = new Map(listing.split('\n').map(line => line.split('\t').reverse()))
      const sha = refs.get(peeled) ?? refs.get(tag)
      if (/^[0-9a-f]{40}$/.test(sha)) {
        if (localRelease(repoRoot, sha, fromVersion) === sha) return sha
        historyGit(repoRoot, [...opts, 'fetch', '--depth=1', '--no-tags', '--no-recurse-submodules',
          '--no-write-fetch-head', '--no-auto-maintenance', PUBLIC_BUILDER, sha], 90_000)
        if (localRelease(repoRoot, sha, fromVersion) === sha) return sha
      }
    }
  } catch {
    // No repository, unavailable network or missing objects: keep the conservative plan.
  }
  notes.unshift(`Could not compare v${fromVersion} because ${reason}. Unchanged files may appear in needsAgentMerge. ` +
    `Run git clone ${PUBLIC_BUILDER} a7s-builder-history and rerun upgrade:starter --plan from that checkout.`)
  return null
}

function buildHistoricalRepoPathMap(repoRoot, baseCommit, installedModules) {
  const pathMap = new Map()
  if (!baseCommit) return pathMap
  let treeSet
  try { treeSet = blobs(repoRoot, baseCommit) }
  catch { return pathMap }
  const addPrefix = prefix => {
    for (const [full, oid] of treeSet) {
      if (full.startsWith(prefix)) {
        pathMap.set(full.slice(prefix.length), oid)
      }
    }
  }
  addPrefix('template/')
  if (installedModules.includes('commerce')) addPrefix('modules/commerce/')
  if (installedModules.includes('marketing')) addPrefix('modules/marketing/')
  if (installedModules.includes('sandbox')) addPrefix('modules/sandbox/')
  return pathMap
}

function readHistoricalGitFile(repoRoot, baseCommit, repoPath) {
  try {
    return execFileSync('git', ['-C', repoRoot, '--no-replace-objects', 'show', `${baseCommit}:${repoPath}`], {
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
      maxBuffer: 16 * 1024 * 1024,
    })
  } catch {
    return null
  }
}

// Rebuild the generated manifest and lockfile from release data only. Never
// import scripts from the old tree or the target to establish provenance.
async function composedBlobs(root, revision, modules, meta, paths, composed) {
  const record = (file, content) => {
    const bytes = Buffer.from(content)
    composed.set(file, bytes)
    paths.set(file, blobId(bytes))
  }
  const commerce = modules.includes('commerce')
  const media = modules.includes('media')
  const marketing = modules.includes('marketing')
  const sandbox = modules.includes('sandbox')
  const input = file => readHistoricalGitFile(root, revision, 'template/' + file)?.toString('utf8')
  const installer = commerce ? await import('./commerce-install.mjs') : null
  const config = configureModules(input('cloudflare.config.ts'), { commerce, media }, installer?.configureCommerce)
  record('cloudflare.config.ts', config)
  const tsconfig = input('tsconfig.json')
  const types = commerce ? installer.addCommerceTypes(tsconfig) : media ? configureMediaTypes(tsconfig) : tsconfig
  record('tsconfig.json', types)
  const manifest = JSON.parse(input('package.json'))
  manifest.name = meta.name
  if (!commerce) {
    for (const key in manifest.scripts) if (key.startsWith('test:e2e:commerce')) delete manifest.scripts[key]
  }
  let content = JSON.stringify(manifest, null, 2) + '\n'
  if (commerce) {
    const { addCommerceDependency, mountCommerceNavigation } = installer
    content = addCommerceDependency(content)
    record('src/routes/__root.tsx', mountCommerceNavigation(input('src/routes/__root.tsx')))
  }
  if (commerce || media || marketing || sandbox) {
    const configured = JSON.parse(configureProjectChecks(content, { commerce, media, marketing, sandbox }))
    if (!manifest.scripts['budget:check']) delete configured.scripts['budget:check']
    if (!manifest.scripts['first-draft:check']) delete configured.scripts['first-draft:check']
    if (!manifest.scripts['wish:card']) delete configured.scripts['wish:card']
    for (const key of ['test:marketing', 'test:sandbox', 'test:media']) {
      if (manifest.scripts['test:core']?.includes('--experimental-transform-types') && !manifest.scripts[key] && configured.scripts[key]) {
        configured.scripts[key] = configured.scripts[key].replace('node --import', 'node --experimental-transform-types --import')
      }
    }
    content = JSON.stringify(configured, null, 2) + '\n'
  }
  record('package.json', content)
  if (commerce || media) {
    const lock = syncModuleLock(input('pnpm-lock.yaml'), JSON.parse(content), { commerce })
    record('pnpm-lock.yaml', lock)
  }
  if (media) {
    const mediaRoute = readHistoricalGitFile(root, revision, 'template/media/route.tsx.template')
    if (mediaRoute) record('src/routes/media.tsx', mediaRoute)
  }
}

function isUserOwnedPath(relativePath) {
  if (USER_OWNED_PATHS.has(relativePath)) return true
  return USER_OWNED_PREFIXES.some(prefix => relativePath.startsWith(prefix))
}

/**
 * Parses `UPGRADING.md` headings and extracts entries strictly newer than `fromVersion`
 * up to `toVersion`, ordered oldest-to-newest so an agent can apply them sequentially.
 */
export function selectUpgradingEntries(upgradingMarkdown, fromVersion, toVersion) {
  const from = parseSemver(fromVersion, { allowPrerelease: true })
  const to = parseSemver(toVersion, { allowPrerelease: true })
  const normalized = upgradingMarkdown.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')

  const sections = []
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^##\s+(v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?:\s+[–-]\s+(v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?))?\s*$/)
    if (!match) continue
    const startTag = match[1]
    const endTag = match[2] ?? match[1]
    sections.push({
      heading: lines[i].slice(3).trim(),
      upperVersion: parseSemver(endTag, { allowPrerelease: true }),
      lowerVersion: parseSemver(startTag, { allowPrerelease: true }),
      lineIndex: i,
    })
  }

  const matched = []
  for (let i = 0; i < sections.length; i += 1) {
    const sec = sections[i]
    if (compareSemver(sec.upperVersion, from) <= 0) continue
    if (compareSemver(sec.lowerVersion, to) > 0) continue
    const endLine = i + 1 < sections.length ? sections[i + 1].lineIndex : lines.length
    const body = lines.slice(sec.lineIndex + 1, endLine).join('\n').trim()
    const action = '- **Action required**:'
    const linesInSection = body.split('\n')
    const index = linesInSection.findIndex(line => line.startsWith(action))
    let summary = linesInSection[index]?.trim() ?? ''
    if (summary === action) {
      const first = linesInSection.slice(index + 1).find(line => line.trim())
      summary = first ? action + ' ' + first.trim().replace(/^[-*]\s+/, '') : ''
    }
    matched.push({
      heading: sec.heading,
      version: sec.upperVersion.version,
      summary,
      body,
    })
  }

  // Return oldest-to-newest for sequential execution.
  return matched.sort((a, b) => compareSemver(a.version, b.version))
}

async function detectInstalledModules(target) {
  const installed = new Set()
  await checkPath(target, 'src/features/installed')
  const dir = join(target, 'src', 'features', 'installed')
  const stat = await safeLstat(dir)
  if (stat?.isDirectory()) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.ts')) {
        installed.add(entry.name.slice(0, -3))
      }
    }
  }
  await checkPath(target, 'src/commerce/entry.ts')
  if ((await safeLstat(join(target, 'src', 'commerce', 'entry.ts')))?.isFile()) {
    installed.add('commerce')
  }
  return [...installed].sort()
}

/**
 * Mirrors `scripts/create.mjs` output composition for the target project's installed modules
 * so an unmodified freshly generated project produces 0 false-positive autoUpgrade/needsAgentMerge items.
 */
async function buildExpectedOutputs({ repoRoot, projectName, installedModules, tracked }) {
  const withCommerce = installedModules.includes('commerce')
  const withMarketing = installedModules.includes('marketing')
  const withMedia = installedModules.includes('media')
  const withSandbox = installedModules.includes('sandbox')
  const withLaunch = installedModules.includes('launch-assistant')
  const withStudioRoute = needsStudioRoute(installedModules)
  async function source(file) {
    const bytes = await readFile(join(repoRoot, file))
    if (tracked && tracked.get(file) !== blobId(bytes)) throw new Error('Unverified Builder input: ' + file)
    return bytes
  }

  const templateDir = join(repoRoot, 'template')
  const commerceE2eScripts = ['test:e2e:commerce', 'test:e2e:commerce:mock', 'test:e2e:commerce:sandbox', 'test:e2e:commerce:cleanup']
  const outputs = new Map()
  for (const relative of await filesUnder(templateDir)) {
    if (['starter.json', 'src/starter-meta.ts', 'media/route.tsx.template'].includes(relative)) continue
    if (!withStudioRoute && relative === 'src/routes/studio.tsx') continue
    if (!withCommerce && (relative === 'playwright.commerce.config.ts' || relative.startsWith('tests/e2e-commerce/'))) continue
    if (relative.startsWith('src/features/installed/')) continue
    if (relative.startsWith('public/sample/') && !(withMarketing && MARKETING_POSTERS.has(relative))) continue
    if (RENDER_ONLY_FILES.has(relative) && !(withMedia && withLaunch)) continue

    const input = await source('template/' + relative)
    if (relative === 'src/routeTree.gen.ts' && !withStudioRoute) {
      outputs.set(relative, Buffer.from(stripStudioFromRouteTree(input.toString('utf8')), 'utf8'))
    } else if (relative === 'package.json') {
      const value = JSON.parse(input.toString('utf8'))
      if (projectName) value.name = projectName
      if (!withCommerce && value.scripts) {
        for (const scriptKey of commerceE2eScripts) delete value.scripts[scriptKey]
      }
      outputs.set(relative, Buffer.from(JSON.stringify(value, null, 2) + '\n', 'utf8'))
    } else {
      outputs.set(relative, input)
    }
  }

  const commerceInstaller = withCommerce ? await import('./commerce-install.mjs') : null

  const moduleSources = [
    [withCommerce, join(repoRoot, 'modules', 'commerce')],
    [withMarketing, join(repoRoot, 'modules', 'marketing')],
    [withSandbox, join(repoRoot, 'modules', 'sandbox')],
  ]
  for (const [enabled, modDir] of moduleSources) {
    if (!enabled) continue
    const stat = await safeLstat(modDir)
    if (!stat?.isDirectory()) continue
    for (const relative of await filesUnder(modDir)) {
      outputs.set(relative, await source('modules/' + basename(modDir) + '/' + relative))
    }
  }

  if (withCommerce && commerceInstaller) {
    outputs.set(
      'package.json',
      Buffer.from(
        configureProjectChecks(commerceInstaller.addCommerceDependency(outputs.get('package.json').toString('utf8')), {
          commerce: true,
          media: withMedia,
          marketing: withMarketing,
          sandbox: withSandbox,
        }),
        'utf8',
      ),
    )
    outputs.set(
      'tsconfig.json',
      Buffer.from(commerceInstaller.addCommerceTypes(outputs.get('tsconfig.json').toString('utf8')), 'utf8'),
    )
    outputs.set(
      'src/routes/__root.tsx',
      Buffer.from(commerceInstaller.mountCommerceNavigation(outputs.get('src/routes/__root.tsx').toString('utf8')), 'utf8'),
    )
  } else if (withMedia || withMarketing || withSandbox) {
    outputs.set(
      'package.json',
      Buffer.from(
        configureProjectChecks(outputs.get('package.json').toString('utf8'), {
          commerce: false,
          media: withMedia,
          marketing: withMarketing,
          sandbox: withSandbox,
        }),
        'utf8',
      ),
    )
    if (withMedia) {
      outputs.set(
        'tsconfig.json',
        Buffer.from(configureMediaTypes(outputs.get('tsconfig.json').toString('utf8')), 'utf8'),
      )
    }
  }

  if (withCommerce || withMedia) {
    const manifest = JSON.parse(outputs.get('package.json').toString('utf8'))
    outputs.set(
      'pnpm-lock.yaml',
      Buffer.from(syncModuleLock(outputs.get('pnpm-lock.yaml').toString('utf8'), manifest, { commerce: withCommerce }), 'utf8'),
    )
    outputs.set(
      'cloudflare.config.ts',
      Buffer.from(
        configureModules(
          outputs.get('cloudflare.config.ts').toString('utf8'),
          { media: withMedia, commerce: withCommerce },
          commerceInstaller?.configureCommerce,
        ),
        'utf8',
      ),
    )
  }

  if (withMedia) {
    outputs.set('src/routes/media.tsx', await source('template/media/route.tsx.template'))
  }
  if (withMedia && withCommerce) {
    outputs.set(combinedFile, Buffer.from(combinedEntry, 'utf8'))
  }

  return outputs
}

export async function planStarterUpgrade(options) {
  return (await inspectUpgrade(options)).report
}

async function inspectUpgrade({ target: targetArg, repoRoot = DEFAULT_ROOT, toVersion: toVersionOverride, strict = false, review = strict }) {
  if (!targetArg) {
    throw new Error('Set --target to a previously generated A7s Builder project directory.')
  }
  const target = resolve(targetArg)
  const targetStat = await safeLstat(target)
  if (!targetStat?.isDirectory() || targetStat.isSymbolicLink()) {
    throw new Error('Target must be an existing project directory.')
  }

  await checkPath(target, 'starter.json')
  const markerStat = await safeLstat(join(target, 'starter.json'))
  if (!markerStat?.isFile()) {
    let cursor = dirname(target)
    let ancestorRoot = null
    while (cursor && cursor !== dirname(cursor)) {
      if ((await safeLstat(join(cursor, 'starter.json')))?.isFile()) {
        ancestorRoot = cursor
        break
      }
      cursor = dirname(cursor)
    }
    throw new Error(
      ancestorRoot
        ? `Missing starter.json in this directory. Run this command from the project root directory containing starter.json:\n  cd ${command(ancestorRoot)}\n当前目录缺少 starter.json，请先进入含 starter.json 的项目根目录再运行：\n  cd ${command(ancestorRoot)}`
        : 'Missing starter.json. Run this command from the project root directory containing starter.json.\n当前目录缺少 starter.json，请到含 starter.json 的项目根目录运行。',
    )
  }
  const starterMeta = JSON.parse(await readFile(join(target, 'starter.json'), 'utf8'))
  if (!SUPPORTED_GENERATORS.has(starterMeta?.generator)) {
    throw new Error(`Unsupported generator "${starterMeta?.generator ?? 'unknown'}" in starter.json.`)
  }

  const builderVersion = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8')).version
  const fromVersion = String(starterMeta.version || '1.0.0')
  const toVersion = toVersionOverride
    ? parseSemver(String(toVersionOverride).trim().replace(/^v/, '')).version
    : parseSemver(builderVersion).version
  if (compareSemver(toVersion, fromVersion) < 0) {
    throw new Error(`Target version (${toVersion}) cannot be older than project version (${fromVersion}).`)
  }
  const installedModules = await detectInstalledModules(target)
  if (compareSemver(fromVersion, MIN_SUPPORTED_UPGRADE_VERSION) < 0) {
    const unsupportedGuidance =
      `Automatic upgrades require starter version v${MIN_SUPPORTED_UPGRADE_VERSION} or newer (this project is v${fromVersion}). ` +
      'Create a fresh project with the latest A7s Builder (`pnpm create:starter --target <new-dir>`), then migrate your custom business files ' +
      '(src/routes/index.tsx, product.config.json, site.config.json, app-migrations/) and data following UPGRADING.md. / ' +
      `自动升级工具仅支持 v${MIN_SUPPORTED_UPGRADE_VERSION} 及以上版本（当前项目为 v${fromVersion}），无法直接自动升级。` +
      '请使用最新版 A7s Builder 新建项目（`pnpm create:starter --target <新目录>`），再将自定义业务代码（src/routes/index.tsx、product.config.json、site.config.json、app-migrations/ 等）与数据迁移过去，详见 UPGRADING.md。'
    if (strict) {
      throw new Error(unsupportedGuidance)
    }
    const report = {
      project: starterMeta.name,
      fromVersion,
      toVersion,
      minSupportedVersion: MIN_SUPPORTED_UPGRADE_VERSION,
      unsupportedVersion: true,
      installedModules,
      autoUpgrade: [],
      newFiles: [],
      migrationsToApply: [],
      userOwned: [],
      needsAgentMerge: [],
      starterMetaPatch: null,
      conflicts: [{ path: 'starter.json', guidance: unsupportedGuidance }],
      notes: [unsupportedGuidance],
      upgradingEntries: [],
      next:
        `Automatic upgrade does not support v${fromVersion} (< v${MIN_SUPPORTED_UPGRADE_VERSION}). ` +
        'Create a fresh project with `pnpm create:starter --target <new-dir>` and migrate your custom files and data (see UPGRADING.md). / ' +
        `不支持从 v${fromVersion} 自动升级，请用 \`pnpm create:starter --target <新目录>\` 新建项目后迁移自定义文件与数据（详见 UPGRADING.md）。`,
    }
    return {
      report,
      changes: [],
      target: realpathSync(target),
      starterMeta,
      outputs: new Map(),
      historical: new Map(),
      composed: new Map(),
      baseCommit: null,
    }
  }
  const withCommerce = installedModules.includes('commerce')
  const withMarketing = installedModules.includes('marketing')
  const withMedia = installedModules.includes('media')

  const posters = withMarketing && await inspectMarketingPosters(target)
  const posterMerge = posters && !posters.complete && posters.note
  const outputs = await buildExpectedOutputs({
    tracked: strict && await assertBuilder(repoRoot),
    repoRoot,
    projectName: starterMeta.name,
    installedModules,
  })

  const desired = new Map(outputs)
  const replacements = new Map()
  const basePlan = await planSharedBaseUpgrades({
    target,
    outputs,
    replacements,
    features: {
      withMarketing,
      withCommerce,
      withMedia,
      addingMarketing: false,
    },
    checkPath,
  })

  const conflicts = [...basePlan.conflicts]
  if (withCommerce) {
    const pairingConflicts = await checkCommerceMigrationPairing({
      target,
      outputs,
      replacements,
      checkPath,
      allowHistoricalReleaseSet: true,
    })
    conflicts.push(...pairingConflicts)
  }

  const autoUpgradeSet = new Set()
  const newFilesSet = new Set()
  const userOwned = []
  const needsAgentMerge = []
  const notes = [...basePlan.notes]
  if (posterMerge) notes.push(posterMerge)
  const baseCommit = await resolveHistoricalCommit(repoRoot, starterMeta, fromVersion, notes)
  const historicalRepoPaths = buildHistoricalRepoPathMap(repoRoot, baseCommit, installedModules)

  const composed = new Map()
  const trusted = baseCommit && trustedRelease(repoRoot, starterMeta, baseCommit)
  if (strict && (!trusted || !historicalRepoPaths.size || toVersion !== builderVersion)) {
    throw new Error('Cannot verify starter source or version. Use the exact release history and matching Builder checkout.')
  }
  if (trusted && historicalRepoPaths.has('package.json') && baseCommit !== currentBuilderRevision(repoRoot)) {
    await composedBlobs(repoRoot, baseCommit, installedModules, starterMeta, historicalRepoPaths, composed)
  }
  if (trusted && baseCommit === currentBuilderRevision(repoRoot)) {
    for (const [file, bytes] of desired) {
      if (historicalRepoPaths.has(file)) {
        composed.set(file, bytes)
        historicalRepoPaths.set(file, blobId(bytes))
      }
    }
  }
  if (!trusted && !strict) for (const file of basePlan.upgrades) autoUpgradeSet.add(file)
  if (strict) {
    for (const dir of ['commerce/migrations', 'media/migrations', 'media/owner-migrations']) {
      await checkPath(target, dir)
      if (!await safeLstat(join(target, dir))) continue
      for (const name of await readdir(join(target, dir))) {
        if (/\.sql$/i.test(name) && !desired.has(dir + '/' + name)) {
          conflicts.push({ path: dir + '/' + name, guidance: 'Reconcile unrecognized SQL and migration numbers manually.' })
        }
      }
    }
  }
  const changes = []
  for (const [relative, expectedBytes] of desired) {
    await checkPath(target, relative)
    const stat = await safeLstat(join(target, relative))
    if (posterMerge && (relative === HERO || relative === HERO_TEST)) {
      needsAgentMerge.push(relative)
      continue
    }
    if (!stat) {
      if (strict && relative.endsWith('.sql') && historicalRepoPaths.has(relative)) {
        conflicts.push({ path: relative, guidance: 'Restore the original historical SQL from a verified copy.' })
        continue
      }
      if (posterMerge && MARKETING_POSTERS.has(relative)) continue
      if (!isUserOwnedPath(relative) || CREATE_IF_MISSING_USER_OWNED.has(relative)) {
        autoUpgradeSet.add(relative)
        newFilesSet.add(relative)
        changes.push({ file: relative, before: null, after: expectedBytes })
      }
      continue
    }
    if (!stat.isFile()) throw new Error('Expected a regular file: ' + relative)

    if (isUserOwnedPath(relative)) {
      userOwned.push(relative)
      if (relative === ACCOUNT_CUSTOM &&
          (stat.size !== expectedBytes.length || !(await readFile(join(target, relative))).equals(expectedBytes))) {
        needsAgentMerge.push(relative)
        notes.push(
          `Review ${relative} manually. Keep all customizations and never overwrite this user-owned file. ` +
          'Verify that it exports accountCustomization matching AccountCustomization. ' +
          'An empty file causes TS2306 (not a module). A module missing the named export causes TS2305. ' +
          'If missing, add the following lines, reuse any existing import and run pnpm typecheck.\n' +
          "import type { AccountCustomization } from './account-custom.types.ts'\n" +
          'export const accountCustomization: AccountCustomization = {}',
        )
      }
      continue
    }

    const currentBytes = await readFile(join(target, relative))
    if (currentBytes.equals(expectedBytes)) continue
    // R4 Blocker 2: `src/routeTree.gen.ts` is always treated as a generated artifact (never a manual merge blocker).
    // It is backed up before writes and regenerated automatically via native route generation / `pnpm run typecheck`.
    if (relative === 'src/routeTree.gen.ts') {
      autoUpgradeSet.delete(relative)
      notes.push('Keep the generated src/routeTree.gen.ts in place. Run pnpm typecheck after merging routes to regenerate it.')
      continue
    }
    if (autoUpgradeSet.has(relative)) continue

    // If the on-disk file matches the exact unmodified upstream bytes from the project's prior release,
    // classify it for safe fast-forward upgrade rather than manual merge.
    if (!relative.endsWith('.sql') &&
        historicalRepoPaths.get(relative) === blobId(currentBytes)) {
      autoUpgradeSet.add(relative)
      changes.push({ file: relative, before: currentBytes, after: expectedBytes })
      continue
    }
    needsAgentMerge.push(relative)
  }

  // The template ships media files even in projects without the media module.
  // Only installed modules require database work. Each has a separate history.
  const newFiles = [...newFilesSet].sort()
  const migrationsToApply = []
  for (const [module, installed, history] of [
    ['commerce', withCommerce, 'd1_migrations'],
    ['media', withMedia, 'starter_media_migrations'],
  ]) {
    if (!installed) continue
    const dir = module + '/migrations/'
    const added = newFiles.filter(file => file.startsWith(dir) && /^\d+_.+\.sql$/.test(file.slice(dir.length)))
    if (!added.length) continue
    migrationsToApply.push(...added)
    notes.push(
      `Apply new SQL migrations (${added.join(', ')}) in ascending filename order using ${history} ` +
        `with the matching src/${module}/* runtime. Preserve all historical migrations.`,
    )
  }

  let upgradingEntries = []
  try {
    const upgradingMd = await readFile(join(repoRoot, 'UPGRADING.md'), 'utf8')
    upgradingEntries = selectUpgradingEntries(upgradingMd, fromVersion, toVersion)
  } catch {
    upgradingEntries = []
  }

  const hasFontBinaries = [...autoUpgradeSet, ...needsAgentMerge].some(file => file.endsWith('.woff2'))
  if (hasFontBinaries) {
    notes.push(
      'Binary font assets (*.woff2): copy them byte-for-byte from the builder checkout with cp or copyFileSync (never edit or merge them as text), together with src/assets/fonts/LICENSES/ under src/assets/fonts/.',
    )
  }

  const nextSource = currentBuilderRevision(repoRoot)
  const starterJsonPatch = {
    ...(typeof starterMeta.generator === 'string' ? { generator: starterMeta.generator } : {}),
    version: toVersion,
    ...(typeof starterMeta.createdVersion === 'string' ? { createdVersion: starterMeta.createdVersion } : {}),
    ...(typeof starterMeta.name === 'string' ? { name: starterMeta.name } : {}),
    source: nextSource,
  }

  const report = {
    project: starterMeta.name,
    fromVersion,
    toVersion,
    installedModules,
    autoUpgrade: [...autoUpgradeSet].sort(),
    newFiles,
    migrationsToApply,
    userOwned: userOwned.sort(),
    needsAgentMerge: needsAgentMerge.sort(),
    starterMetaPatch: {
      version: toVersion,
      previousVersion: fromVersion,
      starterJson: starterJsonPatch,
      starterMetaTsVersion: toVersion,
      starterMetaTs: 'export const starter = ' + JSON.stringify(starterJsonPatch, null, 2) + '\n',
    },
    conflicts,
    notes,
    upgradingEntries: upgradingEntries.map(entry => ({
      heading: entry.heading,
      version: entry.version,
      summary: entry.summary,
    })),
  }
  const state = { report, changes, target: realpathSync(target), starterMeta, outputs: desired, historical: historicalRepoPaths, composed, baseCommit }
  if (review && trusted && toVersion === builderVersion) await inspectMerges(state, repoRoot)
  return state
}

const entry = fileURLToPath(import.meta.url)
const invoke = (target, ...args) => command('node', entry, '--target', target, ...args)
const selectors = ['local-port', 'local-id', 'local-state', 'remote', 'profile', 'origin', 'mode', 'local', 'remote-config']

function buildConfirmCommand(target, confirmation) {
  const { digest, sensitive } = confirmation
  if (sensitive.length > 0) {
    // Never pre-fill sensitive file paths and never use `<path>` (which causes shell redirection syntax errors).
    return invoke(target, '--confirm-merge', digest) + ' --confirm-sensitive FILE_PATH'
  }
  return invoke(target, '--confirm-merge', digest)
}

function buildConfirmMergedCommand(target, confirmation) {
  const { digest, sensitive } = confirmation
  if (sensitive.length > 0) {
    // Blocker 1 + R4 Item 8: Never pre-fill sensitive file paths and use shell-safe `FILE_PATH` placeholder.
    return invoke(target, '--confirm-merged', digest) + ' --confirm-sensitive FILE_PATH'
  }
  return invoke(target, '--confirm-merged', digest)
}

function nextReview(state) {
  const { report, target } = state
  if (report.conflicts.length) {
    return (
      'Stop. Resolve the reported conflicts (' +
      report.conflicts.map(item => item.path).join(', ') +
      '), then rerun: ' +
      invoke(target, '--plan')
    )
  }
  if (report.needsAgentMerge.length === 1 && report.needsAgentMerge[0] === 'pnpm-lock.yaml') {
    return (
      'Run ' +
      command('pnpm', '--dir', target, 'install') +
      ' to refresh pnpm-lock.yaml, then rerun: ' +
      invoke(target, '--plan')
    )
  }
  // Same-batch Item 4: When every pending review file already has real owner merge progress (keeping
  // local wording at overlap), point directly to `--confirm-merged` instead of looping back to `--plan`.
  if (
    report.needsAgentMerge.length &&
    !(report.blockedMerges?.length) &&
    report.confirmation?.canConfirmMerged
  ) {
    const cmd = report.confirmMergedCommand ?? buildConfirmMergedCommand(target, report.confirmation)
    if (report.confirmation.sensitive.length > 0) {
      return (
        'Your merges are detected. Replace FILE_PATH with each sensitive file path (one --confirm-sensitive FILE_PATH per file): ' +
        cmd
      )
    }
    return cmd
  }
  if (report.needsAgentMerge.length) {
    return (
      'Merge these files (' +
      report.needsAgentMerge.join(', ') +
      '), then rerun: ' +
      invoke(target, '--plan')
    )
  }
  return 'Stop. Resolve the blocked items first, then inspect again: ' + invoke(target, '--plan')
}

async function nextDatabase(target) {
  await checkPath(target, '.cloudflare/starter-resources.json')
  const remote = await safeLstat(join(target, '.cloudflare/starter-resources.json'))
  return invoke(target, '--migrate', remote ? '--remote-config' : '--local')
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function prepareCleanOrResume(input) {
  const { tracked, dirtyRaw, dirtyPaths } = await inspectGitWorktree(input)
  const realTarget = realpathSync(resolve(input))
  const incompletes = await findIncompleteBackups(realTarget, { includeAwaitingMerge: true })
  const interrupted = incompletes.filter(item => !item.awaitingMerge)
  const pendingManualSet = new Set(incompletes.flatMap(item => item.pendingManualFiles ?? []))
  const allListedTemps = [...new Set(incompletes.flatMap(item => item.listedTemps))]
  const latestIncomplete = incompletes.length ? incompletes[incompletes.length - 1] : null
  const latestInterrupted = interrupted.length ? interrupted[interrupted.length - 1] : null

  if (!tracked) {
    const cleanedTemps = allListedTemps.length ? await cleanListedTempFiles(realTarget, allListedTemps) : []
    return {
      tracked: false,
      incompletes,
      resumedFrom: latestInterrupted?.directory ?? null,
      allowedDirty: null,
      cleanedTemps,
    }
  }

  const nonGeneratedDirtyPaths = dirtyPaths.filter(file => !GENERATED_EXEMPT_FILES.has(file))
  if (!dirtyRaw || nonGeneratedDirtyPaths.length === 0) {
    const cleanedTemps = allListedTemps.length ? await cleanListedTempFiles(realTarget, allListedTemps) : []
    return {
      tracked: true,
      incompletes,
      resumedFrom: latestInterrupted?.directory ?? null,
      allowedDirty: dirtyPaths.length ? new Set(dirtyPaths) : null,
      cleanedTemps,
    }
  }

  if (!incompletes.length) {
    throw new Error('Use a clean Git root. Review and commit or restore these paths:\n' + dirtyRaw)
  }

  // Merge entries across ALL incomplete / awaiting-merge backups (supports consecutive interruptions
  // and follow-up `--apply-safe` after manual merge / `--confirm-merge` without requiring git commit).
  const allowedByFile = new Map()
  for (const inc of incompletes) {
    for (const item of inc.manifest.entries) {
      // Manual-merge & generated snapshots are preserved for full single-command restore, not written by the tool;
      // owner edits on pending manual files and regenerated route trees are allowed.
      if (item.kind === 'manual' || item.kind === 'generated') {
        pendingManualSet.add(item.file)
        continue
      }
      let info = allowedByFile.get(item.file)
      if (!info) {
        info = { hashes: new Set(), allowsMissing: false }
        allowedByFile.set(item.file, info)
      }
      if (item.before === null) info.allowsMissing = true
      else if (item.before) info.hashes.add(item.before)
      if (item.after) info.hashes.add(item.after)
      if (Array.isArray(item.afters)) {
        for (const h of item.afters) if (h) info.hashes.add(h)
      }
    }
  }

  const listedTempSet = new Set(allListedTemps)
  const tempsToClean = []
  const allowedDirty = new Set()
  const editedManifestFiles = []
  const otherUnrelatedFiles = []

  for (const rel of dirtyPaths) {
    if (GENERATED_EXEMPT_FILES.has(rel)) {
      allowedDirty.add(rel)
      continue
    }
    if (listedTempSet.has(rel)) {
      tempsToClean.push(rel)
      continue
    }
    const info = allowedByFile.get(rel)
    if (!info) {
      if (pendingManualSet.has(rel)) {
        allowedDirty.add(rel)
      } else {
        otherUnrelatedFiles.push(rel)
      }
      continue
    }
    await checkPath(realTarget, rel)
    const full = join(realTarget, rel)
    const stat = await safeLstat(full)
    if (!stat) {
      if (info.allowsMissing) allowedDirty.add(rel)
      else editedManifestFiles.push(rel)
      continue
    }
    if (!stat.isFile() || stat.isSymbolicLink()) {
      editedManifestFiles.push(rel)
      continue
    }
    const currentHash = sha256(await readFile(full))
    if (info.hashes.has(currentHash)) {
      allowedDirty.add(rel)
    } else {
      editedManifestFiles.push(rel)
    }
  }

  if (editedManifestFiles.length > 0 || otherUnrelatedFiles.length > 0) {
    const restoreCmd = invoke(realTarget, '--restore-files', latestIncomplete.directory)
    const backupHint = formatRestoreBackupHint({
      toolDir: DEFAULT_ROOT,
      targetDir: realTarget,
      backupDir: latestIncomplete.directory,
    })
    if (editedManifestFiles.length > 0) {
      const filesToStage = [...new Set([...dirtyPaths.filter(p => !listedTempSet.has(p))])]
      const commitCmd =
        command('git', '-C', realTarget, 'add', '--', ...filesToStage) +
        ' && ' +
        command('git', '-C', realTarget, 'commit', '-m', 'Save edits after interrupted upgrade')
      throw new Error(
        'Detected an interrupted upgrade, and you edited files already written by the tool:\n' +
          '检测到上次升级意外中断，且你手动修改了工具已写入的文件：\n' +
          editedManifestFiles.map(p => '  ' + p).join('\n') +
          (otherUnrelatedFiles.length
            ? '\nOther uncommitted paths / 其他未提交文件:\n' + otherUnrelatedFiles.map(p => '  ' + p).join('\n')
            : '') +
          '\nTo keep your edits, commit the current changes first and rerun the upgrade:\n' +
          '如需保留你的修改，请先提交当前改动，再重新运行升级：\n  ' +
          commitCmd +
          '\nOr restore the backup directly (your edits will be saved as a verified copy first):\n' +
          '或者直接恢复备份（恢复前会自动先另存你的修改副本并校验）：\n  ' +
          restoreCmd +
          '\n' +
          backupHint.en +
          '\n' +
          backupHint.zh,
      )
    }
    throw new Error(
      'Detected an interrupted upgrade, along with unrelated or locally edited paths:\n' +
        '检测到上次升级意外中断，同时存在无关未提交改动：\n' +
        otherUnrelatedFiles.map(p => '  ' + p).join('\n') +
        '\nReview those edits or restore the interrupted upgrade first with:\n' +
        '请先处理这些文件，或运行以下命令恢复备份：\n' +
        restoreCmd +
        '\n' +
        backupHint.en +
        '\n' +
        backupHint.zh,
    )
  }

  const cleanedTemps = await cleanListedTempFiles(realTarget, tempsToClean)
  return {
    tracked: true,
    incompletes,
    resumedFrom: latestInterrupted?.directory ?? null,
    allowedDirty,
    cleanedTemps,
  }
}

async function cleanIncompleteMetadataTemps(target) {
  const incompletes = await findIncompleteBackups(target)
  const metadataFiles = new Set(['starter.json', 'src/starter-meta.ts'])
  const cleaned = []
  for (const inc of incompletes) {
    if (!inc.manifest.entries.length) continue
    if (inc.manifest.entries.every(e => metadataFiles.has(e.file))) {
      const removed = await cleanListedTempFiles(target, inc.listedTemps)
      cleaned.push(...removed)
      await markBackupCompleted(inc.directory)
    }
  }
  return cleaned
}

async function confirmMerge(options, resolution) {
  const state = await inspectUpgrade({ target: options.target, strict: true })
  const { target, report, starterMeta } = state
  await metadataChanges(target, starterMeta, report.starterMetaPatch)
  const digestArg = resolution === 'merged' ? options['confirm-merged'] : options['confirm-merge']
  const expected =
    resolution === 'merged'
      ? (report.confirmation ?? report.mergedConfirmation)
      : report.confirmation
  const sensitive = options['confirm-sensitive'] ?? []
  if (
    !expected ||
    report.autoUpgrade.length ||
    (report.autoMerged?.length ?? 0) ||
    digestArg !== expected.digest
  ) {
    throw new Error('Stale or incomplete confirmation. Review the current files and use the exact new command: ' + invoke(target, '--plan'))
  }
  // R4 Item 8: Explicitly name missing or invalid `--confirm-sensitive` file paths instead of a generic error.
  const expectedSensitiveSet = new Set(expected.sensitive)
  const suppliedSensitiveSet = new Set(sensitive)
  const missingSensitive = expected.sensitive.filter(file => !suppliedSensitiveSet.has(file))
  const invalidSensitive = sensitive.filter(file => !expectedSensitiveSet.has(file))
  if (missingSensitive.length > 0 || invalidSensitive.length > 0) {
    const parts = [
      'Sensitive file confirmation mismatch / 敏感文件确认参数不匹配：',
    ]
    if (missingSensitive.length > 0) {
      parts.push(`  Missing required sensitive file(s) / 漏填以下敏感文件:\n${missingSensitive.map(f => '    - ' + f).join('\n')}`)
    }
    if (invalidSensitive.length > 0) {
      parts.push(`  Invalid or unexpected --confirm-sensitive path(s) / 以下路径无效或不在本次待确认敏感列表中:\n${invalidSensitive.map(f => '    - ' + f).join('\n')}`)
    }
    parts.push(
      `Pass one --confirm-sensitive FILE_PATH per required sensitive file, replacing FILE_PATH with the exact relative path above.`,
    )
    parts.push('请为上面列出的每个敏感文件分别传一次 --confirm-sensitive FILE_PATH（将 FILE_PATH 替换为具体相对路径）。')
    throw new Error(parts.join('\n'))
  }
  // Blocker 1: Hard-reject `--confirm-merged` if any target file is byte-identical to its pre-upgrade
  // state or has ZERO merged upstream changes.
  let partialConfirmedMerged = []
  if (resolution === 'merged') {
    const fileSet = new Set(expected.files ?? report.needsAgentMerge)
    const targetEntries = state.review.entries.filter(entry => fileSet.has(entry.file))
    const unmerged = targetEntries.filter(
      entry => entry.mergeProgress && !entry.mergeProgress.hasUpstreamProgress,
    )
    if (unmerged.length > 0) {
      const detailLines = unmerged.map(entry => {
        const why = entry.mergeProgress.unchangedSinceStart
          ? 'unchanged since upgrade started / 与升级前逐字节相同'
          : `0/${entry.mergeProgress.totalUpstreamHunks} release hunks merged / 未检测到任何新版改动`
        const missing = (entry.mergeProgress.missingHunks ?? [])
          .slice(0, 3)
          .map(h => '      ' + h.summary)
          .join('\n')
        return `  - ${entry.file}: ${why}` + (missing ? '\n' + missing : '')
      })
      throw new Error(
        'Refusing --confirm-merged: no release changes were merged into these files:\n' +
          '拒绝确认「已合并」：以下文件尚未合并任何新版改动（严禁未经合并直接标记完成）：\n' +
          detailLines.join('\n') +
          '\nMerge the release changes first (inspect changes.diff / proposed), or use --confirm-merge to explicitly skip (which marks the upgrade PARTIAL).\n' +
          '请先参照 changes.diff / proposed 合并新版改动后再运行 --plan；若确实暂不合并，请改用 --confirm-merge（跳过，验证将诚实标记为部分完成）。',
      )
    }
    // R4 Item 6: Collect remaining upstream hunks on partially merged files so confirmation and
    // verification transparently disclose how many upstream changes still differ.
    partialConfirmedMerged = targetEntries
      .filter(entry => (entry.mergeProgress?.missingHunks?.length ?? 0) > 0)
      .map(entry => ({
        file: entry.file,
        remainingCount: entry.mergeProgress.missingHunks.length,
        missingHunks: entry.mergeProgress.missingHunks,
      }))
      .sort((a, b) => a.file.localeCompare(b.file))
  }
  await saveReviews(state, resolution)
  const files = expected.files ?? report.needsAgentMerge
  // R4 Blocker 3: Persist the exact SHA-256 of confirmed manual files so `--restore-files` detects
  // any post-confirmation edits and saves a verified copy before restoring.
  const manualExpectedHashes = {}
  for (const rel of files) {
    const full = join(target, rel)
    const stat = await safeLstat(full)
    if (stat?.isFile()) {
      manualExpectedHashes[rel] = sha256(await readFile(full))
    }
  }
  let confirmedDepsChanged = files.includes('pnpm-lock.yaml')
  if (!confirmedDepsChanged && files.includes('package.json')) {
    const basePkg =
      state.composed?.get('package.json') ??
      (state.baseCommit ? readHistoricalGitFile(DEFAULT_ROOT, state.baseCommit, 'template/package.json') : null)
    const curPkg = await readFile(join(target, 'package.json')).catch(() => null)
    confirmedDepsChanged = hasDependencyManifestDelta({ before: basePkg, after: curPkg })
  }
  await saveUpgradeSessionState(state, {
    manualFiles: files,
    manualExpectedHashes,
    ...(confirmedDepsChanged ? captureDependenciesPendingPatch(target, { lockChanged: true }) : {}),
  })
  const metaCurrent =
    starterMeta.version === report.toVersion &&
    starterMeta.source === report.starterMetaPatch.starterJson.source
  const hasCommerce = report.installedModules.includes('commerce')
  const next = metaCurrent
    ? (hasCommerce ? invoke(target, '--verify', '--local') : invoke(target, '--verify'))
    : (hasCommerce ? await nextDatabase(target) : invoke(target, '--apply-safe'))

  if (resolution === 'merged') {
    const totalRemainingDiffs = partialConfirmedMerged.reduce((sum, item) => sum + item.remainingCount, 0)
    return {
      confirmed: files,
      resolution: 'merged',
      ownerConfirmedMerged: files,
      ...(partialConfirmedMerged.length ? { partialConfirmedMerged, totalRemainingDiffs } : {}),
      missingReleaseChanges: [],
      notice:
        totalRemainingDiffs > 0
          ? `Confirmed as merged (owner-confirmed partial merge: ${totalRemainingDiffs} upstream changes still differ): ${files.join(', ')}`
          : 'Confirmed as merged (kept local edits at overlap): ' + files.join(', '),
      noticeZh:
        totalRemainingDiffs > 0
          ? `已由站长确认合并完成（仍有 ${totalRemainingDiffs} 处与新版不同）：${files.join('、')}`
          : '已确认以下文件完成合并（重叠处保留本地写法）：' + files.join('、'),
      records: state.review.records,
      next,
    }
  }
  return {
    confirmed: files,
    resolution: 'skipped',
    missingReleaseChanges: files,
    warning: 'Confirmed without merging. These files will be reported as missing release changes until merged: ' + files.join(', '),
    records: state.review.records,
    next,
  }
}

/**
 * Checks whether top-level code in auto-merged or owner-merged TS/JS files contains syntax errors
 * (using Node's native `--check --input-type=module` ESM parser, supporting `import`/`export`/`import.meta`)
 * or duplicate top-level declarations/functions.
 */
function checkAutoMergedSourceStatically(target, checkedFiles) {
  const codeFiles = checkedFiles.filter(f => /\.[cm]?[jt]sx?$/i.test(f))
  const errors = []
  for (const rel of codeFiles) {
    const full = join(target, rel)
    if (!existsSync(full)) continue
    let src
    try {
      src = readFileSync(full, 'utf8')
    } catch {
      continue
    }
    // 1. Check duplicate top-level function implementations & identifier collisions.
    const topFns = new Map()
    const topDecls = new Map()
    let depth = 0
    let inBlockComment = false
    const lines = src.replaceAll('\r\n', '\n').split('\n')
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i]
      if (inBlockComment) {
        const endIdx = line.indexOf('*/')
        if (endIdx === -1) continue
        line = line.slice(endIdx + 2)
        inBlockComment = false
      }
      let cleaned = line.replace(/\/\*[\s\S]*?\*\//g, '')
      const openBlock = cleaned.indexOf('/*')
      if (openBlock !== -1) {
        cleaned = cleaned.slice(0, openBlock)
        inBlockComment = true
      }
      cleaned = cleaned.replace(/\/\/.*$/, '')
      if (depth === 0) {
        const namedImportMatch = /^\s*import\s+(?!type\b)(?:([A-Za-z_$][\w$]*)\s*,\s*)?\{([^}]*)\}\s+from\s+['"]/.exec(cleaned)
        if (namedImportMatch) {
          if (namedImportMatch[1]) topDecls.set(namedImportMatch[1], i + 1)
          for (const spec of namedImportMatch[2].split(',')) {
            const trimmed = spec.trim()
            if (!trimmed || /^type\s+/.test(trimmed)) continue
            const alias = /\bas\s+([A-Za-z_$][\w$]*)$/.exec(trimmed)?.[1] ?? /^([A-Za-z_$][\w$]*)$/.exec(trimmed)?.[1]
            if (alias) topDecls.set(alias, i + 1)
          }
        }
        const defaultImportMatch = /^\s*import\s+(?!type\b)([A-Za-z_$][\w$]*)\s+from\s+['"]/.exec(cleaned)
        if (defaultImportMatch) {
          topDecls.set(defaultImportMatch[1], i + 1)
        }
        const fnMatch = /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)[^{;]*\{/.exec(cleaned)
        if (fnMatch) {
          const name = fnMatch[1]
          if (topFns.has(name)) {
            errors.push(`${rel}:${i + 1}: TS2393 Duplicate function implementation '${name}' (first declared at line ${topFns.get(name)}).`)
          } else if (topDecls.has(name)) {
            errors.push(`${rel}:${i + 1}: TS2440 Identifier '${name}' conflicts with prior top-level declaration at line ${topDecls.get(name)}.`)
          } else {
            topFns.set(name, i + 1)
          }
        }
        const declMatch = /^\s*(?:export\s+)?(?:const|let|class)\s+([A-Za-z_$][\w$]*)\b/.exec(cleaned)
        if (declMatch) {
          const name = declMatch[1]
          if (topDecls.has(name) || topFns.has(name)) {
            errors.push(`${rel}:${i + 1}: TS2451 Cannot redeclare block-scoped variable '${name}' (first declared at line ${topDecls.get(name) ?? topFns.get(name)}).`)
          } else {
            topDecls.set(name, i + 1)
          }
        }
      }
      const noStrings = cleaned.replace(/(?:'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)/g, '')
      for (const ch of noStrings) {
        if (ch === '{') depth++
        else if (ch === '}') depth = Math.max(0, depth - 1)
      }
    }
    // 2. Blocker 2: For non-JSX .ts/.mts/.js/.mjs, validate syntax with Node's native ESM parser
    //    (`node --check --input-type=module`), which natively understands `import`/`export`/`import.meta`
    //    and never executes any target code.
    if (/\.[cm]?[jt]s$/i.test(rel)) {
      try {
        const js = /\.[cm]?ts$/i.test(rel) ? stripTypeScriptTypes(src, { mode: 'transform' }) : src
        const check = spawnSync(process.execPath, ['--check', '--input-type=module'], {
          input: js,
          encoding: 'utf8',
          timeout: 10_000,
          maxBuffer: 4 * 1024 * 1024,
        })
        if (check.status !== 0) {
          const detail = (check.stderr || check.stdout || 'ESM syntax error').trim().split('\n').slice(0, 6).join('\n')
          errors.push(`${rel}: ${detail}`)
        }
      } catch (err) {
        errors.push(`${rel}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }
  return errors
}

function hasDependencyManifestDelta(pkgChange) {
  if (!pkgChange?.before || !pkgChange?.after) return true
  try {
    const before = JSON.parse(pkgChange.before.toString('utf8'))
    const after = JSON.parse(pkgChange.after.toString('utf8'))
    for (const key of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'peerDependencies',
      'overrides',
      'pnpm',
    ]) {
      if (JSON.stringify(before?.[key] ?? null) !== JSON.stringify(after?.[key] ?? null)) return true
    }
    if ((before?.packageManager ?? null) !== (after?.packageManager ?? null)) return true
    return false
  } catch {
    return true
  }
}

function readInstalledModulesSnapshot(target) {
  const modulesYaml = join(target, 'node_modules', '.modules.yaml')
  if (!existsSync(modulesYaml)) return null
  try {
    const modulesStat = statSync(modulesYaml)
    const installedLock = join(target, 'node_modules', '.pnpm', 'lock.yaml')
    const hasInstalledLock = existsSync(installedLock)
    const installedLockStat = hasInstalledLock ? statSync(installedLock) : null
    return {
      modulesSha: sha256(readFileSync(modulesYaml)),
      modulesMtimeMs: modulesStat.mtimeMs,
      installedLockSha: hasInstalledLock ? sha256(readFileSync(installedLock)) : null,
      installedLockMtimeMs: installedLockStat?.mtimeMs ?? null,
    }
  } catch {
    return null
  }
}

function captureDependenciesPendingPatch(target, { lockChanged = true } = {}) {
  const pkgPath = join(target, 'package.json')
  const lockPath = join(target, 'pnpm-lock.yaml')
  const pkgMtime = existsSync(pkgPath) ? statSync(pkgPath).mtimeMs : 0
  const lockMtime = existsSync(lockPath) ? statSync(lockPath).mtimeMs : 0
  return {
    dependenciesInstallPending: true,
    dependenciesLockChanged: Boolean(lockChanged),
    dependenciesUpdatedAt: Math.max(Date.now(), pkgMtime, lockMtime),
    staleModulesSnapshot: readInstalledModulesSnapshot(target),
  }
}

/**
 * Checks whether project dependencies are installed and ready for native `pnpm run typecheck`.
 * R4 Blocker 1: NEVER compares byte hashes of `pnpm-lock.yaml` vs `node_modules/.pnpm/lock.yaml`
 * (template-stitched lockfiles may differ in YAML key order even right after a clean install).
 * Instead, relies on `node_modules` presence plus upgrade-session `dependenciesInstallPending`
 * (cleared immediately when `pnpm install --frozen-lockfile` exits 0, or if the owner manually ran
 * `pnpm install` after the upgrade updated `package.json`/`pnpm-lock.yaml` — verified against
 * both mtime and the pre-install `node_modules` snapshot so same-second mtimes or plain `touch`
 * never produce false passes).
 */
function checkProjectDependenciesState(target, sessionState = null) {
  const nodeModulesDir = join(target, 'node_modules')
  const tscBin = join(nodeModulesDir, '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc')
  const modulesYaml = join(nodeModulesDir, '.modules.yaml')
  const hasGenerateRoutes = existsSync(join(target, 'scripts', 'generate-routes.mjs'))
  const routerGenPkg = join(nodeModulesDir, '@tanstack', 'router-generator', 'package.json')
  const hasRootLock = existsSync(join(target, 'pnpm-lock.yaml'))
  const installedLock = join(nodeModulesDir, '.pnpm', 'lock.yaml')
  if (!existsSync(nodeModulesDir)) {
    return { ready: false, reason: 'missing_node_modules' }
  }
  if (
    !existsSync(tscBin) ||
    !existsSync(modulesYaml) ||
    (hasGenerateRoutes && !existsSync(routerGenPkg)) ||
    (hasRootLock && !existsSync(installedLock))
  ) {
    return { ready: false, reason: 'incomplete_node_modules' }
  }
  if (sessionState?.dependenciesInstallPending) {
    try {
      const currentSnap = readInstalledModulesSnapshot(target)
      if (!currentSnap) return { ready: false, reason: 'missing_node_modules' }
      const updatedAt = Number(sessionState.dependenciesUpdatedAt ?? 0)
      const pkgPath = join(target, 'package.json')
      const rootLockPath = join(target, 'pnpm-lock.yaml')
      const pkgMtime = existsSync(pkgPath) ? statSync(pkgPath).mtimeMs : 0
      const lockMtime = existsSync(rootLockPath) ? statSync(rootLockPath).mtimeMs : 0
      const prevSnap = sessionState.staleModulesSnapshot ?? null
      const refTime = Math.max(updatedAt, pkgMtime, lockMtime, Number(prevSnap?.modulesMtimeMs ?? 0))
      const curMaxMtime = Math.max(currentSnap.modulesMtimeMs, Number(currentSnap.installedLockMtimeMs ?? 0))
      const contentChanged = Boolean(
        prevSnap &&
          ((prevSnap.modulesSha && currentSnap.modulesSha !== prevSnap.modulesSha) ||
            (prevSnap.installedLockSha &&
              currentSnap.installedLockSha &&
              currentSnap.installedLockSha !== prevSnap.installedLockSha) ||
            (!prevSnap.installedLockSha && currentSnap.installedLockSha)),
      )
      if (sessionState.dependenciesLockChanged && prevSnap) {
        // When lockfile/dependencies actually changed and old `node_modules` existed beforehand,
        // require real content change in `node_modules/.modules.yaml` or `node_modules/.pnpm/lock.yaml`
        // AND mtime >= refTime (immune to same-second races AND immune to plain `touch`).
        if (contentChanged && curMaxMtime >= refTime) {
          return { ready: true, reason: null, manuallyInstalled: true }
        }
        return { ready: false, reason: 'stale_lockfile' }
      }
      if (
        currentSnap.modulesMtimeMs > refTime + 50 ||
        (contentChanged && curMaxMtime >= refTime)
      ) {
        return { ready: true, reason: null, manuallyInstalled: true }
      }
    } catch {
      // Fall through to stale_lockfile when mtimes cannot be read.
    }
    return { ready: false, reason: 'stale_lockfile' }
  }
  return { ready: true, reason: null }
}

function looksLikeDependencyOrModuleError(output) {
  if (!output || typeof output !== 'string') return false
  return /\b(?:TS2307|TS2688|TS7016|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND)\b|Cannot find (?:module|package|type definition file)|command not found|not recognized as an internal or external command|Cannot find name '(?:Buffer|process|global|console)'/i.test(
    output,
  )
}

/**
 * Checks whether an existing `src/routeTree.gen.ts` was manually edited by the site owner
 * (as opposed to stock or standard TanStack Router generator output, including sites with custom
 * route files like `src/routes/posters.tsx`). If custom manual edits are detected, saves a verified
 * copy outside the project BEFORE regenerating and prints an explicit notice with the saved path.
 */
async function preserveCustomRouteTreeIfEdited(target, { historical = null, sessionState = null } = {}) {
  const rtPath = join(target, 'src', 'routeTree.gen.ts')
  if (!existsSync(rtPath)) return null
  const currentBytes = await readFile(rtPath)
  const currentSha = sha256(currentBytes)
  if (GENERATED_ROUTE_TREES.has(currentSha)) return null
  if (sessionState?.lastGeneratedRouteTreeSha === currentSha) return null
  if (historical?.get('src/routeTree.gen.ts') === blobId(currentBytes)) return null

  const text = currentBytes.toString('utf8')
  const hasBanner = text.includes('This file was automatically generated by TanStack Router.')
  let isCustomEdited = !hasBanner

  if (!isCustomEdited) {
    // Reproduce the pure generated output for the imported route filenames in an isolated scratch dir.
    const scratch = await mkdtemp(join(tmpdir(), 'builder-rt-check-'))
    try {
      const targetTool = join(target, 'node_modules', '@tanstack', 'router-generator', 'package.json')
      const builderTool = join(DEFAULT_ROOT, 'template', 'node_modules', '@tanstack', 'router-generator', 'package.json')
      const toolRoot = existsSync(targetTool) ? target : existsSync(builderTool) ? join(DEFAULT_ROOT, 'template') : null
      const genScript = toolRoot ? join(toolRoot, 'scripts', 'generate-routes.mjs') : null
      if (toolRoot && genScript && existsSync(genScript)) {
        const imports = new Set(
          Array.from(
            text.matchAll(/^import \{ Route as \w+ \} from '\.\/routes\/([^'\n]+)'$/gm),
            match => match[1],
          ),
        )
        const routesDir = join(target, 'src', 'routes')
        if (existsSync(routesDir)) {
          for (const file of await filesUnder(routesDir)) {
            if (!/\.[jt]sx?$/.test(file) || !imports.has(file.replace(/\.[jt]sx?$/, ''))) continue
            if (file.split('/').some(part => part.startsWith('__virtual.'))) continue
            const p = join(scratch, 'src', 'routes', file)
            await mkdir(dirname(p), { recursive: true })
            await writeFile(p, '', { flag: 'wx' })
          }
        }
        const res = spawnSync(process.execPath, [genScript], {
          cwd: scratch,
          stdio: 'ignore',
          timeout: 15_000,
        })
        if (res.status === 0 && existsSync(join(scratch, 'src', 'routeTree.gen.ts'))) {
          const generated = await readFile(join(scratch, 'src', 'routeTree.gen.ts'))
          const footer = Buffer.from(`
import type { getRouter } from './router.tsx'
import type { createStart } from '@tanstack/react-start'
declare module '@tanstack/react-start' {
  interface Register {
    ssr: true
    router: Awaited<ReturnType<typeof getRouter>>
  }
}
`)
          const matchesGenerated =
            currentBytes.equals(generated) || currentBytes.equals(Buffer.concat([generated, footer]))
          isCustomEdited = !matchesGenerated
        }
      }
    } finally {
      await rm(scratch, { recursive: true, force: true })
    }
  }

  if (!isCustomEdited) return null
  const copyPath = await preserveManualEditsCopy(target, 'src/routeTree.gen.ts', currentBytes)
  process.stderr.write(
    `Detected manual edits in generated file src/routeTree.gen.ts; saved a verified copy before regenerating: ${copyPath}\n` +
      `检测到你手工修改过自动生成文件 src/routeTree.gen.ts，已先另存副本并校验哈希后再重新生成：${copyPath}\n`,
  )
  return { file: 'src/routeTree.gen.ts', copyPath }
}

/**
 * Best-effort native route tree regeneration after writing files when `node_modules` is already present.
 * Preserves any owner manual edits in `src/routeTree.gen.ts` first, and silently skips if dependencies
 * are not installed yet (native `pnpm run typecheck` will regenerate it later).
 */
async function tryRegenerateRouteTree(target, context = {}) {
  const modulesYaml = join(target, 'node_modules', '.modules.yaml')
  const genScript = join(target, 'scripts', 'generate-routes.mjs')
  if (!existsSync(modulesYaml) || !existsSync(genScript)) return { ok: false, preservedCopy: null, sha: null }
  const preservedCopy = await preserveCustomRouteTreeIfEdited(target, context)
  const res = spawnSync(process.execPath, [genScript], {
    cwd: target,
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
  })
  if (res.status !== 0) return { ok: false, preservedCopy, sha: null }
  const rtPath = join(target, 'src', 'routeTree.gen.ts')
  const nextSha = existsSync(rtPath) ? sha256(readFileSync(rtPath)) : null
  return { ok: true, preservedCopy, sha: nextSha }
}

export async function runStreamingCommand(
  bin,
  args,
  { cwd, timeoutMs = INSTALL_DEPENDENCIES_TIMEOUT_MS, forceKillDelayMs = 2000, streamToStderr = true, onChunk } = {},
) {
  return await new Promise(resolvePromise => {
    const child = spawn(bin, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    let timedOut = false
    let settled = false
    let killTimer = null
    const append = chunk => {
      const text = chunk.toString('utf8')
      if (streamToStderr) process.stderr.write(text)
      if (typeof onChunk === 'function') onChunk(text)
      output += text
      if (output.length > 16384) {
        output = output.slice(-16384)
      }
    }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)

    const finish = (code, err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (killTimer) clearTimeout(killTimer)
      const combined = (output + (err ? `\n${err.message}` : '')).trim()
      const tail = combined.length > 4000 ? combined.slice(-4000) : combined
      resolvePromise({
        ok: !timedOut && !err && code === 0,
        timedOut,
        status: timedOut ? null : code,
        output: tail,
      })
    }

    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill('SIGTERM')
      } catch {
        // Ignore already-exited child.
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // Ignore already-exited child.
        }
        try {
          child.stdout?.destroy()
          child.stderr?.destroy()
          child.unref?.()
        } catch {
          // Ignore stream teardown errors.
        }
        finish(null, null)
      }, forceKillDelayMs)
      killTimer.unref?.()
    }, timeoutMs)
    timer.unref?.()

    child.on('error', err => finish(null, err))
    child.on('close', code => finish(code, null))
  })
}

export function formatUpgradeStepFailure(kind, { timedOut = false, timeoutMs } = {}) {
  const mins = Math.max(1, Math.round((timeoutMs ?? (kind === 'install' ? INSTALL_DEPENDENCIES_TIMEOUT_MS : TYPECHECK_TIMEOUT_MS)) / 60_000))
  if (kind === 'install') {
    if (timedOut) {
      return {
        message: `Installing locked dependencies (pnpm install --frozen-lockfile) timed out after ${mins} minutes. Re-run the exact same command to resume downloading from cache and finish installing.`,
        messageZh: `安装锁定依赖（pnpm install --frozen-lockfile）超过 ${mins} 分钟已超时。请直接再跑一次同一条命令，pnpm 会接着已下载缓存继续完成安装。`,
      }
    }
    return {
      message: 'Failed to install locked dependencies with pnpm install --frozen-lockfile.',
      messageZh: '执行 pnpm install --frozen-lockfile 安装依赖失败，请先检查网络或锁文件后重试。',
    }
  }
  if (timedOut) {
    return {
      message: `Project typecheck (pnpm run typecheck) timed out after ${mins} minutes. Re-run the exact same command to continue checking.`,
      messageZh: `项目类型检查（pnpm run typecheck）超过 ${mins} 分钟已超时。请直接再跑一次同一条命令继续检查。`,
    }
  }
  return {
    message: 'Project typecheck (`pnpm run typecheck`) failed.',
    messageZh: '项目类型检查（pnpm run typecheck）未通过，升级未完成。',
  }
}

/**
 * R4 Blocker 2: Runs the project's own native `pnpm run typecheck` (which automatically
 * regenerates `src/routeTree.gen.ts` for newly added routes and runs `tsc --noEmit`).
 */
async function runProjectTypecheck(target, routeTreeContext = {}) {
  const preservedCopy = await preserveCustomRouteTreeIfEdited(target, routeTreeContext)
  const windows = process.platform === 'win32'
  const timeoutMs = routeTreeContext?.timeoutMs ?? TYPECHECK_TIMEOUT_MS
  let hasTypecheckScript = false
  try {
    const pkg = JSON.parse(readFileSync(join(target, 'package.json'), 'utf8'))
    hasTypecheckScript = typeof pkg?.scripts?.typecheck === 'string' && pkg.scripts.typecheck.trim().length > 0
  } catch {
    hasTypecheckScript = false
  }
  if (hasTypecheckScript) {
    const args = ['--dir', target, 'run', 'typecheck']
    process.stderr.write('Running project typecheck (pnpm run typecheck)... / 正在运行类型检查...\n')
    const res = await runStreamingCommand(
      windows ? 'cmd.exe' : 'pnpm',
      windows ? ['/d', '/c', 'pnpm', ...args] : args,
      { cwd: target, timeoutMs, streamToStderr: true },
    )
    const rtPath = join(target, 'src', 'routeTree.gen.ts')
    const routeTreeSha = existsSync(rtPath) ? sha256(readFileSync(rtPath)) : null
    if (!res.ok) {
      return {
        ok: false,
        timedOut: res.timedOut,
        mode: 'typecheck',
        preservedCopy,
        routeTreeSha,
        output: res.output,
      }
    }
    return { ok: true, timedOut: false, mode: 'typecheck', preservedCopy, routeTreeSha }
  }
  const regen = await tryRegenerateRouteTree(target, routeTreeContext)
  const localTsc = join(target, 'node_modules', '.bin', windows ? 'tsc.cmd' : 'tsc')
  process.stderr.write('Running TypeScript check (tsc --noEmit)... / 正在运行类型检查...\n')
  const res = await runStreamingCommand(
    windows ? 'cmd.exe' : localTsc,
    windows ? ['/d', '/c', localTsc, '--noEmit'] : ['--noEmit'],
    { cwd: target, timeoutMs, streamToStderr: true },
  )
  const rtPath = join(target, 'src', 'routeTree.gen.ts')
  const routeTreeSha = regen.sha ?? (existsSync(rtPath) ? sha256(readFileSync(rtPath)) : null)
  if (!res.ok) {
    return {
      ok: false,
      timedOut: res.timedOut,
      mode: 'tsc',
      preservedCopy: preservedCopy ?? regen.preservedCopy,
      routeTreeSha,
      output: res.output,
    }
  }
  return { ok: true, timedOut: false, mode: 'tsc', preservedCopy: preservedCopy ?? regen.preservedCopy, routeTreeSha }
}

async function installLockedDependencies(target, options = {}) {
  const windows = process.platform === 'win32'
  const args = ['--dir', target, 'install', '--frozen-lockfile']
  const timeoutMs = options?.timeoutMs ?? INSTALL_DEPENDENCIES_TIMEOUT_MS
  process.stderr.write('Installing locked dependencies (pnpm install --frozen-lockfile)... / 正在安装锁定依赖...\n')
  const res = await runStreamingCommand(
    windows ? 'cmd.exe' : 'pnpm',
    windows ? ['/d', '/c', 'pnpm', ...args] : args,
    { cwd: target, timeoutMs, streamToStderr: true },
  )
  if (!res.ok) {
    return {
      ok: false,
      timedOut: res.timedOut,
      output: res.output,
    }
  }
  return { ok: true, timedOut: false }
}

async function applySafe(input) {
  const { tracked, incompletes, resumedFrom, allowedDirty, cleanedTemps } = await prepareCleanOrResume(input)
  const state = await inspectUpgrade({ target: input, strict: true })
  const { report, target, changes, starterMeta } = state
  const autoMergedChanges = [...(state.autoMergedChanges ?? [])]

  // Item 4 & Same-batch Item 7: Announce before refreshing `pnpm-lock.yaml` in an isolated temp dir
  // with a strict 20-second timeout so offline environments fail fast instead of hanging silently.
  if (!report.conflicts.length && report.needsAgentMerge.includes('pnpm-lock.yaml')) {
    const pkgChange =
      autoMergedChanges.find(c => c.file === 'package.json') ??
      changes.find(c => c.file === 'package.json')
    const mergedPkgBytes = pkgChange
      ? pkgChange.after
      : await readFile(join(target, 'package.json')).catch(() => null)
    const currentLockBytes = await readFile(join(target, 'pnpm-lock.yaml')).catch(() => null)
    if (mergedPkgBytes && currentLockBytes) {
      const secs = Math.round(LOCKFILE_REFRESH_TIMEOUT_MS / 1000)
      process.stderr.write(
        `Updating pnpm-lock.yaml in an isolated directory (timeout ${secs}s)... / 正在隔离目录更新 pnpm-lock.yaml（超时 ${secs} 秒）...\n`,
      )
      const refreshed = tryAutoRefreshLockfile(
        target,
        mergedPkgBytes,
        currentLockBytes,
        state.outputs.get('package.json'),
      )
      if (refreshed.ok) {
        autoMergedChanges.push({
          file: 'pnpm-lock.yaml',
          before: currentLockBytes,
          after: refreshed.lockBytes,
        })
        report.autoMerged = [...new Set([...(report.autoMerged ?? []), 'pnpm-lock.yaml'])].sort()
        report.needsAgentMerge = report.needsAgentMerge.filter(f => f !== 'pnpm-lock.yaml')
        report.blockedMerges = (report.blockedMerges ?? []).filter(entry => entry.file !== 'pnpm-lock.yaml')
        report.mergeChecks = (report.mergeChecks ?? []).map(entry =>
          entry.file === 'pnpm-lock.yaml'
            ? { file: 'pnpm-lock.yaml', status: 'auto_merge', strategy: 'pnpm-lockfile-only', reason: 'Refreshed pnpm-lock.yaml in isolated directory.' }
            : entry,
        )
        report.lockfileRefreshed = true
        if (state.review) {
          state.review.entries = state.review.entries.map(entry =>
            entry.file === 'pnpm-lock.yaml'
              ? { ...entry, status: 'auto_merge', strategy: 'pnpm-lockfile-only' }
              : entry,
          )
          buildConfirmationState(state)
        }
      } else {
        report.lockfileRefreshFallback = refreshed.reason
        report.lockfileRefreshBlocker = refreshed.blocker
      }
    }
  }

  const allChanges = [...changes, ...autoMergedChanges]
  const lockfileChanged = allChanges.some(c => c.file === 'pnpm-lock.yaml')
  const pkgChangeEntry = allChanges.find(c => c.file === 'package.json')
  const depsChanged = lockfileChanged || (pkgChangeEntry ? hasDependencyManifestDelta(pkgChangeEntry) : false)
  const hadRouteChanges = allChanges.some(c => c.file.startsWith('src/routes/'))
  const metadata = await metadataChanges(target, starterMeta, report.starterMetaPatch)
  const blocked = report.conflicts.length || report.needsAgentMerge.length
  const commerce = report.installedModules.includes('commerce')
  const database = commerce || report.installedModules.includes('media')
  if (tracked) requireTracked(target, [...allChanges, ...metadata])

  report.merges = await previewMerges(state, DEFAULT_ROOT)
  if (report.confirmation) {
    report.confirmCommand = buildConfirmCommand(target, report.confirmation)
    report.confirmMergedCommand = buildConfirmMergedCommand(target, report.confirmation)
    report.confirmation.command = report.confirmCommand
    report.confirmation.confirmMergedCommand = report.confirmMergedCommand
  }
  report.next = blocked
    ? nextReview(state)
    : commerce
      ? await nextDatabase(target)
      : database
        ? 'Stop. Check the separate Owner database and Media history manually.'
        : invoke(target, '--verify')
  report.prerequisites = ['Keep the downloaded checkout for verification. Review any manual items before continuing.']
  if (database) report.prerequisites.push('Stop local writers. Check the selected environment, deployment configuration and recovery storage before confirming.')
  report.written = []
  if (resumedFrom) report.resumedFrom = resumedFrom
  if (cleanedTemps.length) report.cleanedTemps = cleanedTemps

  if (!report.conflicts.length) {
    if (tracked !== (await requireClean(target, { allowedDirty }))) throw new Error('Project tracking changed. Review and retry.')
    const sessionState = await loadUpgradeSessionState(state)
    const priorBackup = sessionState?.latestBackupDir
      ? await loadVerifiedBackup(target, sessionState.latestBackupDir)
      : null
    const inheritList = [...incompletes]
    if (priorBackup && !inheritList.some(b => b.directory === priorBackup.directory)) {
      inheritList.unshift(priorBackup)
    }

    // Same-batch Item 6: Capture pre-merge snapshots of manual merge files (and later merged hashes)
    // plus metadata so ONE single `--restore-files` reverts the entire upgrade cleanly.
    const manualFileSet = new Set([
      ...(sessionState?.manualFiles ?? []),
      ...report.needsAgentMerge,
    ])
    const manualSnapshots = []
    for (const rel of manualFileSet) {
      if (allChanges.some(c => c.file === rel)) continue
      const full = join(target, rel)
      const stat = await safeLstat(full)
      if (!stat?.isFile()) continue
      const bytes = await readFile(full)
      manualSnapshots.push({ file: rel, beforeBytes: bytes, afterBytes: bytes })
    }

    // R4 Blocker 2: Back up the pre-upgrade `src/routeTree.gen.ts` as a generated snapshot so
    // `--restore-files` can revert it cleanly after route regeneration / `pnpm run typecheck`.
    const generatedSnapshots = []
    for (const rel of GENERATED_EXEMPT_FILES) {
      if (allChanges.some(c => c.file === rel)) continue
      const full = join(target, rel)
      const stat = await safeLstat(full)
      if (!stat?.isFile()) continue
      const bytes = await readFile(full)
      generatedSnapshots.push({ file: rel, beforeBytes: bytes, afterBytes: bytes })
    }

    const batch = [...allChanges, ...(!blocked ? metadata : [])]
    const fromVersion = sessionState?.fromVersion ?? report.fromVersion
    const expectedCommerceMigrations = allChanges
      .filter(c => c.before === null && /^commerce\/migrations\/\d{4}_.+\.sql$/.test(c.file))
      .map(c => basename(c.file))
    const expectedMediaMigrations = allChanges
      .filter(c => c.before === null && /^media\/migrations\/\d{4}_.+\.sql$/.test(c.file))
      .map(c => basename(c.file))
    const dbInspection = await inspectTargetDatabaseMigrationStatus(target, {
      expectedCommerceMigrations,
      expectedMediaMigrations,
      fromVersion,
    })
    const databaseMigrated = dbInspection.status === 'migrated'
    report.backup = await backupFiles(target, batch, {
      inheritFrom: inheritList,
      manualSnapshots,
      generatedSnapshots,
      fromVersion,
      databaseMigrated,
    })
    if (report.backup) {
      report.restoreCommand = invoke(target, '--restore-files', report.backup)
      report.restoreBackupHint = formatRestoreBackupHint({
        toolDir: DEFAULT_ROOT,
        targetDir: target,
        backupDir: report.backup,
      })
      const guidance = formatRestoreVersionGuidance(fromVersion, {
        databaseMigrationStatus: dbInspection.status,
        verifyCommand: dbInspection.verifyCommand,
      })
      if (guidance) report.restoreGuidance = guidance
    }
    const toWrite = [...allChanges, ...(!blocked && !database ? metadata : [])]
    report.written = await install(target, toWrite, {
      onTempCreated: (file, tempRel) => appendBackupJournal(report.backup, { type: 'temp', file, tempRel }),
      onFileWritten: file => appendBackupJournal(report.backup, { type: 'written', file }),
    })
    // R4 Blocker 2 + R5 Item 4: If dependencies are already installed AND did not change in this write batch,
    // preserve any owner edits to `src/routeTree.gen.ts` first, then regenerate right after writing updated files
    // so subsequent plain `--verify` keeps `src/routeTree.gen.ts` byte-identical.
    let lastGeneratedRouteTreeSha = sessionState?.lastGeneratedRouteTreeSha ?? null
    if (report.written.length > 0 && !depsChanged) {
      const regen = await tryRegenerateRouteTree(target, { historical: state.historical, sessionState })
      if (regen.preservedCopy) {
        report.preservedCopies = [...(report.preservedCopies ?? []), regen.preservedCopy]
      }
      if (regen.ok) {
        report.routeTreeRegenerated = true
        if (regen.sha) lastGeneratedRouteTreeSha = regen.sha
      }
    }
    if (report.backup) {
      await markBackupCompleted(
        report.backup,
        blocked ? { awaitingMerge: true, pendingManualFiles: report.needsAgentMerge } : {},
      )
    }
    for (const prev of incompletes) {
      await markBackupCompleted(prev.directory)
    }
    await saveUpgradeSessionState(state, {
      latestBackupDir: report.backup,
      fromVersion,
      lockfileChanged,
      ...(depsChanged ? captureDependenciesPendingPatch(target, { lockChanged: true }) : {}),
      ...(lastGeneratedRouteTreeSha ? { lastGeneratedRouteTreeSha } : {}),
      hadCodeChanges: hadRouteChanges,
      databaseMigrated,
      manualFiles: [...manualFileSet],
    })
    if (report.autoMerged?.length || lockfileChanged) {
      await saveAutoMergeState(state, {
        autoMergedFiles: report.autoMerged ?? [],
        backupDir: report.backup,
        restoreCommand: report.restoreCommand,
        fromVersion,
        lockfileChanged,
      })
    } else if (inheritList.length && report.backup) {
      const prevAuto = await loadAutoMergeState(state)
      if (prevAuto?.autoMergedFiles?.length || prevAuto?.lockfileChanged) {
        await saveAutoMergeState(state, {
          autoMergedFiles: prevAuto.autoMergedFiles ?? [],
          backupDir: report.backup,
          restoreCommand: report.restoreCommand,
          fromVersion,
          lockfileChanged: prevAuto.lockfileChanged,
        })
      }
    }
  }
  if (blocked || (database && !commerce)) process.exitCode = 1
  return report
}

async function completeUpgrade(options) {
  const realTarget = realpathSync(resolve(options.target))
  // Only clean incomplete metadata temp files during mutating `--migrate`, or when `--verify` finds
  // listed leftover metadata temps (Item 9.2).
  const cleanedMetadataTemps = await cleanIncompleteMetadataTemps(realTarget)

  const state = await inspectUpgrade({ target: options.target, strict: true })
  const { report, target, starterMeta } = state
  const pendingAutoMerged = report.autoMerged ?? []
  if (report.conflicts.length || report.needsAgentMerge.length || report.autoUpgrade.length || pendingAutoMerged.length) {
    throw new Error(
      'Unresolved changes or missing review records for ' +
        [...report.needsAgentMerge, ...pendingAutoMerged, ...report.conflicts.map(item => item.path), ...report.autoUpgrade].join(', ') +
        '. Recheck the files on this machine: ' +
        invoke(target, '--plan'),
    )
  }
  const metadata = await metadataChanges(target, starterMeta, report.starterMetaPatch)
  const media = report.installedModules.includes('media')
  const missingReleaseChanges = state.review?.missingReleaseChanges ?? report.missingReleaseChanges ?? []
  const ownerConfirmedMerged = state.review?.ownerConfirmedMerged ?? report.ownerConfirmedMerged ?? []
  const partialConfirmedMerged = state.review?.partialConfirmedMerged ?? report.partialConfirmedMerged ?? []
  const totalRemainingDiffs = partialConfirmedMerged.reduce((sum, item) => sum + item.remainingCount, 0)
  const deploy =
    'Check the project after installing its locked dependencies. Review and deploy separately with the approved account, origin and secrets. No deployment was run.\n' +
    command('pnpm', '--dir', target, 'run', 'deploy:check')

  const buildVerifyResult = async (extra = {}, verifyFlags = []) => {
    const autoMergeState = await loadAutoMergeState(state)
    const sessionState = await loadUpgradeSessionState(state)
    const fromVersion = autoMergeState?.fromVersion ?? sessionState?.fromVersion ?? null
    const dbInspection = await inspectTargetDatabaseMigrationStatus(target, { fromVersion })
    const backupDirForRestore = autoMergeState?.backupDir ?? sessionState?.latestBackupDir ?? null
    const restoreCommand =
      autoMergeState?.restoreCommand ??
      (sessionState?.latestBackupDir ? invoke(target, '--restore-files', sessionState.latestBackupDir) : null)
    const restoreBackupHint = backupDirForRestore
      ? formatRestoreBackupHint({ toolDir: DEFAULT_ROOT, targetDir: target, backupDir: backupDirForRestore })
      : null
    const restoreGuidance = formatRestoreVersionGuidance(fromVersion, {
      databaseMigrationStatus: dbInspection.status,
      verifyCommand: dbInspection.verifyCommand,
    })

    if (missingReleaseChanges.length > 0) {
      process.exitCode = 1
      const confirmMergedHint = report.mergedConfirmation
        ? buildConfirmMergedCommand(target, report.mergedConfirmation)
        : null
      return {
        verified: false,
        status: 'partial_missing_changes',
        databaseVerified: report.installedModules.includes('commerce'),
        versionUpdated: true,
        version: report.toVersion,
        missingReleaseChanges,
        ownerConfirmedMerged,
        message:
          'Database and version are updated, but these files are missing new release changes: ' +
          missingReleaseChanges.join(', '),
        messageZh:
          '数据库和版本已更新，但以下文件缺少新版改动：' + missingReleaseChanges.join('、'),
        remediation:
          'Merge the missing release changes into each listed file (or run --confirm-merged after merging if you intentionally kept your local version at overlap), then rerun --verify.',
        remediationCommand: invoke(target, '--plan'),
        ...(confirmMergedHint ? { confirmMergedCommand: confirmMergedHint } : {}),
        ...extra,
        next:
          'Merge the missing release changes into ' +
          missingReleaseChanges.join(', ') +
          ', then rerun: ' +
          invoke(target, '--verify', ...verifyFlags),
      }
    }

    // R5 Item 3: ALWAYS run dependency readiness & native `pnpm run typecheck` on `--verify` for any
    // TypeScript / A7s Builder project (even on a fresh clone with zero local upgrade session records).
    // Never skip typecheck and report exit code 0 when `node_modules` is missing, incomplete, or unchecked!
    const autoMergedFiles = autoMergeState?.autoMergedFiles ?? []
    const filesToTypecheck = [...new Set([...autoMergedFiles, ...ownerConfirmedMerged])].sort()
    const lockfileChanged = Boolean(autoMergeState?.lockfileChanged || sessionState?.lockfileChanged)
    const hasTsProject = existsSync(join(target, 'tsconfig.json')) || existsSync(join(target, 'package.json'))
    const needsTypecheck =
      hasTsProject ||
      filesToTypecheck.length > 0 ||
      Boolean(options.install) ||
      lockfileChanged ||
      Boolean(sessionState?.dependenciesInstallPending) ||
      Boolean(sessionState?.hadCodeChanges)

    let typecheckStatus = null
    const preservedCopies = []
    if (needsTypecheck) {
      let depState = checkProjectDependenciesState(target, sessionState)
      if (options.install) {
        const installed = await installLockedDependencies(target)
        if (!installed.ok) {
          process.exitCode = 1
          const failure = formatUpgradeStepFailure('install', { timedOut: installed.timedOut })
          return {
            verified: false,
            status: 'install_failed',
            ...(installed.timedOut ? { timedOut: true } : {}),
            version: report.toVersion,
            installError: installed.output,
            message: failure.message,
            messageZh: failure.messageZh,
            ...extra,
            next: invoke(target, '--verify', ...verifyFlags, '--install'),
          }
        }
        // R4 Blocker 1: Once `pnpm install --frozen-lockfile` exits 0, clear pending install state
        // immediately and treat dependencies as ready (never loop back on lockfile YAML key order).
        await saveUpgradeSessionState(state, {
          dependenciesInstallPending: false,
          dependenciesInstalledAt: Date.now(),
        })
        depState = { ready: true, reason: null }
      }

      if (depState.ready && depState.manuallyInstalled) {
        await saveUpgradeSessionState(state, {
          dependenciesInstallPending: false,
          dependenciesInstalledAt: Date.now(),
        })
      }

      if (!depState.ready) {
        // Still run read-only static ESM / duplicate-declaration checks on merged code files so
        // deterministic merge syntax/duplicate-symbol bugs are caught immediately, while a clean
        // un-installed project reports `not_checked_yet` with exit code 3 (NEVER 0, NEVER `typecheck_failed`!).
        const staticErrors = filesToTypecheck.length
          ? checkAutoMergedSourceStatically(target, filesToTypecheck)
          : []
        if (staticErrors.length > 0) {
          process.exitCode = 1
          return {
            verified: false,
            status: 'typecheck_failed',
            version: report.toVersion,
            autoMergedFiles,
            ownerConfirmedMerged,
            checkedFiles: filesToTypecheck,
            ...(restoreCommand ? { restoreCommand } : {}),
            ...(restoreBackupHint ? { restoreBackupHint } : {}),
            ...(restoreGuidance ? { restoreGuidance } : {}),
            typecheckError: staticErrors.join('\n'),
            missingReleaseChanges,
            message:
              'Typecheck failed on merged files (' +
              filesToTypecheck.join(', ') +
              '). Review those files or restore the backup.',
            messageZh:
              '合并文件后类型检查未通过，升级未完成。相关合并文件：' +
              filesToTypecheck.join('、'),
            ...extra,
            next: restoreCommand
              ? `Fix the type errors in (${filesToTypecheck.join(', ')}) or restore backup: ${restoreCommand}`
              : `Fix the type errors in (${filesToTypecheck.join(', ')}), then rerun: ${invoke(target, '--verify', ...verifyFlags)}`,
          }
        }
        // R4 Item 5 + R5 Item 3: Exit with code 3 so chained scripts (`--verify && deploy`) NEVER deploy before check finishes!
        process.exitCode = EXIT_NOT_CHECKED_YET
        const installVerifyCmd = invoke(target, '--verify', ...verifyFlags, '--install')
        const reasonText =
          depState.reason === 'stale_lockfile'
            ? 'package.json or pnpm-lock.yaml changed and locked dependencies have not been installed yet.'
            : depState.reason === 'incomplete_node_modules'
              ? 'Project dependencies in node_modules are incomplete or missing required tools.'
              : 'Project dependencies (node_modules) are not installed yet.'
        const reasonZh =
          depState.reason === 'stale_lockfile'
            ? 'package.json 或 pnpm-lock.yaml 已更新，但项目依赖尚未重新安装。'
            : depState.reason === 'incomplete_node_modules'
              ? '项目依赖（node_modules）不完整或缺少必需工具。'
              : '项目尚未安装依赖（缺少 node_modules）。'
        return {
          verified: false,
          status: 'not_checked_yet',
          exitCode: EXIT_NOT_CHECKED_YET,
          typecheck: 'not_checked_yet',
          dependencyState: depState.reason,
          version: report.toVersion,
          autoMergedFiles,
          ownerConfirmedMerged,
          missingReleaseChanges,
          message: `Not checked yet (exit code ${EXIT_NOT_CHECKED_YET}, do NOT deploy yet): ${reasonText} Run --verify --install to install locked dependencies and run pnpm run typecheck.`,
          messageZh: `还没检查（退出码 ${EXIT_NOT_CHECKED_YET}，此时不可部署）：${reasonZh}请运行下方命令安装锁定依赖并运行项目原生类型检查（只有显示完成且退出码为 0 才能部署）。`,
          ...extra,
          next: installVerifyCmd,
        }
      }

      // R4 Blocker 2 + R5 Item 4: Preserve any owner manual edits to `src/routeTree.gen.ts` first,
      // then run the project's native `pnpm run typecheck` (syncs src/routeTree.gen.ts + tsc --noEmit).
      const check = await runProjectTypecheck(target, { historical: state.historical, sessionState })
      if (check.preservedCopy) preservedCopies.push(check.preservedCopy)
      if (check.routeTreeSha && sessionState) {
        await saveUpgradeSessionState(state, { lastGeneratedRouteTreeSha: check.routeTreeSha })
      }
      typecheckStatus = check.mode + ':' + (check.ok ? 'passed' : 'failed')
      if (!check.ok) {
        process.exitCode = 1
        if (check.timedOut) {
          const failure = formatUpgradeStepFailure('typecheck', { timedOut: true })
          return {
            verified: false,
            status: 'typecheck_failed',
            timedOut: true,
            version: report.toVersion,
            autoMergedFiles,
            ownerConfirmedMerged,
            checkedFiles: filesToTypecheck,
            ...(preservedCopies.length ? { preservedCopies } : {}),
            typecheckError: check.output,
            missingReleaseChanges,
            message: failure.message,
            messageZh: failure.messageZh,
            ...extra,
            next: invoke(target, '--verify', ...verifyFlags),
          }
        }
        // R5 Item 6: If typecheck failed with missing-module/dependency errors (e.g., stale or tampered
        // `node_modules`) and `--install` has not been run yet, point `Next:` to `--verify --install` FIRST
        // instead of suggesting a backup restore!
        const installFirst =
          !options.install &&
          (looksLikeDependencyOrModuleError(check.output) || Boolean(sessionState?.dependenciesInstallPending))
        const installVerifyCmd = invoke(target, '--verify', ...verifyFlags, '--install')
        return {
          verified: false,
          status: 'typecheck_failed',
          ...(installFirst ? { dependencyHint: 'reinstall_first' } : {}),
          version: report.toVersion,
          autoMergedFiles,
          ownerConfirmedMerged,
          checkedFiles: filesToTypecheck,
          ...(preservedCopies.length ? { preservedCopies } : {}),
          ...(restoreCommand ? { restoreCommand } : {}),
          ...(restoreBackupHint ? { restoreBackupHint } : {}),
          ...(restoreGuidance ? { restoreGuidance } : {}),
          typecheckError: check.output,
          missingReleaseChanges,
          message: installFirst
            ? 'Project typecheck failed with missing modules or broken node_modules. Install locked dependencies first with --verify --install before considering a restore.'
            : (filesToTypecheck.length
                ? `Typecheck failed after merging files (${filesToTypecheck.join(', ')}).`
                : 'Project typecheck (`pnpm run typecheck`) failed.') +
              ' Review the errors or restore the backup.',
          messageZh: installFirst
            ? '类型检查报缺模块或 node_modules 异常：请先运行下方 --verify --install 重新安装锁定依赖再检查（装完仍报错再排查或恢复备份）。'
            : filesToTypecheck.length
              ? `合并文件后类型检查未通过，升级未完成。相关合并文件：${filesToTypecheck.join('、')}`
              : '项目类型检查（pnpm run typecheck）未通过，升级未完成。',
          ...extra,
          next: installFirst
            ? installVerifyCmd
            : restoreCommand
              ? `Fix the type errors or restore backup: ${restoreCommand}`
              : `Fix the type errors, then rerun: ${invoke(target, '--verify', ...verifyFlags)}`,
        }
      }
    }

    return {
      verified: true,
      status: 'complete',
      version: report.toVersion,
      missingReleaseChanges: [],
      ownerConfirmedMerged,
      ...(preservedCopies.length ? { preservedCopies } : {}),
      ...(partialConfirmedMerged.length
        ? {
            partialConfirmedMerged,
            totalRemainingDiffs,
            partialConfirmedNotice: `Verified with owner-confirmed partial merge: ${totalRemainingDiffs} upstream changes still differ`,
            partialConfirmedNoticeZh: `由站长确认，仍有 ${totalRemainingDiffs} 处与新版不同`,
          }
        : {}),
      ...(ownerConfirmedMerged.length
        ? {
            ownerConfirmedMergedNotice:
              'Owner-confirmed merged (kept local edits): ' + ownerConfirmedMerged.join(', '),
            ownerConfirmedMergedNoticeZh:
              '以下文件由站长确认已合并（保留本地写法）：' + ownerConfirmedMerged.join('、'),
          }
        : {}),
      ...(autoMergedFiles.length ? { autoMergedFiles } : {}),
      ...(typecheckStatus ? { typecheck: typecheckStatus } : {}),
      ...extra,
      next: deploy,
    }
  }

  if (!report.installedModules.includes('commerce')) {
    if (media || options.migrate || selectors.some(key => options[key] !== undefined)) {
      throw new Error('A Commerce database is required. Keep standalone Owner and Media databases separate.')
    }
    if (metadata.some(change => !change.before.equals(change.after))) throw new Error('Incomplete file upgrade.')
    return buildVerifyResult(cleanedMetadataTemps.length ? { cleanedTemps: cleanedMetadataTemps } : {})
  }
  if (options.migrate && (await safeLstat(join(target, '.git')))) requireTracked(target, metadata)
  const { upgradeDatabase } = await import('./upgrade-database.mjs')
  let metadataBackup = null
  const sessionState = await loadUpgradeSessionState(state)
  const result = await upgradeDatabase({
    target,
    options,
    media,
    worker: starterMeta.name,
    outputs: state.outputs,
    apply: Boolean(options.migrate),
    beforeWrite: async ({ databaseMigrated: willMigrateDb = false } = {}) => {
      const current = await inspectUpgrade({ target, strict: true })
      if (
        current.report.conflicts.length ||
        current.report.needsAgentMerge.length ||
        current.report.autoUpgrade.length ||
        (current.report.autoMerged?.length ?? 0) ||
        JSON.stringify(current.review.entries.map(item => item.key)) !==
          JSON.stringify(state.review.entries.map(item => item.key))
      ) {
        throw new Error('Review changed files again: ' + invoke(target, '--plan'))
      }
      await saveReviews(current)
      // Same-batch Item 6 + R4 Blocker 3 + R4 Item 7: Inherit the earlier `--apply-safe` backup
      // (including pre-merge manual file snapshots + latest confirmed manual hashes + generated routeTree)
      // and accurately record whether database migration is actually running.
      const priorBackup = sessionState?.latestBackupDir
        ? await loadVerifiedBackup(target, sessionState.latestBackupDir)
        : null
      const manualSnapshots = []
      for (const rel of sessionState?.manualFiles ?? []) {
        const full = join(target, rel)
        const stat = await safeLstat(full)
        if (!stat?.isFile()) continue
        const bytes = await readFile(full)
        manualSnapshots.push({ file: rel, beforeBytes: null, afterBytes: bytes })
      }
      const generatedSnapshots = []
      for (const rel of GENERATED_EXEMPT_FILES) {
        const full = join(target, rel)
        const stat = await safeLstat(full)
        if (!stat?.isFile()) continue
        const bytes = await readFile(full)
        generatedSnapshots.push({ file: rel, beforeBytes: bytes, afterBytes: bytes })
      }
      metadataBackup = await backupFiles(target, metadata, {
        inheritFrom: priorBackup ? [priorBackup] : [],
        manualSnapshots,
        generatedSnapshots,
        fromVersion: sessionState?.fromVersion ?? report.fromVersion,
        databaseMigrated: Boolean(sessionState?.databaseMigrated || willMigrateDb),
      })
      if (metadataBackup) {
        const metaBackupHint = formatRestoreBackupHint({
          toolDir: DEFAULT_ROOT,
          targetDir: target,
          backupDir: metadataBackup,
        })
        console.error('Metadata backup: ' + invoke(target, '--restore-files', metadataBackup))
        console.error(metaBackupHint.en)
        console.error(metaBackupHint.zh)
      }
    },
  })
  const flags = result.selector
  delete result.selector
  if (options.verify) {
    if (metadata.some(change => !change.before.equals(change.after))) {
      throw new Error('Version metadata is incomplete. Check the original migration result.')
    }
    return buildVerifyResult(
      { ...result, ...(cleanedMetadataTemps.length ? { cleanedTemps: cleanedMetadataTemps } : {}) },
      flags,
    )
  }
  if (!result.confirmed) {
    if (metadataBackup) await markBackupCompleted(metadataBackup)
    return { ...result, next: invoke(target, '--migrate', ...flags) }
  }
  const didMigrateDatabase = Boolean(sessionState?.databaseMigrated || result.databaseMigrated)
  const checked = await inspectUpgrade({ target, strict: true })
  if (
    checked.report.conflicts.length ||
    checked.report.needsAgentMerge.length ||
    checked.report.autoUpgrade.length ||
    (checked.report.autoMerged?.length ?? 0) ||
    checked.report.installedModules.join() !== report.installedModules.join()
  ) {
    throw new Error('Project files changed during migration. Recheck files and history before updating metadata.')
  }
  const written = await install(target, metadata, {
    onTempCreated: (file, tempRel) => appendBackupJournal(metadataBackup, { type: 'temp', file, tempRel }),
    onFileWritten: file => appendBackupJournal(metadataBackup, { type: 'written', file }),
  })
  // If dependencies are already installed and up to date, preserve any manual routeTree edits
  // and sync `src/routeTree.gen.ts` after writing metadata so subsequent plain `--verify` leaves it byte-identical.
  const migratePreservedCopies = []
  let lastGeneratedRouteTreeSha = sessionState?.lastGeneratedRouteTreeSha ?? null
  if (!sessionState?.dependenciesInstallPending) {
    const regen = await tryRegenerateRouteTree(target, { historical: state.historical, sessionState })
    if (regen.preservedCopy) migratePreservedCopies.push(regen.preservedCopy)
    if (regen.ok && regen.sha) lastGeneratedRouteTreeSha = regen.sha
  }
  if (metadataBackup) {
    await markBackupCompleted(metadataBackup)
    const fullRestoreCmd = invoke(target, '--restore-files', metadataBackup)
    await saveUpgradeSessionState(state, {
      latestBackupDir: metadataBackup,
      fromVersion: sessionState?.fromVersion ?? report.fromVersion,
      databaseMigrated: didMigrateDatabase,
      ...(lastGeneratedRouteTreeSha ? { lastGeneratedRouteTreeSha } : {}),
    })
    const prevAuto = await loadAutoMergeState(state)
    if (prevAuto) {
      await saveAutoMergeState(state, {
        autoMergedFiles: prevAuto.autoMergedFiles ?? [],
        backupDir: metadataBackup,
        restoreCommand: fullRestoreCmd,
        fromVersion: sessionState?.fromVersion ?? report.fromVersion,
        lockfileChanged: prevAuto.lockfileChanged,
      })
    }
    const migrateBackupHint = formatRestoreBackupHint({
      toolDir: DEFAULT_ROOT,
      targetDir: target,
      backupDir: metadataBackup,
    })
    const migrateGuidance = formatRestoreVersionGuidance(sessionState?.fromVersion ?? report.fromVersion, {
      databaseMigrationStatus: didMigrateDatabase ? 'migrated' : 'not_migrated',
    })
    return {
      ...result,
      written,
      backup: metadataBackup,
      restoreCommand: fullRestoreCmd,
      restoreBackupHint: migrateBackupHint,
      ...(migratePreservedCopies.length ? { preservedCopies: migratePreservedCopies } : {}),
      ...(migrateGuidance ? { restoreGuidance: migrateGuidance } : {}),
      ...(cleanedMetadataTemps.length ? { cleanedTemps: cleanedMetadataTemps } : {}),
      next: invoke(target, '--verify', ...flags),
    }
  }
  return {
    ...result,
    written,
    ...(migratePreservedCopies.length ? { preservedCopies: migratePreservedCopies } : {}),
    ...(cleanedMetadataTemps.length ? { cleanedTemps: cleanedMetadataTemps } : {}),
    next: invoke(target, '--verify', ...flags),
  }
}

function formatCliSummary(mode, result, reportFile) {
  const lines = []
  if (mode === 'plan' || mode === 'apply-safe') {
    const modeLabelZh = mode === 'plan' ? '升级检查' : '安全写入'
    lines.push(`Upgrade (${mode}) / ${modeLabelZh}: ${result.project} v${result.fromVersion} -> v${result.toVersion}`)
    if (result.resumedFrom) {
      lines.push(`Resumed interrupted upgrade / 已接续上次中断的升级: ${result.resumedFrom}`)
    }
    if (result.cleanedTemps?.length) {
      lines.push(`Cleaned tool temp files / 已清理工具临时文件: ${result.cleanedTemps.length}`)
    }
    if (mode === 'apply-safe') {
      lines.push(`Written files / 已写入文件: ${result.written?.length ?? 0}`)
    } else {
      lines.push(`Safe files to update / 可直接安全更新文件: ${result.autoUpgrade?.length ?? 0}`)
    }
    if (result.autoMerged?.length) {
      lines.push(`Auto-merged (non-sensitive): ${result.autoMerged.join(', ')} (已自动合并)`)
    }
    if (result.lockfileRefreshed) {
      lines.push('Lockfile refreshed: pnpm-lock.yaml (锁文件已自动更新)')
    } else if (result.lockfileRefreshFallback) {
      lines.push(`Lockfile auto-refresh skipped: ${result.lockfileRefreshFallback} (锁文件需手动更新)`)
    }
    if (result.autoMergedNotices?.length) {
      for (const noticeFile of result.autoMergedNotices) {
        lines.push(
          `[Review Notice / 请单独检查] ${noticeFile} was cleanly auto-merged — please review its diff before deploying. / ${noticeFile} 已无冲突自动合并，部署前请单独看一眼改动。`,
        )
      }
    }
    if (result.migrationsToApply?.length) {
      lines.push(`Pending SQL migrations: ${result.migrationsToApply.join(', ')} (待执行数据库迁移)`)
    }
    if (result.conflicts?.length) {
      lines.push(`Conflicts (${result.conflicts.length}): ${result.conflicts.map(c => c.path).join(', ')} (冲突)`)
    }
    if (result.needsAgentMerge?.length) {
      lines.push(`Needs manual merge (${result.needsAgentMerge.length}): ${result.needsAgentMerge.join(', ')} (需手动合并)`)
      const checkByFile = new Map((result.mergeChecks ?? []).map(item => [item.file, item]))
      // Blocker 1 Item 5: Always show merge instructions and missing upstream hunks FIRST,
      // then show confirmation options AFTER merge guidance.
      if (result.merges?.length) {
        lines.push(`Merge previews: ${dirname(result.merges[0].folder)} (合并参考目录)`)
        for (const item of result.merges) {
          const check = checkByFile.get(item.file)
          const sensitiveTag = check?.sensitive ? ' [sensitive / 敏感]' : ''
          lines.push(`  - ${item.file} (${item.status})${sensitiveTag}`)
          const missingHunks = check?.mergeProgress?.missingHunks ?? []
          if (missingHunks.length > 0) {
            lines.push(`    仍缺新版改动 / Missing upstream hunks (${missingHunks.length}):`)
            for (const hunk of missingHunks.slice(0, 4)) {
              lines.push(`      ${hunk.summary}`)
            }
            if (missingHunks.length > 4) {
              lines.push(`      ... +${missingHunks.length - 4} more`)
            }
          }
          if (item.diffCommand) {
            lines.push(`    看差异 / View diff: ${item.diffCommand}`)
          }
          if (item.applyProposedCommand) {
            const suffix = item.status === 'conflict' ? '  # 请先处理 <<<<<<< 冲突标记 / resolve conflict markers first' : ''
            lines.push(`    采用建议结果 / Apply proposed: ${item.applyProposedCommand}${suffix}`)
          }
        }
      }
      if (result.confirmation) {
        const sensitiveList = result.confirmation.sensitive ?? []
        lines.push('After merging, confirm only when ready / 合并完成后再按实际情况确认：')
        if (sensitiveList.length > 0) {
          lines.push(
            `  Sensitive files must be typed manually (replace FILE_PATH with each path below, one --confirm-sensitive FILE_PATH per file) / 以下敏感文件必须逐个手填路径（每个文件加一个 --confirm-sensitive FILE_PATH 并替换为具体路径）:`,
          )
          for (const sFile of sensitiveList) {
            lines.push(`    * ${sFile}`)
          }
        }
        if (result.confirmMergedCommand) {
          const mergedNote = result.confirmation.canConfirmMerged
            ? 'Confirm merged (kept local edits / 我已合并并保留本地写法)'
            : 'After merging changes into the files above, confirm merged / 合并新版改动后再确认「已合并」（零合并将被拒绝）'
          lines.push(`  ${mergedNote}: ${result.confirmMergedCommand}`)
        }
        if (result.confirmCommand) {
          lines.push(`  Optional skip (NOT recommended / 可选暂先跳过，不推荐): ${result.confirmCommand}`)
          lines.push(
            `  Warning: Confirming without merging means these files will miss new release changes: ${result.needsAgentMerge.join(', ')} (确认跳过后，以下文件将缺少新版改动：${result.needsAgentMerge.join('、')})`,
          )
        }
      }
    } else if (result.missingReleaseChanges?.length) {
      lines.push(`Missing release changes: ${result.missingReleaseChanges.join(', ')} (缺少新版改动)`)
      if (result.confirmMergedCommand) {
        lines.push(`Confirm merged (kept local edits / 若合并后重叠处保留本地写法可确认完成): ${result.confirmMergedCommand}`)
      }
    }
    if (result.backup) {
      lines.push(`File backup: ${result.backup} (文件备份)`)
      if (result.restoreCommand) lines.push(`Restore files: ${result.restoreCommand} (一键恢复文件)`)
      if (result.restoreBackupHint) {
        lines.push(result.restoreBackupHint.en)
        lines.push(result.restoreBackupHint.zh)
      }
      if (result.restoreGuidance) {
        lines.push(`Restore note: ${result.restoreGuidance.en}`)
        lines.push(result.restoreGuidance.zh)
      }
    }
    if (result.preservedCopies?.length) {
      lines.push('Preserved copies of manual edits before regeneration / 重新生成前已先另存手工修改副本：')
      for (const item of result.preservedCopies) {
        lines.push(`  - ${item.file} -> ${item.copyPath}`)
      }
    }
  } else if (mode === 'confirm-merge') {
    lines.push(`Confirmed skip for: ${(result.confirmed ?? []).join(', ')} (已确认暂先跳过)`)
    if (result.warning) lines.push(`Warning: ${result.warning}`)
  } else if (mode === 'confirm-merged') {
    lines.push(`Confirmed merged (kept local edits): ${(result.confirmed ?? []).join(', ')} (已确认合并完成，保留本地写法)`)
    if (result.noticeZh) lines.push(result.noticeZh)
    if (result.partialConfirmedMerged?.length) {
      lines.push(
        `Remaining upstream changes still differing (${result.totalRemainingDiffs ?? result.partialConfirmedMerged.length}) / 以下新版改动行仍未合入（由站长确认保留本地写法）：`,
      )
      for (const item of result.partialConfirmedMerged) {
        lines.push(`  - ${item.file} (${item.remainingCount} upstream changes still differ / 仍有 ${item.remainingCount} 处与新版不同):`)
        for (const h of (item.missingHunks ?? []).slice(0, 6)) {
          lines.push(`      ${h.summary}`)
        }
        if ((item.missingHunks?.length ?? 0) > 6) {
          lines.push(`      ... +${item.missingHunks.length - 6} more`)
        }
      }
    }
  } else if (mode === 'restore-files') {
    lines.push(`Restored files: ${result.restored?.length ?? 0} (已恢复文件)`)
    if (result.preservedCopies?.length) {
      lines.push('Preserved copies of your post-upgrade edits / 已为你另存升级后的新增修改副本：')
      for (const item of result.preservedCopies) {
        lines.push(`  - ${item.file} -> ${item.copyPath}`)
      }
    }
    if (result.cleanedTemps?.length) {
      lines.push(`Cleaned tool temp files: ${result.cleanedTemps.length} (已清理工具临时文件)`)
    }
    if (result.clearedReviewScopes) {
      lines.push(`Cleared saved confirmation records: ${result.clearedReviewScopes} (已清空保存的确认记录)`)
    }
    if (result.restoreGuidance) {
      lines.push(result.restoreGuidance.en)
      lines.push(result.restoreGuidance.zh)
    }
  } else if (mode === 'migrate') {
    lines.push(
      `Database (${result.location} · ${result.mode}): ${result.confirmed ? 'migrated (已完成迁移)' : 'preview only (仅预览)'}`,
    )
    if (result.written?.length) lines.push(`Updated metadata: ${result.written.join(', ')} (已更新版本标记)`)
    if (result.restoreCommand) {
      lines.push(`Restore all upgraded files (one command): ${result.restoreCommand} (一键退回全部文件与版本号)`)
    }
    if (result.restoreBackupHint) {
      lines.push(result.restoreBackupHint.en)
      lines.push(result.restoreBackupHint.zh)
    }
    if (result.restoreGuidance) {
      lines.push(result.restoreGuidance.en)
      lines.push(result.restoreGuidance.zh)
    }
    if (result.databaseRecovery) {
      const rec = result.databaseRecovery
      lines.push(`Database backup: ${rec.databaseFile ?? rec.receiptFile} (数据库备份)`)
      lines.push('Database restore steps / 本地数据库恢复步骤:')
      for (const step of rec.restoreSteps) lines.push('  ' + step)
    } else if (result.recovery) {
      lines.push(`Database recovery directory: ${result.recovery} (数据库恢复目录)`)
    }
  } else if (mode === 'verify') {
    if (result.verified) {
      if (result.partialConfirmedMerged?.length) {
        const n = result.totalRemainingDiffs ?? result.partialConfirmedMerged.reduce((s, i) => s + i.remainingCount, 0)
        lines.push(
          `Verified with owner-confirmed partial merge (v${result.version}): ${n} upstream changes still differ — 验证通过（由站长确认，仍有 ${n} 处与新版不同）`,
        )
        for (const item of result.partialConfirmedMerged) {
          lines.push(`  - ${item.file}: ${item.remainingCount} upstream changes still differ (仍有 ${item.remainingCount} 处与新版不同)`)
        }
      } else {
        lines.push(`Verified: complete (v${result.version}) — 验证通过：升级已完成`)
      }
      if (result.ownerConfirmedMerged?.length) {
        lines.push(`Owner-confirmed merged (kept local edits): ${result.ownerConfirmedMerged.join(', ')}`)
        lines.push(`以下文件由站长确认已合并（保留本地写法）：${result.ownerConfirmedMerged.join('、')}`)
      }
      if (result.preservedCopies?.length) {
        lines.push('Preserved copies of manual edits before regeneration / 重新生成前已先另存手工修改副本：')
        for (const item of result.preservedCopies) {
          lines.push(`  - ${item.file} -> ${item.copyPath}`)
        }
      }
    } else if (result.status === 'not_checked_yet') {
      lines.push(`Verified: NOT CHECKED YET (v${result.version}, exit code ${EXIT_NOT_CHECKED_YET}) — 还没检查（退出码 ${EXIT_NOT_CHECKED_YET}，不可部署）`)
      if (result.message) lines.push(result.message)
      if (result.messageZh) lines.push(result.messageZh)
    } else if (result.status === 'install_failed') {
      lines.push(`Verified: FAILED (v${result.version}) — dependency install failed (验证失败：依赖安装未通过)`)
      if (result.message) lines.push(result.message)
      if (result.messageZh) lines.push(result.messageZh)
      if (result.installError) {
        lines.push('Install error / 安装报错:\n' + result.installError.split('\n').slice(0, 12).join('\n'))
      }
    } else if (result.status === 'typecheck_failed') {
      lines.push(`Verified: FAILED (v${result.version}) — typecheck failed after merge (验证失败：合并后类型检查未通过)`)
      if (result.message) lines.push(result.message)
      if (result.messageZh) lines.push(result.messageZh)
      const checkedList = result.checkedFiles?.length ? result.checkedFiles : result.autoMergedFiles
      if (checkedList?.length) {
        lines.push(`Merged files checked / 检查的合并文件: ${checkedList.join(', ')}`)
      }
      if (result.restoreCommand) {
        lines.push(`Restore backup / 一键恢复备份: ${result.restoreCommand}`)
      }
      if (result.restoreBackupHint) {
        lines.push(result.restoreBackupHint.en)
        lines.push(result.restoreBackupHint.zh)
      }
      if (result.restoreGuidance) {
        lines.push(result.restoreGuidance.en)
        lines.push(result.restoreGuidance.zh)
      }
      if (result.typecheckError) {
        lines.push('Typecheck error / 类型检查报错:\n' + result.typecheckError.split('\n').slice(0, 12).join('\n'))
      }
    } else {
      lines.push(`Verified: PARTIAL (v${result.version}) — missing release changes (验证结果：部分完成，缺少新版改动)`)
      if (result.message) lines.push(result.message)
      if (result.messageZh) lines.push(result.messageZh)
      if (result.remediation) lines.push(`Remediation / 补救办法: ${result.remediation}`)
      if (result.confirmMergedCommand) {
        lines.push(`Confirm merged (kept local edits / 若合并后重叠处保留本地写法可确认完成): ${result.confirmMergedCommand}`)
      }
    }
  }
  if (reportFile) lines.push(`Full JSON report: ${reportFile} (完整报告)`)
  if (result.next) lines.push(`Next: ${result.next}`)
  if (result.next) lines.push(`下一步：${result.next}`)
  return lines.join('\n') + '\n'
}

async function main() {
  assertSupportedNodeVersion()
  const flag = { type: 'boolean' }
  const string = { type: 'string' }
  const { values, tokens } = parseArgs({
    tokens: true,
    options: {
      target: string, to: string, 'apply-safe': flag, 'restore-files': string, plan: flag, help: flag, json: flag,
      'confirm-merge': string, 'confirm-merged': string, 'confirm-sensitive': { type: 'string', multiple: true },
      migrate: flag, yes: flag, verify: flag, install: flag,
      ...Object.fromEntries(selectors.map(name => [name, ['local', 'remote-config'].includes(name) ? flag : string])),
    },
  })
  const unique = tokens.filter(token => token.name !== 'confirm-sensitive')
  if (new Set(unique.map(token => token.name)).size !== unique.length) throw new Error('Specify each option only once.')
  if (values.help) {
    console.log([
      'Usage: pnpm upgrade:starter --target <project> [--to <version>] --plan [--json]',
      '       pnpm upgrade:starter --target <project> --apply-safe [--json]',
      '       pnpm upgrade:starter --target <project> --restore-files <backup> [--json]',
      '       pnpm upgrade:starter --target <project> --confirm-merge <digest> [--confirm-sensitive FILE_PATH ...] [--json]',
      '       pnpm upgrade:starter --target <project> --confirm-merged <digest> [--confirm-sensitive FILE_PATH ...] [--json]',
      '       pnpm upgrade:starter --target <project> --migrate <database> [--yes] [--json]',
      '       pnpm upgrade:starter --target <project> --verify [<database>] [--install] [--json]',
      'Use one Commerce target. Shared Media is checked automatically.',
      '  --local or --local-port <port>  (stopped 127.0.0.1 test preview)',
      '  --local-id <UUID> --local-state <absolute directory> --origin <URL> --mode test|live',
      '  --remote-config  (authorized deployment variables and saved resource receipt)',
      '  --remote <UUID> --profile <name> --origin <URL> --mode test|live',
      'Only --migrate with interactive confirmation or explicit --yes can apply SQL.',
      'Only --verify accepts --install to run `pnpm install --frozen-lockfile` before native `pnpm run typecheck`.',
      'Exit codes for --verify: 0 = complete (safe to deploy), 3 = not checked yet (do NOT deploy), 1 = failed or missing changes.',
      'Pass --json to print the full JSON payload to stdout; otherwise a concise summary is printed and the full JSON report is saved externally.',
    ].join('\n'))
    return
  }
  const hasConfirm = values['confirm-merge'] !== undefined || values['confirm-merged'] !== undefined
  if ((!hasConfirm && values['confirm-sensitive']) ||
      [
        values.plan,
        values['apply-safe'],
        values.migrate,
        values.verify,
        values['confirm-merge'] !== undefined,
        values['confirm-merged'] !== undefined,
        values['restore-files'] !== undefined,
      ].filter(Boolean).length !== 1 ||
      (values.yes && !values.migrate) ||
      (values.install && !values.verify) ||
      (!values.plan && values.to !== undefined) ||
      (!values.migrate && !values.verify && selectors.some(key => values[key] !== undefined))) {
    throw new Error('Choose --plan, --apply-safe, --confirm-merge, --confirm-merged, --restore-files, --migrate or --verify. Only --migrate accepts --yes and only --verify accepts --install.')
  }
  if (!values.target) throw new Error('Set --target to a generated project directory.')

  const mode = values['restore-files'] !== undefined ? 'restore-files'
    : values['confirm-merge'] !== undefined ? 'confirm-merge'
      : values['confirm-merged'] !== undefined ? 'confirm-merged'
        : values.migrate ? 'migrate'
          : values.verify ? 'verify'
            : values['apply-safe'] ? 'apply-safe'
              : 'plan'

  let planState = null
  let result
  if (mode === 'restore-files') result = await restoreFiles(values.target, values['restore-files'])
  else if (mode === 'confirm-merge') result = await confirmMerge(values, 'skipped')
  else if (mode === 'confirm-merged') result = await confirmMerge(values, 'merged')
  else if (mode === 'migrate' || mode === 'verify') result = await completeUpgrade(values)
  else if (mode === 'apply-safe') result = await applySafe(values.target)
  else {
    planState = await inspectUpgrade({ target: values.target, toVersion: values.to, review: true })
    result = planState.report
  }

  if (mode === 'plan') {
    const disposable = basename(DEFAULT_ROOT).startsWith('a7s-upg-') && !(await safeLstat(join(DEFAULT_ROOT, 'template/node_modules')))
    const realTarget = planState.target
    const hasPendingWrites = result.autoUpgrade.length > 0 || (result.autoMerged?.length ?? 0) > 0
    if (result.needsAgentMerge.length) {
      result.merges = await previewMerges(planState, DEFAULT_ROOT)
    }
    if (result.confirmation) {
      result.confirmCommand = buildConfirmCommand(realTarget, result.confirmation)
      result.confirmMergedCommand = buildConfirmMergedCommand(realTarget, result.confirmation)
      result.confirmation.command = result.confirmCommand
      result.confirmation.confirmMergedCommand = result.confirmMergedCommand
    } else if (result.mergedConfirmation) {
      result.confirmMergedCommand = buildConfirmMergedCommand(realTarget, result.mergedConfirmation)
      result.mergedConfirmation.confirmMergedCommand = result.confirmMergedCommand
    }

    if (result.unsupportedVersion) {
      // Preserve the explicit unsupported-version migration guidance in result.next.
    } else if (result.conflicts.length) {
      result.next = nextReview({ report: result, target: realTarget })
    } else if (!disposable && !hasPendingWrites && !result.needsAgentMerge.length) {
      const hasCommerce = result.installedModules.includes('commerce')
      const hasMedia = result.installedModules.includes('media')
      const metaCurrent =
        planState.starterMeta.version === result.toVersion &&
        planState.starterMeta.source === result.starterMetaPatch.starterJson.source
      result.next = hasCommerce
        ? metaCurrent ? invoke(realTarget, '--verify', '--local') : await nextDatabase(realTarget)
        : hasMedia
          ? 'Stop. Check the separate Owner database and Media history manually.'
          : metaCurrent ? invoke(realTarget, '--verify') : invoke(realTarget, '--apply-safe')
    } else if (!disposable && !hasPendingWrites && result.needsAgentMerge.length) {
      result.next = nextReview({ report: result, target: realTarget })
    } else if (!disposable && hasPendingWrites) {
      result.next = invoke(realTarget, '--apply-safe')
    } else {
      result.next = CROSS_PLATFORM_APPLY_COMMAND
    }
  }

  let reportFile = null
  try {
    reportFile = await saveUpgradeReport(values.target, mode, result)
    result.reportFile = reportFile
  } catch {
    // Never fail an upgrade or verification solely because report persistence could not write.
  }

  if (values.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    if (result.next) console.error('Next: ' + result.next)
  } else {
    process.stdout.write(formatCliSummary(mode, result, reportFile))
  }
  if (result.conflicts?.length) process.exitCode = 1
}

export async function runUpgradeCli() {
  try {
    await main()
  } catch (error) {
    process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n')
    process.exitCode = 1
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  void runUpgradeCli()
}
