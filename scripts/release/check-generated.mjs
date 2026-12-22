import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const requiredSpecs = {
  commerce: ['account-ui.spec.ts', 'checkout-return.spec.ts', 'google-one-tap.spec.ts'],
  marketing: ['marketing/navigation.spec.ts'],
}

// A successful command alone would also allow a removed browser step or an entirely skipped suite.
export function checkBrowserCoverage(feature, suites) {
  const required = requiredSpecs[feature]
  const passed = new Set()
  function visit(suite) {
    const file = suite.file?.replaceAll('\\', '/')
    if (file?.startsWith('e2e-commerce/')) throw new Error(`Dedicated Commerce spec in default tests: ${file}`)
    if (required.includes(file)) {
      for (const spec of suite.specs ?? []) {
        for (const test of spec.tests) {
          if (test.results.length !== 1 || test.results[0].status !== 'passed') {
            throw new Error(`Expected a single passing run for ${file} — ${spec.title}`)
          }
          passed.add(file)
        }
      }
    }
    suite.suites?.forEach(visit)
  }
  suites.forEach(visit)
  for (const file of required) {
    if (!passed.has(file)) throw new Error(`Missing browser results for ${feature}: ${file}`)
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
  const [executable, ...prefix] = pnpmCommand()
  const dir = await mkdtemp(join(tmpdir(), 'builder-release-'))
  try {
    for (const feature of Object.keys(requiredSpecs)) {
      const cwd = join(dir, feature)
      console.log(`Checking a new ${feature} project`)
      execFileSync(process.execPath, ['scripts/create.mjs', '--target', cwd, '--modules', feature], {
        cwd: root, stdio: 'inherit',
      })
      const report = join(dir, `${feature}.json`)
      const env = { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: report, STUDIO_TEST_CHROME: 'false' }
      for (const args of [['install', '--frozen-lockfile'], ['test']]) {
        const result = spawnSync(executable, [...prefix, ...args], { cwd, env, stdio: 'inherit' })
        if (result.error) throw result.error
        if (result.status !== 0) {
          throw new Error(`${feature}: pnpm ${args.join(' ')} failed (${result.signal ?? result.status}).`)
        }
      }
      checkBrowserCoverage(feature, JSON.parse(await readFile(report, 'utf8')).suites)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
