import { randomBytes } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diagnose } from './growth/site.mjs'
import {
  checkBaseRuntimeCompatibility,
  checkCommerceMigrationPairing,
  extractTopLevelRuntimeExports,
  planSharedBaseUpgrades,
  stripJsCommentsOnly,
} from './base-upgrade.mjs'
import { planMediaTestUpgrade } from './media-upgrade.mjs'
import { inspectMarketingPosters, marketingPosterFiles } from './upgrade.mjs'
import { configureProjectChecks, syncModuleLock } from './project-checks.mjs'
import { combinedEntry, combinedFile, configureMediaTypes, configureModules, replaceProjectFile } from './media-install.mjs'
import { createInterface } from 'node:readline/promises'
import {
  buildCommerceConfirmationCommands,
  formatAmbiguityNotice,
  formatCommerceConfirmationNotice,
  formatCommerceQuestionPrompt,
  formatCommerceSkippedNotice,
  formatNoCommerceFooterNotice,
  formatZeroMatchNotice,
  inferColorMode,
  inferWithDiagnostics,
  PAID_FEATURES as paidFeatures,
  PRESET_FEATURES as presetFeatures,
} from './infer.mjs'
import {
  assertSupportedNodeVersion,
  CliUsageError,
  parseCreateArgs,
  validateModuleName,
  validatePresetArg,
  validateThemeArg,
} from './lib/cli-guard.mjs'
import { formatCreateSummary, formatPlanSummary } from './lib/cli-output.mjs'
import { suggestInstallRegistry } from './lib/install-source.mjs'
import { ensureLocalDevVars, findExistingEnvFiles, isExistingEnvFilename } from './lib/dev-vars.mjs'
import { renderFaviconSvg } from './lib/favicon.mjs'
import { buildProductConfig, isCustomProductConfig, loadProductConfigArg } from './lib/product-config.mjs'
import { renderProjectReadme } from './lib/project-readme.mjs'
import { assertUnmixedSource, downloadLargeSamples, missingLargeSamples, sourceRevision as readSourceRevision } from './lib/release-source.mjs'
import { MEDIA_STUDIO_MODULES, needsStudioRoute, stripStudioFromRouteTree } from './lib/studio-route.mjs'
import { compileDesignMarkdown } from '../template/scripts/design-compiler.mjs'
import { resolveDesignMarkdown } from '../template/scripts/design.mjs'
import { recordWishStart } from '../template/scripts/wish-timing.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const template = join(root, 'template')
const commerceSource = join(root, 'modules', 'commerce')
const marketingSource = join(root, 'modules', 'marketing')
const sandboxSource = join(root, 'modules', 'sandbox')
const generator = 'a7s-builder'
const supportedGenerators = new Set(['a7s-builder', 'a7s-starter'])
const version = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version
const features = {
  'launch-assistant': ['launch-kit.zip', 'launch-copy.txt', 'poster.jpg', 'voiceover.mp3', 'captions.vtt', 'launch-film.mp4', 'launch-film-no-music.mp4'],
  image: ['poster.jpg'],
  video: ['launch-film.mp4', 'launch-film-no-music.mp4', 'captions.vtt'],
  tts: ['voiceover.mp3', 'captions.vtt'],
  'agent-api': ['launch-copy.txt'],
  media: [],
  a7s: [],
  marketing: marketingPosterFiles,
  sandbox: [],
}

const OPENROUTER_ADDON_FILES = new Set([
  'src/media/ai/openrouter-text.ts',
  'src/media/ai/text-script.ts',
  'media/text-provider.ts',
])

function list(value) {
  return (value ?? '').split(',').map(entry => entry.trim()).filter(Boolean)
}

async function exists(path) {
  try { return await lstat(path) }
  catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

async function readJson(path) {
  if (!(await exists(path))?.isFile()) return null
  return JSON.parse(await readFile(path, 'utf8'))
}

const ALLOWED_DOT_DIRS = new Set(['.github', '.agents', '.claude'])

async function filesUnder(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    if (entry.isDirectory() && ((entry.name.startsWith('.') && !ALLOWED_DOT_DIRS.has(entry.name)) || ['node_modules', 'dist', 'test-results', 'playwright-report', '__pycache__'].includes(entry.name))) continue
    if (entry.name === '.DS_Store' || (entry.name.startsWith('.dev.vars') && entry.name !== '.dev.vars.example') ||
        entry.name.startsWith('.env') || entry.name.endsWith('.secrets.json')) continue
    // Map keys and module contracts use '/', including on Windows.
    const relative = posix.join(prefix, entry.name)
    if (entry.isDirectory()) files.push(...await filesUnder(join(directory, entry.name), relative))
    else if (entry.isFile()) files.push(relative)
  }
  return files.sort()
}

async function checkPath(target, path) {
  let cursor = target
  for (const part of path.split('/')) {
    cursor = join(cursor, part)
    const item = await exists(cursor)
    if (item?.isSymbolicLink()) throw new Error(`Refusing symbolic link: ${path}`)
  }
}

// Only adapt the module's new files. The normal exclusive writes preserve existing components.
function withOwnerPosters(relative, bytes, { src, srcSet, widths }) {
  if (relative === 'src/blocks/hero.tsx') {
    const hero = bytes.toString('utf8')
    const attributes = /src="\/sample\/poster-960\.webp"\s+srcSet="[^"]+"(\s+sizes="[^"]+")/
    if (!attributes.test(hero)) throw new Error('Cannot safely configure the marketing hero for custom posters.')
    const image = `src="${src}"` + (srcSet
      ? `\n                  srcSet="${srcSet}"\n                  onError={event => event.currentTarget.removeAttribute('srcset')}`
      : '')
    return hero.replace(attributes, (_, sizes) => image + (srcSet ? sizes : ''))
      .replace("'/sample/poster.jpg'", `'${src}'`)
  }
  if (relative === 'tests/marketing/navigation.spec.ts') {
    // The protected preview test uses a 700px image slot at 1x.
    const width = widths.find(value => value >= 700) ?? widths.at(-1)
    return bytes.toString('utf8')
      .replace('/sample/poster-960.webp', width ? `/sample/poster-${width}.webp` : src)
      .replaceAll('main img[srcset]', 'main img[src*="/sample/poster"]')
  }
  return bytes
}

// The random part keeps two products apart in one Cloudflare account, even when they were created in the same folder
// or on different computers. A plan writes nothing, so it cannot know the suffix the real run will draw.
const UNDECIDED_SUFFIX = '<random>'

function workerNamePrefix(target) {
  const slug = basename(target).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const start = /^[a-z]/.test(slug) ? slug : slug ? 'studio-' + slug : 'launch-studio'
  return start.slice(0, 48).replace(/-+$/, '')
}

function sourceRevision() {
  return readSourceRevision(root)
}

export function parseConfirmAnswer(rawAnswer) {
  const answer = String(rawAnswer ?? '').trim().toLowerCase()
  if (!answer) return false
  return /^(?:y|yes|1|true|是|要|装|好|确认)$/i.test(answer)
}

async function defaultAskConfirm(question) {
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  try {
    return parseConfirmAnswer(await rl.question(question))
  } finally {
    rl.close()
  }
}

export async function create({
  argv = process.argv.slice(2),
  nodeVersion = process.versions.node,
  isTTY = Boolean(process.stdin.isTTY && process.stderr.isTTY && process.env.STARTER_NON_INTERACTIVE !== '1'),
  askConfirm = defaultAskConfirm,
} = {}) {
  const generatedAt = Date.now()
  assertSupportedNodeVersion({ version: nodeVersion })
  const values = parseCreateArgs(argv)
  if (values.help) {
    process.stdout.write('pnpm create:starter --target PATH [--preset launch-assistant | --modules image,video,tts,agent-api,a7s,media,marketing,sandbox,commerce,credit-packs | --brief FILE] [--product-config JSON_OR_PATH] [--theme PRESET_OR_MODE] [--design SLUG] [--add MODULE] [--name WORKER] [--plan]\n')
    return
  }
  assertUnmixedSource(root)
  if (!values.target) throw new CliUsageError('请使用 --target 指定目标目录。（Set --target to an empty or previously generated directory.）')
  validatePresetArg(values.preset)
  const themeChoice = validateThemeArg(values.theme)
  const target = resolve(values.target)
  const existing = await exists(target)
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink())) throw new Error('Target must be a directory.')
  const rawEntries = existing ? (await readdir(target)).filter(name => name !== '.git' && name !== '.DS_Store') : []
  const preExistingEnvFiles = rawEntries.filter(isExistingEnvFilename).sort()
  const entries = rawEntries.filter(name => !isExistingEnvFilename(name))
  const markerPath = join(target, 'starter.json')
  if ((await exists(markerPath))?.isSymbolicLink()) throw new Error('Refusing symbolic link: starter.json')
  const metadata = await readJson(markerPath)
  const fromStarter = supportedGenerators.has(metadata?.generator)
  const briefPath = values.brief ? resolve(values.brief) : null
  const brief = briefPath ? await readFile(briefPath, 'utf8') : null
  const productConfigInput = loadProductConfigArg(values['product-config'])
  const briefColorMode = brief ? inferColorMode(brief) : null
  const themeColorMode = themeChoice && ['light', 'dark', 'system'].includes(themeChoice) ? themeChoice : null
  const themePreset = themeChoice && !['light', 'dark', 'system'].includes(themeChoice) ? themeChoice : null
  const rawProductConfig = buildProductConfig({
    input: productConfigInput
      ? {
          ...productConfigInput,
          theme: {
            ...(productConfigInput.theme && typeof productConfigInput.theme === 'object' ? productConfigInput.theme : {}),
            ...(themePreset ? { preset: themePreset } : {}),
            ...(themeColorMode ? { colorMode: themeColorMode } : {}),
          },
        }
      : themePreset || themeColorMode
        ? { theme: { ...(themePreset ? { preset: themePreset } : {}), ...(themeColorMode ? { colorMode: themeColorMode } : {}) } }
        : null,
    briefText: brief,
    briefColorMode,
  })
  const explicitNameAsDefault = Boolean(!fromStarter && !productConfigInput && !brief && values.name)
  const productConfig = explicitNameAsDefault
    ? { ...rawProductConfig, name: values.name }
    : rawProductConfig
  const hasExplicitProductCustomization = Boolean(productConfigInput || brief)
  const hasCustomProduct = isCustomProductConfig(productConfig)
  const onlyBrief = entries.length === 1 && briefPath === join(target, entries[0]) &&
    entries[0].toLowerCase().endsWith('.md') && (await exists(briefPath))?.isFile()
  const briefDiagnosis = !values.preset && values.modules === undefined && brief ? inferWithDiagnostics(brief, { target: values.target }) : null
  const automatic = values.preset ? presetFeatures : briefDiagnosis ? briefDiagnosis.modules : []
  const ambiguities = briefDiagnosis?.ambiguities ?? []
  const skippedNotices = [...(briefDiagnosis?.skippedNotices ?? [])]
  const selected = [...new Set([...(values.modules === undefined ? automatic : list(values.modules)), ...(values.add ?? []).flatMap(list)])]
  let commerceDecision = briefDiagnosis?.commerceDecision ?? 'none'
  const suggestedCommands =
    commerceDecision === 'ask'
      ? buildCommerceConfirmationCommands({
          target: values.target,
          baseModules: selected,
          briefPath: values.brief,
          productConfigArg: values['product-config'],
          theme: values.theme,
          design: values.design,
          name: values.name,
          includeCreditPacks: Boolean(briefDiagnosis?.includeCreditPacks),
        })
      : []
  const zeroMatchBrief = Boolean(
    brief &&
      !values.preset &&
      values.modules === undefined &&
      selected.length === 0 &&
      ambiguities.length === 0 &&
      skippedNotices.length === 0 &&
      commerceDecision === 'none',
  )
  for (const feature of selected) {
    validateModuleName(feature)
  }
  if (entries.length && !onlyBrief && !fromStarter) {
    const plan = { ...await diagnose(target), modules: selected }
    process.stdout.write(JSON.stringify(plan, null, 2) + '\n')
    if (!values.plan) throw new Error('Existing project detected. Review its plan with --plan and integrate into the existing framework.')
    return
  }
  const prefix = workerNamePrefix(target)
  const name = values.name ?? metadata?.name ?? prefix + '-' + randomBytes(6).toString('hex')
  const nameUndecided = !values.name && !metadata?.name
  const undecidedName = prefix + '-' + UNDECIDED_SUFFIX
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(name) || name.endsWith('-')) throw new Error('Worker name must be kebab-case with at most 63 characters.')
  if (fromStarter && name !== metadata.name) throw new Error('Use the generated project name. Edit the Cloudflare config explicitly to rename a Worker.')
  if (commerceDecision === 'ask' && !values.plan) {
    if (isTTY) {
      const wantsCommerce = await askConfirm(formatCommerceQuestionPrompt(brief))
      if (wantsCommerce) {
        if (!selected.includes('commerce')) selected.push('commerce')
        if (briefDiagnosis?.includeCreditPacks && !selected.includes('credit-packs')) selected.push('credit-packs')
        commerceDecision = 'confirmed'
      } else {
        skippedNotices.push(formatCommerceSkippedNotice(brief, values.target))
        commerceDecision = 'declined'
      }
    } else {
      const confirmationNotice = formatCommerceConfirmationNotice({ brief, commands: suggestedCommands })
      if (ambiguities.length > 0) {
        process.stderr.write(formatAmbiguityNotice(ambiguities) + '\n')
      }
      process.stderr.write(confirmationNotice + '\n')
      process.stdout.write(
        JSON.stringify({
          project: nameUndecided ? undecidedName : name,
          source: sourceRevision(),
          modules: selected,
          written: 0,
          kept: 0,
          commerceDecision: 'ask',
          needsConfirmation: true,
          suggestedCommands,
          ...(ambiguities.length ? { ambiguities } : {}),
        }) + '\n',
      )
      process.exitCode = 2
      return
    }
  }
  const assets = new Set(selected.flatMap(feature => features[feature] ?? []))
  if (assets.size) assets.add('MEDIA-LICENSE.txt')
  const posters = fromStarter && selected.includes('marketing') && await inspectMarketingPosters(target)
  if (posters) {
    for (const file of marketingPosterFiles) assets.delete(file)
  }
  const alreadyInstalled = async feature => {
    const marker = 'src/features/installed/' + feature + '.ts'
    await checkPath(target, marker)
    return Boolean((await exists(join(target, marker)))?.isFile())
  }
  const withMedia = selected.includes('media') || await alreadyInstalled('media')
  const withMarketing = selected.includes('marketing') || await alreadyInstalled('marketing')
  const withSandbox = selected.includes('sandbox') || await alreadyInstalled('sandbox')
  const withLaunch = selected.includes('launch-assistant') || await alreadyInstalled('launch-assistant')
  const withStudioRoute =
    needsStudioRoute(selected) ||
    (await Promise.all([...MEDIA_STUDIO_MODULES].map(alreadyInstalled))).some(Boolean)
  await checkPath(target, 'src/commerce/entry.ts')
  const installCommerce = selected.some(feature => paidFeatures.has(feature))
  const withCommerce = installCommerce || Boolean((await exists(join(target, 'src/commerce/entry.ts')))?.isFile())
  if (installCommerce && !(await exists(commerceSource))?.isDirectory()) {
    throw new Error('This A7s Builder checkout does not have the Commerce module.')
  }
  if (selected.includes('marketing') && !(await exists(marketingSource))?.isDirectory()) {
    throw new Error('This A7s Builder checkout does not have the Marketing module.')
  }
  if (selected.includes('sandbox') && !(await exists(sandboxSource))?.isDirectory()) {
    throw new Error('This A7s Builder checkout does not have the Sandbox module.')
  }
  // The plan only counts files, so it never waits for a large sample.
  const largeSamples = missingLargeSamples(root, [...assets])
  if (largeSamples.length && !values.plan) downloadLargeSamples(root, largeSamples)
  const commerceInstaller = installCommerce ? await import('./commerce-install.mjs') : null
  const outputs = new Map()
  const replacements = new Map()
  const starter = fromStarter
    ? metadata
    : { generator, version, createdVersion: version, name, source: sourceRevision() }
  outputs.set('starter.json', JSON.stringify(starter, null, 2) + '\n')
  outputs.set('src/starter-meta.ts', 'export const starter = ' + JSON.stringify(starter, null, 2) + '\n')
  // An additive install keeps a previous site's home. Don't give that site
  // browser checks for a different rendering and input contract.
  const home = 'src/routes/index.tsx'
  await checkPath(target, home)
  const retainHome = fromStarter && (await exists(join(target, home)))?.isFile() &&
    !(await readFile(join(target, home))).equals(await readFile(join(template, home)))
  const homepageChecks = new Set(['appearance', 'entry-links', 'handoff'].map(name => posix.join('tests', name + '.spec.ts')))
  const commerceE2eScripts = ['test:e2e:commerce', 'test:e2e:commerce:mock', 'test:e2e:commerce:sandbox', 'test:e2e:commerce:cleanup']
  for (const relative of await filesUnder(template)) {
    if (retainHome && homepageChecks.has(relative)) continue
    if (!withStudioRoute && relative === 'src/routes/studio.tsx') continue
    if (!withCommerce && (relative === 'playwright.commerce.config.ts' || relative.startsWith('tests/e2e-commerce/'))) continue
    if (['starter.json', 'src/starter-meta.ts', 'media/route.tsx.template'].includes(relative) || relative.startsWith('src/features/installed/')) continue
    if (['media/render.py', 'media/Dockerfile', 'media/.dockerignore', 'tests/media/render_test.py'].includes(relative) && !(withMedia && withLaunch)) continue
    if (relative.startsWith('public/sample/') && !assets.has(relative.slice('public/sample/'.length))) continue
    const input = await readFile(join(template, relative))
    if (relative === 'src/routeTree.gen.ts' && !withStudioRoute) {
      outputs.set(relative, stripStudioFromRouteTree(input.toString('utf8')))
    } else if (relative === 'src/routes/index.tsx' && !fromStarter && hasExplicitProductCustomization && hasCustomProduct) {
      const placeholderHome = input
        .toString('utf8')
        .replace("import { StudioApp } from '../studio/StudioApp'", "import { BuildingPlaceholder } from '../studio/BuildingPlaceholder'")
        .replace('component: StudioApp,', 'component: BuildingPlaceholder,')
      outputs.set(relative, placeholderHome)
    } else if (relative === 'product.config.json' && !fromStarter) {
      outputs.set(relative, JSON.stringify(productConfig, null, 2) + '\n')
    } else if (relative === 'public/favicon.svg' && !fromStarter) {
      outputs.set(
        relative,
        renderFaviconSvg({
          name: productConfig.name,
          preset: productConfig.theme?.preset ?? 'vercel',
          colorMode: productConfig.theme?.colorMode ?? 'system',
        }),
      )
    } else if (relative === 'README.md' && !fromStarter) {
      outputs.set(relative, renderProjectReadme({ product: productConfig, modules: selected, lang: 'en' }))
    } else if (relative === 'README.zh-CN.md' && !fromStarter) {
      outputs.set(relative, renderProjectReadme({ product: productConfig, modules: selected, lang: 'zh' }))
    } else if (relative === 'site.config.json' && !fromStarter) {
      // Edit only the template bytes. An additive install never parses or rewrites the site's SEO.
      const site = JSON.parse(input.toString('utf8'))
      if (hasExplicitProductCustomization && hasCustomProduct) {
        site.seo.siteName = productConfig.name
        site.seo.title = productConfig.name
        site.seo.description = productConfig.tagline
        if (productConfig.theme?.preset) site.theme.preset = productConfig.theme.preset
        if (productConfig.theme?.colorMode) site.theme.mode = productConfig.theme.colorMode
        if (!selected.includes('image') || productConfig.name !== 'Launch Studio') site.seo.ogImage = ''
      } else {
        if (explicitNameAsDefault) {
          site.seo.siteName = productConfig.name
          site.seo.title = productConfig.name
        }
        if (!withLaunch) {
          site.seo.description = 'Explore the project and its available features.'
          // Marketing bundles artwork for display even when the product has no image workflow.
          if (!selected.includes('image')) site.seo.ogImage = ''
        }
        if (productConfig.theme?.preset && productConfig.theme.preset !== 'vercel') {
          site.theme.preset = productConfig.theme.preset
        }
        if (productConfig.theme?.colorMode && productConfig.theme.colorMode !== 'system') {
          site.theme.mode = productConfig.theme.colorMode
        }
      }
      outputs.set(relative, JSON.stringify(site, null, 2) + '\n')
    } else if (relative === 'package.json') {
      const value = JSON.parse(input.toString('utf8'))
      value.name = name
      if (!withCommerce && value.scripts) {
        for (const scriptKey of commerceE2eScripts) delete value.scripts[scriptKey]
      }
      outputs.set(relative, JSON.stringify(value, null, 2) + '\n')
    } else {
      outputs.set(relative, input)
    }
  }
  if (values.plan) {
    for (const file of largeSamples) outputs.set('public/sample/' + file, Buffer.alloc(0))
  }
  async function updateOutput(path, edit) {
    await checkPath(target, path)
    const previous = (await exists(join(target, path))) ? await readFile(join(target, path)) : undefined
    const baseSource = replacements.has(path) ? outputs.get(path) : (previous ?? outputs.get(path))
    const next = Buffer.from(edit((baseSource ?? Buffer.alloc(0)).toString('utf8')))
    outputs.set(path, next)
    if (previous && !previous.equals(next)) replacements.set(path, previous)
  }
  // Compute the expected final __root.tsx for the combined target module set (existing U added)
  // BEFORE planning shared-base upgrades so adding non-Commerce modules (e.g. `--add a7s`)
  // never strips CommerceNavigation from an already-installed Commerce project.
  if (withCommerce && outputs.has('src/routes/__root.tsx')) {
    const { mountCommerceNavigation } = commerceInstaller ?? await import('./commerce-install.mjs')
    outputs.set('src/routes/__root.tsx', Buffer.from(mountCommerceNavigation(outputs.get('src/routes/__root.tsx').toString('utf8'))))
  }
  const keptCustomNotes = posters ? [posters.note] : []
  let baseUpgrades = []
  let baseConflicts = []
  if (fromStarter) {
    const runtimeConflicts = await checkBaseRuntimeCompatibility({ target, checkPath })
    const plan = await planSharedBaseUpgrades({
      target,
      outputs,
      replacements,
      features: { withMarketing, withCommerce, withMedia, addingMarketing: selected.includes('marketing') },
      checkPath,
    })
    keptCustomNotes.push(...plan.notes)
    baseUpgrades = plan.upgrades
    baseConflicts = [...runtimeConflicts, ...plan.conflicts]
    // Never inject newer Commerce migrations into an existing Commerce project when only adding
    // non-Commerce modules (e.g. `--add marketing`), keeping legacy runtime code and migrations paired.
  }
  if (commerceInstaller) {
    for (const relative of await filesUnder(commerceSource)) {
      outputs.set(relative, await readFile(join(commerceSource, relative)))
    }
    await updateOutput('package.json', content => configureProjectChecks(commerceInstaller.addCommerceDependency(content), {
      commerce: true, media: withMedia, marketing: withMarketing, sandbox: withSandbox,
    }))
    await updateOutput('tsconfig.json', commerceInstaller.addCommerceTypes)
    await updateOutput('src/routes/__root.tsx', commerceInstaller.mountCommerceNavigation)
  } else if (selected.includes('media') || selected.includes('marketing') || selected.includes('sandbox')) {
    await updateOutput('package.json', content => configureProjectChecks(content, {
      commerce: withCommerce, media: withMedia, marketing: withMarketing, sandbox: withSandbox,
    }))
    if (selected.includes('media')) await updateOutput('tsconfig.json', configureMediaTypes)
    if (withCommerce && replacements.has('src/routes/__root.tsx')) {
      const { mountCommerceNavigation } = await import('./commerce-install.mjs')
      await updateOutput('src/routes/__root.tsx', mountCommerceNavigation)
    }
  }
  if (selected.includes('marketing')) {
    for (const relative of await filesUnder(marketingSource)) {
      const bytes = await readFile(join(marketingSource, relative))
      outputs.set(relative, posters ? withOwnerPosters(relative, bytes, posters) : bytes)
    }
  }
  if (selected.includes('sandbox')) {
    for (const relative of await filesUnder(sandboxSource)) {
      outputs.set(relative, await readFile(join(sandboxSource, relative)))
    }
  }
  if (installCommerce || selected.includes('media')) {
    const manifest = JSON.parse(outputs.get('package.json').toString('utf8'))
    await updateOutput('pnpm-lock.yaml', content => syncModuleLock(content, manifest, { commerce: withCommerce }))
  }
  if (withMedia) outputs.set('src/routes/media.tsx', await readFile(join(template, 'media/route.tsx.template')))
  if (withMedia && withCommerce) outputs.set(combinedFile, combinedEntry)
  if (installCommerce || selected.includes('media')) {
    await updateOutput('cloudflare.config.ts', config => configureModules(config, {
      media: withMedia, commerce: withCommerce,
    }, commerceInstaller?.configureCommerce))
  }
  for (const feature of selected.filter(feature => Object.hasOwn(features, feature))) {
    outputs.set(`src/features/installed/${feature}.ts`, 'export {}\n')
  }
  let designSummary
  if (values.design !== undefined) {
    const slug = values.design.trim()
    if (!slug) throw new Error('Set --design to a valid pure-MIT DESIGN.md slug (for example: vercel, apple, claude, airbnb, supabase, wise, ibm, clickhouse, posthog, resend).')
    const resolvedDesign = await resolveDesignMarkdown(slug, { preferCurated: true })
    const compiledDesign = compileDesignMarkdown(resolvedDesign.markdown, { slug, presetId: 'design-md' })
    await updateOutput('DESIGN.md', () => resolvedDesign.markdown)
    await updateOutput('src/styles/design-tokens.css', () => compiledDesign.css)
    await updateOutput('site.config.json', content => {
      const parsedSite = JSON.parse(content)
      const resolvedMode =
        productConfig.theme?.colorMode && productConfig.theme.colorMode !== 'system'
          ? productConfig.theme.colorMode
          : compiledDesign.defaultMode
      parsedSite.theme = {
        ...(parsedSite.theme && typeof parsedSite.theme === 'object' ? parsedSite.theme : {}),
        preset: 'design-md',
        designSlug: slug,
        mode: resolvedMode,
      }
      return JSON.stringify(parsedSite, null, 2) + '\n'
    })
    if (!fromStarter) {
      const product = { ...productConfig, theme: { preset: slug, colorMode: JSON.parse(outputs.get('site.config.json').toString('utf8')).theme.mode } }
      await updateOutput('README.md', () => renderProjectReadme({ product, modules: selected, lang: 'en' }))
      await updateOutput('README.zh-CN.md', () => renderProjectReadme({ product, modules: selected, lang: 'zh' }))
      await updateOutput('public/favicon.svg', () =>
        renderFaviconSvg({
          name: productConfig.name,
          preset: slug,
          colorMode:
            productConfig.theme?.colorMode && productConfig.theme.colorMode !== 'system'
              ? productConfig.theme.colorMode
              : compiledDesign.defaultMode,
        }),
      )
    }
    designSummary = {
      slug,
      name: resolvedDesign.entry.name,
      mode: compiledDesign.defaultMode,
      source: resolvedDesign.source,
      radius: `${compiledDesign.radius}px`,
    }
  }
  for (const file of assets) {
    if (!outputs.has('public/sample/' + file)) throw new Error(`Sample file missing: ${file}`)
  }
  if (fromStarter) {
    await checkPath(target, 'package.json')
    if (replacements.has('package.json') || !(await exists(join(target, 'package.json')))) {
      await planMediaTestUpgrade({
        target, outputs, replacements, checkPath, upgrades: baseUpgrades, conflicts: baseConflicts,
      })
    }
  }
  const skip = []
  for (const path of outputs.keys()) {
    await checkPath(target, path)
    const existing = await exists(join(target, path))
    if (existing && !replacements.has(path)) {
      skip.push(path)
      if (OPENROUTER_ADDON_FILES.has(path) && existing.isFile()) {
        const existingBytes = await readFile(join(target, path))
        if (!existingBytes.equals(Buffer.from(outputs.get(path)))) {
          keptCustomNotes.push(`Keeping existing customized ${path} (not overwritten).`)
        }
      }
    }
  }
  const kept = new Set(skip)
  // An add-on can retain older test helpers and an older admin layout. Do not
  // install the cross-tab spec by itself or replace those files to satisfy it.
  const sessionSpec = 'tests/e2e-commerce/specs/admin-session.spec.ts'
  if (fromStarter && outputs.has(sessionSpec) && !kept.has(sessionSpec)) {
    const helpers = 'tests/fixtures.ts'
    const layout = 'src/routes/admin/route.tsx'
    const exported = kept.has(helpers) && extractTopLevelRuntimeExports(await readFile(join(target, helpers), 'utf8'))
    const retained = kept.has(layout) ? stripJsCommentsOnly(await readFile(join(target, layout), 'utf8')) : null
    const missingHelpers = exported && (!exported.has('switchTabs') || !exported.has('withRealTabs'))
    const incompatibleLayout = retained !== null && (!retained.includes('starter:account-changed') ||
      !retained.includes('visibilitychange') || /document\.hidden\s*\?\s*suspend\(/.test(retained))
    if (missingHelpers || incompatibleLayout) {
      outputs.delete(sessionSpec)
      keptCustomNotes.push(`Defer ${sessionSpec} until the admin layout and test helpers are upgraded together. ` +
        'Run pnpm upgrade:starter --target <project> --plan and merge the matching files.')
    }
  }
  const pending = [...outputs.keys()].filter(path => !kept.has(path))
  const wouldOverwrite = pending.filter(path => replacements.has(path)).sort()
  if (fromStarter && installCommerce) {
    const pairingConflicts = await checkCommerceMigrationPairing({ target, outputs, replacements, checkPath })
    baseConflicts.push(...pairingConflicts)
  }
  if (!values.plan && baseConflicts.length > 0) {
    const details = baseConflicts
      .map(item => `- ${item.path} (missing: ${item.missing.join(', ')}): ${item.guidance}`)
      .join('\n')
    throw new Error(`Incompatible customized base files detected. Resolve before adding modules:\n${details}`)
  }
  let written = 0
  let createdDevVars = false
  if (!values.plan) {
    await mkdir(target, { recursive: true })
    const physical = await realpath(target)
    const ordered = pending.filter(path => path !== 'cloudflare.config.ts')
    if (pending.includes('cloudflare.config.ts')) ordered.push('cloudflare.config.ts')
    for (const path of ordered) {
      await checkPath(physical, path)
      const destination = join(physical, path)
      await mkdir(dirname(destination), { recursive: true })
      // Exclusive creation keeps retries and parallel runs from overwriting a file.
      try {
        if (commerceInstaller) {
          if (await commerceInstaller.publishFile(destination, Buffer.from(outputs.get(path)), replacements.get(path))) written++
          else skip.push(path)
        } else {
          const previous = replacements.get(path)
          if (previous) await replaceProjectFile(destination, outputs.get(path), previous)
          else await writeFile(destination, outputs.get(path), { flag: 'wx' })
          written++
        }
      }
      catch (error) {
        if (error.code !== 'EEXIST') throw error
        if (path === 'starter.json') {
          const concurrent = await readJson(destination)
          if (!supportedGenerators.has(concurrent?.generator) || concurrent.name !== name ||
              concurrent.source !== starter.source || concurrent.version !== starter.version) {
            throw new Error('Another run initialized this project. Re-run to use its recorded settings.')
          }
        }
        skip.push(path)
      }
    }
    const devVarsResult = await ensureLocalDevVars({
      target: physical,
      fromStarter,
      dryRun: false,
      withCommerce,
      preExistingEnvFiles,
    })
    createdDevVars = devVarsResult.created
    if (!fromStarter) recordWishStart({ target: physical, builderRoot: resolve(root), generatedAt })
  }
  const commerceStart = installCommerce ? {
    account: '/account',
    localPreview: 'node commerce/local.mjs',
    guide: 'commerce/setup.md',
    guideZh: 'commerce/setup.zh-CN.md',
    homeNavigation: outputs.get('src/routes/__root.tsx').includes('<CommerceNavigation'),
  } : undefined
  const emitUnifiedNoCommerceFooter = Boolean(!values.plan && !withCommerce && !fromStarter && brief)
  if (commerceDecision === 'ask' && suggestedCommands.length > 0) {
    keptCustomNotes.push(formatCommerceConfirmationNotice({ brief, commands: suggestedCommands }))
  }
  if (skippedNotices.length > 0 && !emitUnifiedNoCommerceFooter) {
    keptCustomNotes.push(...skippedNotices)
  }
  if (ambiguities.length > 0) {
    keptCustomNotes.push(formatAmbiguityNotice(ambiguities))
  }
  const zeroMatchNotice = zeroMatchBrief ? formatZeroMatchNotice(brief) : ''
  if (zeroMatchBrief) {
    keptCustomNotes.push(zeroMatchNotice)
  }
  let displayProductName = productConfig.name
  if (fromStarter && !productConfigInput) {
    const existingProduct = await readJson(join(target, 'product.config.json')).catch(() => null)
    const existingSite = await readJson(join(target, 'site.config.json')).catch(() => null)
    const resolvedName =
      (typeof existingProduct?.name === 'string' && existingProduct.name.trim()) ||
      (typeof existingSite?.seo?.siteName === 'string' && existingSite.seo.siteName.trim()) ||
      (typeof existingSite?.seo?.title === 'string' && existingSite.seo.title.trim()) ||
      ''
    if (resolvedName) displayProductName = resolvedName
  }
  for (const note of keptCustomNotes) {
    process.stderr.write(note + '\n')
  }
  if (values.plan) {
    process.stderr.write(
      formatPlanSummary({
        target: values.target,
        wouldWrite: pending.length,
        wouldOverwrite,
        kept: skip.length,
        undecidedName: nameUndecided ? undecidedName : undefined,
      }),
    )
  } else {
    process.stderr.write(
      formatCreateSummary({
        target: values.target,
        productName: displayProductName,
        modules: selected,
        preset: values.preset,
        isAdditive: fromStarter,
        written,
        kept: skip.length,
        createdDevVars,
        installRegistry: suggestInstallRegistry({ target }),
      }),
    )
    if (emitUnifiedNoCommerceFooter) {
      process.stderr.write(formatNoCommerceFooterNotice(brief, values.target) + '\n')
    }
  }
  process.stdout.write(JSON.stringify({
    project: values.plan && nameUndecided ? undecidedName : name,
    source: starter.source,
    modules: selected,
    [values.plan ? 'wouldWrite' : 'written']: values.plan ? pending.length : written,
    ...(values.plan && wouldOverwrite.length ? { wouldOverwrite } : {}),
    kept: skip.length,
    ...(commerceDecision === 'ask' ? { commerceDecision, needsConfirmation: true, suggestedCommands } : {}),
    ...(ambiguities.length ? { ambiguities } : {}),
    ...(skippedNotices.length ? { skippedNotices } : {}),
    ...(zeroMatchBrief ? { notice: zeroMatchNotice } : {}),
    ...(baseUpgrades.length ? { upgrades: baseUpgrades } : {}),
    ...(baseConflicts.length ? { conflicts: baseConflicts } : {}),
    ...(designSummary ? { design: designSummary } : {}),
    commerce: commerceStart,
  }) + '\n')
  if (values.plan && baseConflicts.length > 0) {
    process.exitCode = 1
  }
}

export async function runCreateCli(options = {}) {
  try {
    process.exitCode = 0
    await create(options)
    return typeof process.exitCode === 'number' ? process.exitCode : 0
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(message + '\n')
    const code = typeof error?.exitCode === 'number' ? error.exitCode : 1
    process.exitCode = code
    return code
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  await runCreateCli()
}
