import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const STUDIO_REMOVED_SKIP_REASON = '此站已移除示例工作台 / Example studio removed from this app'

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
}

function componentIsMounted(code: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return (
    new RegExp(`\\bcomponent\\s*:\\s*${escaped}\\b`).test(code) ||
    new RegExp(`<${escaped}(?:\\s|\\/|>)`).test(code) ||
    new RegExp(`\\bexport\\s+default\\s+${escaped}\\b`).test(code)
  )
}

function parseLocalImports(code: string): Array<{ specifier: string; localNames: string[] }> {
  const results: Array<{ specifier: string; localNames: string[] }> = []
  const importRe = /\bimport\s+(?!type\b)([^;'"]*?)\s+from\s+['"](\.[^'"]+)['"]/g
  for (const match of code.matchAll(importRe)) {
    const clause = match[1].trim()
    const specifier = match[2].trim()
    const localNames: string[] = []
    // Named bindings: { Foo, Bar as Baz }
    const braceMatch = clause.match(/\{([\s\S]*?)\}/)
    if (braceMatch) {
      for (const rawPart of braceMatch[1].split(',')) {
        const part = rawPart.trim().replace(/^type\s+/, '')
        if (!part) continue
        const asMatch = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(part)
        localNames.push(asMatch ? asMatch[2] : part)
      }
    }
    // Default binding before comma or whole clause
    const withoutBraces = clause.replace(/\{[\s\S]*?\}/, '').replace(/,\s*$/, '').trim()
    if (withoutBraces && !withoutBraces.startsWith('*')) {
      const defName = withoutBraces.split(',')[0].trim()
      if (/^[A-Za-z_$][\w$]*$/.test(defName)) {
        localNames.push(defName)
      }
    }
    if (localNames.length > 0) {
      results.push({ specifier, localNames })
    }
  }
  return results
}

function resolveLocalModulePath(fromFile: string, specifier: string): string | null {
  const base = resolve(dirname(fromFile), specifier)
  const candidates = [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    `${base}.jsx`,
    `${base}.js`,
    resolve(base, 'index.tsx'),
    resolve(base, 'index.ts'),
    resolve(base, 'index.jsx'),
    resolve(base, 'index.js'),
  ]
  for (const candidate of candidates) {
    // A folder import such as '../components/home' matches the folder itself first; only files can be read.
    if (statSync(candidate, { throwIfNoEntry: false })?.isFile()) return candidate
  }
  return null
}

/**
 * Inspects a route module's source code to determine whether it directly imports and
 * mounts the example `StudioApp` component (never guessing from browser errors
 * or plain text occurrences inside JSX copy).
 */
export function usesStudioApp(source: string): boolean {
  const code = stripComments(source)
  const importsStudio =
    /import\s+(?:type\s+)?\{[^}]*\bStudioApp\b[^}]*\}\s+from\s+['"][^'"]*StudioApp(?:\.tsx?)?['"]/.test(code) ||
    /import\s+StudioApp\b[^;]*from\s+['"][^'"]*StudioApp(?:\.tsx?)?['"]/.test(code)
  if (!importsStudio) return false
  return componentIsMounted(code, 'StudioApp')
}

/**
 * Static source analyzer that detects `StudioApp` both directly and through local
 * wrapper components (e.g. `import { CustomShell } from '../components/CustomShell'`
 * where `CustomShell` renders `<StudioApp />`), with bounded depth and cycle protection.
 */
export function fileUsesStudioApp(
  filePath: string,
  { maxDepth = 4, visited = new Set<string>() }: { maxDepth?: number; visited?: Set<string> } = {},
): boolean {
  const absPath = resolve(filePath)
  if (visited.has(absPath) || !existsSync(absPath)) return false
  visited.add(absPath)

  const source = readFileSync(absPath, 'utf8').replaceAll('\r\n', '\n')
  if (usesStudioApp(source)) return true
  if (maxDepth <= 0) return false

  const code = stripComments(source)
  for (const { specifier, localNames } of parseLocalImports(code)) {
    const mounted = localNames.some(name => componentIsMounted(code, name))
    if (!mounted) continue
    const targetFile = resolveLocalModulePath(absPath, specifier)
    if (!targetFile) continue
    if (fileUsesStudioApp(targetFile, { maxDepth: maxDepth - 1, visited })) {
      return true
    }
  }
  return false
}

const homeFile = fileURLToPath(new URL('../src/routes/index.tsx', import.meta.url))
const studioRouteFile = fileURLToPath(new URL('../src/routes/studio.tsx', import.meta.url))

export const homeHasStudio = existsSync(homeFile) && fileUsesStudioApp(homeFile)
export const hasStudioRouteFile = existsSync(studioRouteFile)
export const studioRouteHasStudio = hasStudioRouteFile && fileUsesStudioApp(studioRouteFile)
export const hasCustomStudioRoute = hasStudioRouteFile && !studioRouteHasStudio

// Source-driven detection: '/' when home mounts StudioApp, '/studio' when
// /studio mounts StudioApp, or null when the owner removed/replaced both.
export const studioPath: '/' | '/studio' | null = homeHasStudio
  ? '/'
  : studioRouteHasStudio
    ? '/studio'
    : null

export const hasExampleStudio = studioPath !== null
