import { execFileSync, spawn, spawnSync } from 'node:child_process'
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

function killProcessTree(pid, signal, platform = process.platform) {
  if (!Number.isInteger(pid) || pid <= 0) return
  if (platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    return
  }
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if (error?.code !== 'ESRCH') {
      try {
        process.kill(pid, signal)
      } catch {
        // Process already exited.
      }
    }
  }
}

/**
 * Runs a child command inside its own process group (POSIX `detached: true`) and kills the
 * entire descendant process tree on timeout or parent interruption (`SIGTERM`, then `SIGKILL`
 * after `graceMs`), preventing orphaned `vite`/`workerd`/`chromium` processes.
 */
export function runWithProcessGroupTimeout(
  executable,
  args,
  { cwd, env, timeoutMs, graceMs = 5_000, stdio = 'inherit', label = `${executable} ${args.join(' ')}` } = {},
) {
  const isPosix = process.platform !== 'win32'
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(executable, args, {
      cwd,
      env,
      stdio,
      detached: isPosix,
    })

    let settled = false
    let timedOut = false
    let killEscalationTimer = null

    const escalateKill = () => {
      if (!child.pid) return
      killProcessTree(child.pid, 'SIGTERM')
      if (isPosix && !killEscalationTimer) {
        killEscalationTimer = setTimeout(() => {
          killProcessTree(child.pid, 'SIGKILL')
        }, graceMs)
        killEscalationTimer.unref?.()
      }
    }

    const timeoutTimer =
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true
            escalateKill()
          }, timeoutMs)
        : null
    timeoutTimer?.unref?.()

    const onParentSignal = sig => {
      escalateKill()
      if (!settled) {
        settled = true
        cleanup()
        rejectPromise(new Error(`${label} aborted by ${sig}.`))
      }
    }

    const cleanup = () => {
      if (timeoutTimer) clearTimeout(timeoutTimer)
      if (killEscalationTimer) clearTimeout(killEscalationTimer)
      process.off('SIGINT', onParentSignal)
      process.off('SIGTERM', onParentSignal)
    }

    process.on('SIGINT', onParentSignal)
    process.on('SIGTERM', onParentSignal)

    child.once('error', error => {
      if (settled) return
      settled = true
      cleanup()
      rejectPromise(error)
    })

    child.once('close', (code, signal) => {
      if (settled) return
      settled = true
      cleanup()
      if (timedOut) {
        rejectPromise(new Error(`${label} timed out after ${timeoutMs}ms (process group terminated).`))
        return
      }
      if (code !== 0) {
        rejectPromise(new Error(`${label} failed (${signal ?? code}).`))
        return
      }
      resolvePromise({ code, signal })
    })
  })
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
      async function run(args, timeout) {
        await runWithProcessGroupTimeout(executable, [...prefix, ...args], {
          cwd,
          env,
          timeoutMs: timeout,
          label: `${feature}: pnpm ${args.join(' ')}`,
        })
      }
      await run(['install', '--frozen-lockfile'], 180_000)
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
        await run(['test'], (feature === 'full' ? 20 : 15) * 60_000)
        checkBrowserCoverage(feature, JSON.parse(await readFile(env.PLAYWRIGHT_JSON_OUTPUT_FILE, 'utf8')).suites, custom)
        if (custom && await readFile(home, 'utf8') !== customHome) throw new Error(`${feature} replaced the custom homepage.`)
        console.log(`Checked ${feature} (${mode}) in ${Math.round((Date.now() - start) / 1000)}s`)
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
