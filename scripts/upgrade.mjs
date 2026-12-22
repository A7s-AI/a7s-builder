import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { checkCommerceMigrationPairing, planSharedBaseUpgrades } from './base-upgrade.mjs'
import { combinedEntry, combinedFile, configureMediaTypes, configureModules } from './media-install.mjs'
import { configureProjectChecks, syncModuleLock } from './project-checks.mjs'
import { compareSemver, parseSemver } from './release/semver.mjs'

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
  'site.config.json',
  'DESIGN.md',
  'src/styles/design-tokens.css',
  'src/routes/index.tsx',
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
const CREATE_IF_MISSING_USER_OWNED = new Set(['src/styles/design-tokens.css', ACCOUNT_CUSTOM, ...MARKETING_POSTERS])
const USER_OWNED_PREFIXES = ['public/sample/', 'app-migrations/', 'src/routes/app/']

async function safeLstat(filePath) {
  try {
    return await lstat(filePath)
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    throw error
  }
}

async function checkPath(target, relativePath) {
  let cursor = target
  for (const part of relativePath.split('/')) {
    cursor = join(cursor, part)
    const item = await safeLstat(cursor)
    if (item?.isSymbolicLink()) throw new Error(`Refusing symbolic link: ${relativePath}`)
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
  let entries = []
  try {
    const out = execFileSync('git', ['-C', repoRoot, '--no-replace-objects', 'ls-tree', '-r', '--name-only', baseCommit], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
      maxBuffer: 16 * 1024 * 1024,
    })
    entries = out.split('\n').filter(Boolean)
  } catch {
    return pathMap
  }
  const treeSet = new Set(entries)
  const addPrefix = prefix => {
    for (const full of treeSet) {
      if (full.startsWith(prefix)) {
        pathMap.set(full.slice(prefix.length), full)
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

function normalizedBytesEqual(a, b) {
  if (a.equals(b)) return true
  return a.toString('utf8').replace(/\r\n?/g, '\n') === b.toString('utf8').replace(/\r\n?/g, '\n')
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
async function buildExpectedOutputs({ repoRoot, projectName, installedModules }) {
  const withCommerce = installedModules.includes('commerce')
  const withMarketing = installedModules.includes('marketing')
  const withMedia = installedModules.includes('media')
  const withSandbox = installedModules.includes('sandbox')
  const withLaunch = installedModules.includes('launch-assistant')

  const templateDir = join(repoRoot, 'template')
  const commerceE2eScripts = ['test:e2e:commerce', 'test:e2e:commerce:mock', 'test:e2e:commerce:sandbox', 'test:e2e:commerce:cleanup']
  const outputs = new Map()
  for (const relative of await filesUnder(templateDir)) {
    if (['starter.json', 'src/starter-meta.ts', 'media/route.tsx.template'].includes(relative)) continue
    if (!withCommerce && (relative === 'playwright.commerce.config.ts' || relative.startsWith('tests/e2e-commerce/'))) continue
    if (relative.startsWith('src/features/installed/')) continue
    if (relative.startsWith('public/sample/') && !(withMarketing && MARKETING_POSTERS.has(relative))) continue
    if (RENDER_ONLY_FILES.has(relative) && !(withMedia && withLaunch)) continue

    const input = await readFile(join(templateDir, relative))
    if (relative === 'package.json') {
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
      outputs.set(relative, await readFile(join(modDir, relative)))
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
    outputs.set('src/routes/media.tsx', await readFile(join(templateDir, 'media/route.tsx.template')))
  }
  if (withMedia && withCommerce) {
    outputs.set(combinedFile, Buffer.from(combinedEntry, 'utf8'))
  }

  return outputs
}

export async function planStarterUpgrade({ target: targetArg, repoRoot = DEFAULT_ROOT, toVersion: toVersionOverride }) {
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
    throw new Error('Missing starter.json. Only projects generated by A7s Builder can be planned with upgrade:starter.')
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
  const withCommerce = installedModules.includes('commerce')
  const withMarketing = installedModules.includes('marketing')
  const withMedia = installedModules.includes('media')

  const posters = withMarketing && await inspectMarketingPosters(target)
  const posterMerge = posters && !posters.complete && posters.note
  const outputs = await buildExpectedOutputs({
    repoRoot,
    projectName: starterMeta.name,
    installedModules,
  })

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

  const autoUpgradeSet = new Set(basePlan.upgrades)
  const newFilesSet = new Set()
  const userOwned = []
  const needsAgentMerge = []
  const notes = [...basePlan.notes]
  if (posterMerge) notes.push(posterMerge)
  const baseCommit = await resolveHistoricalCommit(repoRoot, starterMeta, fromVersion, notes)
  const historicalRepoPaths = buildHistoricalRepoPathMap(repoRoot, baseCommit, installedModules)

  for (const [relative, expectedBytes] of outputs.entries()) {
    await checkPath(target, relative)
    const stat = await safeLstat(join(target, relative))
    if (posterMerge && (relative === HERO || relative === HERO_TEST)) {
      needsAgentMerge.push(relative)
      continue
    }
    if (!stat) {
      if (posterMerge && MARKETING_POSTERS.has(relative)) continue
      if (!isUserOwnedPath(relative) || CREATE_IF_MISSING_USER_OWNED.has(relative)) {
        autoUpgradeSet.add(relative)
        newFilesSet.add(relative)
      }
      continue
    }
    if (!stat.isFile()) continue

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
    if (relative === 'src/routeTree.gen.ts' && GENERATED_ROUTE_TREES.has(createHash('sha256').update(currentBytes).digest('hex'))) {
      autoUpgradeSet.delete(relative)
      notes.push('Keep the generated src/routeTree.gen.ts in place. Run pnpm typecheck after merging routes to regenerate it.')
      continue
    }
    if (autoUpgradeSet.has(relative)) continue

    // If the on-disk file matches the exact unmodified upstream bytes from the project's prior release,
    // classify it for safe fast-forward upgrade rather than manual merge.
    const historicalRepoPath = historicalRepoPaths.get(relative)
    if (baseCommit && historicalRepoPath && !['package.json', 'pnpm-lock.yaml', 'tsconfig.json', 'cloudflare.config.ts'].includes(relative)) {
      const historicalBytes = readHistoricalGitFile(repoRoot, baseCommit, historicalRepoPath)
      if (historicalBytes && normalizedBytesEqual(currentBytes, historicalBytes)) {
        autoUpgradeSet.add(relative)
        continue
      }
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
    ...(typeof starterMeta.name === 'string' ? { name: starterMeta.name } : {}),
    source: nextSource,
  }

  return {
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
}

async function main() {
  const { values } = parseArgs({
    options: {
      target: { type: 'string' },
      to: { type: 'string' },
      plan: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  })

  if (values.help) {
    process.stdout.write(
      [
        'Usage: pnpm upgrade:starter --target <project-dir> [--to <version>] --plan',
        '',
        'Inspects starter.json, installed modules, base-upgrade contracts, Commerce migration triad',
        'pairing, and UPGRADING.md entries to classify autoUpgrade / userOwned / needsAgentMerge files.',
      ].join('\n') + '\n',
    )
    return
  }

  if (!values.plan) {
    throw new Error('Pass --plan to inspect the three-way upgrade classification and UPGRADING.md steps before modifying files.')
  }

  const report = await planStarterUpgrade({ target: values.target, toVersion: values.to })
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  if (report.conflicts.length > 0) {
    process.exitCode = 1
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch(error => {
    process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n')
    process.exitCode = 1
  })
}
