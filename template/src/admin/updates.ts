import { starter } from '../starter-meta.ts'

export interface UpstreamReleaseItem {
  readonly version: string
  readonly date: string
  readonly title: string
  readonly summary: string
  readonly url: string
}

export interface UpdatesCheckResult {
  readonly currentVersion: string
  readonly latestVersion: string
  readonly behindCount: number
  readonly upToDate: boolean
  readonly status: 'ok' | 'unavailable'
  readonly checkedAt: number
  readonly cached: boolean
  readonly upgradeCommand: string
  readonly planCommand: string
  readonly applyCommand: string
  readonly releases: readonly UpstreamReleaseItem[]
}

const DEFAULT_RELEASES_API_URL = 'https://api.github.com/repos/A7s-AI/a7s-builder/releases?per_page=20'
const ALLOWED_API_HOSTS = new Set(['api.github.com'])
const ALLOWED_LINK_HOSTS = new Set(['github.com'])
const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/
const CACHE_TTL_MS = 60 * 60 * 1000

let cachedFeed: { fetchedAt: number; releases: UpstreamReleaseItem[] } | null = null

export function resetUpdatesCacheForTest(): void {
  cachedFeed = null
}

export function compareSemver(a: string, b: string): number {
  const ma = SEMVER_RE.exec(a.trim())
  const mb = SEMVER_RE.exec(b.trim())
  if (!ma || !mb) return 0
  for (let i = 1; i <= 3; i += 1) {
    const diff = Number(ma[i]) - Number(mb[i])
    if (diff !== 0) return diff
  }
  return 0
}

function sanitizeReleaseUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== 'https:') return null
    if (!ALLOWED_LINK_HOSTS.has(parsed.hostname.toLowerCase())) return null
    if (!parsed.pathname.startsWith('/A7s-AI/a7s-builder/')) return null
    return parsed.href
  } catch {
    return null
  }
}

function summarizeBody(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/\s+/g, ' ').trim().slice(0, 400)
}

/**
 * Parses the GitHub Releases API array (`tag_name`, `name`, `published_at`,
 * `html_url`, `body`) and also tolerates legacy `{ version, releases }` payloads.
 */
export function sanitizeReleaseFeed(raw: unknown): UpstreamReleaseItem[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { releases?: unknown }).releases)
      ? (raw as { releases: unknown[] }).releases
      : []

  const items: UpstreamReleaseItem[] = []
  for (const entry of list.slice(0, 40)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const rec = entry as Record<string, unknown>
    if (rec.draft === true || rec.prerelease === true) continue
    const rawVersion = typeof rec.tag_name === 'string'
      ? rec.tag_name.trim()
      : typeof rec.version === 'string'
        ? rec.version.trim()
        : ''
    const versionRaw = rawVersion.replace(/^v/i, '')
    if (!SEMVER_RE.test(versionRaw)) continue
    const url = sanitizeReleaseUrl(rec.html_url) ?? sanitizeReleaseUrl(rec.url) ??
      `https://github.com/A7s-AI/a7s-builder/releases/tag/v${versionRaw}`
    const dateSource = typeof rec.published_at === 'string' ? rec.published_at : rec.date
    const date = typeof dateSource === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateSource) ? dateSource.slice(0, 10) : ''
    const title = typeof rec.name === 'string' && rec.name.trim()
      ? rec.name.trim().slice(0, 140)
      : typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim().slice(0, 140)
        : `A7s Builder v${versionRaw}`
    const summary = summarizeBody(rec.body) || summarizeBody(rec.summary)
    items.push({ version: versionRaw, date, title, summary, url })
  }
  return items.sort((a, b) => compareSemver(b.version, a.version))
}

// The shell sees only fixed literals. The target path stays an argv element.
// Keep the verified checkout for follow-up commands only in apply mode.
export const CROSS_PLATFORM_PLAN_COMMAND = [
  'node -e "',
  "const{mkdtempSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path'),{execFileSync}=require('node:child_process');",
  "const m=process.argv[1];if(process.argv.length===2&&['--plan','--apply-safe'].includes(m)){}else process.exit(2);",
  "const d=mkdtempSync(join(tmpdir(),'a7s-upg-')),win=process.platform==='win32',env={...process.env};",
  "for(const k of Object.keys(env))if(/^GIT_|^NODE_OPTIONS$/i.test(k))delete env[k];",
  "Object.assign(env,{GIT_CONFIG_GLOBAL:win?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0'});",
  "const run=(bin,args,cwd=d)=>execFileSync(bin,args,{cwd,env,stdio:'inherit'});try{",
  "run('git',['-c','http.followRedirects=false','-c','protocol.allow=never','-c','protocol.https.allow=always','clone','--no-tags','--depth','1','https://github.com/A7s-AI/a7s-builder',d]);",
  "if(m==='--apply-safe'){const a=['install','--frozen-lockfile','--ignore-scripts'];run(win?'cmd.exe':'pnpm',win?['/d','/c','pnpm',...a]:a,join(d,'template'))}",
  "run(process.execPath,[join(d,'scripts/upgrade.mjs'),'--target',process.cwd(),m])",
  "}catch(e){process.exitCode=e.status||1}finally{if(m==='--plan')rmSync(d,{recursive:true,force:true})}",
  '" -- --plan',
].join('')

export const CROSS_PLATFORM_APPLY_COMMAND = CROSS_PLATFORM_PLAN_COMMAND.replace(/--plan$/, '--apply-safe')

/**
 * Privacy-preserving upstream release check against the public GitHub Releases API:
 * sends zero site domain, cookies, or identifying headers; caches successful
 * non-empty results for 1 hour per isolate; and returns status `unavailable` (with
 * upToDate false) whenever GitHub cannot be reached or returns no parseable releases.
 */
export async function checkStarterUpdates(options: {
  currentVersion?: string
  feedUrl?: string
  fetcher?: typeof fetch
  nowMs?: () => number
  forceRefresh?: boolean
} = {}): Promise<UpdatesCheckResult> {
  const currentVersion = (options.currentVersion ?? starter.version).replace(/^v/, '')
  const now = (options.nowMs ?? Date.now)()
  const fetcher = options.fetcher ?? fetch
  const planCommand = CROSS_PLATFORM_PLAN_COMMAND

  if (!options.forceRefresh && cachedFeed && now - cachedFeed.fetchedAt < CACHE_TTL_MS) {
    return buildResult(currentVersion, cachedFeed.releases, cachedFeed.fetchedAt, true, 'ok', planCommand)
  }

  const targetUrl = options.feedUrl ?? DEFAULT_RELEASES_API_URL
  try {
    const parsedUrl = new URL(targetUrl)
    if (parsedUrl.protocol !== 'https:' || !ALLOWED_API_HOSTS.has(parsedUrl.hostname.toLowerCase())) {
      return buildResult(currentVersion, [], now, false, 'unavailable', planCommand)
    }

    const res = await fetcher(parsedUrl.href, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'a7s-builder-updates',
      },
    })
    if (!res.ok) {
      return buildResult(currentVersion, cachedFeed?.releases ?? [], now, false, 'unavailable', planCommand)
    }
    const payload = (await res.json()) as unknown
    const releases = sanitizeReleaseFeed(payload)
    if (releases.length === 0) {
      return buildResult(currentVersion, cachedFeed?.releases ?? [], now, false, 'unavailable', planCommand)
    }
    cachedFeed = { fetchedAt: now, releases }
    return buildResult(currentVersion, releases, now, false, 'ok', planCommand)
  } catch {
    return buildResult(currentVersion, cachedFeed?.releases ?? [], now, false, 'unavailable', planCommand)
  }
}

function buildResult(
  currentVersion: string,
  releases: readonly UpstreamReleaseItem[],
  checkedAt: number,
  cached: boolean,
  status: 'ok' | 'unavailable',
  upgradeCommand: string,
): UpdatesCheckResult {
  const newer = releases.filter(item => compareSemver(item.version, currentVersion) > 0)
  const latestVersion = status === 'ok' && releases[0]?.version ? releases[0].version : currentVersion
  return {
    currentVersion,
    latestVersion,
    behindCount: status === 'ok' ? newer.length : 0,
    upToDate: status === 'ok' && newer.length === 0,
    status,
    checkedAt,
    cached,
    upgradeCommand,
    planCommand: upgradeCommand,
    applyCommand: CROSS_PLATFORM_APPLY_COMMAND,
    releases,
  }
}
