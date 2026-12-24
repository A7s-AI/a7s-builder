import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  buildCaptions, cardHtml, detectLanguage, findContacts, FIT_STEPS, formatDuration, hasPlaceholderHome, isLongWish, LANGUAGES,
  letterMarkup, normalizeWish, parseWishArgs, previewAddress, renderCards, SHARE_URL, xLength,
} from '../template/scripts/wish-card.mjs'
import { DEV_INSTANCE_LOCK_RELATIVE_PATH } from '../template/scripts/dev-instance-lock.mjs'
import { createFirstPageWarmer } from '../template/scripts/dev-impl.mjs'
import {
  readSourceTimes, recordWishMoment, recordWishStart, resolveWishStart, TIMING_FILE, wishDuration,
} from '../template/scripts/wish-timing.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const MINUTE = 60_000
const temporary = t => {
  const dir = mkdtempSync(join(tmpdir(), 'a7s-wish-card-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('time starts when A7s Builder was downloaded, or at generation when that was long ago', () => {
  const now = 1_800_000_000_000
  const start = (...sourceTimes) => resolveWishStart({ sourceTimes, generatedAt: now })
  assert.equal(start(now - 4 * MINUTE), now - 4 * MINUTE)
  assert.equal(start(now - 15 * MINUTE), now - 15 * MINUTE)
  assert.equal(start(now - 4 * MINUTE, now - 5 * MINUTE, now - 3 * MINUTE), now - 5 * MINUTE)
  assert.equal(start(now - 600 * MINUTE, now - 2 * MINUTE), now - 2 * MINUTE, 'A fresh copy unpacked into an older folder')
  for (const time of [now - 15 * MINUTE - 1, now + 1, 0, Number.NaN]) assert.equal(start(time), now)
})

test('an unpacked archive counts from the moment it was unpacked, not from its release date', t => {
  const dir = temporary(t)
  const before = Date.now()
  const source = join(dir, 'a7s-builder')
  mkdirSync(source)
  writeFileSync(join(source, 'LICENSE'), 'MIT')
  const released = new Date('2026-01-01T00:00:00Z')
  utimesSync(join(source, 'LICENSE'), released, released)
  const generatedAt = Date.now() + 1000
  const startedAt = resolveWishStart({ sourceTimes: readSourceTimes(source), generatedAt })
  assert.ok(startedAt >= before - 1000 && startedAt < generatedAt, `${startedAt - before}`)
  assert.equal(resolveWishStart({ sourceTimes: readSourceTimes(join(dir, 'missing')), generatedAt }), generatedAt)
})

for (const kind of ['git clone', 'unpacked archive']) {
  test(`only the first project made from one ${kind} counts from the download`, t => {
    const dir = temporary(t)
    const markerDir = join(dir, 'tmp')
    const source = join(dir, 'a7s-builder')
    const download = () => {
      mkdirSync(source)
      writeFileSync(join(source, 'LICENSE'), 'MIT')
      if (kind === 'git clone') return execFileSync('git', ['init', '-q', source])
      const released = new Date('2026-01-01T00:00:00Z')
      utimesSync(join(source, 'LICENSE'), released, released)
    }
    const generate = (name, generatedAt) => {
      const target = join(dir, name)
      mkdirSync(target)
      recordWishStart({ target, builderRoot: source, generatedAt, markerDir })
      return JSON.parse(readFileSync(join(target, TIMING_FILE), 'utf8')).startedAt
    }
    mkdirSync(markerDir)
    download()
    const now = Date.now()
    assert.ok(generate('first', now + 5 * MINUTE) <= now + 1000)
    assert.equal(generate('second', now + 10 * MINUTE), now + 10 * MINUTE)
    assert.equal(generate('third', now + 12 * MINUTE), now + 12 * MINUTE)
    const alias = join(dir, 'alias')
    symlinkSync(source, alias)
    mkdirSync(join(dir, 'fourth'))
    recordWishStart({ target: join(dir, 'fourth'), builderRoot: alias, generatedAt: now + 13 * MINUTE, markerDir })
    assert.equal(JSON.parse(readFileSync(join(dir, 'fourth', TIMING_FILE), 'utf8')).startedAt, now + 13 * MINUTE)
    assert.deepEqual(readdirSync(source).filter(name => name !== '.git'), ['LICENSE'], 'Nothing is written into the download')
    if (kind === 'git clone') assert.equal(execFileSync('git', ['-C', source, 'status', '--porcelain'], { encoding: 'utf8' }).trim(), '?? LICENSE')

    renameSync(source, join(dir, 'old'))
    download()
    assert.ok(generate('fresh', Date.now() + 5 * MINUTE) <= Date.now() + 1000, 'A new download at the same path starts over')
  })
}

test('only a finished new project uses up the download time, not --plan, a failed run, or --add', t => {
  const dir = temporary(t)
  const markerDir = join(dir, 'tmp')
  mkdirSync(markerDir)
  const target = join(dir, 'site')
  const run = (...args) => spawnSync(process.execPath, [join(root, 'scripts/create.mjs'), '--target', target, ...args], {
    encoding: 'utf8', env: { ...process.env, TMPDIR: markerDir, TEMP: markerDir, TMP: markerDir },
  }).status
  const markers = () => readdirSync(markerDir).filter(name => name.startsWith('a7s-builder-used-'))
  assert.equal(run('--plan'), 0)
  assert.notEqual(run('--modules', 'no-such-module'), 0)
  assert.deepEqual(markers(), [])
  assert.equal(run(), 0)
  assert.equal(markers().length, 1)
  rmSync(join(markerDir, markers()[0]))
  const timing = readFileSync(join(target, TIMING_FILE), 'utf8')
  assert.equal(run('--add', 'marketing'), 0)
  assert.deepEqual(markers(), [])
  assert.equal(readFileSync(join(target, TIMING_FILE), 'utf8'), timing)
})

test('duration needs both moments and is hidden when missing, negative, or over three hours', () => {
  const at = (draft, preview) => ({ startedAt: 1000, draftPassedAt: 1000 + draft, previewReadyAt: 1000 + preview })
  assert.equal(wishDuration(at(4 * MINUTE, 2 * MINUTE)), 4 * MINUTE)
  assert.equal(wishDuration(at(2 * MINUTE, 5 * MINUTE)), 5 * MINUTE)
  assert.equal(wishDuration(at(180 * MINUTE, 1)), 180 * MINUTE)
  for (const timing of [null, {}, { startedAt: 1 }, at(180 * MINUTE + 1, 1), at(-5, 9000), at(-5, -9), { startedAt: '1', draftPassedAt: 2, previewReadyAt: 3 }]) {
    assert.equal(wishDuration(timing), null)
  }
})

test('each moment is written once, and projects without a recorded start stay untouched', t => {
  const dir = temporary(t)
  assert.equal(recordWishMoment(dir, 'draftPassedAt', 5), false)
  assert.equal(existsSync(join(dir, TIMING_FILE)), false)
  const generatedAt = Date.now()
  recordWishStart({ target: dir, builderRoot: join(dir, 'missing'), generatedAt })
  recordWishStart({ target: dir, builderRoot: join(dir, 'missing'), generatedAt: generatedAt + 9 })
  assert.equal(recordWishMoment(dir, 'draftPassedAt', generatedAt + 2000), true)
  assert.equal(recordWishMoment(dir, 'draftPassedAt', generatedAt + 9000), false)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, TIMING_FILE), 'utf8')), { startedAt: generatedAt, draftPassedAt: generatedAt + 2000 })
})

test('formats time in every language', () => {
  assert.equal(formatDuration(260_000, 'zh'), '4 分 20 秒')
  assert.equal(formatDuration(260_000, 'ja'), '4分 20秒')
  assert.equal(formatDuration(120_999, 'en'), '2 min')
  assert.equal(formatDuration(45_000, 'en'), '45 s')
  assert.equal(formatDuration(72 * MINUTE, 'de'), '1 Std. 12 Min.')
  for (const lang of LANGUAGES) assert.match(formatDuration(180 * MINUTE, lang), /^3/)
})

test('detects the language from --lang first, then from the wish', () => {
  const wishes = {
    zh: '理发店线上预约，到店再付钱', ja: '写真からレシピを作ってほしい', ko: '동네 빵집 예약 사이트', en: 'A small shop for my handmade candles',
    de: 'Ich möchte einen Shop für meine Kerzen', es: 'Quiero una tienda para mis velas', fr: 'Je veux un site pour mes cours', pt: 'Quero um site para minha loja',
  }
  for (const [lang, wish] of Object.entries(wishes)) assert.equal(detectLanguage(wish), lang)
  assert.equal(detectLanguage(wishes.en, 'zh-CN'), 'zh')
  assert.throws(() => detectLanguage('x', 'xx'), /--lang/)
})

test('contact details are found, ordinary numbers are not', () => {
  for (const [wish, kind] of [
    ['打 13812345678 预约', 'phone'], ['138 1234 5678', 'phone'], ['１３８１２３４５６７８', 'phone'], ['+49 170 1234567', 'phone'], ['call 415-555-0134', 'phone'],
    ['写信到 me@example.com', 'email'], ['微信：abc_1234', 'wechat'], ['微信号是 xiaomanzi', 'wechat'], ['加微信 xiaoman88 购买', 'wechat'], ['wechat: lilycandle', 'wechat'],
  ]) assert.deepEqual(findContacts(wish), [kind], wish)
  for (const wish of ['支持微信支付', '微信小程序商城', 'wechat payment for shops', '2026-12-24 到 2026-12-31 的活动', '给 1000000 个用户用', '8:00-18:00 预约', '第 138 期到第 1234 期', '$199 或 €2500']) {
    assert.deepEqual(findContacts(wish), [], wish)
  }
  assert.throws(() => parseWishArgs(['--wish', '打 13812345678 预约']), /--allow-contact/)
  assert.equal(parseWishArgs(['--', '--wish', '打 13812345678 预约', '--allow-contact']).layout, 'letter')
})

test('arguments choose a layout and reject unusable input', () => {
  assert.equal(parseWishArgs(['--wish', 'A candle shop']).layout, 'plain')
  assert.equal(parseWishArgs(['--wish', '做个记账本', '--layout', 'plain']).layout, 'plain')
  assert.throws(() => parseWishArgs(['--wish', 'A candle shop', '--layout', 'letter']), /letter/)
  assert.throws(() => parseWishArgs([]), /--wish/)
  assert.throws(() => parseWishArgs(['--wish', ' … ']), /empty/)
  assert.throws(() => parseWishArgs(['--wish', '做个店', '--time', '1 min']), /--help/)
})

test('a wish over 60 characters needs a clear yes from the user', () => {
  assert.equal(isLongWish('愿'.repeat(60), 'zh'), false)
  assert.equal(isLongWish('愿'.repeat(61), 'zh'), true)
  assert.equal(isLongWish('word '.repeat(40), 'en'), false)
  assert.equal(isLongWish('word '.repeat(41), 'en'), true)
  assert.throws(() => parseWishArgs(['--wish', '愿'.repeat(61)]), /--keep-long/)
  assert.equal(parseWishArgs(['--wish', '愿'.repeat(61), '--keep-long']).wish, '愿'.repeat(61))
})

test('the picture and both captions carry exactly the same wish', () => {
  const wishes = ['我录了8节课，叫“慢慢练”，支持AI点评，买一次一直看。', '"春"の教室、12回の動画を売りたい', 'Ein Laden für „Kerzen“ & <Seifen>, 24 Stunden offen', 'A shop for my "Sunday" candles 🕯️']
  for (const raw of wishes) {
    for (const layout of [undefined, 'plain']) {
      const options = parseWishArgs(['--wish', raw, ...(layout ? ['--layout', layout] : [])])
      const drawn = cardHtml({ shape: 'tall', agent: null, time: null, ...options }).match(/<div class="wish">([\s\S]*?)<\/div>/)[1]
        .replace(/<[^>]+>|\u2060/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[name])
      const captions = buildCaptions({ ...options, time: null })
      assert.equal(drawn.replace(/\s/g, ''), options.wish.replace(/\s/g, ''))
      assert.ok(captions.x.includes(options.wish) && captions.other.includes(options.wish), raw)
    }
  }
})

test('spacing and punctuation are tidied without changing any word', () => {
  assert.equal(normalizeWish('我是老师,录了8节\n视频 ，支持AI点评', 'zh'), '我是老师，录了 8 节视频，支持 AI 点评')
  assert.equal(normalizeWish('  A  shop,  please ', 'en'), 'A shop, please')
  const markup = letterMarkup(normalizeWish('录了8节，共120分钟，AI讲解 <b>', 'zh'), 'zh').replaceAll('<wbr>', '')
  assert.match(markup, /录了<u>8<\/u>节/)
  assert.doesNotMatch(markup, /<u>120|<b>/)
  assert.match(markup, /，AI 讲解/)
})

test('the X caption stays within 280 and only it shortens a long wish', () => {
  assert.equal(xLength('abc'), 3)
  assert.equal(xLength('愿望'), 4)
  assert.equal(xLength('👨‍👩‍👧🏋️🇫🇷'), 6)
  assert.equal(xLength(`看 ${SHARE_URL}`), 26)
  const long = { zh: '愿'.repeat(300), en: 'candle '.repeat(90).trim() }
  for (const lang of LANGUAGES) {
    for (const agent of ['Claude Code', null]) {
      for (const time of [formatDuration(260_000, lang), null]) {
        const wish = long[lang] ?? long.en
        const captions = buildCaptions({ wish, lang, agent, time })
        assert.ok(xLength(captions.x) <= 280 && xLength(captions.x) > 250, `${lang} ${xLength(captions.x)}`)
        assert.ok(captions.x.includes(SHARE_URL) && captions.x.includes('…'))
        assert.ok(captions.other.includes(wish) && captions.other.includes('A7s Builder'))
        assert.doesNotMatch(captions.other, /https?:|builder\.a7s\.ai/)
      }
    }
  }
})

test('sizes shrink step by step', () => {
  for (const layout of Object.values(FIT_STEPS)) {
    for (const steps of Object.values(layout)) {
      const sizes = steps.map(step => (Array.isArray(step) ? step[1] : step))
      assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a))
      assert.ok(sizes.at(-1) >= 25)
    }
  }
})

test('the placeholder home page and addresses outside this computer are refused', () => {
  const generated = "import { BuildingPlaceholder } from '../studio/BuildingPlaceholder'\nexport const Route = createFileRoute('/')({ component: BuildingPlaceholder })"
  assert.equal(hasPlaceholderHome(generated), true)
  assert.equal(hasPlaceholderHome("// import { BuildingPlaceholder } from './x'\nexport const Home = () => <main>Shop</main>"), false)
  assert.equal(previewAddress('http://localhost:4400', root), 'http://localhost:4400/')
  for (const url of ['https://example.com', 'http://localhost.example.com', 'file:///etc/hosts', 'nope']) assert.throws(() => previewAddress(url, root), /--url/)
})

test('the first successful home page request notes the ready time once', async t => {
  const dir = temporary(t)
  recordWishStart({ target: dir, builderRoot: dir, generatedAt: Date.now(), markerDir: dir })
  const read = () => JSON.parse(readFileSync(join(dir, TIMING_FILE), 'utf8')).previewReadyAt
  const open = async (request, now) => {
    createFirstPageWarmer({ request, onReady: () => recordWishMoment(dir, 'previewReadyAt', now) })('  Local:   http://localhost:4400/\n')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  await open(async () => new Response('broken', { status: 500 }), 1)
  await open(async () => { throw new Error('refused') }, 2)
  assert.equal(read(), undefined)
  await open(async () => new Response('home'), 3)
  await open(async () => new Response('home'), 4)
  assert.equal(read(), 3)
  // Both ways to start the preview use this one request, and the default notes the time for the current folder.
  const commerce = readFileSync(join(root, 'modules/commerce/commerce/local.mjs'), 'utf8')
  assert.match(commerce, /const warmFirstPage = createFirstPageWarmer\?\.\(\)/)
  const folder = process.cwd()
  const other = temporary(t)
  recordWishStart({ target: other, builderRoot: other, generatedAt: Date.now(), markerDir: other })
  process.chdir(other)
  try {
    createFirstPageWarmer({ request: async () => new Response('home') })('  Local:   http://localhost:4400/\n')
    await new Promise(resolve => setTimeout(resolve, 20))
  } finally {
    process.chdir(folder)
  }
  assert.ok(JSON.parse(readFileSync(join(other, TIMING_FILE), 'utf8')).previewReadyAt > 0)
})

test('the address comes from the running preview of this very folder', t => {
  const dir = realpathSync(temporary(t))
  const file = join(dir, DEV_INSTANCE_LOCK_RELATIVE_PATH)
  const record = values => writeFileSync(file, JSON.stringify({ pid: 11, childPid: 22, port: 4400, host: 'localhost', url: 'http://localhost:4400/', mode: 'base', state: 'listening', startedAt: 1, cwd: dir, ...values }))
  const address = (folder, ...alive) => previewAddress(undefined, folder, { checkAlive: pid => alive.includes(pid) })
  assert.throws(() => address(dir, 11), /not running/)
  mkdirSync(join(dir, '.cloudflare'))
  record({})
  assert.equal(address(dir, 11, 22), 'http://localhost:4400/')
  assert.equal(address(dir, 22), 'http://localhost:4400/', 'pnpm dev is gone, its server still runs')
  assert.throws(() => address(dir, 33), /not running/)
  record({ childPid: null })
  assert.equal(address(dir, 11), 'http://localhost:4400/')
  assert.throws(() => address(dir, 22), /not running/)
  // A copied project must not photograph the original, and a damaged record is no record.
  const copy = temporary(t)
  cpSync(dir, copy, { recursive: true })
  assert.throws(() => address(copy, 11), /not running/)
  writeFileSync(file, '{')
  assert.throws(() => address(dir, 11), /not running/)
})

test('the tool stays out of the website, the repository, and the generated files list', () => {
  const ignored = readFileSync(join(root, 'template/.gitignore'), 'utf8')
  assert.match(ignored, /^wish-card\/$/m)
  assert.match(ignored, /^\.wish-timing\.json\*$/m)
  assert.equal(JSON.parse(readFileSync(join(root, 'template/package.json'), 'utf8')).scripts['wish:card'], 'node scripts/wish-card.mjs')
  for (const lang of LANGUAGES) {
    const html = cardHtml({ shape: 'wide', layout: 'plain', lang, wish: '<script>x</script>', agent: '"><img alt=x>', time: '1 min' })
    assert.doesNotMatch(html, /<script|<img alt=x|https?:|url\(|src=/)
  }
})

test('draws both pictures at the exact sizes without loading anything remote', { timeout: 120_000 }, async t => {
  let chromium
  for (const folder of ['website', 'template']) {
    chromium ??= await import(new URL(`../${folder}/node_modules/@playwright/test/index.mjs`, import.meta.url).href).then(module => module.chromium, () => undefined)
  }
  let browser
  for (const channel of ['chrome', undefined]) browser ??= await chromium?.launch({ channel }).catch(() => undefined)
  if (!browser) return t.skip('No installed browser (run pnpm install in website/ or template/ first).')
  t.after(() => browser.close())
  const cookies = []
  let page = '<title>Shop</title><style>body{margin:0;height:4000px}p{font:28px/1.5 sans-serif}</style>' + '<p>Handmade candles in six quiet scents, poured on Sundays.</p>'.repeat(40)
  const server = createServer((request, response) => {
    if (request.url === '/') cookies.push(request.headers.cookie)
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'session=1' })
    response.end(page)
  }).listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  t.after(() => server.close())
  const common = { browser, url: `http://127.0.0.1:${server.address().port}/`, agent: 'Claude Code', time: '4 min 20 s' }
  const size = png => [png.readUInt32BE(16), png.readUInt32BE(20)]
  const { requests, wide, tall, title } = await renderCards({ ...common, lang: 'en', layout: 'plain', wish: 'A small shop for my handmade candles, pay by card.' })
  assert.deepEqual(requests, [])
  assert.deepEqual(size(wide), [1600, 900])
  assert.deepEqual(size(tall), [1080, 1440])
  assert.equal(title, 'Shop')
  await assert.rejects(renderCards({ ...common, lang: 'en', layout: 'plain', wish: 'candle '.repeat(200) }), /too long/)
  // A very long agent name shrinks instead of pushing into the seal, and 120 characters still fit when the user insists.
  for (const [lang, layout] of [['pt', 'plain'], ['zh', 'letter']]) {
    await renderCards({ ...common, lang, layout, agent: 'Antigravity mit Gemini 4 Neon', time: formatDuration(72 * MINUTE, lang), wish: lang === 'zh' ? '做一个能预约和付款的网站，'.repeat(9) : 'Uma loja' })
  }
  const letter = await renderCards({ ...common, lang: 'zh', layout: 'letter', wish: '做个记账本，30 天看清钱去哪了。' })
  assert.deepEqual([letter.requests, size(letter.wide), size(letter.tall)], [[], [1600, 900], [1080, 1440]])

  page = '<title>Shop</title><button>Buy</button>'
  const sparse = { ...common, lang: 'en', layout: 'plain', wish: 'A small shop' }
  await assert.rejects(renderCards(sparse), /--allow-sparse/)
  assert.deepEqual(size((await renderCards({ ...sparse, allowSparse: true })).tall), [1080, 1440])
  // Every photograph starts from a fresh, signed-out browser profile.
  assert.ok(cookies.length >= 6 && cookies.every(cookie => cookie === undefined))
})

test('nothing is cut off in any of the eight languages', { timeout: 120_000 }, async t => {
  let chromium
  for (const folder of ['website', 'template']) {
    chromium ??= await import(new URL(`../${folder}/node_modules/@playwright/test/index.mjs`, import.meta.url).href).then(module => module.chromium, () => undefined)
  }
  let browser
  for (const channel of ['chrome', undefined]) browser ??= await chromium?.launch({ channel }).catch(() => undefined)
  if (!browser) return t.skip('No installed browser (run pnpm install in website/ or template/ first).')
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1600, height: 1440 } })
  for (const lang of LANGUAGES) {
    for (const shape of ['wide', 'tall']) {
      for (const layout of lang === 'zh' || lang === 'ja' ? ['letter', 'plain'] : ['plain']) {
        await page.setContent(cardHtml({ shape, layout, lang, wish: 'A7s', agent: 'Claude Code', time: formatDuration(72 * MINUTE, lang) }))
        const cut = await page.evaluate(() => {
          const card = document.querySelector('.card').getBoundingClientRect()
          const seal = document.querySelector('.seal')
          const outside = [seal, ...document.querySelectorAll('.f p,.f b,.f span,.b span,.k')].filter(element => {
            const box = element.getBoundingClientRect()
            return box.left < card.left || box.right > card.right || box.top < card.top || box.bottom > card.bottom
          }).map(element => element.textContent)
          const text = document.createRange()
          text.selectNodeContents(seal)
          seal.style.transform = 'none'
          return text.getBoundingClientRect().width > seal.clientWidth - 24 ? [...outside, `seal ${seal.textContent}`] : outside
        })
        assert.deepEqual(cut, [], `${lang} ${layout} ${shape}`)
      }
    }
  }
})
