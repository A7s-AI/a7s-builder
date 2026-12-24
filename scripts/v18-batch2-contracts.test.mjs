import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const ALL_LOCALES = ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']

function docFullText(doc) {
  return [
    doc.title,
    doc.subtitle,
    doc.effectiveLabel,
    doc.templateNotice,
    ...doc.sections.flatMap(section => [section.heading, ...section.paragraphs]),
  ].join('\n')
}

test('Item 9: all 8 locales render native privacy, terms, and refund copy with zero English fallback', async () => {
  const { getLegalDocument } = await import('../template/src/legal/content.ts')

  const nativeMarkers = {
    en: { privacy: /Information We Collect/, terms: /Acceptance of Terms/, refund: /Eligibility Window/ },
    zh: { privacy: /我们收集的信息/, terms: /条款接受/, refund: /退款申请期限/ },
    ja: { privacy: /収集する情報/, terms: /規約への同意/, refund: /返金申請の対象期間/ },
    ko: { privacy: /수집하는 정보/, terms: /약관 동의/, refund: /환불 요청 기간/ },
    de: { privacy: /Welche Daten wir erheben/, terms: /Annahme der Bedingungen/, refund: /Antragsfrist/ },
    fr: { privacy: /Données que nous collectons/, terms: /Acceptation des conditions/, refund: /Délai d’éligibilité/ },
    es: { privacy: /Información que recopilamos/, terms: /Aceptación de los términos/, refund: /Plazo de elegibilidad/ },
    pt: { privacy: /Informações que coletamos/, terms: /Aceitação dos termos/, refund: /Prazo de elegibilidade/ },
  }

  for (const locale of ALL_LOCALES) {
    for (const kind of ['privacy', 'terms', 'refund']) {
      const doc = getLegalDocument(locale, kind, {
        brandName: 'Koma Notes',
        supportEmail: 'help@koma.example',
        hasCommerce: true,
        isV180Plus: true,
        legal: {
          legalEntity: 'Koma Studio LLC',
          effectiveDate: '2026-12-28',
          refundDays: 14,
          refundProcessingDays: 7,
          jurisdiction: {
            en: 'Delaware, USA',
            zh: '美国特拉华州',
            ja: 'デラウェア州',
            ko: '델라웨어주',
            de: 'Delaware',
            fr: 'Delaware',
            es: 'Delaware',
            pt: 'Delaware',
          },
        },
      })
      const text = docFullText(doc)
      assert.equal(doc.sections.length, 4, `${locale}/${kind} should have 4 sections`)
      assert.equal(doc.templateNotice, '', `${locale}/${kind} should not show legacy templateNotice`)
      assert.match(text, nativeMarkers[locale][kind], `${locale}/${kind} must render native heading`)
      assert.doesNotMatch(text, /\[[^\]]+\]/, `${locale}/${kind} must never contain bracket placeholders`)
      if (locale !== 'en') {
        assert.doesNotMatch(
          text,
          /Information We Collect|Acceptance of Terms|Eligibility Window|How to Request a Refund/,
          `${locale}/${kind} must not fall back to English headings`,
        )
      }
    }
  }
})

test('Item 9: refund productType resolution separates digital/physical/booking/credits and preserves legacy <1.8.0 zero-drift', async () => {
  const {
    invokeLegalDocument,
    resolveRefundPolicyType,
    sanitizePublicLegalConfig,
  } = await import('../template/src/legal/config.ts')
  const { getLegalDocument } = await import('../template/src/legal/content.ts')

  // sanitizePublicLegalConfig whitelist for productType
  assert.equal(sanitizePublicLegalConfig({ productType: 'PHYSICAL' })?.productType, 'physical')
  assert.equal(sanitizePublicLegalConfig({ productType: 'digital' })?.productType, 'digital')
  assert.equal(sanitizePublicLegalConfig({ productType: 'booking' })?.productType, 'booking')
  assert.equal(sanitizePublicLegalConfig({ productType: 'credits' })?.productType, 'credits')
  assert.equal(sanitizePublicLegalConfig({ productType: 'general' })?.productType, 'general')
  assert.equal(sanitizePublicLegalConfig({ productType: 'unknown-type' }), undefined)

  // Precedence: explicit legal.productType > hasCreditsOrSubscriptions > isV180Plus ? digital : general
  assert.equal(resolveRefundPolicyType({ isV180Plus: true }), 'digital')
  assert.equal(resolveRefundPolicyType({ isV180Plus: false }), 'general')
  assert.equal(resolveRefundPolicyType({}), 'general')
  assert.equal(resolveRefundPolicyType({ isV180Plus: true, hasCreditsOrSubscriptions: true }), 'credits')
  assert.equal(
    resolveRefundPolicyType({ isV180Plus: true, hasCreditsOrSubscriptions: true, legal: { productType: 'physical' } }),
    'physical',
  )

  // New v1.8.0+ non-credit default ('digital') and 'physical' have ZERO booking/reschedule wording across all 8 locales
  const bookingTermsRe = /预约|改期|appointment|reschedule|予約|日程変更|예약|일정 변경|Terminänderung|umbuchen|reprogrammation|reprogramar|reagendamento/i
  for (const locale of ALL_LOCALES) {
    const digitalRefund = getLegalDocument(locale, 'refund', {
      brandName: 'Koma Notes',
      supportEmail: 'help@koma.example',
      hasCommerce: true,
      isV180Plus: true,
      legal: { refundDays: 14, refundProcessingDays: 5 },
    })
    assert.doesNotMatch(
      docFullText(digitalRefund),
      bookingTermsRe,
      `${locale} v1.8.0+ default digital refund must not mention booking or rescheduling`,
    )

    const physicalRefund = getLegalDocument(locale, 'refund', {
      brandName: 'Koma Goods',
      supportEmail: 'help@koma.example',
      hasCommerce: true,
      isV180Plus: true,
      legal: { productType: 'physical', refundDays: 30, refundProcessingDays: 5 },
    })
    assert.doesNotMatch(
      docFullText(physicalRefund),
      bookingTermsRe,
      `${locale} physical refund must not mention booking or rescheduling`,
    )

    const bookingRefund = getLegalDocument(locale, 'refund', {
      brandName: 'Koma Clinic',
      supportEmail: 'help@koma.example',
      hasCommerce: true,
      isV180Plus: true,
      legal: { productType: 'booking', refundDays: 7, refundProcessingDays: 5 },
    })
    assert.match(
      docFullText(bookingRefund),
      bookingTermsRe,
      `${locale} explicit booking refund should preserve booking/rescheduling wording`,
    )
  }

  // Legacy (< 1.8.0) keeps exact general wording and 2-arg owner-edited invokeLegalDocument compatibility
  const legacyZhRefund = getLegalDocument('zh', 'refund', {
    brandName: 'Legacy Shop',
    hasCommerce: true,
    isV180Plus: false,
  })
  assert.match(docFullText(legacyZhRefund), /取消与改期说明/)

  const legacy2Arg = (locale, kind) => ({
    title: `${locale}:${kind}`,
    subtitle: 'owner-edited',
    templateNotice: '',
    effectiveLabel: 'Current',
    sections: [],
  })
  const called = invokeLegalDocument(legacy2Arg, 'zh', 'refund', {
    brandName: 'Owner',
    isLocalPreview: true,
    isV180Plus: true,
  })
  assert.equal(called.title, 'zh:refund')
})

test('Item 7: local preview renders honest unfilled-by-owner hint in all 8 locales without brackets and disappears once filled', async () => {
  const { getLegalDocument } = await import('../template/src/legal/content.ts')

  const unfilledHints = {
    zh: '店主还没填写',
    en: 'Not yet filled in by the store owner',
    ja: '店主がまだ入力していません',
    ko: '운영자가 아직 입력하지 않았습니다',
    de: 'Vom Shopbetreiber noch nicht ausgefüllt',
    fr: 'Pas encore renseigné par le propriétaire du site',
    es: 'Aún no completado por el titular del sitio',
    pt: 'Ainda não preenchido pelo responsável pelo site',
  }

  for (const locale of ALL_LOCALES) {
    const hint = unfilledHints[locale]
    const previewPrivacy = getLegalDocument(locale, 'privacy', {
      brandName: 'Draft App',
      hasCommerce: true,
      isV180Plus: true,
      isLocalPreview: true,
    })
    const previewRefund = getLegalDocument(locale, 'refund', {
      brandName: 'Draft App',
      hasCommerce: true,
      isV180Plus: true,
      isLocalPreview: true,
    })
    const previewText = `${docFullText(previewPrivacy)}\n${docFullText(previewRefund)}`
    assert.ok(previewText.includes(hint), `${locale} local preview must show "${hint}" when email/refund days are missing`)
    assert.doesNotMatch(previewText, /\[[^\]]+\]/, `${locale} local preview hint must never contain square brackets`)
    assert.doesNotMatch(previewText, /模板|Placeholder template/i, `${locale} local preview hint must not look like a template warning`)

    // Filling email + refund days removes the unfilled hint completely
    const filledRefund = getLegalDocument(locale, 'refund', {
      brandName: 'Draft App',
      supportEmail: 'hello@draftapp.io',
      hasCommerce: true,
      isV180Plus: true,
      isLocalPreview: true,
      legal: { refundDays: 14, refundProcessingDays: 7 },
    })
    const filledText = docFullText(filledRefund)
    assert.ok(filledText.includes('hello@draftapp.io'), `${locale} filled preview must show real email`)
    assert.ok(!filledText.includes(hint), `${locale} filled preview must not show unfilled hint once configured`)

    // Production / legacy (isLocalPreview: false) must never show the unfilled preview hint
    const prodRefund = getLegalDocument(locale, 'refund', {
      brandName: 'Draft App',
      hasCommerce: true,
      isV180Plus: true,
      isLocalPreview: false,
    })
    assert.ok(!docFullText(prodRefund).includes(hint), `${locale} production render must never show local preview hint`)
  }

  // LegalPage and all 3 legal routes gate isLocalPreview strictly on createdAtLeastV180 && !officialDemo && DEV
  for (const rel of [
    'template/src/legal/LegalPage.tsx',
    'template/src/routes/privacy.tsx',
    'template/src/routes/terms.tsx',
    'template/src/routes/refund.tsx',
  ]) {
    const src = await readFile(join(root, rel), 'utf8')
    assert.match(src, /createdAtLeastV180/, `${rel} must gate v1.8.0+ behavior on createdAtLeastV180`)
    assert.match(src, /isLocalPreview/, `${rel} must pass isLocalPreview`)
    assert.match(src, /isV180Plus:\s*createdAtLeastV180/, `${rel} must pass isV180Plus`)
    assert.match(src, /!officialDemo && Boolean\(import\.meta\.env\?\.DEV\)/, `${rel} must gate local preview on DEV and non-officialDemo`)
  }
})

async function createMinimalLegalFixture(t, { withCommerce = true, siteConfig = {}, starterVersion = '1.8.0' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-v18-b2-fdc-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'src/routes'), { recursive: true })
  await mkdir(join(dir, 'src/legal'), { recursive: true })
  await mkdir(join(dir, 'src/components'), { recursive: true })
  if (withCommerce) {
    await mkdir(join(dir, 'src/features/installed'), { recursive: true })
    await writeFile(join(dir, 'src/features/installed/commerce.ts'), 'export const commerce = true\n')
  }
  await writeFile(
    join(dir, 'starter.json'),
    JSON.stringify({ version: starterVersion, createdVersion: starterVersion }, null, 2) + '\n',
  )
  await writeFile(join(dir, 'site.config.json'), JSON.stringify(siteConfig, null, 2) + '\n')
  await writeFile(
    join(dir, 'src/legal/content.ts'),
    'export type PublicLegalConfig = { effectiveDate?: string }\nexport function getLegalDocument() { return { title: "Policy", subtitle: "", templateNotice: "", effectiveLabel: "", sections: [] } }\n',
  )
  await writeFile(
    join(dir, 'src/legal/LegalPage.tsx'),
    'import { getLegalDocument } from "./content"\nexport function LegalPage() { return String(Boolean(getLegalDocument)) }\n',
  )
  return dir
}

test('Item 8(a): inspectLegalRouteGraph recursively traces wrappers, directory indexes, re-exports, and cycles', async t => {
  const { inspectLegalRouteGraph, scanLegalPlaceholders } = await import('../template/scripts/first-draft-check.mjs')

  // 1) Multi-hop wrapper (route -> wrapper -> directory index -> re-export -> built-in LegalPage) still triggers shared legal config check
  const wrappedDir = await createMinimalLegalFixture(t, { siteConfig: {} })
  await mkdir(join(wrappedDir, 'src/components/legal-shell'), { recursive: true })
  await writeFile(
    join(wrappedDir, 'src/components/legal-shell/core.tsx'),
    "import { LegalPage } from '../../legal/LegalPage'\nexport function CoreShell() { return LegalPage() }\n",
  )
  await writeFile(
    join(wrappedDir, 'src/components/legal-shell/index.tsx'),
    "export { CoreShell as LegalShell } from './core'\n",
  )
  await writeFile(
    join(wrappedDir, 'src/routes/privacy.tsx'),
    "import { LegalShell } from '../components/legal-shell'\nexport default function Privacy() { return LegalShell() }\n",
  )
  await writeFile(
    join(wrappedDir, 'src/routes/terms.tsx'),
    'export default function Terms() { return "Clean custom terms" }\n',
  )
  await writeFile(
    join(wrappedDir, 'src/routes/refund.tsx'),
    'export default function Refund() { return "Clean custom refund" }\n',
  )

  const graph = inspectLegalRouteGraph(join(wrappedDir, 'src/routes/privacy.tsx'), wrappedDir)
  assert.equal(graph.usesBuiltInContent, true, 'Multi-hop wrapper around LegalPage must be detected as built-in')
  assert.ok(graph.wrapperFiles.includes('src/components/legal-shell/index.tsx'))
  assert.ok(graph.wrapperFiles.includes('src/components/legal-shell/core.tsx'))

  const findings = scanLegalPlaceholders(wrappedDir, { env: {} })
  assert.equal(findings.length, 1)
  assert.equal(findings[0].file, 'site.config.json')
  assert.equal(findings[0].location, 'legal-config')

  // 2) Cyclic local imports terminate cleanly without infinite recursion
  const cyclicDir = await createMinimalLegalFixture(t, { siteConfig: {} })
  await writeFile(
    join(cyclicDir, 'src/components/cycleA.tsx'),
    "import { B } from './cycleB'\nexport function A() { return B() }\n",
  )
  await writeFile(
    join(cyclicDir, 'src/components/cycleB.tsx'),
    "import { A } from './cycleA'\nexport function B() { return String(Boolean(A)) }\n",
  )
  await writeFile(
    join(cyclicDir, 'src/routes/privacy.tsx'),
    "import { A } from '../components/cycleA'\nexport default function Privacy() { return A() }\n",
  )
  const cyclicGraph = inspectLegalRouteGraph(join(cyclicDir, 'src/routes/privacy.tsx'), cyclicDir)
  assert.equal(cyclicGraph.usesBuiltInContent, false)
  assert.deepEqual(cyclicGraph.wrapperFiles.sort(), ['src/components/cycleA.tsx', 'src/components/cycleB.tsx'])
})

test('Item 8(a2): legal components an owner keeps in template folders are still scanned', async t => {
  const { scanLegalPlaceholders } = await import('../template/scripts/first-draft-check.mjs')
  const { isFrameworkSupportFile } = await import('../template/scripts/framework-support-files.ts')
  for (const folder of ['src/legal', 'src/marketing', 'src/components/patterns', 'src/components/admin', 'src/components/shell']) {
    assert.equal(isFrameworkSupportFile(`${folder}/Own.tsx`), true, folder)
    const dir = await createMinimalLegalFixture(t, { siteConfig: { supportEmail: 'real@acmecorp.io' } })
    await mkdir(join(dir, folder), { recursive: true })
    const up = folder.split('/').slice(1).join('/')
    for (const route of ['privacy', 'terms', 'refund']) {
      await writeFile(join(dir, `src/routes/${route}.tsx`), `import { Own } from '../${up}/Own'\nexport default function Page() { return Own() }\n`)
    }
    await writeFile(join(dir, folder, 'Own.tsx'), 'export function Own() { return "[公司名称] [生效日期]" }\n')
    const own = scanLegalPlaceholders(dir, { env: {} })
    assert.ok(own.some(hit => hit.file === `${folder}/Own.tsx`), `${folder}/Own.tsx must be scanned`)

    // A thin wrapper around the built-in page still needs the shared legal settings.
    await writeFile(join(dir, folder, 'Own.tsx'), "import { LegalPage } from '../" + (folder.split('/').length > 2 ? '../' : '') + "legal/LegalPage'\nexport function Own() { return LegalPage() }\n")
    assert.ok(scanLegalPlaceholders(dir, { env: {} }).some(hit => hit.location === 'legal-config'), `${folder} wrapper must use the shared settings`)
  }
})

test('Item 8(b)(c): custom legal routes & wrappers scan all bracket placeholders (no email exemption, zero TS false positives) and format exact file/line agent prompts', async t => {
  const {
    CUSTOM_LEGAL_BRACKET_PATTERNS,
    formatDeployReadinessMessage,
    scanLegalPlaceholders,
  } = await import('../template/scripts/first-draft-check.mjs')

  assert.ok(Array.isArray(CUSTOM_LEGAL_BRACKET_PATTERNS) && CUSTOM_LEGAL_BRACKET_PATTERNS.length >= 7)

  // 1) Even with real SUPPORT_EMAIL configured, custom legal routes & wrapper components flag hardcoded email, product, entity, date, refund, and jurisdiction brackets
  const customDir = await createMinimalLegalFixture(t, {
    siteConfig: { supportEmail: 'real@acmecorp.io' },
  })
  await writeFile(
    join(customDir, 'src/components/LegalShell.tsx'),
    [
      'export interface LegalMeta { tags: string[]; pair: readonly [string, number]; range: [Date, string] }',
      'export function LegalShell({ children }: { children: string }) {',
      '  const entity = "[Your Legal Entity]"',
      '  const contact = "[support@your-domain.com]"',
      '  return `${entity} ${contact} ${children}`',
      '}',
    ].join('\n') + '\n',
  )
  await writeFile(
    join(customDir, 'src/routes/privacy.tsx'),
    [
      "import { LegalShell } from '../components/LegalShell'",
      'export default function Privacy() {',
      '  return LegalShell("Privacy for [Your Product Name], effective [Effective Date].")',
      '}',
    ].join('\n') + '\n',
  )
  await writeFile(
    join(customDir, 'src/routes/terms.tsx'),
    [
      'export default function Terms() {',
      '  return "Governed by [Your Governing Jurisdiction]."',
      '}',
    ].join('\n') + '\n',
  )
  await writeFile(
    join(customDir, 'src/routes/refund.tsx'),
    [
      'export default function Refund() {',
      '  const lineA = "Request within [14 days]."',
      '  const lineB = "Refunds take [5-10 business days]."',
      '  const lineC = "Write to [hello@example.org] or [你的客服邮箱]."',
      '  return `${lineA} ${lineB} ${lineC}`',
      '}',
    ].join('\n') + '\n',
  )

  const hits = scanLegalPlaceholders(customDir, { env: { SUPPORT_EMAIL: 'real@acmecorp.io' } })
  const byFile = new Map(hits.map(item => [item.file, item]))
  assert.ok(byFile.has('src/components/LegalShell.tsx'), 'Wrapper component with placeholders must be reported')
  assert.ok(byFile.has('src/routes/privacy.tsx'), 'Custom privacy route must be reported')
  assert.ok(byFile.has('src/routes/terms.tsx'), 'Custom terms route must be reported')
  assert.ok(byFile.has('src/routes/refund.tsx'), 'Custom refund route must be reported')
  assert.equal(byFile.has('src/legal/content.ts'), false, 'Unused built-in content.ts must not be blamed')

  // Verify email placeholder in custom route/wrapper was NOT exempted despite SUPPORT_EMAIL being configured
  assert.equal(byFile.get('src/components/LegalShell.tsx').hasUnfilledEmail, true)
  assert.equal(byFile.get('src/routes/refund.tsx').hasUnfilledEmail, true)
  assert.deepEqual(
    byFile.get('src/components/LegalShell.tsx').matches.flatMap(m => m.lines).sort((a, b) => a - b),
    [3, 4],
    'TS array/tuple types on line 1 must not false-positive',
  )

  // Verify formatDeployReadinessMessage points coding agent to exact real file paths and line numbers, NOT src/legal/content.ts
  const message = formatDeployReadinessMessage({ ok: false, enforce: true, issues: hits })
  assert.match(message, /src\/components\/LegalShell\.tsx（第 3, 4 行）/)
  assert.match(message, /src\/components\/LegalShell\.tsx \(lines 3, 4\)/)
  assert.match(message, /src\/routes\/refund\.tsx（第 2, 3, 4 行）/)
  assert.match(message, /src\/routes\/refund\.tsx \(lines 2, 3, 4\)/)
  assert.doesNotMatch(message, /src\/legal\/content\.ts/, 'Prompt must never hardcode src/legal/content.ts when issues are in custom routes/wrappers')

  // 2) Clean custom legal pages with TypeScript arrays, tuples, indexed access, and real details produce ZERO false positives
  const cleanCustomDir = await createMinimalLegalFixture(t, { siteConfig: {} })
  await writeFile(
    join(cleanCustomDir, 'src/components/CleanShell.tsx'),
    [
      'type Entry = [string, number]',
      'type DateRange = readonly [Date, Date]',
      'export function CleanShell(items: string[], entries: Entry[], range?: DateRange) {',
      '  const first = items[0] ?? ""',
      '  return `${first} ${entries.length} ${range ? range[0].toISOString() : ""}`',
      '}',
    ].join('\n') + '\n',
  )
  await writeFile(
    join(cleanCustomDir, 'src/routes/privacy.tsx'),
    "import { CleanShell } from '../components/CleanShell'\nexport default function Privacy() { return CleanShell(['Koma Notes Privacy Policy, contact help@komanotes.io'], [['a', 1]]) }\n",
  )
  await writeFile(
    join(cleanCustomDir, 'src/routes/terms.tsx'),
    'export default function Terms() { const rules: string[] = ["Governed by Delaware law."]; return rules[0] }\n',
  )
  await writeFile(
    join(cleanCustomDir, 'src/routes/refund.tsx'),
    'export default function Refund() { return "14-day refund processed in 5 business days via help@komanotes.io." }\n',
  )
  assert.deepEqual(scanLegalPlaceholders(cleanCustomDir, { env: {} }), [])
})

test('own legal pages: 【】 placeholders are found, headings and labels in 【】 are not', async t => {
  const { scanLegalPlaceholders } = await import('../template/scripts/first-draft-check.mjs')
  const dir = await createMinimalLegalFixture(t, { siteConfig: {} })
  for (const name of ['terms', 'refund']) await writeFile(join(dir, `src/routes/${name}.tsx`), 'export default function Page() { return "Our own text" }\n')
  const found = async line => {
    await writeFile(join(dir, 'src/routes/privacy.tsx'), `export default function Privacy() {\n  return (\n${line}\n  )\n}\n`)
    return scanLegalPlaceholders(dir, { env: {} }).flatMap(item => item.matches.flatMap(match => match.lines))
  }
  for (const line of [
    '<p>【公司名称】（以下简称“我们”）尊重你的隐私。</p>',
    '<p>【公司名称】尊重并保护你的隐私。</p>',
    '<p>本服务由【 公司名称 】运营。</p>',
    '<p>本服务由[你的公司名]运营。</p>',
    '<p>本服务由[你的公司]运营。</p>',
    '<p>本服务由【您的公司名称】运营。</p>',
    '<h1>【你的产品名称】隐私政策</h1>',
    '<p>生效日期：【生效日期】</p>',
    '<p>本政策自【生效日期】起生效。</p>',
    "const effective = '【生效日期】'",
    '<p>请发邮件到【客服邮箱】。</p>',
    '<p>请发邮件到【support@your-domain.com】。</p>',
    '<p>请在【退款期限】内提出。</p>',
    '<p>受【适用司法管辖区】法律管辖。</p>',
    '<p>本服务由［公司名称］运营。</p>',
  ]) assert.deepEqual(await found(line), [3], line)
  for (const line of [
    '<h2>【一、总则】</h2>',
    '<p>【重要提示】定制商品一经开工，定金不退。</p>',
    '<h2>【退款期限】</h2>',
    '<p>【退款期限】自签收之日起 7 天内。</p>',
    '<p><strong>【退款期限】</strong>自签收之日起 7 天内。</p>',
    '<p>【生效日期】2026 年 12 月 1 日</p>',
    '<p>【生效日期】：2026 年 12 月 1 日</p>',
    '<p>【公司名称】：阿树皮具</p>',
    '<p>【客服邮箱】help@ashu.cn</p>',
    '<p>请发邮件到【help@ashu.cn】。</p>',
    '<p>请在【7 天】内提出。</p>',
    '<p>具体天数详见【退款期限】一节。</p>',
    "{ heading: '【管辖地区】', body: '中国杭州' }",
    '<p>点击【联系我们】提交申请。</p>',
    '<p>{/* 【公司名称】 */}阿树皮具</p>',
  ]) assert.deepEqual(await found(line), [], line)
})

test('terms name what is sold in all 8 locales, and previews never tell visitors about settings', async () => {
  const { getLegalDocument } = await import('../template/src/legal/content.ts')
  const settings = /site\.config|\.json|refundDays|refundProcessingDays|supportEmail|上线前|后台|公開前|管理画面|배포 전|관리자|before launch|Livegang|mise en ligne|lanzamiento|lançamento/i
  for (const locale of ALL_LOCALES) {
    const order = productType => getLegalDocument(locale, 'terms', { hasCommerce: true, isV180Plus: true, legal: { productType } }).sections[2].paragraphs.join()
    assert.equal(new Set(['digital', 'physical', 'booking'].map(order)).size, 3, `${locale}: each type needs its own sentence`)
    assert.equal(order(undefined), order('digital'))
    for (const kind of ['privacy', 'terms', 'refund']) {
      for (const productType of ['digital', 'physical', 'booking', 'credits', 'general']) {
        for (const hasCommerce of [true, false]) {
          const text = docFullText(getLegalDocument(locale, kind, { brandName: 'Koma', hasCommerce, isV180Plus: true, isLocalPreview: true, legal: { productType } }))
          assert.doesNotMatch(text, settings, `${locale} ${kind} ${productType}`)
        }
      }
    }
  }
})

test('support email: mails follow the pages, and a trailing dot keeps the contact v1.7.1 showed', async () => {
  const { sanitizeValidSupportEmail, validateSupportEmail } = await import('../template/src/kernel/support-email.ts')
  const { resolveMailBrand } = await import('../modules/commerce/src/commerce/mail/templates.ts')
  const mail = async raw => (await resolveMailBrand({ SUPPORT_EMAIL: raw }, null, null)).supportEmail ?? null
  for (const [raw, shown] of [
    ['help@shop.com', 'help@shop.com'],
    [' help@shop.com\n', 'help@shop.com'],
    ['help@shop.com.', 'help@shop.com.'],
    ['a..b@shop.com', 'a..b@shop.com'],
    ['客服@例子.中国', '客服@例子.中国'],
    ['[support@shop.com]', null],
    ['help@.shop.com', null],
    ['help@shop.', null],
    ['help@shop', null],
    ['help@shop.com\nBcc: x@evil.test', null],
    [`${'x'.repeat(250)}@shop.com`, null],
    ['', null],
  ]) {
    assert.equal(sanitizeValidSupportEmail(raw), shown, `page ${JSON.stringify(raw)}`)
    assert.equal(await mail(raw), shown, `mail ${JSON.stringify(raw)}`)
  }
  // A broken saved value falls back to the deployed one; saving a trailing dot is still refused.
  const db = { prepare: () => ({ bind: () => ({ all: async () => ({ results: [{ key: 'SUPPORT_EMAIL', value: '[support@shop.com]' }] }) }) }) }
  assert.equal((await resolveMailBrand({ SUPPORT_EMAIL: 'env@shop.com' }, db, null)).supportEmail, 'env@shop.com')
  assert.equal(validateSupportEmail('help@shop.com.').ok, false)
})
