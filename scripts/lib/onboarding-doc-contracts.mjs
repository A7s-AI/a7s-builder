import assert from 'node:assert/strict'
import { VALID_CREATE_FLAGS, VALID_MODULES, VALID_PRESETS, VALID_THEMES } from './cli-guard.mjs'

export const ALLOWED_FAST_PATH_NON_CREATE_FLAGS = Object.freeze([
  '--activate',
  '--depth',
  '--branch',
  '--connect-timeout',
  '--retry',
  '--retry-max-time',
  '--frozen-lockfile',
  '--port',
  '--strictPort',
  '--host',
  '--open',
  '--profile',
  '--table',
  '--local',
  '--dir',
  '--check',
  '--wish',
  '--wish-file',
  '--agent',
  '--simulate-grant',
  '--sku',
])

export function extractFastPathSection(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')
  const startIdx = lines.findIndex(line => line.startsWith('## 0. First Preview Fast Path'))
  const endIdx = lines.findIndex(line => line.startsWith('## 1. '))
  assert.ok(startIdx >= 0, 'START.md missing "## 0. First Preview Fast Path" heading')
  assert.ok(endIdx > startIdx, 'START.md missing "## 1. " heading after Section 0')
  return {
    lines,
    startLine: startIdx + 1,
    endLine: endIdx,
    text: lines.slice(startIdx, endIdx).join('\n'),
  }
}

/**
 * Validates every `sed -n 'start,endp' ../a7s-builder/START.md` slice
 * in Section 0 — both start line (must match `## N. `) AND exact end line (must be immediately
 * followed by `## N+1. `, or EOF for Section 15). Truncating or crossing into the next section throws.
 */
export function validateStartMdSlices(markdown) {
  const { lines, text: fastPath } = extractFastPathSection(markdown)
  // Ignore trailing empty line produced by final newline when counting real lines (matching `wc -l`).
  const totalLines = lines.length > 0 && lines.at(-1) === '' ? lines.length - 1 : lines.length

  const sectionLines = new Map()
  for (let idx = 0; idx < totalLines; idx += 1) {
    const match = /^## (\d+)\. /.exec(lines[idx])
    if (match) sectionLines.set(Number(match[1]), idx + 1)
  }

  const slices = [...fastPath.matchAll(/sed -n '(\d+),(\d+)p' \.\.\/a7s-builder\/START\.md/g)]
  assert.equal(
    slices.length,
    14,
    `expected 14 sed -n '../a7s-builder/START.md' slices covering Sections 2..15, found ${slices.length}`,
  )

  const parsed = []
  for (let i = 0; i < slices.length; i += 1) {
    const expectedSection = i + 2
    const start = Number(slices[i][1])
    const end = Number(slices[i][2])
    const actualStart = sectionLines.get(expectedSection)
    assert.ok(actualStart, `START.md missing heading "## ${expectedSection}. "`)
    assert.equal(
      start,
      actualStart,
      `Section ${expectedSection} slice start ${start} does not match heading line ${actualStart}`,
    )

    const expectedEnd =
      expectedSection < 15
        ? (sectionLines.get(expectedSection + 1) ?? 0) - 1
        : totalLines
    assert.ok(expectedEnd >= actualStart, `Invalid expected end line for Section ${expectedSection}`)
    assert.equal(
      end,
      expectedEnd,
      `Section ${expectedSection} slice end ${end} must equal ${expectedEnd} (${
        expectedSection < 15
          ? `line before ## ${expectedSection + 1}.`
          : `EOF line ${totalLines}`
      })`,
    )
    parsed.push({ section: expectedSection, start, end })
  }
  return parsed
}

/**
 * Vulnerability #2 guard: validates that the Fast Path shell block runs `pnpm create:starter ... --plan`
 * STRICTLY BEFORE the non-`--plan` `pnpm create:starter` generation command.
 */
export function validateFastPathCreateOrder(shellBlock) {
  const lines = String(shellBlock ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))

  let firstPlanIdx = -1
  let firstApplyIdx = -1

  lines.forEach((line, idx) => {
    if (!/\bpnpm\s+create:starter\b/.test(line)) return
    const hasPlan = /(?:^|\s)--plan(?:\s|$)/.test(line)
    if (hasPlan) {
      if (firstPlanIdx === -1) firstPlanIdx = idx
    } else if (firstApplyIdx === -1) {
      firstApplyIdx = idx
    }
  })

  assert.ok(firstPlanIdx >= 0, 'Fast Path sh block must run `pnpm create:starter ... --plan`')
  assert.ok(firstApplyIdx >= 0, 'Fast Path sh block must run `pnpm create:starter` without `--plan` after planning')
  assert.ok(
    firstPlanIdx < firstApplyIdx,
    `Fast Path must run \`--plan\` (cmd #${firstPlanIdx}) strictly before generating without \`--plan\` (cmd #${firstApplyIdx})`,
  )
  return { firstPlanIdx, firstApplyIdx }
}

/**
 * Vulnerability #3 guard: extracts every CLI `--flag` in the Fast Path (code blocks, module table,
 * and inline backticks) and validates all create:starter flags and option values against the real
 * generator contract in `scripts/lib/cli-guard.mjs`.
 */
export function validateFastPathFlags(
  fastPathMarkdown,
  {
    validCreateFlags = VALID_CREATE_FLAGS,
    validThemes = VALID_THEMES,
    validModules = VALID_MODULES,
    validPresets = VALID_PRESETS,
    allowedNonCreateFlags = ALLOWED_FAST_PATH_NON_CREATE_FLAGS,
  } = {},
) {
  const createFlagSet = new Set(validCreateFlags)
  const allAllowedFlags = new Set([...validCreateFlags, ...allowedNonCreateFlags])
  const themeSet = new Set(validThemes)
  const moduleSet = new Set(validModules)
  const presetSet = new Set(validPresets)

  const text = String(fastPathMarkdown ?? '').replace(/\r\n?/g, '\n')
  const checkedCreateFlags = []

  // 1. Validate every `pnpm create:starter ...` command line strictly against create flags + values
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#') || !/\bpnpm\s+create:starter\b/.test(line)) continue
    const tokens = line.split(/\s+/)
    const startIdx = tokens.findIndex(tok => tok === 'create:starter')
    for (let i = startIdx + 1; i < tokens.length; i += 1) {
      const token = tokens[i].replace(/[`'",;)]+$/, '').replace(/^[`'(]+/, '')
      if (!token.startsWith('--') || token === '--') continue
      const [flag, inlineVal] = token.split('=')
      assert.ok(
        createFlagSet.has(flag),
        `Unknown create:starter flag "${flag}" in Fast Path command: ${line}`,
      )
      checkedCreateFlags.push(flag)
      const val = inlineVal ?? tokens[i + 1]?.replace(/[`'",;)]+$/, '')
      if (flag === '--theme' && val && !val.startsWith('<')) {
        assert.ok(themeSet.has(val.toLowerCase()), `Invalid --theme value "${val}" in Fast Path`)
      }
      if ((flag === '--modules' || flag === '--add') && val && !val.startsWith('<')) {
        for (const mod of val.split(',').map(s => s.trim()).filter(Boolean)) {
          assert.ok(moduleSet.has(mod), `Invalid ${flag} module "${mod}" in Fast Path`)
        }
      }
      if (flag === '--preset' && val && !val.startsWith('<')) {
        assert.ok(presetSet.has(val), `Invalid --preset value "${val}" in Fast Path`)
      }
    }
  }

  // 2. Validate every `--flag` inside markdown code blocks or inline backticks in Fast Path
  const codeSnippets = [
    ...[...text.matchAll(/```[^\n]*\n([\s\S]*?)\n```/g)].map(m => m[1]),
    ...[...text.matchAll(/`([^`\n]+)`/g)].map(m => m[1]),
  ]
  for (const snippet of codeSnippets) {
    for (const match of snippet.matchAll(/(?:^|[\s(,])(--[a-zA-Z][a-zA-Z0-9-]*)/g)) {
      const flag = match[1]
      if (flag.startsWith('--a7s-')) continue
      assert.ok(
        allAllowedFlags.has(flag),
        `Unknown or misspelled CLI flag "${flag}" in Fast Path snippet: ${snippet}`,
      )
    }
  }

  assert.ok(checkedCreateFlags.length > 0, 'Expected at least one create:starter command flag in Fast Path')
  return checkedCreateFlags
}

/**
 * Vulnerabilities #4 & #5 guards:
 * - #4: Payment Idempotency MUST keep explicit webhook signature verification, event deduplication
 *   (deduplicat* / idempoten* / starter_payment_events), and anti-double-credit/double-charge language.
 * - #5: Commerce mandatory skill rule pointing to `.agents/skills/commerce-billing/SKILL.md` MUST use
 *   mandatory language (`MUST` / `Mandatory` + `before modifying` / `before touching`) and MUST NOT
 *   be weakened to optional phrasing (`may`, `optional`, `consider`, `if needed`).
 */
/**
 * Authoritative verbatim lines for all six non-negotiable safety baselines in `template/AGENTS.md`.
 * Matching verbatim guarantees that ANY weakening or semantic inversion (such as permitting double
 * charges, trusting client-supplied IDs, spending without consent, or dropping migration immutability)
 * fails contract validation immediately.
 */
export const CANONICAL_SAFETY_BASELINES = Object.freeze([
  '1. **Secret Hygiene**: Never hardcode API keys, webhook secrets, or tokens in code, logs, or client bundles; never ask users for plaintext secrets in chat; never commit `.dev.vars`, `.env*`, or `*.secrets.json`. Keep runtime secrets in an untracked local `.dev.vars` or an external `0600` JSON file passed to `--secrets-file` / Cloudflare Worker secrets.',
  '2. **Cost & Cloud Infrastructure Boundary**: Local preview (`pnpm dev`) costs **$0**. Never provision billable cloud resources, deploy, or trigger paid AI / payment calls without explicit user approval. Standardize exclusively on **Cloudflare** with the pinned official `cf` CLI (`pnpm exec cf`, `cloudflare.config.ts`) — **NEVER** install/run `wrangler` or create `wrangler.toml` / `wrangler.jsonc`.',
  '3. **Immutable SQL Migrations**: Never modify shipped numbered SQL migrations (`commerce/migrations/0001..0015` and existing `media/migrations/` files). Add schema changes only as new sequential migrations, and place custom domain tables in `app-migrations/` with an `app_` table prefix.',
  '4. **Server-Side Auth & Tenant Isolation**: Enforce authentication and RBAC capability checks on the server for all protected and `/admin/*` endpoints. Strictly isolate personal and team/account scopes — never trust client-supplied `userId`/`accountId`, never auto-elevate the first registered user to admin, and cancel/clear private client caches on account switch or logout.',
  '5. **Payment Idempotency**: Always verify payment gateway webhook signatures before processing, and deduplicate every event by unique provider event reference. Never double-credit, double-charge, or grant entitlements without verified settlement.',
  '6. **Refund & Dispute Protection**: Route all refunds, chargebacks, and proration changes through the ledger reclaim state machine and owner review queue so already-spent credits stay reconciled. Never mutate credit balances directly outside the ledger.',
])

export function validateAgentsSafetyContracts(agentsMarkdown) {
  const agents = String(agentsMarkdown ?? '').replace(/\r\n?/g, '\n')
  const agentLines = agents.split('\n').map(line => line.trim())

  // Verbatim check for all six canonical safety baselines (blocks every semantic tampering variant)
  for (let i = 0; i < CANONICAL_SAFETY_BASELINES.length; i += 1) {
    const expectedLine = CANONICAL_SAFETY_BASELINES[i]
    assert.ok(
      agentLines.includes(expectedLine),
      `AGENTS.md safety baseline #${i + 1} was modified or weakened; expected verbatim line:\n  ${expectedLine}`,
    )
  }

  // Mandatory commerce-billing skill directive MUST NOT be weakened
  const skillPath = '.agents/skills/commerce-billing/SKILL.md'
  const skillLines = agents
    .split('\n')
    .filter(line => line.includes(skillPath))
  assert.ok(skillLines.length > 0, `AGENTS.md must reference ${skillPath}`)

  const weakeningRe = /\b(?:may|optional|optionally|consider|if\s+needed|when\s+convenient|recommended\s+to\s+read)\b/i
  const mandatoryDirective = skillLines.find(
    line =>
      /\bMUST\b/.test(line) &&
      /(?:before\s+(?:modifying|touching)|first\s+read)/i.test(line) &&
      !weakeningRe.test(line),
  )
  assert.ok(
    mandatoryDirective,
    `AGENTS.md must contain an unweakened mandatory directive ("MUST" + "before modifying/first read", no "may/optional/consider") for ${skillPath}`,
  )
  for (const line of skillLines) {
    assert.doesNotMatch(
      line,
      weakeningRe,
      `AGENTS.md weakened commerce-billing skill directive with optional wording: ${line}`,
    )
  }
}

/**
 * Validates that CLAUDE.md starts on line 1 strictly with `@AGENTS.md`.
 */
export function validateClaudeEntrypoint(claudeMarkdown, label = 'CLAUDE.md') {
  const cleaned = String(claudeMarkdown ?? '').replace(/^\uFEFF/, '')
  const firstLine = cleaned.split(/\r?\n/, 1)[0]
  assert.equal(
    firstLine,
    '@AGENTS.md',
    `${label} line 1 must be strictly "@AGENTS.md", got ${JSON.stringify(firstLine)}`,
  )
}
