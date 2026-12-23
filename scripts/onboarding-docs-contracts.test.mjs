import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  extractFastPathSection,
  validateAgentsSafetyContracts,
  validateClaudeEntrypoint,
  validateFastPathCreateOrder,
  validateFastPathFlags,
  validateStartMdSlices,
} from './lib/onboarding-doc-contracts.mjs'
import { VALID_THEMES } from './lib/cli-guard.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const createScript = join(root, 'scripts/create.mjs')

function estimateTokens(text) {
  const div4 = Math.ceil(text.length / 4)
  const cjk = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) ?? []).length
  const weighted = Math.ceil(cjk * 1.5 + (text.length - cjk) / 4)
  return { chars: text.length, div4, weighted }
}

test('ON-04: START.md puts First Preview Fast Path within first 100 lines with valid flags, --plan-first order, accurate local URLs, all --theme values, and exact ../a7s-builder/START.md slices', async () => {
  const raw = await readFile(join(root, 'START.md'), 'utf8')
  const { lines, startLine: fastPathStart, text: fastPath } = extractFastPathSection(raw)
  const firstCreateLine = lines.findIndex(l => l.includes('pnpm create:starter')) + 1

  assert.ok(fastPathStart > 0 && fastPathStart <= 100, `Fast Path start line=${fastPathStart}`)
  assert.ok(firstCreateLine > 0 && firstCreateLine <= 100, `First create command line=${firstCreateLine}`)

  // First-draft workflow: never hand over unedited starter page; replace index.tsx + first-draft:check before preview
  assert.match(fastPath, /Do NOT hand over the unedited starter page as the first draft/i)
  assert.ok(fastPath.includes('pnpm dev'))
  assert.ok(fastPath.includes('product.config.json'))
  assert.ok(fastPath.includes('pnpm run first-draft:check'))
  assert.doesNotMatch(fastPath, /Missing required secrets/i)
  assert.doesNotMatch(fastPath, /expected locally and harmless/i)
  // Recommended agent order puts Claude Code + Claude Opus 5.6 first
  assert.match(fastPath, /Top Pick.*Claude Code \+ Claude Opus 5\.6/)
  // Explicitly distinguishes commerce vs non-commerce URLs & /account, plus long-running background pnpm dev
  assert.match(fastPath, /With `commerce` installed/i)
  assert.match(fastPath, /Without `commerce` installed/i)
  assert.match(fastPath, /no local D1 database and no `\/account` route/i)
  assert.match(fastPath, /long-running dev server that stays attached to the terminal/i)
  assert.match(fastPath, /order-taking tool without online payment/i)
  // Lists every valid --theme value from cli-guard.mjs
  for (const theme of VALID_THEMES) {
    assert.ok(fastPath.includes(`\`${theme}\``), `Fast Path missing valid --theme value: ${theme}`)
  }

  // Validate exact slice start AND end lines, flag validity, and --plan before apply order
  const slices = validateStartMdSlices(raw)
  validateFastPathFlags(fastPath)
  const firstShBlock = fastPath.match(/```sh\n([\s\S]*?)\n```/)?.[1] ?? ''
  validateFastPathCreateOrder(firstShBlock)

  // Execute real `sed -n` against START.md for every one of the 14 slices
  for (const slice of slices) {
    const range = `${slice.start},${slice.end}p`
    const extracted = execFileSync('sed', ['-n', range, join(root, 'START.md')], { encoding: 'utf8' })
    const firstLine = extracted.split('\n')[0]
    assert.ok(
      firstLine.startsWith(`## ${slice.section}. `),
      `sed -n '${range}' extracted "${firstLine}" instead of ## ${slice.section}.`,
    )
    if (slice.section < 15) {
      assert.doesNotMatch(
        extracted,
        new RegExp(`^## ${slice.section + 1}\\. `, 'm'),
        `sed -n '${range}' crossed into Section ${slice.section + 1}`,
      )
    }
  }
})

test('ON-09: START.md eliminates upfront 4-question interrogation contradiction across Fast Path, Section 2, Section 4, and Section 9', async () => {
  const raw = await readFile(join(root, 'START.md'), 'utf8')
  const section4 = raw.split('## 4. ')[1]?.split('## 5. ')[0] ?? ''
  const section9 = raw.split('## 9. ')[1]?.split('## 10. ')[0] ?? ''
  const fastPath = raw.split('## 0. ')[1]?.split('## 1. ')[0] ?? ''

  assert.doesNotMatch(raw, /Before scaffolding code, align with the user in \*\*1 concise turn\*\* on \*\*4 concrete decisions\*\*/i)

  for (const [label, chunk] of [['Fast Path', fastPath], ['Section 4', section4]]) {
    assert.match(chunk, /3–4\s+(?:short|concise)\s+lines/i, `${label} missing 3-4 line assumptions rule`)
    assert.match(chunk, /(?:\*\*)?do\s+(?:\*\*)?not(?:\*\*)?\s+(?:ask a chain of|interrogate)/i, `${label} missing no-interrogation rule`)
    assert.match(chunk, /1\s+clarifying\s+question/i, `${label} missing single-question fallback for missing wish`)
  }

  assert.match(raw, /Never ask before delivering the first local preview/i)
  assert.match(section9, /skip during the initial `\$0` local preview/i)
})

test('ON-17 & CLAUDE.md: generated AGENTS.md stays <= 3,000 tokens with unweakened safety contracts, and root/template/generated CLAUDE.md start with @AGENTS.md', async t => {
  validateClaudeEntrypoint(await readFile(join(root, 'CLAUDE.md'), 'utf8'), 'CLAUDE.md')
  validateClaudeEntrypoint(await readFile(join(root, 'template/CLAUDE.md'), 'utf8'), 'template/CLAUDE.md')

  const base = await mkdtemp(join(tmpdir(), 'a7s-on17-agents-'))
  t.after(() => rm(base, { recursive: true, force: true }))

  const combos = [
    { name: 'base', args: ['--modules', 'image'] },
    { name: 'full-commerce', args: ['--preset', 'launch-assistant', '--add', 'marketing,media,credit-packs,sandbox'] },
  ]

  for (const combo of combos) {
    const dir = join(base, combo.name)
    execFileSync(process.execPath, [createScript, '--target', dir, ...combo.args], { stdio: 'pipe' })
    const agents = await readFile(join(dir, 'AGENTS.md'), 'utf8')
    const claude = await readFile(join(dir, 'CLAUDE.md'), 'utf8')
    validateClaudeEntrypoint(claude, `${combo.name}/CLAUDE.md`)

    const tokens = estimateTokens(agents)
    assert.ok(tokens.div4 <= 3000, `${combo.name} AGENTS.md exceeded 3000 tokens (div4=${tokens.div4})`)
    assert.ok(tokens.weighted <= 3000, `${combo.name} AGENTS.md exceeded 3000 tokens (weighted=${tokens.weighted})`)

    validateAgentsSafetyContracts(agents)

    const skillRel = '.agents/skills/commerce-billing/SKILL.md'
    assert.equal(existsSync(join(dir, skillRel)), true, `${combo.name} missing ${skillRel}`)
    assert.equal(existsSync(join(dir, '.claude/skills/commerce-billing/SKILL.md')), true)
    assert.equal(existsSync(join(dir, '.agents/skills/media-providers/SKILL.md')), true)
    assert.equal(existsSync(join(dir, '.claude/skills/media-providers/SKILL.md')), true)

    const commerceSkill = await readFile(join(dir, skillRel), 'utf8')
    for (const token of [
      'Waffo Pancake',
      'Dodo Payments',
      'Stripe',
      'registerPaymentProvider',
      'PaymentLifecycleHooks',
      'registerAuthLifecycleHooks',
      'account-custom.tsx',
      'commerce/google-one-tap.md',
      'commerce/google-one-tap.zh-CN.md',
      'sendMailWithFallback',
      'a7s_visitor_id',
    ]) {
      assert.ok(commerceSkill.includes(token), `commerce-billing skill missing offloaded rule: ${token}`)
    }
    const mediaSkill = await readFile(join(dir, '.agents/skills/media-providers/SKILL.md'), 'utf8')
    for (const token of [
      'BF16.ai',
      'EvoLink',
      'OpenRouter',
      'fal.ai',
      'ProviderRegistry',
      'MEDIA_RENDERER',
      '@cloudflare/sandbox',
      'withBaselineSecurityHeaders',
      'withRequestBodyLimit',
    ]) {
      assert.ok(mediaSkill.includes(token), `media-providers skill missing offloaded rule: ${token}`)
    }
    const adminSkill = await readFile(join(dir, '.agents/skills/a7s-site-admin/SKILL.md'), 'utf8')
    assert.ok(adminSkill.includes('resolveEffectiveRuntimeEnv'))
    assert.ok(adminSkill.includes('cancelQueries()'))
  }
})

test('positive & negative regression tests close all 5 contract-test vulnerabilities plus CLAUDE.md line-1 check', async () => {
  const realStart = await readFile(join(root, 'START.md'), 'utf8')
  const { text: realFastPath } = extractFastPathSection(realStart)
  const realShBlock = realFastPath.match(/```sh\n([\s\S]*?)\n```/)?.[1] ?? ''
  const realAgents = await readFile(join(root, 'template/AGENTS.md'), 'utf8')

  // Positive baselines pass cleanly
  assert.equal(validateStartMdSlices(realStart).length, 14)
  validateFastPathCreateOrder(realShBlock)
  validateFastPathFlags(realFastPath)
  validateAgentsSafetyContracts(realAgents)
  validateClaudeEntrypoint('@AGENTS.md\n\n# CLAUDE.md\n')

  // Vulnerability #1 NEGATIVE: wrong end line (truncated section OR spilled into next section OR wrong EOF)
  const slices = validateStartMdSlices(realStart)
  const sec2 = slices[0]
  const truncatedStart = realStart.replace(
    `sed -n '${sec2.start},${sec2.end}p' ../a7s-builder/START.md`,
    `sed -n '${sec2.start},${sec2.end - 2}p' ../a7s-builder/START.md`,
  )
  assert.throws(() => validateStartMdSlices(truncatedStart), /slice end .* must equal/)

  const spilledStart = realStart.replace(
    `sed -n '${sec2.start},${sec2.end}p' ../a7s-builder/START.md`,
    `sed -n '${sec2.start},${sec2.end + 2}p' ../a7s-builder/START.md`,
  )
  assert.throws(() => validateStartMdSlices(spilledStart), /slice end .* must equal/)

  const sec15 = slices[13]
  const badEofStart = realStart.replace(
    `sed -n '${sec15.start},${sec15.end}p' ../a7s-builder/START.md`,
    `sed -n '${sec15.start},${sec15.end + 1}p' ../a7s-builder/START.md`,
  )
  assert.throws(() => validateStartMdSlices(badEofStart), /EOF line/)

  // Vulnerability #2 NEGATIVE: generating BEFORE running `--plan` (reversed order) or missing `--plan`
  const reversedSh = [
    'pnpm create:starter --target ../my-product --modules commerce',
    'pnpm create:starter --target ../my-product --modules commerce --plan',
  ].join('\n')
  assert.throws(() => validateFastPathCreateOrder(reversedSh), /strictly before/)
  assert.throws(
    () => validateFastPathCreateOrder('pnpm create:starter --target ../my-product --modules commerce'),
    /--plan/,
  )

  // Vulnerability #3 NEGATIVE: misspelled flag (`--moduls`, `--product-confg`, `--preser`) or invalid theme
  assert.throws(
    () => validateFastPathFlags(realFastPath.replaceAll('--modules commerce', '--moduls commerce')),
    /Unknown .*flag "--moduls"/,
  )
  assert.throws(
    () => validateFastPathFlags(realFastPath.replaceAll('--product-config ../product.json', '--product-confg ../product.json')),
    /Unknown .*flag "--product-confg"/,
  )
  assert.throws(
    () => validateFastPathFlags(realFastPath.replace('`--preset launch-assistant`', '`--preser launch-assistant`')),
    /Unknown or misspelled CLI flag "--preser"/,
  )
  assert.throws(
    () => validateFastPathFlags(realFastPath + '\npnpm create:starter --target ../demo --theme non-existent-theme\n'),
    /Invalid --theme value/,
  )

  // Vulnerability #4 NEGATIVE: removing event deduplication sentence from Payment Idempotency
  const noDedupAgents = realAgents.replace(
    ', and deduplicate every event by unique provider event reference',
    '',
  )
  assert.notEqual(noDedupAgents, realAgents)
  assert.throws(() => validateAgentsSafetyContracts(noDedupAgents), /safety baseline #5|deduplication/i)

  // Vulnerability #5 NEGATIVE: weakening mandatory commerce-billing skill directive to `may` / `optional` / `consider`
  const weakenedMay = realAgents.replace(
    'you **MUST** first read `.agents/skills/commerce-billing/SKILL.md` in full',
    'you may read `.agents/skills/commerce-billing/SKILL.md` if needed',
  )
  assert.throws(() => validateAgentsSafetyContracts(weakenedMay), /mandatory|weakened/i)

  const weakenedConsider = realAgents.replace(
    'you **MUST** first read `.agents/skills/commerce-billing/SKILL.md` in full',
    'consider reading `.agents/skills/commerce-billing/SKILL.md` (optional)',
  )
  assert.throws(() => validateAgentsSafetyContracts(weakenedConsider), /mandatory|weakened/i)

  // CLAUDE.md line-1 NEGATIVE: missing @AGENTS.md or preceded by heading/blank line
  assert.throws(() => validateClaudeEntrypoint('# CLAUDE.md\n\n@AGENTS.md\n'), /@AGENTS\.md/)
  assert.throws(() => validateClaudeEntrypoint('\n@AGENTS.md\n'), /@AGENTS\.md/)
})
