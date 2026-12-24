import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  formatCommerceSkippedNotice,
  formatZeroMatchNotice,
  infer,
  inferColorMode,
  inferWithDiagnostics,
} from './infer.mjs'

const createScript = fileURLToPath(new URL('./create.mjs', import.meta.url))

test('ON-06: infer() matches launch-assistant combo, non-commerce media/sandbox, and prompts for commerce confirmation', () => {
  // 1. Official default wish (poster + narrated captioned video) -> launch-assistant
  assert.deepEqual(
    infer('输入一句产品介绍，生成一张海报和一条带配音字幕的 15 秒短片'),
    ['launch-assistant'],
  )
  assert.deepEqual(
    infer('Create a poster and a narrated, captioned 15-second video from one product description'),
    ['launch-assistant'],
  )
  assert.deepEqual(infer('海报加配音字幕视频'), ['launch-assistant'])

  // 2. Wishes mentioning subscriptions, logins, billing, deposits, pay-per-use, or member-only videos
  // stop and ask instead of guessing commerce (first suggested command always includes commerce; never video)
  for (const [wish, expectedBase] of [
    ['自由职业者订阅开票', []],
    ['Freelancer subscription invoicing tool', []],
    ['SaaS，要登录、月付、定价页', ['marketing']],
    ['SaaS with login, monthly billing, and pricing page', ['marketing']],
    ['会员制课程，登录后付费观看', []],
    ['Membership course, sign in and pay to watch', []],
    ['小区宠物寄养预约，选入住日期并付定金', []],
    ['律师合同审查，按次收费', []],
    ['Baking club subscription with member-only videos', []],
    ['做一个卖视频课的网站', []],
    ['Build a site to sell video courses', []],
  ]) {
    const diag = inferWithDiagnostics(wish)
    assert.equal(diag.commerceDecision, 'ask', `Expected ask for "${wish}"`)
    assert.deepEqual(diag.modules, expectedBase, `Base modules mismatch for "${wish}"`)
    assert.ok(!diag.modules.includes('video'), `Must never infer video for "${wish}"`)
    assert.match(diag.suggestedCommands[0], /--modules [^\s]*commerce/)
  }

  const ambig = inferWithDiagnostics('做一个视频网站')
  assert.ok(!ambig.modules.includes('video'))
  assert.equal(ambig.ambiguities.length, 1)

  // 3. Expanded positive non-commerce wish mappings
  assert.deepEqual(infer('AI logo maker'), ['image'])
  assert.deepEqual(infer('一个极简 logo 生成工具'), ['image'])
  assert.deepEqual(infer('文章变播客工具'), ['tts'])
  assert.deepEqual(infer('Turn any article to podcast automatically'), ['tts'])
  assert.deepEqual(infer('在线运行 Python 代码的学习站'), ['sandbox'])
  assert.deepEqual(infer('Let students run python snippets safely'), ['sandbox'])
})

test('ON-06: negation guard prevents false commerce selection for free / no-login / no-payment wishes', () => {
  for (const wish of [
    '不要登录的番茄钟工具',
    '不想要登录',
    '不用在线支付',
    '我不想要会员系统，也不想要积分',
    'no need for login',
    '不收费的在线字数统计器',
    '免费不用登录的咖啡馆菜单工具',
    '纯免费工具，不要登录、不要支付、不收费',
    'A simple calculator, no login and no payment',
    'Free only reading notes app without login or billing',
    'No sign-up, no subscription, free only',
  ]) {
    const modules = infer(wish)
    assert.ok(!modules.includes('commerce'), `Expected no commerce for "${wish}", got ${JSON.stringify(modules)}`)
    assert.ok(!modules.includes('credit-packs'), `Expected no credit-packs for "${wish}", got ${JSON.stringify(modules)}`)
  }

  // Negating login while asking for marketing keeps marketing without commerce.
  assert.deepEqual(infer('不要登录，只要官网落地页和定价页'), ['marketing'])
  // Negating payment while asking for posters keeps image without commerce.
  assert.deepEqual(infer('免费不用登录的海报生成器'), ['image'])
})

test('ON-06: inferColorMode() detects explicit dark/light wishes with negation guard', () => {
  assert.equal(inferColorMode('开发者视频工具 dark'), 'dark')
  assert.equal(inferColorMode('暗色主题的极简笔记本'), 'dark')
  assert.equal(inferColorMode('不要暗色，做浅色极简风格'), 'light')
  assert.equal(inferColorMode('咖啡馆海报工具'), null)
  assert.equal(inferColorMode('A notebook app, not dark mode'), null)
})

test('ON-06: CLI emits language-matched zero-match notice with --modules hint while keeping JSON contract intact', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'a7s-infer-zero-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const zhBriefPath = join(dir, 'wish-zh.md')
  const zhWish = '一个简单的本地番茄钟计时器，纯工具，不涉及复杂配置。'
  await writeFile(zhBriefPath, zhWish)

  const zhResult = spawnSync(
    process.execPath,
    [createScript, '--target', join(dir, 'app-zh'), '--brief', zhBriefPath, '--plan'],
    { encoding: 'utf8' },
  )
  assert.equal(zhResult.status, 0, zhResult.stderr)
  assert.match(zhResult.stderr, /没有匹配的模块，只会生成基础应用/)
  assert.match(zhResult.stderr, /--modules/)
  const zhPlan = JSON.parse(zhResult.stdout)
  assert.deepEqual(zhPlan.modules, [])
  assert.equal(zhPlan.notice, formatZeroMatchNotice(zhWish))

  const enBriefPath = join(dir, 'wish-en.md')
  const enWish = 'A tiny local pomodoro timer, completely free.'
  await writeFile(enBriefPath, enWish)
  const enResult = spawnSync(
    process.execPath,
    [createScript, '--target', join(dir, 'app-en'), '--brief', enBriefPath, '--plan'],
    { encoding: 'utf8' },
  )
  assert.equal(enResult.status, 0, enResult.stderr)
  assert.match(enResult.stderr, /No matching modules inferred/i)
  assert.match(enResult.stderr, /--modules/)
  const enPlan = JSON.parse(enResult.stdout)
  assert.deepEqual(enPlan.modules, [])
  assert.equal(enPlan.notice, formatZeroMatchNotice(enWish))
})

test('Conservative clause-level infer: 19 refusals/neutrals + 3 positive intents + commerce-skipped notices', async t => {
  // 19 refusal & neutral phrases (none may select commerce; #16 keeps marketing)
  const refusals = [
    { text: '不对外收费', expectMarketing: false, expectSkippedNotice: true },
    { text: '不向用户收费', expectMarketing: false, expectSkippedNotice: true },
    { text: '不用注册账号', expectMarketing: false, expectSkippedNotice: true },
    { text: '没有付费功能', expectMarketing: false, expectSkippedNotice: true },
    { text: '不涉及支付', expectMarketing: false, expectSkippedNotice: true },
    { text: '不支持退款和支付', expectMarketing: false, expectSkippedNotice: true },
    { text: '别做登录', expectMarketing: false, expectSkippedNotice: true },
    { text: '不要做会员', expectMarketing: false, expectSkippedNotice: true },
    { text: '不想让用户登录', expectMarketing: false, expectSkippedNotice: true },
    { text: '无登录', expectMarketing: false, expectSkippedNotice: true },
    { text: '不需要接支付', expectMarketing: false, expectSkippedNotice: true },
    { text: 'users should not have to log in', expectMarketing: false, expectSkippedNotice: true },
    { text: "don't need users to sign up", expectMarketing: false, expectSkippedNotice: true },
    { text: 'not a subscription product', expectMarketing: false, expectSkippedNotice: true },
    { text: 'email signup form', expectMarketing: false, expectSkippedNotice: false },
    { text: 'newsletter signup', expectMarketing: true, expectSkippedNotice: false },
    { text: '账单提醒工具', expectMarketing: false, expectSkippedNotice: false },
    { text: '帮我把发票整理成表格', expectMarketing: false, expectSkippedNotice: false },
    { text: 'I hate subscriptions', expectMarketing: false, expectSkippedNotice: true },
  ]

  for (const item of refusals) {
    const res = inferWithDiagnostics(item.text)
    assert.ok(
      !res.modules.includes('commerce'),
      `Refusal/neutral "${item.text}" must NOT select commerce, got ${JSON.stringify(res)}`,
    )
    assert.equal(
      res.modules.includes('marketing'),
      item.expectMarketing,
      `"${item.text}" marketing mismatch: ${JSON.stringify(res)}`,
    )
    if (item.expectSkippedNotice) {
      assert.equal(
        res.skippedNotices.length,
        1,
        `Expected skipped notice for "${item.text}", got ${JSON.stringify(res)}`,
      )
      assert.equal(res.skippedNotices[0], formatCommerceSkippedNotice(item.text))
    }
  }

  // 3 positive intents: image, tts, and sell-video-courses (ask with commerce first, never video)
  assert.deepEqual(infer('自拍生成头像'), ['image'])
  assert.deepEqual(infer('AI headshot / avatar generator'), ['image'])
  assert.deepEqual(infer('文章变播客'), ['tts'])
  assert.deepEqual(infer('article to podcast'), ['tts'])
  for (const sellVideoWish of ['卖课看视频', 'sell video courses']) {
    const diag = inferWithDiagnostics(sellVideoWish)
    assert.equal(diag.commerceDecision, 'ask')
    assert.deepEqual(diag.modules, [])
    assert.match(diag.suggestedCommands[0], /--modules commerce/)
  }

  // Verify CLI emits both JSON `skippedNotices` and stderr human notice when commerce is declined
  const dir = await mkdtemp(join(tmpdir(), 'a7s-infer-skip-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const zhFile = join(dir, 'decline-zh.md')
  await writeFile(zhFile, '不要做会员，不想让用户登录')
  const zhCli = spawnSync(
    process.execPath,
    [createScript, '--target', join(dir, 'app-zh'), '--brief', zhFile, '--plan'],
    { encoding: 'utf8' },
  )
  assert.equal(zhCli.status, 0, zhCli.stderr)
  assert.match(zhCli.stderr, /按你说的，没有装账户和支付/)
  assert.match(zhCli.stderr, /--add commerce/)
  const zhJson = JSON.parse(zhCli.stdout)
  assert.deepEqual(zhJson.modules, [])
  assert.equal(zhJson.skippedNotices.length, 1)

  const enFile = join(dir, 'decline-en.md')
  await writeFile(enFile, 'users should not have to log in')
  const enCli = spawnSync(
    process.execPath,
    [createScript, '--target', join(dir, 'app-en'), '--brief', enFile, '--plan'],
    { encoding: 'utf8' },
  )
  assert.equal(enCli.status, 0, enCli.stderr)
  assert.match(enCli.stderr, /Skipped accounts & payments as you asked/)
  assert.match(enCli.stderr, /--add commerce/)
  const enJson = JSON.parse(enCli.stdout)
  assert.deepEqual(enJson.modules, [])
  assert.equal(enJson.skippedNotices.length, 1)
})

test('Three-state regression: 8 real user briefs + generalized variants handle compound negations, lesson bookings/packs, and payment-tracking confirmation', async t => {
  // 1. Lesson booking & class packs ask for confirmation (commerce listed first)
  const pianoBrief = '我开了一家社区钢琴教室，想让家长在线看老师的空闲时间、约试听课、买课时包。'
  for (const bookingWish of [
    pianoBrief,
    '瑜伽馆排课系统，学员在线约课并买次卡',
    'Tennis academy site where students book trial classes and buy class packs',
  ]) {
    const diag = inferWithDiagnostics(bookingWish)
    assert.equal(diag.commerceDecision, 'ask')
    assert.deepEqual(diag.modules, [])
    assert.match(diag.suggestedCommands[0], /--modules commerce/)
  }

  // 2. Password-gated delivery without login -> ALL 6 must NEVER select commerce
  const photoBriefs = [
    '给独立摄影师用的交片网站：客户输入密码看照片、勾选喜欢的、下载原图，不需要注册登录。',
    '客户输入密码看照片、勾选喜欢的、下载原图',
    '不需要注册登录',
    '勾选喜欢的照片、下载原图，不需要注册登录',
    '交片网站，无需登录，输入密码',
    '给独立摄影师用的交片网站',
  ]
  for (const brief of photoBriefs) {
    const result = inferWithDiagnostics(brief)
    assert.ok(
      !result.modules.includes('commerce'),
      `Expected no commerce for "${brief}", got ${JSON.stringify(result)}`,
    )
  }
  // Generalized compound Chinese negations
  for (const brief of [
    '客户输密码下载设计稿，不用登录注册',
    '免注册登录的文件交付工具',
    '不需要账号登录的轻量点单工具',
  ]) {
    assert.ok(!infer(brief).includes('commerce'), `Expected no commerce for "${brief}"`)
  }

  // 3. Landlord tracker -> never selects AI/media, asks for commerce confirmation with runnable --modules commands
  const rentBrief = 'Help small landlords track rent: who has paid, who is late, and send a polite reminder. No AI stuff, please.'
  const rentDiag = inferWithDiagnostics(rentBrief)
  assert.equal(rentDiag.modules.some(m => ['image', 'video', 'tts', 'media', 'launch-assistant'].includes(m)), false)
  assert.equal(rentDiag.commerceDecision, 'ask')
  assert.equal(rentDiag.suggestedCommands.length, 2)
  assert.match(rentDiag.suggestedCommands[0], /--modules commerce/)
  assert.doesNotMatch(rentDiag.suggestedCommands[1], /\bcommerce\b/)

  // Generalized payment-tracking wish asks instead of guessing
  const duesDiag = inferWithDiagnostics('Track club dues: who has paid and who is late, send reminders. No AI.')
  assert.equal(duesDiag.commerceDecision, 'ask')

  // Verify CLI --plan surfaces both explicit commands clearly for landlord tracker (never silent empty selection)
  const dir = await mkdtemp(join(tmpdir(), 'a7s-infer-rent-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const rentFile = join(dir, 'rent.md')
  await writeFile(rentFile, rentBrief)
  const cli = spawnSync(
    process.execPath,
    [createScript, '--target', join(dir, 'rent-app'), '--brief', rentFile, '--plan'],
    { encoding: 'utf8' },
  )
  assert.equal(cli.status, 0, cli.stderr)
  const plan = JSON.parse(cli.stdout)
  assert.equal(plan.commerceDecision, 'ask')
  assert.equal(plan.needsConfirmation, true)
  assert.equal(plan.suggestedCommands.length, 2)
  assert.match(cli.stderr, /--modules commerce/)
})

test('Item 12: booking wishes with in-person/offline settlement select base app (decision none) while deposits, packs, or login still ask', () => {
  const offlineBookingWishes = [
    '理发店预约页面，到店付款',
    '美甲店在线预约，到店再付',
    '牙科诊所挂号预约，现场付款',
    '社区推拿馆预约时间，线下结算',
    'Salon booking page, customers pay in person',
    'Clinic appointment scheduler with pay on arrival',
    'Barbershop reservations, pay at the shop',
    'ヘアサロン予約ページ、現地決済',
    '미용실 예약 페이지, 현장 결제',
    'Friseur Terminbuchung, vor Ort bezahlen',
    'Prise de rendez-vous salon, paiement sur place',
    'Reserva de citas para peluquería, pago en tienda',
    'Agendamento de salão, pagamento presencial',
  ]
  for (const wish of offlineBookingWishes) {
    const diag = inferWithDiagnostics(wish)
    assert.equal(diag.commerceDecision, 'none', `Expected decision "none" for "${wish}", got ${JSON.stringify(diag)}`)
    assert.deepEqual(diag.modules, [], `Expected base modules [] for "${wish}", got ${JSON.stringify(diag.modules)}`)
  }

  // Bookings that require deposits, class packs, or user login MUST still ask for commerce
  const onlineCommerceBookingWishes = [
    '理发店预约页面，需要在线付定金，余款到店付款',
    '社区钢琴教室预约试听课并买课时包，其余到店结算',
    '需要登录账号的理发店预约页面，到店付款',
    'Salon booking page with $20 deposit online and balance paid in person',
    'Clinic booking page where patients create an account and pay in person',
  ]
  for (const wish of onlineCommerceBookingWishes) {
    const diag = inferWithDiagnostics(wish)
    assert.equal(diag.commerceDecision, 'ask', `Expected decision "ask" for "${wish}", got ${JSON.stringify(diag)}`)
    assert.match(diag.suggestedCommands[0], /--modules commerce/)
  }
})
