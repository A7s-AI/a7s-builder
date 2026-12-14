import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { diagnose } from './growth/site.mjs'
import { checkCommerceMigrationPairing, planSharedBaseUpgrades } from './base-upgrade.mjs'
import { configureProjectChecks, syncModuleLock } from './project-checks.mjs'
import { combinedEntry, combinedFile, configureMediaTypes, configureModules, replaceProjectFile } from './media-install.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const template = join(root, 'template')
const commerceSource = join(root, 'modules', 'commerce')
const marketingSource = join(root, 'modules', 'marketing')
const sandboxSource = join(root, 'modules', 'sandbox')
const paidFeatures = new Set(['commerce', 'credit-packs'])
const generator = 'a7s-builder'
const supportedGenerators = new Set(['a7s-builder', 'a7s-starter'])
const version = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version
const presetFeatures = ['launch-assistant', 'image', 'video', 'tts', 'agent-api', 'media', 'a7s']
const features = {
  'launch-assistant': ['launch-kit.zip', 'launch-copy.txt', 'poster.jpg', 'voiceover.mp3', 'captions.vtt', 'launch-film.mp4', 'launch-film-no-music.mp4'],
  image: ['poster.jpg'],
  video: ['launch-film.mp4', 'launch-film-no-music.mp4', 'captions.vtt'],
  tts: ['voiceover.mp3', 'captions.vtt'],
  'agent-api': ['launch-copy.txt'],
  media: [],
  a7s: [],
  marketing: [],
  sandbox: [],
}

const { values } = parseArgs({
  options: {
    target: { type: 'string' },
    name: { type: 'string' },
    preset: { type: 'string' },
    add: { type: 'string', multiple: true },
    modules: { type: 'string' },
    brief: { type: 'string' },
    plan: { type: 'boolean' },
    help: { type: 'boolean' },
  },
})

function list(value) {
  return (value ?? '').split(',').map(entry => entry.trim()).filter(Boolean)
}

function wantsDownloadMeasurement(brief) {
  return [
    /多少\s*(?:人|用户|访客)\s*(?:(?:已经|真正|实际|成功)\s*)*(?:下载|导出)/,
    /(?:下载|导出)\s*了?\s*(?:几|多少)\s*次|(?:下载|导出)\s*转化率/,
    /\bhow many\s+(?:people|users|visitors)\s+(?:have\s+)?(?:actually\s+)?(?:downloaded|exported)\b/i,
    /\bhow many times\b[^.!?;\n]{0,40}\b(?:downloaded|exported)\b/i,
    /\b(?:how many|number of)\s+(?:downloads|exports)\b|\b(?:download|export)\s+conversion rate\b/i,
  ].some(pattern => pattern.test(brief))
}

function skipsAnalytics(brief) {
  return [
    /(?:不(?:要|用|必|需要|想)?|无需|跳过)\s*(?:(?:接入|启用|加|做)\s*)?(?:(?:任何|下载|导出)\s*)?(?:a7s\b|统计|追踪|跟踪|采集)/i,
    /(?:保留|沿用)\s*(?:现有|已有|原有)\s*的?\s*(?:选择|统计|埋点)/,
    /\b(?:no|without|skip|do not|don't)\s+(?:(?:add|enable|use|integrate)\s+)?(?:(?:any|new|download|export)\s+)?(?:a7s|analytics|tracking)\b/i,
    /\b(?:do not|don't)\s+(?:track|measure|count)\b[^.!?;\n]{0,24}\b(?:downloads?|exports?)\b/i,
    /\b(?:keep|retain)\s+(?:(?:my|our|the)\s+)?(?:existing|current)\s+(?:analytics|tracking|selection)\b/i,
  ].some(pattern => pattern.test(brief))
}

const speech = /\b(?:tts|voice[ -]?overs?|narration|narrate[ds]?|narrating)\b|配音|语音|旁白/i
const mediaFeatures = [
  [/posters?|avatars?|images?|图片|图像|海报|头像/i, 'image'],
  [/videos?|films?|短片|视频/i, 'video'],
  [speech, 'tts'],
]
// Captions can be part of a list, but never imply a voice track.
const mediaTerm = new RegExp([...mediaFeatures.map(([pattern]) => pattern.source), 'captions?|字幕'].join('|'), 'gi')
const omit = /(?:\b(?:no|without|skip|not|non|neither|don['’]t)[ -]+(?:(?:add|use|generate|include|any|a|an)\s+)*|(?:不(?:要|用|必|需要|带|加|含)?|无(?:需)?|跳过)\s*(?:任何|生成|添加)?\s*)$/i
const listJoin = /^[ \t]*(?:[,，、/&]|[,，]?[ \t]*(?:and|or|nor|和|或|与|及|以及))[ \t]*$/i

function requestedMedia(brief) {
  let end = 0
  let omitted = false
  let downloading = false
  return brief.replace(mediaTerm, (term, offset) => {
    const gap = brief.slice(end, offset)
    end = offset + term.length
    // Only a bare conjunction carries the previous intent. A new command
    // or contrast starts its own scope, including “but narrate …”.
    const linked = listJoin.test(gap) && !/^narrate$/i.test(term)
    omitted = omit.test(gap) || (linked && omitted)
    const clause = gap.split(/[.!?;,。！？；，\n]|\b(?:but|then)\b|但|然后/i).at(-1)
    const sameObject = linked || /^\s*(?:with|的)?\s*$/i.test(gap)
    downloading = /\bdownload\b|下载/i.test(clause) || (sameObject && downloading)
    return omitted || (downloading && speech.test(term)) ? ' ' : term
  })
}

// A scope ends at sentence punctuation, a comma or a contrast ("but", "但", "而是").
const scopeSeparator = /([.!?;,。！？；，、\n—–]+|\b(?:but|then)\b|但是|而是|但|然后|不过|然而)/i
// A negation that ends a line ("without a\nlanding page") still governs the next line,
// unless it closes the line's own clause ("官网不要\n沙箱").
const danglingNegation = /(?<=^|[,，、;；:：\s(（])(\b(?:no|without|skip|don['’]t|do not)(?:\s+(?:add|use|generate|include|any|a|an))*|(?<![特分区类级识辨])别(?:要|用|必|带|加|做|生成|建)?(?:任何|生成|添加|再|加|要|做|带|建)?|不(?:要|用|必|需要|带|加|含|做|想)?(?:再|也|都)?(?:任何|生成|添加|加|要|做|带|建)?|无(?:需)?(?:再|加|要)?|跳过|去掉|删除|去除|删掉)[ \t]*\n+/gm
// After a comma or a line break, a bare list ("no blog, waitlist or newsletter")
// continues the declined scope before it; only an explicit request starts a new one.
const asksForSomething = /要|需要|想要|加|带上|请|给我|做|保留|必须|得有|还得|就好|即可|\b(?:want|need|needed|required|like|please|add|include|keep|make|build|create|with|just|only|instead|rather)\b/i
// A brief the old code declined keeps its result: a scope with any negation word at all
// stays declined, whatever the wording ("不要博客。官网先不要").
const anyNegation = /(?<![特分区类级识辨])别|不|无|没|勿|非|再说|\b(?:no|not|without|never|skip|none|nothing|neither|nor)\b|n['’]t/i
// "都" makes a negation apply to the bare list before it ("官网、博客都不要").
const negatesListBefore = /(?:也|都|均|全)\s*(?:不(?:要|用|必|需要|带|加|含|做)?|无需|别(?:要|加|做)?)了?\s*$|\b(?:either|neither)\s*$/i
// "官网和博客，都不要": the negation sits in a scope of its own.
const bareNegation = /^(?:也|都|均|全)?\s*(?:不(?:要|用|必|需要|带|加|含|做)?|无需|别(?:要|加|做)?)了?\s*$/

// A negation precedes its keyword; the verb prefixes are the ones requestedMedia() accepts.
const between = String.raw`(?:再|也|都)?\s*(?:任何|生成|添加|加|要|做|带|建)?\s*`
const negation = String.raw`(?:(?<![特分])别(?:要|用|必|带|加|做|生成|建)?${between}|(?:不(?:要|用|必|需要|带|加|含|做|想)?|无(?:需)?|跳过|去掉|删除|去除|删掉)${between}|\b(?:no|without|skip|don['’]t|do not)\s+(?:(?:add|use|generate|include|want|need|like|any|a|an)\s+)*)`
// Every keyword the brief inference knows, so that "不要博客和沙箱" declines the whole list.
const anyKeyword = String.raw`posters?|avatars?|images?|videos?|films?|captions?|图片|图像|海报|头像|视频|短片|字幕|配音|语音|旁白|voice[ -]?overs?|narration|tts|官网|落地页|着陆页|营销|定价页|价格页|博客|更新日志|候补名单|等待名单|邮件订阅|代码沙箱|容器沙箱|沙箱|代码执行|代码解释器|隔离执行|\b(?:marketing|landing\s+page|pricing\s+page|blog|changelog|waitlist|newsletter|code\s+sandbox|container\s+sandbox|sandbox|code\s+interpreter|code\s+execution|container\s+execution|isolated\s+execution)\b`
const listTail = String.raw`(?:\s*(?:(?:a|an|the|any)\s+)?(?:和|与|及|以及|、|还有|或者|或是|跟|同|and|or|,|，|&)\s*(?:(?:a|an|the|any)\s+)?(?:${anyKeyword}))*`

// A declined keyword only vetoes its own scope, so "no blog" must not mute
// "a landing page, but no blog". Inside one scope nothing changes: a scope
// with a declined keyword still counts as declined as a whole.
// declinedBefore is the decline the old code knew, so that a brief it declined keeps
// its result.
function requestedTerm(brief, terms, declined = terms, declinedBefore) {
  const word = `(?:${declined})`
  const skip = new RegExp(String.raw`${negation}${word}`, 'i')
  // A negation that opens the scope governs the whole list it introduces.
  const opensWithNegation = new RegExp(String.raw`^\s*(?:(?:我|我们|请|麻烦|帮我|i|we|please)\s+)*${negation}`, 'i')
  const negatedList = new RegExp(String.raw`${opensWithNegation.source}\s*(?:${anyKeyword})${listTail}\s*$`, 'i')
  // ...or follows it: "博客不要", "官网和博客都不要", "landing page not needed". A keyword of
  // the same module before the declined one is a request ("官网更新日志不要"), unless a
  // list connector ties it to the declined one ("官网和博客不要").
  const declinedAfter = new RegExp(
    String.raw`${word}\s*(?:(?:也|都|均|全|先|暂时)?\s*(?:不(?:要|用|必|需要|带|加|含|做)?|无需|别(?:要|加|做)?)了?|就?(?:算了|免了)|先不要|去掉|删掉|删除|去除)\s*$|${word}\s+(?:is\s+|are\s+)?(?:not|never)\s+(?:needed|necessary|wanted|required)\s*$`,
    'i',
  )
  const listConnector = /(?:和|与|及|以及|、|还有|或者|或是|跟|同|and|or|,|，|&)\s*$/i
  const positive = new RegExp(terms, 'i')
  const declinedAtEnd = (part) => {
    const match = part.match(declinedAfter)
    if (!match) return false
    const before = part.slice(0, match.index)
    return !positive.test(before) || listConnector.test(before)
  }
  const declinedAsBefore = new RegExp(declinedBefore, 'i').test(brief)
  // After a comma, an item that is nothing but keywords ("waitlist or newsletter") is a
  // list item; "博客留着" says something of its own.
  const bareItem = new RegExp(String.raw`^\s*(?:(?:or|and|nor|and/or|、|，|,|&)\s*)?(?:(?:a|an|the|any)\s+)*(?:${anyKeyword})${listTail}\s*$`, 'i')
  const parts = brief.replace(danglingNegation, '$1 ').split(scopeSeparator)
  const dropped = []
  // A scope whose keyword is covered by a negation before it, its own or one further back.
  const listed = []
  const listNegation = []
  for (let i = 0; i < parts.length; i += 2) {
    const separator = i > 0 ? parts[i - 1] : ''
    const afterComma = /^[,，、\n]+$/.test(separator)
    // A bare list item continues a negation that precedes its keyword, up to the
    // previous item; after a "、" it does so across keywords when the previous item
    // opens with the negation ("不需要登录、沙箱"). A negation that comes last
    // ("博客不要，官网"; "弹窗不要的话、沙箱") applies to that item only. Where only the
    // new wordings see the decline, the item has to be bare to continue it
    // ("别建官网，博客留着" keeps the blog, as before).
    const continues = afterComma && !asksForSomething.test(parts[i]) &&
      (listed[i - 2] || (/^[、]+$/.test(separator) && opensWithNegation.test(parts[i - 2]))) &&
      (declinedAsBefore || bareItem.test(parts[i]))
    listed[i] = Boolean(skip.test(parts[i]) || continues)
    listNegation[i] = bareNegation.test(parts[i]) || negatesListBefore.test(parts[i])
    dropped[i] = listed[i] || declinedAtEnd(parts[i]) || listNegation[i] || negatedList.test(parts[i]) ||
      (declinedAsBefore && anyNegation.test(parts[i]))
  }
  for (let i = parts.length - 1; i >= 2; i -= 2) {
    if (listNegation[i] && /^[,，、]+$/.test(parts[i - 1]) && !asksForSomething.test(parts[i - 2])) {
      dropped[i - 2] = true
      listNegation[i - 2] = true
    }
  }
  return parts.some((part, i) => i % 2 === 0 && !dropped[i] && positive.test(part))
}

function wantsMarketing(brief) {
  return requestedTerm(brief,
    String.raw`官网(?:落地页)?|落地页|着陆页|营销(?:页|外壳|站点)?|定价页|价格页|博客|更新日志|候补名单|等待名单|邮件订阅|\b(?:landing\s+page|pricing\s+page|marketing\s+(?:site|shell|pages?)|blog|changelog|waitlist|newsletter)\b`,
    String.raw`官网|落地页|着陆页|营销|定价页|博客|更新日志|候补名单|\b(?:marketing|landing\s+page|pricing\s+page|blog|changelog|waitlist|newsletter)\b`,
    String.raw`(?:不(?:要|用|必|需要|带|加)?|无需|跳过)\s*(?:官网|落地页|着陆页|营销|定价页|博客|候补名单|更新日志)|\b(?:no|without|skip|don't|do not)\s+(?:a\s+)?(?:marketing|landing\s+page|pricing\s+page|blog|changelog|waitlist|newsletter)\b`)
}

function wantsSandbox(brief) {
  const terms = String.raw`代码沙箱|容器沙箱|沙箱|代码执行|代码解释器|隔离执行|\b(?:code\s+sandbox|container\s+sandbox|sandbox|code\s+interpreter|code\s+execution|container\s+execution|isolated\s+execution)\b`
  return requestedTerm(brief, terms, terms, String.raw`(?:不(?:要|用|必|需要|带|加|含)?|无(?:需)?|跳过)\s*(?:${terms})|\b(?:no|without|skip|don['’]t|do not)\s+(?:a\s+|an\s+|any\s+)?(?:${terms})`)
}

function infer(brief) {
  const analyticsAllowed = !skipsAnalytics(brief)
  const explicitAnalytics = analyticsAllowed && [
    /\b(?:a7s|analytics|user\s+behavior|behavior\s+analytics)\b/i,
    /(?:接入|启用|加|要|看)\s*(?:统计|网站分析)|(?:访问|下载|导出|转化)\s*(?:统计|分析)|用户行为|行为分析/,
    /(?:^|[。！？；，、\n])\s*统计\s*(?=$|[。！？；，、\n])/,
  ].some(pattern => pattern.test(brief))
  const measureDownloads = analyticsAllowed && wantsDownloadMeasurement(brief)
  const media = requestedMedia(brief)
  const inferred = mediaFeatures.filter(([pattern]) => pattern.test(media)).map(([, feature]) => feature)
  for (const [pattern, feature] of [
    [/agent api|agent 接口/i, 'agent-api'],
    [/real media|live generation|真实生成|真实媒体/i, 'media'],
    [/checkout|paid subscriptions?|billing|接入支付|付费订阅|结账/i, 'commerce'],
    [/credit packs?|积分包/i, 'credit-packs'],
  ]) {
    if (pattern.test(brief)) inferred.push(feature)
  }
  if (wantsMarketing(brief)) inferred.push('marketing')
  if (wantsSandbox(brief)) inferred.push('sandbox')
  if (explicitAnalytics || measureDownloads) inferred.push('a7s')
  if (/launch assistant|发布助手|リリースアシスタント|出시 도우미/i.test(brief)) {
    const core = explicitAnalytics ? presetFeatures : ['launch-assistant']
    return [...new Set([...core, ...inferred.filter(feature => feature === 'a7s' || feature === 'media' || feature === 'marketing' || feature === 'sandbox' || paidFeatures.has(feature))])]
  }
  return inferred
}

async function exists(path) {
  try { return await lstat(path) }
  catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

// Two paths may name one regular file through different directories (/tmp vs /private/tmp).
async function sameFile(a, b) {
  if (!(await exists(a))?.isFile() || !(await exists(b))?.isFile()) return false
  try { return (await realpath(a)) === (await realpath(b)) }
  catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

// Drop only the template default; a value the owner set is kept as is, and a
// file that does not parse is left alone.
function withoutMissingShareImage(content) {
  let value
  try { value = JSON.parse(content) }
  catch { return content }
  if (value.seo?.ogImage !== '/sample/poster.jpg') return content
  value.seo.ogImage = ''
  return JSON.stringify(value, null, 2) + '\n'
}

async function readJson(path) {
  if (!(await exists(path))?.isFile()) return null
  return JSON.parse(await readFile(path, 'utf8'))
}

async function filesUnder(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    if (entry.isDirectory() && ((entry.name.startsWith('.') && entry.name !== '.github') || ['node_modules', 'dist', 'test-results', 'playwright-report', '__pycache__'].includes(entry.name))) continue
    if (entry.name === '.DS_Store' || (entry.name.startsWith('.dev.vars') && entry.name !== '.dev.vars.example') ||
        entry.name.startsWith('.env') || entry.name.endsWith('.secrets.json')) continue
    const relative = join(prefix, entry.name)
    if (entry.isDirectory()) files.push(...await filesUnder(join(directory, entry.name), relative))
    else if (entry.isFile()) files.push(relative)
  }
  return files.sort()
}

async function checkPath(target, path) {
  let cursor = target
  for (const part of path.split('/')) {
    cursor = join(cursor, part)
    const item = await exists(cursor)
    if (item?.isSymbolicLink()) throw new Error(`Refusing symbolic link: ${path}`)
  }
}

function defaultWorkerName(target) {
  const slug = basename(target).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const start = /^[a-z]/.test(slug) ? slug : slug ? 'studio-' + slug : 'launch-studio'
  const prefix = start.slice(0, 48).replace(/-+$/, '')
  return prefix + '-' + randomBytes(6).toString('hex')
}

function sourceRevision() {
  try { return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() }
  catch { return 'archive' }
}

async function create() {
  if (values.help) {
    process.stdout.write('pnpm create:starter --target PATH [--preset launch-assistant | --modules image,video,tts,agent-api,a7s,media,marketing,sandbox,commerce,credit-packs | --brief FILE] [--add MODULE] [--name WORKER] [--plan]\n')
    return
  }
  if (!values.target) throw new Error('Set --target to an empty or previously generated directory.')
  if (values.preset && values.preset !== 'launch-assistant') throw new Error('Unknown preset.')
  const target = resolve(values.target)
  const existing = await exists(target)
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink())) throw new Error('Target must be a directory.')
  const entries = existing ? (await readdir(target)).filter(name => name !== '.git' && name !== '.DS_Store') : []
  const markerPath = join(target, 'starter.json')
  if ((await exists(markerPath))?.isSymbolicLink()) throw new Error('Refusing symbolic link: starter.json')
  const metadata = await readJson(markerPath)
  const fromStarter = supportedGenerators.has(metadata?.generator)
  const briefPath = values.brief ? resolve(values.brief) : null
  const brief = briefPath ? await readFile(briefPath, 'utf8') : null
  // Compare real paths: the working directory resolves to a physical path while a
  // user-supplied --target may still go through a symlink such as /tmp.
  const onlyBrief = entries.length === 1 && briefPath !== null &&
    entries[0].toLowerCase().endsWith('.md') && await sameFile(briefPath, join(target, entries[0]))
  const automatic = values.preset ? presetFeatures : brief ? infer(brief) : []
  const selected = [...new Set([...(values.modules === undefined ? automatic : list(values.modules)), ...(values.add ?? []).flatMap(list)])]
  for (const feature of selected) {
    if (!Object.hasOwn(features, feature) && !paidFeatures.has(feature)) throw new Error(`Unknown module: ${feature}`)
  }
  if (entries.length && !onlyBrief && !fromStarter) {
    const plan = { ...await diagnose(target), modules: selected }
    process.stdout.write(JSON.stringify(plan, null, 2) + '\n')
    if (!values.plan) throw new Error('Existing project detected. Review its plan with --plan and integrate into the existing framework.')
    return
  }
  const name = values.name ?? metadata?.name ?? defaultWorkerName(target)
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(name) || name.endsWith('-')) throw new Error('Worker name must be kebab-case with at most 63 characters.')
  if (fromStarter && name !== metadata.name) throw new Error('Use the generated project name. Edit the Cloudflare config explicitly to rename a Worker.')
  const assets = new Set(selected.flatMap(feature => features[feature] ?? []))
  if (assets.size) assets.add('MEDIA-LICENSE.txt')
  const alreadyInstalled = async feature => {
    const marker = 'src/features/installed/' + feature + '.ts'
    await checkPath(target, marker)
    return Boolean((await exists(join(target, marker)))?.isFile())
  }
  const withMedia = selected.includes('media') || await alreadyInstalled('media')
  const withMarketing = selected.includes('marketing') || await alreadyInstalled('marketing')
  const withSandbox = selected.includes('sandbox') || await alreadyInstalled('sandbox')
  const withLaunch = selected.includes('launch-assistant') || await alreadyInstalled('launch-assistant')
  await checkPath(target, 'src/commerce/entry.ts')
  const installCommerce = selected.some(feature => paidFeatures.has(feature))
  const withCommerce = installCommerce || Boolean((await exists(join(target, 'src/commerce/entry.ts')))?.isFile())
  if (installCommerce && !(await exists(commerceSource))?.isDirectory()) {
    throw new Error('This a7S Builder checkout does not have the Commerce module.')
  }
  if (selected.includes('marketing') && !(await exists(marketingSource))?.isDirectory()) {
    throw new Error('This a7S Builder checkout does not have the Marketing module.')
  }
  if (selected.includes('sandbox') && !(await exists(sandboxSource))?.isDirectory()) {
    throw new Error('This a7S Builder checkout does not have the Sandbox module.')
  }
  const commerceInstaller = installCommerce ? await import('./commerce-install.mjs') : null
  const outputs = new Map()
  const replacements = new Map()
  const starter = fromStarter ? metadata : { generator, version, name, source: sourceRevision() }
  outputs.set('starter.json', JSON.stringify(starter, null, 2) + '\n')
  outputs.set('src/starter-meta.ts', 'export const starter = ' + JSON.stringify(starter, null, 2) + '\n')
  // An additive install keeps a previous site's home. Don't give that site
  // browser checks for a different rendering and input contract.
  const home = 'src/routes/index.tsx'
  await checkPath(target, home)
  const retainHome = fromStarter && (await exists(join(target, home)))?.isFile() &&
    !(await readFile(join(target, home))).equals(await readFile(join(template, home)))
  const homepageChecks = new Set(['appearance', 'entry-links', 'handoff'].map(name => join('tests', name + '.spec.ts')))
  for (const relative of await filesUnder(template)) {
    if (retainHome && homepageChecks.has(relative)) continue
    if (['starter.json', 'src/starter-meta.ts', 'media/route.tsx.template'].includes(relative) || relative.startsWith('src/features/installed/')) continue
    if (['media/render.py', 'media/Dockerfile', 'media/.dockerignore', 'tests/media/render_test.py'].includes(relative) && !(withMedia && withLaunch)) continue
    if (relative.startsWith('public/sample/') && !assets.has(relative.slice('public/sample/'.length))) continue
    const input = await readFile(join(template, relative))
    if (relative === 'package.json') {
      const value = JSON.parse(input.toString('utf8'))
      value.name = name
      outputs.set(relative, JSON.stringify(value, null, 2) + '\n')
    } else {
      outputs.set(relative, input)
    }
  }
  async function updateOutput(path, edit) {
    await checkPath(target, path)
    const previous = (await exists(join(target, path))) ? await readFile(join(target, path)) : undefined
    const baseSource = replacements.has(path) ? outputs.get(path) : (previous ?? outputs.get(path))
    const next = Buffer.from(edit(baseSource.toString('utf8')))
    outputs.set(path, next)
    if (previous && !previous.equals(next)) replacements.set(path, previous)
  }
  // The template default points at /sample/poster.jpg, which only the image and
  // launch-assistant modules copy. Without that file every page would offer a
  // missing share image, so drop the default while the project has none. It is not
  // restored when the poster is added later: an empty value may be the owner's own.
  const hasPoster = assets.has('poster.jpg') || Boolean((await exists(join(target, 'public/sample/poster.jpg')))?.isFile())
  if (!hasPoster) await updateOutput('site.config.json', withoutMissingShareImage)
  // Compute the expected final __root.tsx for the combined target module set (existing U added)
  // BEFORE planning shared-base upgrades so adding non-Commerce modules (e.g. `--add a7s`)
  // never strips CommerceNavigation from an already-installed Commerce project.
  if (withCommerce && outputs.has('src/routes/__root.tsx')) {
    const { mountCommerceNavigation } = commerceInstaller ?? await import('./commerce-install.mjs')
    outputs.set('src/routes/__root.tsx', Buffer.from(mountCommerceNavigation(outputs.get('src/routes/__root.tsx').toString('utf8'))))
  }
  let baseUpgrades = []
  let baseConflicts = []
  if (fromStarter) {
    const plan = await planSharedBaseUpgrades({
      target,
      outputs,
      replacements,
      features: { withMarketing, withCommerce, withMedia },
      checkPath,
    })
    baseUpgrades = plan.upgrades
    baseConflicts = plan.conflicts
    // Never inject newer Commerce migrations into an existing Commerce project when only adding
    // non-Commerce modules (e.g. `--add marketing`), keeping legacy runtime code and migrations paired.
  }
  if (commerceInstaller) {
    for (const relative of await filesUnder(commerceSource)) {
      outputs.set(relative, await readFile(join(commerceSource, relative)))
    }
    await updateOutput('package.json', content => configureProjectChecks(commerceInstaller.addCommerceDependency(content), {
      commerce: true, media: withMedia, marketing: withMarketing, sandbox: withSandbox,
    }))
    await updateOutput('tsconfig.json', commerceInstaller.addCommerceTypes)
    await updateOutput('src/routes/__root.tsx', commerceInstaller.mountCommerceNavigation)
  } else if (selected.includes('media') || selected.includes('marketing') || selected.includes('sandbox')) {
    await updateOutput('package.json', content => configureProjectChecks(content, {
      commerce: withCommerce, media: withMedia, marketing: withMarketing, sandbox: withSandbox,
    }))
    if (selected.includes('media')) await updateOutput('tsconfig.json', configureMediaTypes)
    if (withCommerce && replacements.has('src/routes/__root.tsx')) {
      const { mountCommerceNavigation } = await import('./commerce-install.mjs')
      await updateOutput('src/routes/__root.tsx', mountCommerceNavigation)
    }
  }
  if (selected.includes('marketing')) {
    for (const relative of await filesUnder(marketingSource)) {
      outputs.set(relative, await readFile(join(marketingSource, relative)))
    }
  }
  if (selected.includes('sandbox')) {
    for (const relative of await filesUnder(sandboxSource)) {
      outputs.set(relative, await readFile(join(sandboxSource, relative)))
    }
  }
  if (installCommerce || selected.includes('media')) {
    const manifest = JSON.parse(outputs.get('package.json').toString('utf8'))
    await updateOutput('pnpm-lock.yaml', content => syncModuleLock(content, manifest, { commerce: withCommerce }))
  }
  if (withMedia) outputs.set('src/routes/media.tsx', await readFile(join(template, 'media/route.tsx.template')))
  if (withMedia && withCommerce) outputs.set(combinedFile, combinedEntry)
  if (installCommerce || selected.includes('media')) {
    await updateOutput('cloudflare.config.ts', config => configureModules(config, {
      media: withMedia, commerce: withCommerce,
    }, commerceInstaller?.configureCommerce))
  }
  for (const feature of selected.filter(feature => Object.hasOwn(features, feature))) {
    outputs.set(`src/features/installed/${feature}.ts`, 'export {}\n')
  }
  for (const file of assets) {
    if (!outputs.has('public/sample/' + file)) throw new Error(`Sample file missing: ${file}`)
  }
  const skip = []
  for (const path of outputs.keys()) {
    await checkPath(target, path)
    if ((await exists(join(target, path))) && !replacements.has(path)) skip.push(path)
  }
  const kept = new Set(skip)
  const pending = [...outputs.keys()].filter(path => !kept.has(path))
  if (fromStarter && installCommerce) {
    const pairingConflicts = await checkCommerceMigrationPairing({ target, outputs, replacements, checkPath })
    baseConflicts.push(...pairingConflicts)
  }
  if (!values.plan && baseConflicts.length > 0) {
    const details = baseConflicts
      .map(item => `- ${item.path} (missing: ${item.missing.join(', ')}): ${item.guidance}`)
      .join('\n')
    throw new Error(`Incompatible customized base files detected. Resolve before adding modules:\n${details}`)
  }
  let written = 0
  if (!values.plan) {
    await mkdir(target, { recursive: true })
    const physical = await realpath(target)
    const ordered = pending.filter(path => path !== 'cloudflare.config.ts')
    if (pending.includes('cloudflare.config.ts')) ordered.push('cloudflare.config.ts')
    for (const path of ordered) {
      await checkPath(physical, path)
      const destination = join(physical, path)
      await mkdir(dirname(destination), { recursive: true })
      // Exclusive creation keeps retries and parallel runs from overwriting a file.
      try {
        if (commerceInstaller) {
          if (await commerceInstaller.publishFile(destination, Buffer.from(outputs.get(path)), replacements.get(path))) written++
          else skip.push(path)
        } else {
          const previous = replacements.get(path)
          if (previous) await replaceProjectFile(destination, outputs.get(path), previous)
          else await writeFile(destination, outputs.get(path), { flag: 'wx' })
          written++
        }
      }
      catch (error) {
        if (error.code !== 'EEXIST') throw error
        if (path === 'starter.json') {
          const concurrent = await readJson(destination)
          if (!supportedGenerators.has(concurrent?.generator) || concurrent.name !== name ||
              concurrent.source !== starter.source || concurrent.version !== starter.version) {
            throw new Error('Another run initialized this project. Re-run to use its recorded settings.')
          }
        }
        skip.push(path)
      }
    }
  }
  const commerceStart = installCommerce ? {
    account: '/account',
    localPreview: 'node commerce/local.mjs',
    guide: 'commerce/setup.md',
    guideZh: 'commerce/setup.zh-CN.md',
    homeNavigation: outputs.get('src/routes/__root.tsx').includes('<CommerceNavigation'),
  } : undefined
  process.stdout.write(JSON.stringify({
    project: name,
    source: starter.source,
    modules: selected,
    [values.plan ? 'wouldWrite' : 'written']: values.plan ? pending.length : written,
    kept: skip.length,
    ...(baseUpgrades.length ? { upgrades: baseUpgrades } : {}),
    ...(baseConflicts.length ? { conflicts: baseConflicts } : {}),
    commerce: commerceStart,
  }) + '\n')
  if (values.plan && baseConflicts.length > 0) {
    process.exitCode = 1
  }
}

try { await create() }
catch (error) {
  process.stderr.write(error.message + '\n')
  process.exitCode = 1
}
