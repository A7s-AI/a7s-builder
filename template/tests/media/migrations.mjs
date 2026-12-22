import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export function migrationSql(directory) {
  return readdirSync(directory).filter(file => file.endsWith('.sql')).sort()
    .map(file => readFileSync(join(directory, file), 'utf8')).join('\n')
}

export const mediaSql = migrationSql(fileURLToPath(new URL('../../media/migrations/', import.meta.url)))
