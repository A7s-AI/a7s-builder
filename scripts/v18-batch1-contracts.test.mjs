import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { updateAdminSettings } from '../template/src/admin/settings-test.ts'
import {
  invalidatePublicSiteConfigCache,
  resolvePublicSiteConfig,
} from '../template/src/kernel/public-config.ts'
import {
  PLACEHOLDER_EMAIL_DOMAINS,
  sanitizeValidSupportEmail,
  validateSupportEmail,
} from '../template/src/kernel/support-email.ts'
import {
  buildSignInRedirectHref,
  resolvePasswordRouteAccess,
} from '../modules/commerce/src/commerce/auth/password-gate.ts'
import { authAccountCopy } from '../modules/commerce/src/commerce/auth/auth-copy.ts'
import { resolveAccountChromePolicy } from '../modules/commerce/src/commerce/account-surface-policy.ts'
import { resolveCreditUnit, resolveCreditUnitCopy } from '../modules/commerce/src/commerce/billing/credit-unit.ts'
import { messages } from '../modules/commerce/src/commerce/messages.ts'
import { settingsCopy } from '../modules/commerce/src/commerce/settings-copy.ts'
import { getSupportCopy, getSupportNavTitle } from '../modules/commerce/src/commerce/support-copy.ts'
import { normalizeProductConfig } from '../template/src/product-config.ts'
import {
  detectChineseOnlyCustomHomepage,
  resolveDocumentLocale,
} from '../template/src/studio/document-locale.ts'

test('Item 6: Chinese-only custom homepage outputs lang=zh on SSR while preserving ?lang, multilingual sites, and legacy zero-drift', () => {
  const zhHomeSource = `
    import { createFileRoute } from '@tanstack/react-router'
    export const Route = createFileRoute('/')({
      component: () => <main><h1>墨韵茶室预约</h1><p>每日现泡好茶</p></main>,
    })
  `
  const multiLangHomeSource = `
    import { createFileRoute } from '@tanstack/react-router'
    import { useLocale } from '../studio/useLocale'
    export const Route = createFileRoute('/')({
      component: () => { const { locale } = useLocale(); return <main>{locale} 墨韵</main> },
    })
  `

  const enHomeSource = `
    import { createFileRoute } from '@tanstack/react-router'
    import { Hero } from '../components/Hero'
    export const Route = createFileRoute('/')({
      component: () => <main><Hero /></main>,
    })
  `
  const zhLocalComponent = `export function Hero() { return <section><h1>墨韵茶室预约</h1></section> }`
  const enLocalComponent = `export function Hero() { return <section><h1>Tea Studio Booking</h1></section> }`

  // 1. Build-time detection checks ONLY homepage + imported local components (never product.config.json alone)
  assert.equal(
    detectChineseOnlyCustomHomepage({
      officialDemo: false,
      createdAtLeastV180: true,
      hasCustomHomepage: true,
      hasHomeLocalePaths: false,
      homeSource: zhHomeSource,
    }),
    'zh',
  )
  assert.equal(
    detectChineseOnlyCustomHomepage({
      officialDemo: false,
      createdAtLeastV180: true,
      hasCustomHomepage: true,
      hasHomeLocalePaths: false,
      homeSource: enHomeSource,
      importedLocalSources: [zhLocalComponent],
    }),
    'zh',
    'Chinese text inside a locally imported homepage component must detect zh',
  )
  assert.equal(
    detectChineseOnlyCustomHomepage({
      officialDemo: false,
      createdAtLeastV180: true,
      hasCustomHomepage: true,
      hasHomeLocalePaths: false,
      homeSource: enHomeSource,
      importedLocalSources: [enLocalComponent],
    }),
    null,
    'English homepage + English local components must return null even if product.config.json has a Chinese name',
  )
  assert.equal(
    detectChineseOnlyCustomHomepage({
      officialDemo: false,
      createdAtLeastV180: true,
      hasCustomHomepage: true,
      hasHomeLocalePaths: false,
      homeSource: multiLangHomeSource,
    }),
    null,
    'multilingual custom home using useLocale must not lock to zh',
  )
  assert.equal(
    detectChineseOnlyCustomHomepage({
      officialDemo: false,
      createdAtLeastV180: true,
      hasCustomHomepage: true,
      hasHomeLocalePaths: true,
      homeSource: zhHomeSource,
    }),
    null,
    'sites with configured localePaths for / must not lock to zh',
  )
  assert.equal(
    detectChineseOnlyCustomHomepage({
      officialDemo: false,
      createdAtLeastV180: false,
      hasCustomHomepage: true,
      hasHomeLocalePaths: false,
      homeSource: zhHomeSource,
    }),
    null,
    'legacy (< 1.8.0) sites must keep zero-drift Accept-Language behavior',
  )

  // 2. SSR document locale: Chinese-only homepage ignores Accept-Language: en-US
  assert.equal(
    resolveDocumentLocale({
      url: new URL('https://tea.example/'),
      acceptLanguage: 'en-US,en;q=0.9',
      homeLocale: 'zh',
      runtimeDefaultLocale: 'en',
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'zh',
  )

  // 2b. runtimeDefaultLocale (DEFAULT_LOCALE) must NEVER preempt browser Accept-Language on either legacy or v1.8.0+ multilingual sites
  assert.equal(
    resolveDocumentLocale({
      url: new URL('https://multilingual.example/'),
      acceptLanguage: 'en-US,en;q=0.9',
      runtimeDefaultLocale: 'zh',
      homeLocale: null,
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'en',
    'runtimeDefaultLocale="zh" must not override Accept-Language: en-US',
  )
  assert.equal(
    resolveDocumentLocale({
      url: new URL('https://multilingual.example/'),
      acceptLanguage: 'ja-JP,ja;q=0.9',
      runtimeDefaultLocale: 'zh',
      homeLocale: null,
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'ja',
  )
  assert.equal(
    resolveDocumentLocale({
      url: new URL('https://multilingual.example/'),
      acceptLanguage: null,
      runtimeDefaultLocale: 'zh',
      homeLocale: null,
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'zh',
    'runtimeDefaultLocale acts only as fallback when browser sends no matching supported language',
  )

  // 3. Explicit ?lang=en always overrides homeLocale
  assert.equal(
    resolveDocumentLocale({
      url: new URL('https://tea.example/?lang=en'),
      acceptLanguage: 'zh-CN,zh;q=0.9',
      homeLocale: 'zh',
      siteDefaultLocale: 'zh',
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'en',
  )

  // 4. Explicit seo.defaultLocale works for / even without build-time detection, but does not override other routes or localePaths
  assert.equal(
    resolveDocumentLocale({
      url: new URL('https://tea.example/'),
      acceptLanguage: 'en-US,en;q=0.9',
      siteDefaultLocale: 'zh',
      homeLocale: null,
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'zh',
  )
  assert.equal(
    resolveDocumentLocale({
      url: new URL('https://tea.example/privacy'),
      acceptLanguage: 'en-US,en;q=0.9',
      siteDefaultLocale: 'zh',
      homeLocale: 'zh',
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'en',
  )

  // 5. Multilingual site and legacy site preserve Accept-Language negotiation
  assert.equal(
    resolveDocumentLocale({
      url: new URL('https://global.example/'),
      acceptLanguage: 'ja-JP,ja;q=0.9,en;q=0.8',
      homeLocale: null,
      runtimeDefaultLocale: 'en',
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'ja',
  )
  assert.equal(
    resolveDocumentLocale({
      url: new URL('https://legacy.example/'),
      acceptLanguage: 'zh-CN,zh;q=0.9',
      homeLocale: null,
      runtimeDefaultLocale: 'en',
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'zh',
    'default runtimeDefaultLocale="en" must never override Accept-Language on legacy sites',
  )
  assert.equal(
    resolveDocumentLocale({
      url: new URL('https://global.example/ja'),
      acceptLanguage: 'en-US,en;q=0.9',
      publicLocaleValue: 'ja',
      homeLocale: 'zh',
      hasHomeLocalePaths: true,
    }),
    'ja',
  )
})

function createMemoryD1() {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(`
    CREATE TABLE starter_runtime_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      encrypted INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE starter_admin_audit (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      detail TEXT NOT NULL,
      created INTEGER NOT NULL
    );
  `)
  const wrap = (query, params = []) => ({
    bind: (...next) => wrap(query, next),
    async all() {
      return { results: sqlite.prepare(query).all(...params) }
    },
    async first() {
      return sqlite.prepare(query).get(...params) ?? null
    },
    async run() {
      const info = sqlite.prepare(query).run(...params)
      return { success: true, meta: { changes: Number(info.changes ?? 0) } }
    },
    _exec: () => sqlite.prepare(query).run(...params),
  })
  return {
    sqlite,
    prepare: query => wrap(query),
    async batch(statements) {
      sqlite.exec('BEGIN')
      try {
        const out = []
        for (const stmt of statements) {
          stmt._exec()
          out.push({ success: true })
        }
        sqlite.exec('COMMIT')
        return out
      } catch (err) {
        sqlite.exec('ROLLBACK')
        throw err
      }
    },
  }
}

test('Item 5: SUPPORT_EMAIL validates strictly on save and corrupted D1 rows never shadow valid env fallback', async () => {
  // 1. Pure validator checks
  assert.ok(PLACEHOLDER_EMAIL_DOMAINS.has('example.com'))
  assert.ok(PLACEHOLDER_EMAIL_DOMAINS.has('your-domain.com'))
  assert.deepEqual(validateSupportEmail('  help@realbrand.io  '), { ok: true, email: 'help@realbrand.io' })
  for (const [bad, expectedCode] of [
    ['   ', 'empty'],
    ['help@realbrand.io\nBcc:evil@x.io', 'multiline'],
    [`${'a'.repeat(250)}@b.io`, 'too_long'],
    ['[support@your-domain.com]', 'brackets'],
    ['not-an-email', 'invalid_format'],
    ['user..name@realbrand.io', 'invalid_format'],
    ['help@example.com', 'placeholder_domain'],
    ['support@your-domain.com', 'placeholder_domain'],
  ]) {
    const res = validateSupportEmail(bad)
    assert.equal(res.ok, false, `expected invalid for ${JSON.stringify(bad)}`)
    assert.equal(res.code, expectedCode, `expected code ${expectedCode} for ${JSON.stringify(bad)}`)
    assert.ok(res.message && res.messageZh)
  }
  assert.equal(sanitizeValidSupportEmail('a@b.com\r\n'), 'a@b.com')
  assert.equal(sanitizeValidSupportEmail('a@b.com\nc@d.com'), null)
  assert.equal(sanitizeValidSupportEmail('[support@your-domain.com]'), null)
  // Read-side compatibility keeps legacy pre-existing addresses (e.g. a..b@brand.com) that v1.7.0 displayed,
  // while write-time validateSupportEmail strictly rejects saving them anew.
  assert.equal(validateSupportEmail('a..b@realbrand.io').ok, false)
  assert.equal(sanitizeValidSupportEmail('a..b@realbrand.io'), 'a..b@realbrand.io')
  assert.equal(sanitizeValidSupportEmail('not-an-email'), null)

  // 2. Backend write validation via updateAdminSettings
  const db = createMemoryD1()
  const ownerPrincipal = {
    kind: 'human_owner',
    actorId: 'owner-1',
    isEnvOwner: true,
    isRootOwner: true,
    roles: ['super_admin'],
    capabilities: ['*'],
  }
  const env = { SUPPORT_EMAIL: 'env-help@realbrand.io', COMMERCE_DB: db }

  for (const bad of ['   ', 'abc', '[support@your-domain.com]', 'help@example.com', 'a@b.com\nc@d.com']) {
    await assert.rejects(
      () => updateAdminSettings(env, db, ownerPrincipal, { SUPPORT_EMAIL: bad }),
      err => err?.code === 'invalid_support_email' && err?.status === 400,
      `updateAdminSettings must reject ${JSON.stringify(bad)}`,
    )
  }

  // Valid value is trimmed and persisted
  const saved = await updateAdminSettings(env, db, ownerPrincipal, { SUPPORT_EMAIL: '  care@realbrand.io  ' })
  assert.deepEqual(saved.updatedKeys, ['SUPPORT_EMAIL'])
  let pub = await resolvePublicSiteConfig(env)
  assert.equal(pub.supportEmail, 'care@realbrand.io')

  // Empty string or null clears D1 override and restores env fallback
  await updateAdminSettings(env, db, ownerPrincipal, { SUPPORT_EMAIL: '' })
  invalidatePublicSiteConfigCache(db)
  pub = await resolvePublicSiteConfig(env)
  assert.equal(pub.supportEmail, 'env-help@realbrand.io')

  // 3. Corrupted pre-existing D1 row never masks valid env fallback
  db.sqlite
    .prepare("INSERT OR REPLACE INTO starter_runtime_config(key, value, encrypted, updated_at, updated_by) VALUES ('SUPPORT_EMAIL', ?, 0, 1, 'legacy')")
    .run('[support@your-domain.com]')
  invalidatePublicSiteConfigCache(db)
  pub = await resolvePublicSiteConfig(env)
  assert.equal(pub.supportEmail, 'env-help@realbrand.io')

  // 4. Frontend real-time validation & save interception wired in settings.tsx
  const settingsSrc = await readFile(new URL('../template/src/routes/admin/settings.tsx', import.meta.url), 'utf8')
  assert.match(settingsSrc, /validateSupportEmail/)
  assert.match(settingsSrc, /validationError=\{field\.key === 'SUPPORT_EMAIL' \? supportEmailError : null\}/)
  assert.match(settingsSrc, /if \(supportEmailError\)/)
})

test('Item 1: passwordless mode redirects /sign-up, gates /forgot-password and /reset-password, and fails fast in worker.ts', async () => {
  // 1. Pure route policy matrix
  for (const status of ['ready', 'local']) {
    assert.deepEqual(
      resolvePasswordRouteAccess('sign-up', { status, canPassword: false }),
      { allowed: false, action: 'redirect-sign-in' },
    )
    assert.deepEqual(
      resolvePasswordRouteAccess('sign-up', { status }),
      { allowed: false, action: 'redirect-sign-in' },
    )
    assert.deepEqual(
      resolvePasswordRouteAccess('forgot-password', { status, canPassword: false }),
      { allowed: false, action: 'disabled-notice' },
    )
    assert.deepEqual(
      resolvePasswordRouteAccess('reset-password', { status, canPassword: false }),
      { allowed: false, action: 'disabled-notice' },
    )
    for (const kind of ['sign-up', 'forgot-password', 'reset-password']) {
      assert.deepEqual(
        resolvePasswordRouteAccess(kind, { status, canPassword: true }),
        { allowed: true, action: 'render' },
      )
    }
  }
  for (const status of ['setup', 'protected_demo']) {
    for (const kind of ['sign-up', 'forgot-password', 'reset-password']) {
      assert.deepEqual(
        resolvePasswordRouteAccess(kind, { status, canPassword: false }),
        { allowed: true, action: 'render' },
      )
    }
  }
  assert.equal(buildSignInRedirectHref('zh', '/account'), '/sign-in?lang=zh')
  assert.equal(buildSignInRedirectHref('en', '/account/billing?sku=pro'), '/sign-in?lang=en&returnTo=%2Faccount%2Fbilling%3Fsku%3Dpro')

  // 2. 8-locale passwordResetDisabledNotice symmetry
  for (const lang of ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']) {
    assert.ok(authAccountCopy[lang].passwordResetDisabledNotice.trim().length > 10, `missing passwordResetDisabledNotice for ${lang}`)
  }

  // 3. worker.ts checks passwordAuthEnabled(env) BEFORE body() and verifyTurnstileToken()
  const workerSrc = await readFile(new URL('../modules/commerce/src/commerce/worker.ts', import.meta.url), 'utf8')
  for (const action of ['auth/password/register', 'auth/password/login', 'auth/password/forgot', 'auth/password/reset']) {
    const idx = workerSrc.indexOf(`action === '${action}'`)
    assert.ok(idx > 0, `worker.ts missing ${action}`)
    const block = workerSrc.slice(idx, idx + 220)
    const gateIdx = block.indexOf("if (!passwordAuthEnabled(env)) throw new CommerceError('not_found', 404)")
    const bodyIdx = block.indexOf('body(request)')
    assert.ok(gateIdx > 0 && (bodyIdx < 0 || gateIdx < bodyIdx), `${action} must reject before body()/Turnstile`)
  }

  // 4. Route wiring checks
  const signUpSrc = await readFile(new URL('../modules/commerce/src/routes/sign-up.tsx', import.meta.url), 'utf8')
  assert.match(signUpSrc, /resolvePasswordRouteAccess\('sign-up', status\)\.action === 'redirect-sign-in'/)
  assert.match(signUpSrc, /window\.location\.replace\(buildSignInRedirectHref\(initialLang, target\)\)/)

  const forgotSrc = await readFile(new URL('../modules/commerce/src/routes/forgot-password.tsx', import.meta.url), 'utf8')
  assert.match(forgotSrc, /resolvePasswordRouteAccess\('forgot-password', service\)/)
  assert.match(forgotSrc, /ui\.passwordResetDisabledNotice/)

  const resetSrc = await readFile(new URL('../modules/commerce/src/routes/reset-password.tsx', import.meta.url), 'utf8')
  assert.match(resetSrc, /extractResetTokenAndScrubHash\(\)/)
  assert.match(resetSrc, /resolvePasswordRouteAccess\('reset-password', service\)/)
  assert.match(resetSrc, /ui\.passwordResetDisabledNotice/)

  const signInSrc = await readFile(new URL('../modules/commerce/src/routes/sign-in.tsx', import.meta.url), 'utf8')
  assert.equal((signInSrc.match(/service\.canEmail && \(\s*<a\s+href=\{`\/forgot-password/g) ?? []).length, 2)
})

test('Item 4: View-As team owner reads members via listMembersReadOnly while preserving write locks and tenant isolation', async () => {
  const { listMembers, listMembersReadOnly } = await import('../modules/commerce/src/commerce/accounts.ts')
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(`
    CREATE TABLE starter_users (id TEXT PRIMARY KEY, login_hash TEXT NOT NULL, email_verified INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE starter_accounts (id TEXT PRIMARY KEY, kind TEXT NOT NULL);
    CREATE TABLE starter_members (account_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY (account_id, user_id));
    CREATE TABLE starter_preferences (user_id TEXT PRIMARY KEY, display_name TEXT NOT NULL DEFAULT '');
  `)
  sqlite.prepare("INSERT INTO starter_accounts(id, kind) VALUES ('team-a', 'team'), ('team-b', 'team'), ('pers-1', 'personal')").run()
  sqlite.prepare("INSERT INTO starter_members(account_id, user_id, role) VALUES ('team-a', 'u-owner', 'owner'), ('team-a', 'u-member', 'member'), ('team-b', 'u-other', 'owner'), ('pers-1', 'u-owner', 'owner')").run()
  sqlite.prepare("INSERT INTO starter_preferences(user_id, display_name) VALUES ('u-owner', 'Alice'), ('u-member', 'Bob'), ('u-other', 'Eve')").run()

  const db = {
    prepare(query) {
      const bind = (...params) => ({
        bind,
        async all() { return { results: sqlite.prepare(query).all(...params) } },
        async first() { return sqlite.prepare(query).get(...params) ?? null },
        async run() {
          const info = sqlite.prepare(query).run(...params)
          return { success: true, meta: { changes: Number(info.changes ?? 0) } }
        },
      })
      return bind()
    },
  }

  const viewAsTeamOwner = {
    userId: 'u-owner',
    accountId: 'team-a',
    kind: 'team',
    role: 'owner',
    scopeVersion: 0,
    credential: 'va-session-1',
    source: 'view_as',
    readOnlyViewAs: true,
  }
  const viewAsTeamMember = { ...viewAsTeamOwner, userId: 'u-member', role: 'member' }
  const viewAsPersonalOwner = { ...viewAsTeamOwner, accountId: 'pers-1', kind: 'personal' }
  const viewAsForgedAccount = { ...viewAsTeamOwner, accountId: 'team-b' }

  // 1. View-As team owner receives strictly { id, role, name } of target team only
  const rows = (await listMembersReadOnly(db, viewAsTeamOwner)).results.map(row => ({ ...row }))
  assert.deepEqual(rows, [
    { id: 'u-owner', role: 'owner', name: 'Alice' },
    { id: 'u-member', role: 'member', name: 'Bob' },
  ])
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), ['id', 'name', 'role'])
  }

  // 2. Non-owner or personal accounts are rejected with 403
  await assert.rejects(() => listMembersReadOnly(db, viewAsTeamMember), err => err?.status === 403)
  await assert.rejects(() => listMembersReadOnly(db, viewAsPersonalOwner), err => err?.status === 403)

  // 3. Cross-tenant mismatch returns empty set via readScopeGuard
  assert.deepEqual((await listMembersReadOnly(db, viewAsForgedAccount)).results, [])

  // 4. Original listMembers() write lock stays strictly closed for view_as
  await assert.rejects(() => listMembers(db, viewAsTeamOwner), err => err?.status === 403)

  // 5. worker.ts allows GET members ONLY inside view_as GET branch with teams + team + owner, while POST falls through to 403 view_as_read_only
  const workerSrc = await readFile(new URL('../modules/commerce/src/commerce/worker.ts', import.meta.url), 'utf8')
  const viewAsIdx = workerSrc.indexOf("if (context.source === 'view_as')")
  const viewAsEnd = workerSrc.indexOf("throw new CommerceError('view_as_read_only', 403)", viewAsIdx)
  assert.ok(viewAsIdx > 0 && viewAsEnd > viewAsIdx)
  const viewAsBlock = workerSrc.slice(viewAsIdx, viewAsEnd)
  assert.match(viewAsBlock, /if \(method === 'GET'\)/)
  assert.match(viewAsBlock, /if \(action === 'members' && teams && context\.kind === 'team' && context\.role === 'owner'\)/)
  assert.match(viewAsBlock, /listMembersReadOnly\(db, context\)/)
  assert.doesNotMatch(viewAsBlock, /listMembers\(db, context\)/)
})

test('Item 2 & Item 3: account chrome slimming policy, configurable 8-locale creditUnit, and 8-locale toggleTheme', async () => {
  // 1. Account chrome policy: duplicate "Orders" merges on all versions
  const baseSoloInput = {
    teamsEnabled: false,
    accountKind: 'personal',
    accountCount: 1,
    canAvatar: false,
    hasAvatarUrl: false,
    hasPlansOrCredits: false,
    showCredits: false,
    hasRedeem: false,
    supportOpenCount: 0,
    hasSupportTickets: false,
    hasOpenDispute: false,
    isV180Plus: false,
  }
  const legacySoloOrdersOnly = resolveAccountChromePolicy(baseSoloInput)
  assert.equal(legacySoloOrdersOnly.mergeSingleOrdersIntoGeneral, false, 'legacy sites keep the separate orders group for zero drift')
  assert.equal(legacySoloOrdersOnly.showRoleBadge, true, 'legacy sites keep role badge for zero drift')
  assert.equal(legacySoloOrdersOnly.showSupportInNav, true, 'legacy sites keep support nav for zero drift')
  assert.equal(legacySoloOrdersOnly.showAvatarUploadCard, true, 'legacy sites keep avatar card for zero drift')

  // v1.8.0+ solo personal customer slims down role badge and unavailable avatar card, while KEEPING support nav visible
  const modernSolo = resolveAccountChromePolicy({
    ...baseSoloInput,
    isV180Plus: true,
  })
  assert.equal(modernSolo.isSoloPersonal, true)
  assert.equal(modernSolo.mergeSingleOrdersIntoGeneral, true)
  assert.equal(modernSolo.showRoleBadge, false)
  assert.equal(modernSolo.showSupportInNav, true, 'personal storefronts keep support nav visible')
  assert.equal(modernSolo.showAvatarUploadCard, false)

  // Support nav title: v1.8.0+ zh -> "联系客服"; legacy zh -> "客服工单"; other 7 locales unchanged
  assert.equal(getSupportNavTitle('zh', true), '联系客服')
  assert.equal(getSupportNavTitle('zh', false), '客服工单')
  for (const lang of ['en', 'ja', 'ko', 'de', 'fr', 'es', 'pt']) {
    assert.equal(getSupportNavTitle(lang, true), getSupportCopy(lang).navTitle)
    assert.equal(getSupportNavTitle(lang, false), getSupportCopy(lang).navTitle)
  }
  const customTypesSrc = await readFile(new URL('../modules/commerce/src/commerce/account-custom.types.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(customTypesSrc, /\bshowSupportNav\b/, 'showSupportNav toggle must be removed')

  // Team / multi-space accounts keep role badge & support nav even on v1.8.0+
  const modernTeam = resolveAccountChromePolicy({
    ...baseSoloInput,
    teamsEnabled: true,
    accountKind: 'team',
    accountCount: 2,
    showCredits: true,
    hasPlansOrCredits: true,
    canAvatar: true,
    isV180Plus: true,
  })
  assert.equal(modernTeam.isSoloPersonal, false)
  assert.equal(modernTeam.mergeSingleOrdersIntoGeneral, false)
  assert.equal(modernTeam.showRoleBadge, true)
  assert.equal(modernTeam.showSupportInNav, true)
  assert.equal(modernTeam.showAvatarUploadCard, true)

  // 2. Configurable creditUnit: omitted returns exact byte-for-byte defaults across all 8 locales
  const locales = ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'pt']
  for (const lang of locales) {
    assert.equal(resolveCreditUnit(lang, undefined), null)
    const def = resolveCreditUnitCopy(lang, undefined, {
      copy: messages[lang],
      words: settingsCopy[lang],
      ui: authAccountCopy[lang],
    })
    assert.equal(def.unit, null)
    assert.equal(def.availableLabel, messages[lang].credits)
    assert.equal(def.navCredits, authAccountCopy[lang].navCredits)
    assert.equal(def.navGroupBilling, authAccountCopy[lang].navGroupBilling)
    assert.equal(def.lowBalanceToggle, settingsCopy[lang].notify)

    // Configured per-locale map formats every customer-facing slot naturally
    const custom = resolveCreditUnitCopy(
      lang,
      { zh: '次', en: 'uses', ja: '回', ko: '회', de: 'Nutzungen', fr: 'utilisations', es: 'usos', pt: 'usos' },
      { copy: messages[lang], words: settingsCopy[lang], ui: authAccountCopy[lang] },
    )
    assert.ok(custom.unit, `expected resolved unit for ${lang}`)
    assert.ok(custom.availableLabel.includes(custom.unit), `availableLabel missing unit for ${lang}`)
    assert.ok(custom.navCredits.includes(custom.unit), `navCredits missing unit for ${lang}`)
    assert.ok(custom.navGroupBilling.includes(custom.unit), `navGroupBilling missing unit for ${lang}`)
    assert.ok(custom.oneTimeUnitsText('10').includes(custom.unit), `oneTimeUnitsText missing unit for ${lang}`)
    assert.ok(custom.redeemSuccessText('10').includes(custom.unit), `redeemSuccessText missing unit for ${lang}`)
    assert.ok(custom.frozenDisputeText('5').includes(custom.unit), `frozenDisputeText missing unit for ${lang}`)
  }

  // Single-string creditUnit & ProductConfig normalization
  assert.equal(resolveCreditUnit('zh', '次'), '次')
  assert.equal(normalizeProductConfig({ creditUnit: '  次  ' }).creditUnit, '次')
  assert.deepEqual(normalizeProductConfig({ creditUnit: { zh: '次', en: 'uses' } }).creditUnit, { zh: '次', en: 'uses' })
  assert.equal(normalizeProductConfig({}).creditUnit, undefined)

  // 3. Item 3: 8-locale toggleTheme and no hardcoded aria-label="Toggle theme" in account.tsx
  assert.equal(authAccountCopy.en.toggleTheme, 'Toggle theme')
  assert.equal(authAccountCopy.zh.toggleTheme, '切换主题')
  for (const lang of locales) {
    assert.ok(authAccountCopy[lang].toggleTheme.trim().length > 0, `missing toggleTheme for ${lang}`)
  }
  const accountSrc = await readFile(new URL('../modules/commerce/src/routes/account.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(accountSrc, /aria-label="Toggle theme"/)
  assert.match(accountSrc, /aria-label=\{ui\.toggleTheme\}/)
  assert.match(accountSrc, /title=\{ui\.toggleTheme\}/)

  // New sites say it once; sites created before v1.8.0 keep the second line.
  const profileSrc = await readFile(new URL('../modules/commerce/src/routes/account.profile.tsx', import.meta.url), 'utf8')
  assert.equal((profileSrc.match(/ui\.avatarUnavailable/g) ?? []).length, 2)
  assert.match(profileSrc, /createdAtLeastV180 \? null : \(\s*<p[^>]*>\{ui\.avatarUnavailable\}/)
})

test('Item 6 (generated site): homepage language detection stops at built-in template components in both directions', async t => {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const siteDir = await mkdtemp(join(tmpdir(), 'a7s-home-locale-site-'))
  t.after(() => rm(siteDir, { recursive: true, force: true }))

  // Generate a real starter site with full built-in SiteHeader, SiteFooter, ui/dialog, etc.
  execFileSync(process.execPath, [join(repoRoot, 'scripts/create.mjs'), '--target', siteDir], {
    cwd: repoRoot,
    stdio: 'pipe',
  })

  // Confirm the generated built-in components actually contain the triggers that caused bidirectional misclassification
  const siteHeaderSrc = await readFile(join(siteDir, 'src/components/site/SiteHeader.tsx'), 'utf8')
  const siteFooterSrc = await readFile(join(siteDir, 'src/components/site/SiteFooter.tsx'), 'utf8')
  const dialogSrc = await readFile(join(siteDir, 'src/components/ui/dialog.tsx'), 'utf8')
  assert.match(siteHeaderSrc, /\blanguageNames\b/, 'built-in SiteHeader must reference languageNames')
  assert.ok(siteFooterSrc.length > 0 && dialogSrc.length > 0)

  const { collectOwnerHomeLocalSources } = await import(
    pathToFileURL(join(siteDir, 'scripts/framework-support-files.ts')).href
  )
  const {
    detectChineseOnlyCustomHomepage: detectInSite,
    resolveDocumentLocale: resolveInSite,
  } = await import(pathToFileURL(join(siteDir, 'src/studio/document-locale.ts')).href)

  const homePath = join(siteDir, 'src/routes/index.tsx')
  const runDetect = homeSource => {
    const importedLocalSources = collectOwnerHomeLocalSources(siteDir, homePath, homeSource)
    return {
      importedLocalSources,
      homeLocale: detectInSite({
        officialDemo: false,
        createdAtLeastV180: true,
        hasCustomHomepage: true,
        hasHomeLocalePaths: false,
        homeSource,
        importedLocalSources,
      }),
    }
  }

  // (a) English homepage importing built-in SiteFooter + ui/dialog -> must NOT be classified as zh; follows browser Accept-Language
  const enHomeWithBuiltinUi = `
    import { createFileRoute } from '@tanstack/react-router'
    import { SiteFooter } from '../components/site/SiteFooter'
    import { Dialog, DialogContent } from '../components/ui/dialog'
    export const Route = createFileRoute('/')({
      component: () => (
        <main>
          <h1>Fast Cloud Notes</h1>
          <Dialog><DialogContent>Ready</DialogContent></Dialog>
          <SiteFooter brand="Fast Cloud Notes" />
        </main>
      ),
    })
  `
  await writeFile(homePath, enHomeWithBuiltinUi, 'utf8')
  const caseA = runDetect(enHomeWithBuiltinUi)
  assert.deepEqual(caseA.importedLocalSources, [], 'built-in SiteFooter and ui/dialog must not be collected')
  assert.equal(caseA.homeLocale, null)
  assert.equal(
    resolveInSite({
      url: new URL('https://notes.example/'),
      acceptLanguage: 'en-US,en;q=0.9',
      homeLocale: caseA.homeLocale,
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'en',
  )
  assert.equal(
    resolveInSite({
      url: new URL('https://notes.example/'),
      acceptLanguage: 'ja-JP,ja;q=0.9',
      homeLocale: caseA.homeLocale,
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'ja',
  )

  // (b) Chinese homepage importing built-in SiteHeader (contains languageNames) -> must still be detected as zh
  const zhHomeWithBuiltinHeader = `
    import { createFileRoute } from '@tanstack/react-router'
    import { SiteHeader } from '../components/site/SiteHeader'
    export const Route = createFileRoute('/')({
      component: () => (
        <main>
          <SiteHeader brand="青岚茶舍" />
          <h1>青岚茶舍在线预约</h1>
        </main>
      ),
    })
  `
  await writeFile(homePath, zhHomeWithBuiltinHeader, 'utf8')
  const caseB = runDetect(zhHomeWithBuiltinHeader)
  assert.deepEqual(caseB.importedLocalSources, [], 'built-in SiteHeader must not be collected')
  assert.equal(caseB.homeLocale, 'zh')
  assert.equal(
    resolveInSite({
      url: new URL('https://tea.example/'),
      acceptLanguage: 'en-US,en;q=0.9',
      homeLocale: caseB.homeLocale,
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'zh',
  )

  // (c) English homepage importing owner's own Chinese component -> must be detected as zh
  const ownerComponentPath = join(siteDir, 'src/components/OwnerTeaHero.tsx')
  await writeFile(
    ownerComponentPath,
    `export function OwnerTeaHero() { return <section><h2>手工烘焙乌龙茶</h2></section> }\n`,
    'utf8',
  )
  const enHomeWithOwnerZhComponent = `
    import { createFileRoute } from '@tanstack/react-router'
    import { SiteFooter } from '../components/site/SiteFooter'
    import { OwnerTeaHero } from '../components/OwnerTeaHero'
    export const Route = createFileRoute('/')({
      component: () => (
        <main>
          <OwnerTeaHero />
          <SiteFooter brand="Tea" />
        </main>
      ),
    })
  `
  await writeFile(homePath, enHomeWithOwnerZhComponent, 'utf8')
  const caseC = runDetect(enHomeWithOwnerZhComponent)
  assert.equal(caseC.importedLocalSources.length, 1, 'only the owner-authored component should be collected')
  assert.equal(caseC.homeLocale, 'zh')
  assert.equal(
    resolveInSite({
      url: new URL('https://tea.example/'),
      acceptLanguage: 'en-US,en;q=0.9',
      homeLocale: caseC.homeLocale,
      officialDemo: false,
      hasHomeLocalePaths: false,
    }),
    'zh',
  )
})
