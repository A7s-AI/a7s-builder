import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

// An additive install can retain older fixtures. Keep this selector independent
// of their exports and base it only on the generated source, never browser errors.
const home = readFileSync(new URL('../src/routes/index.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const stockHome = createHash('sha256').update(home).digest('hex') ===
  '73d2825bb09d9650c5d8535b31864d0ed0d84536904d082ad4e3c9ae54871cb4'
export const studioPath = !stockHome && existsSync(new URL('../src/routes/studio.tsx', import.meta.url))
  ? '/studio' : '/'
