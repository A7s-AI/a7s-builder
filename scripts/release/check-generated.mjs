import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const commerce = ['account-ui.spec.ts', 'checkout-return.spec.ts', 'google-one-tap.spec.ts']
const marketing = ['marketing/navigation.spec.ts']
const requiredSpecs = {
  commerce, marketing, image: [],
  full: [...commerce, ...marketing, 'appearance.spec.ts', 'admin.spec.ts', 'media-ui.spec.ts', 'media-owner-ui.spec.ts'],
}

const customHome = `import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({
  component: () => <main>My custom homepage</main>,
})
`

// A successful command alone would also allow a removed browser step or an entirely skipped suite.
export function checkBrowserCoverage(feature, suites, custom = false) {
  const required = new Set(requiredSpecs[feature])
  // Some Launch cases require the complete preset, and the wish composer is opt-in.
  const partial = new Map()
  const hasStudioFeature = feature === 'image' || feature === 'full'
  if (custom) {
    required.add('admin-dashboard.spec.ts')
    if (hasStudioFeature) {
      required.add('entry-links.spec.ts')
      partial.set('launch.spec.ts', { image: 2, full: 9 }[feature])
    }
    partial.set('handoff.spec.ts', 1)
  }
  const passed = new Map()
  function visit(suite) {
    const file = suite.file?.replaceAll('\\', '/')
    if (file?.startsWith('e2e-commerce/')) throw new Error(`Dedicated Commerce spec in default tests: ${file}`)
    if (required.has(file) || partial.has(file)) {
      for (const spec of suite.specs ?? []) {
        for (const test of spec.tests) {
          if (partial.has(file) && test.results.length === 1 && test.results[0].status === 'skipped') continue
          if (test.results.length !== 1 || test.results[0].status !== 'passed') {
            throw new Error(`Expected a single passing run for ${file} — ${spec.title}`)
          }
          passed.set(file, (passed.get(file) ?? 0) + 1)
        }
      }
    }
    suite.suites?.forEach(visit)
  }
  suites.forEach(visit)
  for (const file of [...required, ...partial.keys()]) {
    if ((passed.get(file) ?? 0) < (partial.get(file) ?? 1)) {
      throw new Error(`Missing browser results for ${feature}: ${file}`)
    }
  }
}

function pnpmCommand() {
  const pnpm = process.env.npm_execpath ?? 'pnpm'
  // Like the generated test runner, support both the JavaScript and standalone pnpm entries.
  return /\.[cm]?js$/i.test(pnpm) ? [process.execPath, pnpm] : [pnpm]
}

export function checkFirstScreen(root) {
  const [executable, ...prefix] = pnpmCommand()
  const cwd = join(root, 'website')
  for (const args of [['install', '--frozen-lockfile'], ['run', 'test:first-screen']]) {
    execFileSync(executable, [...prefix, ...args], { cwd, stdio: 'inherit' })
  }
}

export async function checkGeneratedProjects(root) {
  if (process.env.BUILDER_CHECKING_GENERATED === '1') throw new Error('Recursive generated project check.')
  const [executable, ...prefix] = pnpmCommand()
  const dir = await mkdtemp(join(tmpdir(), 'builder-release-'))
  try {
    for (const feature of Object.keys(requiredSpecs)) {
      const cwd = join(dir, feature)
      const modules = feature === 'full'
        ? ['--preset', 'launch-assistant', '--add', 'marketing,media,credit-packs,sandbox']
        : ['--modules', feature]
      execFileSync(process.execPath, ['scripts/create.mjs', '--target', cwd, ...modules], {
        cwd: root, stdio: 'inherit', timeout: 60_000,
      })
      const env = { ...process.env, BUILDER_CHECKING_GENERATED: '1', STUDIO_TEST_CHROME: 'false' }
      function run(args, timeout) {
        const result = spawnSync(executable, [...prefix, ...args], {
          cwd, env, stdio: 'inherit', timeout, killSignal: 'SIGKILL',
        })
        if (result.error) throw result.error
        if (result.status !== 0) {
          throw new Error(`${feature}: pnpm ${args.join(' ')} failed (${result.signal ?? result.status}).`)
        }
      }
      run(['install', '--frozen-lockfile'], 180_000)
      // Keep both stock checks. Reuse only the disposable install, never its test report.
      const home = join(cwd, 'src/routes/index.tsx')
      const modes = feature === 'commerce' || feature === 'marketing' ? ['stock', 'custom'] : ['custom']
      for (const mode of modes) {
        const start = Date.now()
        const custom = mode === 'custom'
        if (custom) await writeFile(home, customHome)
        console.log(`Checking ${feature} with the ${mode} homepage`)
        env.PLAYWRIGHT_JSON_OUTPUT_FILE = join(dir, `${feature}-${mode}.json`)
        // The full project also renders the Launch film and exercises all module contracts.
        run(['test'], (feature === 'full' ? 20 : 15) * 60_000)
        checkBrowserCoverage(feature, JSON.parse(await readFile(env.PLAYWRIGHT_JSON_OUTPUT_FILE, 'utf8')).suites, custom)
        if (custom && await readFile(home, 'utf8') !== customHome) throw new Error(`${feature} replaced the custom homepage.`)
        console.log(`Checked ${feature} (${mode}) in ${Math.round((Date.now() - start) / 1000)}s`)
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
