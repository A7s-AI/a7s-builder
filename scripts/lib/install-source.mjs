import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const CHINA_NPM_MIRROR = 'https://registry.npmmirror.com'

const DEFAULT_REGISTRY = 'https://registry.npmjs.org'

const CHINA_TIME_ZONES = new Set([
  'Asia/Shanghai',
  'Asia/Urumqi',
  'Asia/Chongqing',
  'Asia/Harbin',
  'Asia/Kashgar',
  'PRC',
])

function setsRegistry(file) {
  try {
    return /^[ \t]*registry[ \t]*=[ \t]*\S/m.test(readFileSync(file, 'utf8'))
  } catch {
    return false
  }
}

/**
 * True when the user already chose a download source. `pnpm run` always exports the resolved
 * registry to scripts, even when it is only the built-in default, so that value alone is not a choice.
 */
export function hasCustomRegistry({ target, env = process.env, home = homedir() } = {}) {
  const config = new Map(Object.entries(env).map(([name, value]) => [name.toLowerCase(), value]))
  for (const name of ['npm_config_registry', 'pnpm_config_registry']) {
    const value = config.get(name)?.trim().replace(/\/+$/, '')
    if (value && value !== DEFAULT_REGISTRY) return true
  }
  return [
    target && join(target, '.npmrc'),
    config.get('npm_config_userconfig') || join(home, '.npmrc'),
    config.get('npm_config_globalconfig'),
    config.get('npm_config_npm_globalconfig'),
    // Where `pnpm config set --global` writes on Linux, macOS and Windows.
    join(config.get('xdg_config_home') || join(home, '.config'), 'pnpm', 'rc'),
    join(home, 'Library', 'Preferences', 'pnpm', 'rc'),
    join(config.get('localappdata') || join(home, 'AppData', 'Local'), 'pnpm', 'config', 'rc'),
  ].some(file => file && setsRegistry(file))
}

/**
 * Suggests the npm mirror for computers set to a mainland China time zone.
 * Uses only local settings: no network request, and nothing is written anywhere.
 */
export function suggestInstallRegistry({
  target,
  env = process.env,
  home = homedir(),
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
} = {}) {
  if (!CHINA_TIME_ZONES.has(timeZone) || hasCustomRegistry({ target, env, home })) return null
  return CHINA_NPM_MIRROR
}
