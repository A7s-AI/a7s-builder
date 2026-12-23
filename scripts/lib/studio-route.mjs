export const MEDIA_STUDIO_MODULES = new Set(['launch-assistant', 'image', 'video', 'tts', 'media'])

/**
 * Returns true when the selected/installed module set includes an interactive
 * media generation workflow that warrants shipping the sample `/studio` route.
 */
export function needsStudioRoute(modules = []) {
  return modules.some(feature => MEDIA_STUDIO_MODULES.has(feature))
}

/**
 * Cleanly removes `/studio` route entries from the stock generated TanStack
 * `src/routeTree.gen.ts` so non-media projects pass `tsc --noEmit` immediately
 * without shipping `src/routes/studio.tsx`.
 */
export function stripStudioFromRouteTree(source) {
  return String(source)
    .replace(/^import \{ Route as StudioRouteImport \} from '\.\/routes\/studio'\r?\n/m, '')
    .replace(
      /^const StudioRoute = StudioRouteImport\.update\(\{\r?\n\s+id: '\/studio',\r?\n\s+path: '\/studio',\r?\n\s+getParentRoute: \(\) => rootRouteImport,\r?\n\} as any\)\r?\n/m,
      '',
    )
    .replace(/^  '\/studio': typeof StudioRoute\r?\n/gm, '')
    .replace(/^    \| '\/studio'\r?\n/gm, '')
    .replace(/^  StudioRoute: typeof StudioRoute\r?\n/m, '')
    .replace(
      /^    '\/studio': \{\r?\n\s+id: '\/studio'\r?\n\s+path: '\/studio'\r?\n\s+fullPath: '\/studio'\r?\n\s+preLoaderRoute: typeof StudioRouteImport\r?\n\s+parentRoute: typeof rootRouteImport\r?\n\s+\}\r?\n/m,
      '',
    )
    .replace(/^  StudioRoute: StudioRoute,\r?\n/m, '')
}
