#!/usr/bin/env node
/**
 * Zero-dependency Node 24 deterministic security & hygiene scanner for A7s Builder projects.
 * Exits with code 1 if any HIGH severity finding is detected.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join, posix, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    target: { type: 'string' },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
})

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.cloudflare', 'test-results', 'playwright-report', '__pycache__'])
const TEXT_EXT_RE = /\.(?:ts|tsx|js|jsx|mjs|cjs|json|jsonc|toml|yaml|yml|css|html|md|sql|txt)$/i
const IMMUTABLE_COMMERCE_MIGRATION_RE = /^commerce\/migrations\/00(?:0[1-9]|1[0-5])_[^/]+\.sql$/
const IMMUTABLE_MEDIA_MIGRATION_RE = /^media\/migrations\/000[12]_[^/]+\.sql$/
const CANONICAL_MIGRATION_SHA256 = new Map([
  ['commerce/migrations/0001_identity.sql', '2178955bbc3049345d6424ba1b7db170caedbdcc79844017453660c1ab9fc33d'],
  ['commerce/migrations/0002_billing.sql', '96e54a9abd38ef2538b42252da7408e202e8a23552afc7621c41c905cc353100'],
  ['commerce/migrations/0003_dodo_portal.sql', '8f630c43eba8c23421d9e2f7dadfef4ebec72d39d6f70a7c7b8a6a9f2e3c138c'],
  ['commerce/migrations/0004_account_settings.sql', '588ca3936a8187bebbf45dd60afaeecc5fcc37f9cd904755381cb62b87817bee'],
  ['commerce/migrations/0005_resources.sql', '6f2ac54159f0066bfb386386322cf157f3da9d953366e7ff06ecc35e2afbf107'],
  ['commerce/migrations/0006_auth_and_audit.sql', '5fe37fc03bd520cab841137a4950eebae6e3800a1f79dd55c2b043ede7ce196c'],
  ['commerce/migrations/0007_integrity_and_verification.sql', '9e578b07d4072b31772ace181ba9259e10f541a9d51e1ca82f178a7f1e502e61'],
  ['commerce/migrations/0008_consistency_and_hardening.sql', 'bf8753f44d188daa1aeb4af6184ea933f2203ff67b45ac9fb04e30c1cc742c31'],
  ['commerce/migrations/0009_admin_platform.sql', '529f95b9c3d81361d5418f4c583c3c3f26a0ec36796948dc223912c709e8069c'],
  ['commerce/migrations/0010_admin_agent_control_plane.sql', '6b6ceb888b14a6f8d6e9ab76609349ac16e12dd24970d5a49a3e31e8d3bf5e34'],
  ['commerce/migrations/0011_redeem_and_invoices.sql', '43153c39b250cdd5aa14277f82fdb159e5b58f23bde1fec24d18803bddf377b0'],
  ['commerce/migrations/0012_disputes_signup_bonus_and_view_as.sql', '1708062d2f6228cb03502dbcdc520df9d5d1ddb2516c99d4a69867f5e142e09d'],
  ['commerce/migrations/0013_read_path_indexes.sql', 'dee7f7eedaebb219d3f4763ab7365490ca3bdf86d020a92feb37d4f21c3abe81'],
  ['commerce/migrations/0014_account_scoped_balance_view.sql', 'd9192e31f4485cf238ab85e139465665ffd45bd410db4839efa8f1b2b71761c8'],
  ['commerce/migrations/0015_payment_settlement.sql', 'b4f825a210f787093e1802d534785982972acefd1bfbf33fee2ef2b8219fd36a'],
  ['media/migrations/0001_media_jobs.sql', '24e99959ae7e267873053f78849ae80c076eda41d0d8275764c5bbceb421815d'],
  ['media/migrations/0002_job_indexes.sql', '118cae9266dec05a3d20468f9898a2cda0ec3c1bb34189341fd4d63cb21bf605'],
])
const FORBIDDEN_LEGACY_CF_FILES = new Set(['wrangler' + '.toml', 'wrangler' + '.jsonc', 'wrangler' + '.json'])
const FORBIDDEN_LEGACY_CLI_NAME = 'wran' + 'gler'
const VERIFIED_STATIC_HTML_ROUTES = new Set([
  'src/routes/blog.$slug.tsx',
  'src/routes/changelog.tsx',
])

const HIGH_CONFIDENCE_SECRET_PATTERNS = [
  { id: 'stripe-live-key', regex: /\bsk_live_[A-Za-z0-9]{16,}\b/, message: 'Hardcoded Stripe live secret key detected.' },
  { id: 'webhook-secret', regex: /\bwhsec_[A-Za-z0-9]{20,}\b/, message: 'Hardcoded webhook signing secret detected.' },
  { id: 'private-key-pem', regex: /-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/, message: 'Private key PEM block committed in source.' },
  { id: 'aws-access-key', regex: /\bAKIA[0-9A-Z]{16}\b/, message: 'Hardcoded AWS access key ID detected.' },
  { id: 'github-pat', regex: /\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{30,}\b/, message: 'Hardcoded GitHub token detected.' },
  { id: 'a7s-server-key-in-client', regex: /\ba7s_sk_[A-Za-z0-9_-]{12,}\b/, message: 'Server-only A7s secret key (a7s_sk_*) detected in repository file.' },
  { id: 'a7s-admin-agent-key', regex: /\ba7s_adm_[A-Za-z0-9_-]{32,}\b/, message: 'Admin Agent bearer key (a7s_adm_*) detected in repository file.' },
]

function isProtectedByRootGitignore(rootDir, relPath) {
  const ignorePath = join(rootDir, '.gitignore')
  if (!existsSync(ignorePath)) return false
  try {
    const lines = readFileSync(ignorePath, 'utf8').split(/\r?\n/)
    let ignored = false
    for (const raw of lines) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const negated = line.startsWith('!')
      const pattern = (negated ? line.slice(1) : line).replace(/^\//, '')
      if (!pattern) continue
      const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*')
      const re = new RegExp(`^${escaped}$`)
      if (re.test(relPath)) {
        ignored = !negated
      }
    }
    return ignored
  } catch {
    return false
  }
}

function probeGitContext(rootDir) {
  const nonGitFallback = {
    isGit: false,
    tracked: new Set(),
    isIgnored: relPath => isProtectedByRootGitignore(rootDir, relPath),
  }
  try {
    const inside = execFileSync('git', ['-C', rootDir, 'rev-parse', '--is-inside-work-tree'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    if (inside !== 'true') return nonGitFallback
    const trackedOut = execFileSync('git', ['-C', rootDir, 'ls-files'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const tracked = new Set(trackedOut.split(/\r?\n/).filter(Boolean))
    return {
      isGit: true,
      tracked,
      isIgnored(relPath) {
        try {
          execFileSync('git', ['-C', rootDir, 'check-ignore', '-q', '--', relPath], {
            stdio: ['ignore', 'ignore', 'ignore'],
          })
          return true
        } catch {
          return false
        }
      },
    }
  } catch {
    return nonGitFallback
  }
}

async function walk(rootDir, currentDir = rootDir, prefix = '', findings = [], files = []) {
  const entries = await readdir(currentDir, { withFileTypes: true })
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue
    const abs = join(currentDir, entry.name)
    const rel = prefix ? posix.join(prefix, entry.name) : entry.name
    const stat = await lstat(abs)
    if (stat.isSymbolicLink()) {
      findings.push({
        severity: 'HIGH',
        rule: 'no-symlink',
        file: rel,
        message: 'Symbolic links are forbidden for cross-platform Windows and generator safety.',
      })
      continue
    }
    if (stat.isDirectory()) {
      await walk(rootDir, abs, rel, findings, files)
    } else if (stat.isFile()) {
      files.push({ abs, rel })
    }
  }
  return { findings, files }
}

function checkForbiddenFiles(files, gitCtx, findings) {
  for (const { rel } of files) {
    const base = rel.split('/').at(-1) ?? rel
    if (FORBIDDEN_LEGACY_CF_FILES.has(base)) {
      findings.push({
        severity: 'HIGH',
        rule: 'cf-cli-only',
        file: rel,
        message: 'Legacy non-cf Worker configuration file is forbidden. Use cloudflare.config.ts with the pinned official cf CLI.',
      })
    }
    if (base === '.dev.vars' || (base.startsWith('.dev.vars.') && base !== '.dev.vars.example')) {
      const safelyIgnoredLocal = !gitCtx.tracked.has(rel) && gitCtx.isIgnored(rel)
      findings.push({
        severity: safelyIgnoredLocal ? 'INFO' : 'HIGH',
        rule: 'secret-file-present',
        file: rel,
        message: safelyIgnoredLocal
          ? 'Local untracked .dev.vars detected (protected by .gitignore). Keep secrets out of commits and bundles.'
          : 'Secret file (.dev.vars) is tracked or not protected by .gitignore. Keep secrets untracked and never commit them.',
      })
    }
    if (base === '.env' || (base.startsWith('.env.') && !base.endsWith('.example'))) {
      const safelyIgnoredLocal = !gitCtx.tracked.has(rel) && gitCtx.isIgnored(rel)
      findings.push({
        severity: safelyIgnoredLocal ? 'INFO' : 'HIGH',
        rule: 'secret-file-present',
        file: rel,
        message: safelyIgnoredLocal
          ? 'Local untracked dotenv file detected (protected by .gitignore).'
          : 'Dotenv secret file is tracked or unprotected. Store runtime secrets outside tracked files.',
      })
    }
    if (base.endsWith('.secrets.json')) {
      findings.push({
        severity: 'HIGH',
        rule: 'secret-file-present',
        file: rel,
        message: 'Deployment secrets file (*.secrets.json) detected inside project directory. Store outside the repo with 0600 permissions.',
      })
    }
  }
}

async function checkPackageJson(rootDir, findings) {
  try {
    const raw = await readFile(join(rootDir, 'package.json'), 'utf8')
    const pkg = JSON.parse(raw)
    const depBuckets = [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies, pkg.peerDependencies]
    for (const bucket of depBuckets) {
      if (bucket && typeof bucket === 'object' && Object.hasOwn(bucket, FORBIDDEN_LEGACY_CLI_NAME)) {
        findings.push({
          severity: 'HIGH',
          rule: 'cf-cli-only',
          file: 'package.json',
          message: 'Forbidden legacy Cloudflare CLI package found in dependencies. Use the pinned official cf package.',
        })
      }
    }
    if (pkg.scripts && typeof pkg.scripts === 'object') {
      for (const [name, cmd] of Object.entries(pkg.scripts)) {
        if (typeof cmd === 'string' && new RegExp(`\\b${FORBIDDEN_LEGACY_CLI_NAME}\\b`, 'i').test(cmd)) {
          findings.push({
            severity: 'HIGH',
            rule: 'cf-cli-only',
            file: 'package.json',
            message: `Script "${name}" invokes a forbidden legacy CLI instead of the pinned official cf CLI.`,
          })
        }
      }
    }
  } catch {
    // Missing package.json handled gracefully.
  }
}

async function checkGitignore(rootDir, findings) {
  try {
    const content = await readFile(join(rootDir, '.gitignore'), 'utf8')
    const required = [
      { token: '.dev.vars', regex: /^\.dev\.vars\b/m },
      { token: '.env*', regex: /^\.env\b|^\.env\*/m },
      { token: '*.secrets.json', regex: /^\*\.secrets\.json$/m },
    ]
    for (const item of required) {
      if (!item.regex.test(content)) {
        findings.push({
          severity: 'MEDIUM',
          rule: 'gitignore-probe',
          file: '.gitignore',
          message: `Missing recommended secret ignore pattern "${item.token}" in .gitignore.`,
        })
      }
    }
  } catch {
    findings.push({
      severity: 'MEDIUM',
      rule: 'gitignore-probe',
      file: '.gitignore',
      message: 'Project is missing a .gitignore file protecting .dev.vars, .env*, and *.secrets.json.',
    })
  }
}

async function checkSourceFiles(files, findings) {
  for (const { abs, rel } of files) {
    if (!TEXT_EXT_RE.test(rel)) continue
    if (rel === '.agents/skills/security-scan/scripts/scan.mjs') continue
    if (rel.includes('/tests/') || rel.startsWith('tests/') || rel.endsWith('.test.ts') || rel.endsWith('.test.mjs')) {
      continue
    }
    const content = await readFile(abs, 'utf8')
    const lines = content.split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      for (const pattern of HIGH_CONFIDENCE_SECRET_PATTERNS) {
        if (pattern.regex.test(line)) {
          findings.push({
            severity: 'HIGH',
            rule: pattern.id,
            file: `${rel}:${i + 1}`,
            message: pattern.message,
          })
        }
      }
      if (
        (rel === 'site.config.json' || rel.startsWith('src/')) &&
        /\bA7S_SECRET_KEY\b/.test(line) &&
        !rel.startsWith('src/server') &&
        !rel.startsWith('src/admin/') &&
        !rel.startsWith('src/kernel/')
      ) {
        findings.push({
          severity: 'MEDIUM',
          rule: 'server-secret-scope',
          file: `${rel}:${i + 1}`,
          message: 'A7S_SECRET_KEY should only be referenced in server-side Worker modules, never in browser components.',
        })
      }
      if (rel.startsWith('src/') && /\.(?:ts|tsx|js|jsx|mjs|cjs)$/i.test(rel)) {
        const trimmed = line.trim()
        const isCommentLine = trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')
        if (!isCommentLine && /\.\s*transaction\s*\(/.test(line)) {
          findings.push({
            severity: 'MEDIUM',
            rule: 'd1-no-transaction',
            file: `${rel}:${i + 1}`,
            message: 'Interactive .transaction() is unsupported on Cloudflare D1. Use atomic db.batch([...]) statements instead.',
          })
        }
        if (!isCommentLine && /\bdangerouslySetInnerHTML\b/.test(line)) {
          findings.push({
            severity: VERIFIED_STATIC_HTML_ROUTES.has(rel) ? 'INFO' : 'MEDIUM',
            rule: 'xss-dangerously-set-inner-html',
            file: `${rel}:${i + 1}`,
            message: VERIFIED_STATIC_HTML_ROUTES.has(rel)
              ? 'Verified static Markdown HTML mount. Ensure only build-time sanitized content is passed.'
              : 'dangerouslySetInnerHTML detected. Prefer React JSX or a sandboxed iframe srcDoc to prevent XSS.',
          })
        }
      }
    }
  }
}

function unquoteGitPath(raw) {
  const trimmed = raw.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replaceAll('\\"', '"').replaceAll('\\\\', '\\')
  }
  return trimmed
}

function isCanonicalStagedAddition(rootDir, status, candidate) {
  if (status !== 'A ') return false
  const expected = CANONICAL_MIGRATION_SHA256.get(candidate)
  if (!expected) return false
  try {
    const abs = join(rootDir, candidate)
    if (!lstatSync(abs).isFile()) return false
    const actual = createHash('sha256')
      .update(readFileSync(abs, 'utf8').replaceAll('\r\n', '\n'))
      .digest('hex')
    return actual === expected
  } catch {
    return false
  }
}

function checkImmutableMigrations(rootDir, findings) {
  try {
    // Run without path filter on status so renames moving files OUT of commerce/migrations/ are also captured.
    const out = execFileSync('git', ['-C', rootDir, 'status', '--porcelain'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    for (const rawLine of out.split(/\r?\n/)) {
      const line = rawLine.trimEnd()
      if (line.length < 4) continue
      const status = line.slice(0, 2)
      if (status === '??') continue
      const payload = line.slice(3).trim()
      const candidates = payload.includes(' -> ')
        ? payload.split(' -> ').map(unquoteGitPath)
        : [unquoteGitPath(payload)]
      for (const candidate of candidates) {
        const media = IMMUTABLE_MEDIA_MIGRATION_RE.test(candidate)
        if (media || IMMUTABLE_COMMERCE_MIGRATION_RE.test(candidate)) {
          if (isCanonicalStagedAddition(rootDir, status, candidate)) continue
          findings.push({
            severity: 'HIGH',
            rule: media ? 'immutable-media-migration' : 'immutable-commerce-migration',
            file: candidate,
            message: `Historical ${media ? 'Media' : 'Commerce'} migration was modified, renamed, or removed. Add custom tables under app-migrations/.`,
          })
        }
      }
    }
  } catch {
    // Non-git directory; skip git diff check.
  }
}

async function main() {
  if (values.help) {
    process.stdout.write('Usage: node .agents/skills/security-scan/scripts/scan.mjs [--target <dir>] [--json]\n')
    return
  }

  const rootDir = resolve(values.target ?? process.cwd())
  const gitCtx = probeGitContext(rootDir)
  const { findings, files } = await walk(rootDir)
  checkForbiddenFiles(files, gitCtx, findings)
  await checkPackageJson(rootDir, findings)
  await checkGitignore(rootDir, findings)
  await checkSourceFiles(files, findings)
  checkImmutableMigrations(rootDir, findings)

  const summary = {
    root: rootDir,
    scannedFiles: files.length,
    high: findings.filter(f => f.severity === 'HIGH').length,
    medium: findings.filter(f => f.severity === 'MEDIUM').length,
    info: findings.filter(f => f.severity === 'INFO').length,
    findings,
  }

  if (values.json) {
    process.stdout.write(JSON.stringify(summary, null, 2) + '\n')
  } else {
    process.stdout.write(`A7s Security Scan (${summary.scannedFiles} files): ${summary.high} HIGH, ${summary.medium} MEDIUM, ${summary.info} INFO\n`)
    for (const item of findings) {
      process.stdout.write(`  [${item.severity}] (${item.rule}) ${item.file} — ${item.message}\n`)
    }
  }

  if (summary.high > 0) {
    process.exitCode = 1
  }
}

main().catch(error => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n')
  process.exitCode = 1
})
