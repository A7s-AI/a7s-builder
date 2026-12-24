#!/usr/bin/env node
/**
 * Wish card (`pnpm wish:card --wish "..." --agent "Claude Code"`).
 *
 * Photographs the running local preview and draws two pictures plus a caption in `wish-card/`:
 * `wide.png` (1600x900), `tall.png` (1080x1440), and `caption.txt`. Everything stays on this
 * computer: nothing is uploaded, posted, or opened, and the card itself loads nothing remote.
 */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { isProcessAlive, readDevInstanceLock } from './dev-instance-lock.mjs'
import { readWishDuration } from './wish-timing.mjs'

export const OUTPUT_DIR = 'wish-card'
export const SHARE_URL = 'https://builder.a7s.ai/?utm_source=wishcard&utm_medium=user'
export const LANGUAGES = ['en', 'zh', 'ja', 'ko', 'de', 'es', 'fr', 'pt']
const X_LIMIT = 280
const URL_WEIGHT = 23

export class WishCardError extends Error {}
const fail = (zh, en) => {
  throw new WishCardError(`${zh}\n${en}`)
}

const TEXT = {
  en: { kicker: 'I made a wish', time: 'from start to working', agent: 'did the building', by: name => `Built by <b>${name}</b>`, seal: 'Wish granted' },
  zh: { kicker: '我许了一个愿', time: '从动手到能用', agent: '做出它的 Agent', by: name => `<b>${name}</b> 做的`, seal: '如愿' },
  ja: { kicker: '願いごとを、ひとつ', time: '着手から動くまで', agent: 'つくったエージェント', by: name => `<b>${name}</b> がつくりました`, seal: '成就' },
  ko: { kicker: '소원을 하나 빌었어요', time: '시작부터 작동까지', agent: '만든 에이전트', by: name => `<b>${name}</b> 제작`, seal: '소원 성취' },
  de: { kicker: 'Ich hatte einen Wunsch', time: 'vom Start bis es lief', agent: 'hat es gebaut', by: name => `Gebaut von <b>${name}</b>`, seal: 'Wunsch erfüllt' },
  es: { kicker: 'Pedí un deseo', time: 'del inicio a funcionar', agent: 'lo construyó', by: name => `Hecho por <b>${name}</b>`, seal: 'Deseo cumplido' },
  fr: { kicker: 'J’ai fait un vœu', time: 'du départ au résultat', agent: 'l’a construit', by: name => `Réalisé par <b>${name}</b>`, seal: 'Vœu exaucé' },
  pt: { kicker: 'Fiz um pedido', time: 'do início até funcionar', agent: 'fez o trabalho', by: name => `Feito por <b>${name}</b>`, seal: 'Desejo realizado' },
}

const UNITS = {
  en: ['h', 'min', 's'], zh: ['小时', '分', '秒'], ja: ['時間', '分', '秒'], ko: ['시간', '분', '초'],
  de: ['Std.', 'Min.', 'Sek.'], es: ['h', 'min', 's'], fr: ['h', 'min', 's'], pt: ['h', 'min', 's'],
}

/** 260000 -> "4 分 20 秒". Hours drop the seconds. */
export function formatDuration(ms, lang) {
  const total = Math.floor(ms / 1000)
  const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
  const shown = parts[0] ? [0, 1] : [1, 2]
  const gap = lang === 'ja' || lang === 'ko' ? '' : ' '
  return shown.filter(index => parts[index]).map(index => parts[index] + gap + UNITS[lang][index]).join(' ') || `0${gap}${UNITS[lang][2]}`
}

const HAN = /\p{Script=Han}/u
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu
const HANGUL = /\p{Script=Hangul}/u
const WORDS = {
  en: 'the a an for my with and to of i want where can that in on from your is make let people',
  de: 'der die das und ich für mit ein eine einen mein meine meinen meiner von zu ist nicht auf den dem im möchte können oder wo man',
  es: 'el la los las y para con un una mi mis de que quiero donde puedan en por del tienda web se al su',
  fr: 'le la les et pour avec un une mon ma mes de des que je veux où en sur du au dans ou qui est',
  pt: 'o a os as e para com um uma meu minha meus minhas de que quero onde em por do da no na ao são',
}
const MARKS = { de: /[äöß]/gi, es: /[ñ¿¡áíó]/gi, fr: /[èêàùœëîçâû]/gi, pt: /[ãõçâê]/gi }

/** Over 60 characters (or 40 words) the card is hard to read on a phone. */
export function isLongWish(wish, lang) {
  return ['zh', 'ja', 'ko'].includes(lang)
    ? graphemes(wish.replace(/\s/g, '')).length > 60
    : wish.trim().split(/\s+/).length > 40
}

/** `--lang` wins; otherwise the script and the most frequent small words decide. */
export function detectLanguage(wish, explicit) {
  if (explicit !== undefined) {
    const lang = explicit.trim().toLowerCase().split(/[-_]/)[0]
    if (!LANGUAGES.includes(lang)) fail(`--lang 只能是 ${LANGUAGES.join('、')}。`, `--lang must be one of ${LANGUAGES.join(', ')}.`)
    return lang
  }
  if (HANGUL.test(wish)) return 'ko'
  const kana = wish.match(KANA)?.length ?? 0
  if (kana > 1 || (kana && !HAN.test(wish))) return 'ja'
  if (HAN.test(wish)) return 'zh'
  const words = wish.toLowerCase().match(/\p{L}+/gu) ?? []
  let best = ['en', 0]
  for (const [lang, list] of Object.entries(WORDS)) {
    const known = new Set(list.split(' '))
    const score = words.filter(word => known.has(word)).length + 1.5 * (wish.match(MARKS[lang] ?? /$^/)?.length ?? 0)
    if (score > best[1]) best = [lang, score]
  }
  return best[0]
}

/** Returns the kinds of personal contact details the wish seems to contain. */
export function findContacts(wish) {
  const text = wish.normalize('NFKC')
  const numbers = text.replace(/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, ' ')
  const found = []
  if (/(?<!\d)1[3-9]\d(?:[ -]?\d{4}){2}(?!\d)/.test(numbers) ||
      /(?:\+|(?<!\d)00)\d(?:[ ().-]{0,2}\d){7,13}(?!\d)/.test(numbers) ||
      /(?<![\d.,])\(?0\d{1,4}\)?(?:[ ()/.-]{0,2}\d){6,10}(?!\d)/.test(numbers) ||
      /(?<!\d)\(?[2-9]\d{2}\)?[ .-]\d{3}[ .-]\d{4}(?!\d)/.test(numbers)) found.push('phone')
  if (/[^\s@<>，。；：]+\s?@\s?[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.test(text)) found.push('email')
  const account = '[a-z][a-z0-9_-]{5,19}'
  if (new RegExp(`(?:微信|薇信|威信|v信|加[vV]|\\b(?:wechat|weixin|vx|wx))\\s*(?:(?:号|帐号|账号|id)\\s*(?:是|为)?\\s*[:：]?|[:：]|是|为|\\bis\\b)\\s*(?:${account}|\\d{6,11})`, 'i').test(text) ||
      /(?:微信|薇信|威信|v信|加v|\b(?:wechat|weixin|vx|wx))\s*(?=[a-z0-9_-]*[\d_])[a-z0-9][a-z0-9_-]{5,19}/i.test(text)) found.push('wechat')
  return found
}

const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}'
const CJK_POINTS = '\\u3000-\\u303f\\uff00-\\uffef“”‘’…—'
const FULL_WIDTH = { ',': '，', ';': '；', ':': '：', '!': '！', '?': '？' }

/** Tidies spacing and punctuation for typesetting. Words are never added, removed, or shortened. */
export function normalizeWish(input, lang, layout = 'plain') {
  let text = input.normalize('NFC').replace(/[\p{Cc}\p{Zl}\p{Zp}\u200b\u2060\ufeff]+/gu, ' ').replace(/\s+/g, ' ').trim()
  if (lang !== 'zh' && lang !== 'ja') return text
  const cjk = `[${CJK}${CJK_POINTS}]`
  text = text
    .replace(new RegExp(`(?<=[${CJK}])([,;:!?])\\s*(?=[${CJK}\\p{Script=Latin}“‘「《]|$)`, 'gu'), mark => FULL_WIDTH[mark.trim()])
    .replace(new RegExp(`\\((?=[${CJK}])([^()]*)\\)`, 'gu'), '（$1）')
    .replace(new RegExp(`(?<=${cjk}) (?=${cjk})`, 'gu'), '')
  if (layout === 'letter') {
    text = text.replace(/“([^”]*)”|"([^"]*)"/g, (_, a, b) => `「${a ?? b}」`).replace(/‘([^’]*)’/g, '『$1』')
  }
  return text.replace(new RegExp(`(?<=[${CJK}]) ?(?=[\\p{Script=Latin}\\d$€£¥])|(?<=[\\p{Script=Latin}\\d%+]) ?(?=[${CJK}])`, 'gu'), ' ')
}

export const escapeHtml = value =>
  value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])

const graphemes = text => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)].map(part => part.segment)

/** Allows line breaks between Chinese words instead of inside them. The browser does this itself for Japanese. */
function breakable(input, lang) {
  const text = input.replace(new RegExp(`(\\d) (?=[${CJK}])`, 'gu'), '$1\u00a0')
  if (lang === 'ja') return escapeHtml(text)
  const word = new RegExp(`[${CJK}]`, 'u')
  let html = ''
  let previous = ''
  let leading = false
  for (const { segment } of new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)) {
    const allowed = (word.test(previous) && !/^[\p{P}\p{S}]/u.test(segment)) || (word.test(segment) && !/[\p{Ps}\p{Pi}\p{Sc}]$/u.test(previous))
    // An emoji stays with the word before it instead of opening a line.
    const glue = previous === '\u00a0' ? '\u2060' : previous.trim() && /^\p{Extended_Pictographic}/u.test(segment) ? '\u2060' : ''
    html += (previous && allowed && !leading && !glue ? '<wbr>' : glue) + escapeHtml(segment)
    // A single character that opens a clause stays with the word after it.
    leading = word.test(segment) && segment.length === 1 && (!previous || /[\p{P}\s]$/u.test(previous))
    previous = segment
  }
  return html
}

/** Markup for the letter layout: numbers of one or two digits stand upright. */
export function letterMarkup(wish, lang) {
  const upright = wish.replace(new RegExp(`(^|[${CJK}${CJK_POINTS}]) ?(\\d{1,2}) ?(?=[${CJK}${CJK_POINTS}]|$)`, 'gu'), '$1\ue000$2\ue001')
  return upright.split(/(\ue000\d+\ue001)/).map(part =>
    part.startsWith('\ue000') ? `<u>${part.slice(1, -1)}</u>` : breakable(part, lang)).join('')
}

/** Length as X counts it: links are 23, Latin letters 1, everything else (including any emoji) 2. */
export function xLength(text) {
  let length = 0
  const rest = text.normalize('NFC').replace(/https?:\/\/[^\s]+|(?<![\w@.-])(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/gi, link => {
    length += link.startsWith('http') ? URL_WEIGHT : Math.max(URL_WEIGHT, link.length)
    return ''
  })
  for (const part of graphemes(rest)) {
    if (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(part)) length += 2
    else for (const char of part) {
      const code = char.codePointAt(0)
      length += code <= 4351 || (code >= 8192 && code <= 8205) || (code >= 8208 && code <= 8223) || (code >= 8242 && code <= 8247) ? 1 : 2
    }
  }
  return length
}

const CAPTION = {
  en: {
    wish: text => `I made a wish: “${text}”`,
    made: (agent, time) => agent ? time ? `${agent} had a first version working in ${time}.` : `${agent} built the first version.` : time ? `The first version was working in ${time}.` : 'The first version is working.',
    x: link => `Built with A7s Builder: ${link}`, other: 'Search for “A7s Builder” to make your own.',
    forX: 'For X (with link)', forOther: 'For Instagram, Threads, and chats (no link)',
  },
  zh: {
    wish: text => `我许了一个愿：「${text}」`,
    made: (agent, time) => agent ? time ? `${agent} 用 ${time}做出了能用的第一版。` : `${agent} 做出了能用的第一版。` : time ? `${time}，第一版就能用了。` : '第一版已经能用了。',
    x: link => `用 A7s Builder 做的：${link}`, other: '想自己做一个，搜 A7s Builder。',
    forX: '发 X（带链接）', forOther: '发小红书、朋友圈（不带链接）',
  },
  ja: {
    wish: text => `願いごと：「${text}」`,
    made: (agent, time) => agent ? time ? `${agent} が${time}で、動く最初の版をつくりました。` : `${agent} が、動く最初の版をつくりました。` : time ? `${time}で、最初の版が動きました。` : '最初の版が動きました。',
    x: link => `A7s Builder でつくりました：${link}`, other: 'つくってみたい方は「A7s Builder」で検索。',
    forX: 'X 用（リンクあり）', forOther: 'Instagram・LINE 用（リンクなし）',
  },
  ko: {
    wish: text => `제 소원: “${text}”`,
    made: (agent, time) => agent ? time ? `${agent}가 ${time} 만에 작동하는 첫 버전을 만들었어요.` : `${agent}가 작동하는 첫 버전을 만들었어요.` : time ? `${time} 만에 첫 버전이 작동했어요.` : '첫 버전이 작동해요.',
    x: link => `A7s Builder로 만들었어요: ${link}`, other: '직접 만들어 보려면 “A7s Builder”를 검색하세요.',
    forX: 'X용 (링크 포함)', forOther: '인스타그램·카카오톡용 (링크 없음)',
  },
  de: {
    wish: text => `Mein Wunsch: „${text}“`,
    made: (agent, time) => agent ? time ? `Mit ${agent} lief die erste Version nach ${time}` : `${agent} hat die erste Version gebaut.` : time ? `Die erste Version lief nach ${time}` : 'Die erste Version läuft.',
    x: link => `Gebaut mit A7s Builder: ${link}`, other: 'Selbst ausprobieren? Such nach „A7s Builder“.',
    forX: 'Für X (mit Link)', forOther: 'Für Instagram, Threads und Chats (ohne Link)',
  },
  es: {
    wish: text => `Pedí un deseo: «${text}»`,
    made: (agent, time) => agent ? time ? `${agent} tuvo una primera versión funcionando en ${time}.` : `${agent} hizo la primera versión.` : time ? `La primera versión funcionó en ${time}.` : 'La primera versión ya funciona.',
    x: link => `Hecho con A7s Builder: ${link}`, other: 'Para hacer el tuyo, busca «A7s Builder».',
    forX: 'Para X (con enlace)', forOther: 'Para Instagram, Threads y chats (sin enlace)',
  },
  fr: {
    wish: text => `J’ai fait un vœu : « ${text} »`,
    made: (agent, time) => agent ? time ? `Avec ${agent}, la première version marchait en ${time}.` : `${agent} a réalisé la première version.` : time ? `La première version marchait en ${time}.` : 'La première version marche.',
    x: link => `Fait avec A7s Builder : ${link}`, other: 'Pour créer le vôtre, cherchez « A7s Builder ».',
    forX: 'Pour X (avec lien)', forOther: 'Pour Instagram, Threads et les messageries (sans lien)',
  },
  pt: {
    wish: text => `Fiz um pedido: “${text}”`,
    made: (agent, time) => agent ? time ? `${agent} colocou a primeira versão para funcionar em ${time}.` : `${agent} fez a primeira versão.` : time ? `A primeira versão funcionou em ${time}.` : 'A primeira versão já funciona.',
    x: link => `Feito com A7s Builder: ${link}`, other: 'Para fazer o seu, pesquise “A7s Builder”.',
    forX: 'Para X (com link)', forOther: 'Para Instagram, Threads e conversas (sem link)',
  },
}

/** Two captions. Only the X one may shorten a long wish; the picture always shows all of it. */
export function buildCaptions({ wish, lang, agent, time }) {
  const copy = CAPTION[lang]
  const made = copy.made(agent, time)
  const parts = graphemes(wish)
  const compose = text => [copy.wish(text), made, copy.x(SHARE_URL)].join('\n')
  let x = compose(wish)
  for (let keep = parts.length - 1; xLength(x) > X_LIMIT && keep > 0; keep -= 1) {
    let short = parts.slice(0, keep).join('')
    if (/\s/.test(short) && /[\p{L}\p{N}]$/u.test(short) && /^[\p{L}\p{N}]/u.test(parts[keep]) && !HAN.test(short)) short = short.replace(/\s\S*$/u, '')
    x = compose(short.replace(/[\s,，、.。;；:：]+$/u, '') + '…')
  }
  return { x, other: [copy.wish(wish), made, copy.other].join('\n') }
}

export function formatCaptionFile(captions, lang) {
  const copy = CAPTION[lang]
  return `【${copy.forX}】\n${captions.x}\n\n【${copy.forOther}】\n${captions.other}\n`
}

/** Sizes are tried from large to small; the first one that fits is used. */
export const FIT_STEPS = {
  letter: {
    wide: [[4, 58], [4, 52], [5, 46], [6, 41], [7, 36], [8, 33], [9, 30], [10, 27], [11, 25]],
    tall: [[6, 84], [7, 70], [8, 60], [9, 53], [10, 48], [11, 44], [12, 40], [13, 37], [14, 34], [15, 32]],
  },
  plain: { wide: [64, 58, 51, 46, 42, 38, 34, 31, 28, 25], tall: [88, 80, 74, 66, 60, 54, 48, 43, 39, 35, 32] },
}

const SERIF = {
  zh: '"Source Han Serif SC","Noto Serif SC","Noto Serif CJK SC","Songti SC","STSong","STZhongsong","SimSun","NSimSun","AR PL UMing CN"',
  ja: '"Hiragino Mincho ProN","YuMincho","Yu Mincho","Noto Serif JP","Noto Serif CJK JP","Source Han Serif JP","MS PMincho","IPAexMincho"',
  ko: '"AppleMyungjo","Nanum Myeongjo","Noto Serif KR","Noto Serif CJK KR","Source Han Serif KR","Batang"',
}
const SANS = {
  zh: '"PingFang SC","Microsoft YaHei","Noto Sans SC","Noto Sans CJK SC","Source Han Sans SC","WenQuanYi Micro Hei","WenQuanYi Zen Hei","SimHei"',
  ja: '"Hiragino Sans","Yu Gothic","Meiryo","Noto Sans JP","Noto Sans CJK JP","Source Han Sans JP","IPAexGothic"',
  ko: '"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR","Noto Sans CJK KR","Source Han Sans KR","NanumGothic"',
}
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji"'
const LATIN_SERIF = 'Georgia,"Times New Roman","Liberation Serif","Noto Serif","DejaVu Serif"'
const LATIN_SANS = '"Helvetica Neue","Segoe UI",Arial,"Liberation Sans","Noto Sans","DejaVu Sans"'

function styles(lang) {
  const wrap = lang === 'ja' ? 'word-break:auto-phrase' : 'word-break:keep-all'
  const serif = [SERIF[lang], ...(SERIF[lang] ? [SANS[lang]] : []), LATIN_SERIF, EMOJI, 'serif'].filter(Boolean).join(',')
  const sans = [...(SANS[lang] ? [SANS[lang]] : []), LATIN_SANS, EMOJI, 'sans-serif'].join(',')
  return `*{box-sizing:border-box;margin:0;padding:0}
:root{--paper:#FAF8F3;--ink:#1D1C1A;--mute:#6F6A62;--line:#E4DED3;--seal:#8F2429;--serif:${serif};--sans:${sans};--latin:${LATIN_SERIF},serif}
html,body{background:var(--paper);color:var(--ink);font-family:var(--sans);-webkit-font-smoothing:antialiased}
.card{position:relative;overflow:hidden;background:var(--paper)}.wide{width:1600px;height:900px}.tall{width:1080px;height:1440px}
.shot{overflow:hidden;background:#fff;border:1px solid #D9D2C5}.shot img{display:block;width:100%;height:100%;object-fit:cover;object-position:top}
.seal{position:absolute;display:grid;place-items:center;text-align:center;white-space:nowrap;background:var(--seal);color:#FBF6EC;font-family:var(--serif);font-weight:900;border-radius:9px;transform:rotate(-5deg);line-height:1.04;box-shadow:0 0 0 5px var(--paper)}
.seal::after{content:"";position:absolute;inset:7px;border:2px solid rgba(251,246,236,.82);border-radius:4px}
.wish{font-family:var(--serif);font-weight:700;text-autospace:no-autospace;font-variant-numeric:lining-nums}
.num{font-family:var(--serif);font-weight:700;font-variant-numeric:lining-nums;letter-spacing:-.01em;white-space:nowrap}
.b{display:flex;align-items:baseline;gap:16px;color:var(--mute);white-space:nowrap}.brand{font-family:var(--latin);font-weight:700;color:var(--ink);font-variant-numeric:lining-nums}
.letter .sheet{position:relative;border:3px solid var(--seal);outline:1px solid var(--seal);outline-offset:6px}
.letter .rule{position:absolute;top:0;bottom:0;width:2px;background:rgba(143,36,41,.4)}
.letter .wish{position:absolute;right:0;top:0;bottom:0;writing-mode:vertical-rl;letter-spacing:.08em;line-break:strict;${wrap};overflow-wrap:break-word}
.letter .wish u{text-combine-upright:all;text-decoration:none}
.letter .f b{color:var(--ink)}
.letter.wide .shot{position:absolute;left:0;top:0;width:1018px;height:900px;border:0;border-right:1px solid var(--line)}
.letter.wide .side{position:absolute;right:60px;top:60px;bottom:52px;width:460px;display:flex;flex-direction:column}
.letter.wide .sheet{flex:1}.letter.wide .seal{left:-56px;bottom:-34px;width:124px;height:124px;font-size:46px}
.letter.wide .f{margin-top:52px;font-size:24px;color:var(--mute);display:grid;gap:14px}.letter.wide .f p{white-space:nowrap}.letter.wide .f .num{font-size:39px;margin-right:12px}.letter.wide .f .by b{font-size:27px;font-family:var(--serif)}
.letter.wide .b{margin-top:20px;font-size:23px}.letter.wide .brand{font-size:27px}
.letter.tall{padding:64px;display:flex;flex-direction:column}
.letter.tall .sheet{height:640px;flex:none}.letter.tall .seal{left:34px;bottom:40px;width:150px;height:150px;font-size:56px}
.letter.tall .shot{flex:1;min-height:0;margin-top:44px;border-radius:14px}
.letter.tall .f{margin-top:36px;display:flex;align-items:baseline;gap:20px;font-size:29px;color:var(--mute);white-space:nowrap}.letter.tall .f .num{font-size:44px;margin-right:18px}.letter.tall .f .by{margin-left:auto}.letter.tall .f .by:first-child{margin-left:0}.letter.tall .f .by b{font-size:35px;font-family:var(--serif)}
.letter.tall .b{margin-top:26px;font-size:26px}.letter.tall .brand{font-size:31px}
.plain .wish{line-height:1.44;line-break:strict;${lang === 'zh' || lang === 'ja' ? `${wrap};overflow-wrap:break-word` : 'text-wrap:pretty;word-break:keep-all;hyphens:auto;hyphenate-limit-chars:16 7 6'}}
${['zh', 'ja'].includes(lang) ? '' : '.plain .wish{font-weight:400;line-height:1.3}'}
.plain .k{color:var(--seal);font-weight:600}
.plain .f{display:flex}.plain .f span{display:block;color:var(--mute);white-space:nowrap}.plain .f .num{display:block;line-height:1.1}
.plain.wide .l{position:absolute;left:88px;top:84px;bottom:76px;width:566px;display:flex;flex-direction:column}
.plain.wide .k{font-size:25px}.plain.wide .wish{margin-top:24px}.plain.wide .f{margin-top:auto;gap:48px}.plain.wide .f .num{font-size:46px}.plain.wide .f span{font-size:23px;margin-top:10px}
.plain.wide .b{margin-top:42px;padding-top:28px;border-top:1px solid var(--line);font-size:23px}.plain.wide .brand{font-size:28px}
.plain.wide .shot{position:absolute;left:728px;right:0;top:84px;height:740px;border-radius:16px 0 0 16px;border-right:0}
.plain.wide .seal{left:672px;top:646px;width:128px;height:128px;font-size:47px}.plain.wide .seal.long{left:auto;right:64px;top:770px;width:auto;height:92px;padding:0 34px;font-size:35px}
.plain.tall{padding:84px 76px 60px;display:flex;flex-direction:column}
.plain.tall .k{font-size:32px}.plain.tall .wish{margin-top:24px}
.plain.tall .m{position:relative;flex:1;min-height:0;margin-top:46px}.plain.tall .shot{height:100%;border-radius:18px}
.plain.tall .seal{right:-24px;bottom:-54px;width:146px;height:146px;font-size:54px}.plain.tall .seal.long{bottom:-34px;width:auto;height:100px;padding:0 36px;font-size:39px}
.plain.tall .f{gap:72px;margin-top:62px}.plain.tall .f .num{font-size:52px}.plain.tall .f span{font-size:26px;margin-top:12px}
.plain.tall .b{font-size:26px;margin-top:44px}.plain.tall .brand{font-size:31px}`
}

export function cardHtml({ shape, layout, lang, wish, agent, time }) {
  const text = TEXT[lang]
  const name = agent ? escapeHtml(agent) : ''
  const short = [...text.seal].length === 2
  const seal = `<div class="seal${short ? '' : ' long'}">${short ? [...text.seal].join('<br>') : text.seal}</div>`
  const brand = '<div class="b"><span class="brand">A7s Builder</span><span>builder.a7s.ai</span></div>'
  const shot = '<div class="shot"><img alt=""></div>'
  let body
  if (layout === 'letter') {
    const facts = [time && `<p><b class="num">${time}</b>${text.time}</p>`, name && `<p class="by">${text.by(name)}</p>`].filter(Boolean).join('')
    const sheet = `<div class="sheet"><div class="wish">${letterMarkup(wish, lang)}</div>${seal}</div>`
    const foot = (facts ? `<div class="f">${facts}</div>` : '') + brand
    body = shape === 'wide' ? `${shot}<div class="side">${sheet}${foot}</div>` : sheet + shot + foot
  } else {
    const facts = [time && `<div><b class="num">${time}</b><span>${text.time}</span></div>`, name && `<div><b class="num">${name}</b><span>${text.agent}</span></div>`].filter(Boolean).join('')
    const words = lang === 'zh' || lang === 'ja' ? breakable(wish, lang) : escapeHtml(wish)
    const head = `<p class="k">${text.kicker}</p><div class="wish">${words}</div>`
    // Without facts an empty row still pushes the brand line to the bottom.
    const foot = (facts || shape === 'wide' ? `<div class="f">${facts}</div>` : '') + brand
    body = shape === 'wide' ? `<div class="l">${head}${foot}</div>${shot}${seal}` : `${head}<div class="m">${shot}${seal}</div>${foot}`
  }
  return `<!doctype html><html lang="${lang === 'zh' ? 'zh-CN' : lang}"><meta charset="utf-8"><style>${styles(lang)}</style><div class="card ${layout} ${shape}">${body}</div></html>`
}

/** Runs inside the card page: picks the largest size that fits and returns the screenshot area. */
function fitCard({ layout, shape, steps, emptyMessage }) {
  const $ = selector => document.querySelector(selector)
  const card = $('.card')
  const wish = $('.wish')
  const seal = $('.seal')
  const closing = /^[\p{Pe}\p{Pf}、。，．：；？！,.:;?!%…‥ー々ぁぃぅぇぉっゃゅょァィゥェォッャュョ]/u
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })

  function glyphs() {
    const result = []
    const walker = document.createTreeWalker(wish, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const whole = node.parentElement.tagName === 'U'
      const parts = whole ? [{ segment: node.data, index: 0 }] : [...segmenter.segment(node.data)]
      for (const { segment, index } of parts) {
        if (!segment.replace(/[\s\u2060]/gu, '')) continue
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + segment.length)
        const box = range.getBoundingClientRect()
        if (box.width && box.height) result.push({ segment, box })
      }
    }
    return result
  }

  function lines(items) {
    const vertical = layout === 'letter'
    const result = []
    for (const item of items) {
      const place = vertical ? (item.box.left + item.box.right) / 2 : (item.box.top + item.box.bottom) / 2
      const last = result.at(-1)
      if (last && Math.abs(last.place - place) < (vertical ? item.box.width : item.box.height) * 0.6) last.items.push(item)
      else result.push({ place, items: [item] })
    }
    return result
  }

  function check() {
    const items = glyphs()
    if (!items.length) throw new Error(emptyMessage)
    const stamp = seal.getBoundingClientRect()
    const words = [...document.querySelectorAll('.f b,.f span,.f p,.b span,.k')].map(element => ({ box: element.getBoundingClientRect() }))
    const hits = words.some(({ box }) => box.left < stamp.right && box.right > stamp.left && box.top < stamp.bottom && box.bottom > stamp.top) || items.some(({ box }) =>
      box.left < stamp.right + 10 && box.right > stamp.left - 10 && box.top < stamp.bottom + 10 && box.bottom > stamp.top - 10)
    let inside
    if (layout === 'letter') {
      const area = $('.sheet').getBoundingClientRect()
      inside = items.every(({ box }) => box.left >= area.left + 6 && box.right <= area.right - 6 && box.top >= area.top + 12 && box.bottom <= area.bottom - 12)
    } else {
      const area = wish.getBoundingClientRect()
      const room = shape === 'wide'
        ? $('.f').getBoundingClientRect().top - area.bottom >= 36
        : $('.shot').getBoundingClientRect().height >= 430 && $('.b').getBoundingClientRect().bottom <= 1440 - 58
      inside = room && items.every(({ box }) => box.right <= area.right + 2)
    }
    const rows = lines(items)
    return {
      ok: !hits && inside && !rows.some(row => closing.test(row.items[0].segment)),
      lonely: rows.length > 1 && rows.at(-1).items.length < 3,
    }
  }

  function apply(step) {
    if (layout === 'letter') {
      const [columns, size] = step
      const sheet = $('.sheet')
      const pitch = sheet.clientWidth / columns
      for (const old of document.querySelectorAll('.rule')) old.remove()
      for (let index = 1; index < columns; index += 1) {
        const rule = document.createElement('i')
        rule.className = 'rule'
        rule.style.right = `${Math.round(pitch * index) - 1}px`
        sheet.prepend(rule)
      }
      Object.assign(wish.style, { fontSize: `${size}px`, lineHeight: `${pitch}px`, padding: `${Math.round(size * 0.62)}px 0 ${Math.round(size * 0.5)}px` })
    } else wish.style.fontSize = `${step}px`
  }

  // Facts on one row: shrink long agent names or translations before anything can be cut off.
  for (const row of document.querySelectorAll('.f')) {
    const wide = () => row.scrollWidth > row.clientWidth + 1 || [...row.children].some(child => child.getBoundingClientRect().right > row.getBoundingClientRect().right + 1)
    for (let scale = 0.95; wide() && scale > 0.4; scale -= 0.05) for (const child of row.children) child.style.zoom = String(scale)
    if (wide()) return { fits: false, reason: 'facts' }
  }

  // A last line with one or two characters looks broken, so up to two smaller sizes may avoid it.
  const choose = () => {
    let chosen = -1
    for (let index = 0; index < steps.length && (chosen < 0 || index <= chosen + 2); index += 1) {
      apply(steps[index])
      const result = check()
      if (!result.ok) continue
      if (!result.lonely) return index
      if (chosen < 0) chosen = index
    }
    return chosen
  }
  let chosen = choose()
  if (chosen < 0) {
    // Only a single word wider than the card gets here: let it break anywhere rather than fail.
    wish.style.setProperty('overflow-wrap', 'anywhere')
    chosen = choose()
  }
  if (chosen < 0) return { fits: false, reason: 'wish' }
  apply(steps[chosen])

  // Characters no installed font can draw all come out as the same box as a character that never exists.
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 48
  const context = canvas.getContext('2d', { willReadFrequently: true })
  const draw = char => {
    context.clearRect(0, 0, 48, 48)
    context.font = `32px ${getComputedStyle(wish).fontFamily}`
    context.fillText(char, 4, 36)
    return context.getImageData(0, 0, 48, 48).data.join()
  }
  const blank = draw(' ')
  const boxes = new Set([draw('\u{10fffe}'), draw('\u0378')])
  const text = [...new Set([...segmenter.segment(card.textContent)].map(part => part.segment).filter(char => char.replace(/[\s\u200b\u2060]/gu, '')))]
  const drawn = text.map(char => [char, draw(char)])
  const ideographs = drawn.filter(([char]) => /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}]/u.test(char))
  const missing = ideographs.length > 3 && new Set(ideographs.map(([, image]) => image)).size === 1
    ? ideographs.map(([char]) => char)
    : drawn.filter(([, image]) => image === blank || boxes.has(image)).map(([char]) => char)
  const area = $('.shot').getBoundingClientRect()
  return { fits: true, step: chosen, missing, shot: { width: area.width, height: area.height } }
}

/** Below this share of filled screen areas, the page is probably blank, broken, or still loading. */
export const SPARSE_LIMIT = 0.12

/** Runs inside the card page: how much of the photographed page has anything on it, from 0 to 1. */
async function placePhoto(source) {
  const target = document.querySelector('.shot img')
  target.src = source
  await target.decode()
  const columns = 24
  const rows = 16
  const cell = 20
  const canvas = document.createElement('canvas')
  canvas.width = columns * cell
  canvas.height = rows * cell
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(target, 0, 0, canvas.width, canvas.height)
  let filled = 0
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const { data } = context.getImageData(column * cell, row * cell, cell, cell)
      const low = [255, 255, 255]
      const high = [0, 0, 0]
      for (let index = 0; index < data.length; index += 1) {
        const channel = index % 4
        if (channel === 3) continue
        low[channel] = Math.min(low[channel], data[index])
        high[channel] = Math.max(high[channel], data[index])
      }
      if (high.some((value, channel) => value - low[channel] > 24)) filled += 1
    }
  }
  return filled / (columns * rows)
}

async function openBrowser() {
  let chromium
  try {
    ;({ chromium } = await import('@playwright/test'))
  } catch {
    fail('没有找到项目里的 Playwright，请先在项目目录运行 pnpm install。', 'Playwright is missing. Run pnpm install in the project folder first.')
  }
  // Every launch uses its own temporary profile, never the everyday browser profile.
  for (const channel of ['chrome', 'msedge', undefined, 'chromium']) {
    try {
      return await chromium.launch({ channel, headless: true, timeout: 30_000 })
    } catch {
      // Try the next browser that may already be installed.
    }
  }
  return fail(
    '没有找到能用的浏览器。请先安装 Google Chrome 或 Microsoft Edge，再运行一次；也可以在用户同意后运行 pnpm exec playwright install chromium（约 150 MB）。',
    'No usable browser found. Install Google Chrome or Microsoft Edge and run this again, or, with the user\'s approval, run pnpm exec playwright install chromium (about 150 MB).',
  )
}

/** The generated "building" page must be replaced before there is anything to show. */
export function hasPlaceholderHome(source) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
  return /import\s[^;]*\bBuildingPlaceholder\b/.test(code) && (/component\s*:\s*BuildingPlaceholder\b/.test(code) || /<BuildingPlaceholder\b/.test(code))
}

/** The address of this folder's own running `pnpm dev`, from the record that `pnpm dev` keeps. Read only. */
export function previewAddress(explicit, cwd, { checkAlive = isProcessAlive } = {}) {
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])$/
  if (explicit !== undefined) {
    let url
    try {
      url = new URL(explicit)
    } catch {
      fail('--url 不是有效的网址。', '--url is not a valid address.')
    }
    if (!/^https?:$/.test(url.protocol) || !local.test(url.hostname)) {
      fail('--url 只能是本机预览地址，例如 http://localhost:5173/。', '--url must be the local preview, for example http://localhost:5173/.')
    }
    return url.href
  }
  const record = readDevInstanceLock(cwd)
  // `pnpm dev` itself may be gone while the server it started still runs, so either process counts.
  const running = record && record.cwd === realpathSync(cwd) && (checkAlive(record.pid) || (record.childPid !== null && checkAlive(record.childPid)))
  if (!running) fail('预览没有开。请先在后台运行 pnpm dev，等首页能打开再出图；用别的办法开的预览，请加 --url。', 'The preview is not running. Start pnpm dev in the background, wait until the home page opens, then try again. Pass --url if you started it another way.')
  return record.url
}

const HIDE_SCROLLBARS = '*{scrollbar-width:none!important}*::-webkit-scrollbar{display:none!important}'

/** Photographs the signed-out home page in a window shaped like its place on the card. */
async function photograph(browser, { url, lang, width, height, viewportWidth }) {
  const viewport = { width: viewportWidth, height: Math.round((viewportWidth * height) / width) }
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: lang === 'zh' ? 'zh-CN' : lang, reducedMotion: 'reduce', serviceWorkers: 'block' })
  try {
    const page = await context.newPage()
    // Saving a config file restarts the preview for a few seconds, so one bad answer is not final.
    let response
    for (let attempt = 0; attempt < 4 && !response?.ok(); attempt += 1) {
      if (attempt) await page.waitForTimeout(2500)
      response = await page.goto(url, { waitUntil: 'load', timeout: 60_000 }).catch(() => null)
      if (response && response.status() < 500) break
    }
    if (!response) fail(`打不开预览 ${url}。请先在后台运行 pnpm dev，等首页能打开再出图；换过端口就加 --url。`, `Could not open the preview at ${url}. Start pnpm dev in the background and wait until the home page opens, or pass --url if it uses another port.`)
    if (!response.ok()) fail(`预览首页返回 ${response.status()}，请先修好再出图。`, `The preview home page returned ${response.status()}. Fix it before making the card.`)
    await page.addStyleTag({ content: HIDE_SCROLLBARS })
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
    await page.waitForFunction(() => {
      const seen = element => {
        const box = element.getBoundingClientRect()
        return box.width > 0 && box.height > 0 && box.top < innerHeight && box.bottom > 0
      }
      return document.fonts.status === 'loaded' &&
        [...document.images].filter(seen).every(image => image.complete) &&
        ![...document.querySelectorAll('[aria-busy="true"]')].some(seen)
    }, null, { timeout: 12_000 }).catch(() => {})
    if (await page.locator('vite-error-overlay').count()) fail('预览页面正在报错，请先修好再出图。', 'The preview shows an error. Fix it before making the card.')
    // Two identical frames in a row mean entrance effects and late content have settled.
    let previous
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const frame = await page.screenshot({ animations: 'disabled', caret: 'hide' })
      if (previous?.equals(frame)) break
      previous = frame
      await page.waitForTimeout(250)
    }
    return { image: previous, title: await page.title() }
  } finally {
    await context.close()
  }
}

const SIZE = { wide: { width: 1600, height: 900 }, tall: { width: 1080, height: 1440 } }
const VIEWPORT_WIDTH = { letter: { wide: 1131, tall: 1040 }, plain: { wide: 1060, tall: 1040 } }

/** Draws both pictures. `requests` lists anything a card page tried to load; it must stay empty. */
export async function renderCards({ browser, url, lang, layout, wish, agent, time, allowSparse = false }) {
  const requests = []
  const cards = await Promise.all(['wide', 'tall'].map(async shape => {
    const context = await browser.newContext({ viewport: SIZE[shape], deviceScaleFactor: 1, offline: true })
    try {
      await context.route('**/*', route => {
        requests.push(route.request().url())
        return route.abort()
      })
      const page = await context.newPage()
      await page.setContent(cardHtml({ shape, layout, lang, wish, agent, time }))
      const fit = await page.evaluate(fitCard, { layout, shape, steps: FIT_STEPS[layout][shape], emptyMessage: 'empty wish' })
      if (!fit.fits && fit.reason === 'facts') fail('--agent 的名字太长，请缩短。', 'The --agent name is too long. Please shorten it.')
      if (!fit.fits) fail('这句愿望太长，图上放不下。请缩成一句 60 字以内的话，给用户确认后再出图。', 'This wish is too long for the card. Shorten it to one sentence of about 25 words, let the user confirm it, then try again.')
      if (fit.missing.length) {
        fail(`这台电脑没有能显示这些字的字体：${fit.missing.slice(0, 12).join(' ')}。请先安装对应语言的字体（Linux 可装 Noto CJK 和 Noto Color Emoji），再出图。`,
          `No installed font can draw: ${fit.missing.slice(0, 12).join(' ')}. Install a font for this language (on Linux: Noto CJK and Noto Color Emoji), then try again.`)
      }
      const { image, title } = await photograph(browser, { url, lang, ...fit.shot, viewportWidth: VIEWPORT_WIDTH[layout][shape] })
      const filled = await page.evaluate(placePhoto, `data:image/png;base64,${image.toString('base64')}`)
      if (filled < SPARSE_LIMIT && !allowSparse) {
        fail(`首页截图几乎是空的（${url}）。请先打开看看是不是还没做好、报错或没加载完；页面本来就这样，再加 --allow-sparse。`,
          `The photographed home page is almost empty (${url}). Open it first: it may be unfinished, broken, or still loading. If it is meant to look like this, add --allow-sparse.`)
      }
      return { shape, title, png: await page.screenshot({ clip: { x: 0, y: 0, ...SIZE[shape] } }) }
    } finally {
      await context.close()
    }
  }))
  return { requests, wide: cards[0].png, tall: cards[1].png, title: cards[0].title }
}

const HELP = `pnpm wish:card --wish "一句愿望 / one sentence" --agent "Claude Code"

  --wish <text>        图上的愿望，先给用户确认 (The wish, confirmed by the user first)
  --wish-file <path>   从文件读愿望，适合含 $ 或引号的句子 (Read it from a file, for text with $ or quotes)
  --agent <name>       做出它的编程 Agent (The coding agent that built it)
  --lang <code>        ${LANGUAGES.join(' ')}
  --layout <name>      letter 信笺竖排，仅中文和日文 (Chinese and Japanese only) | plain 横排
  --url <address>      本机预览地址，默认自动识别 (Local preview address, detected by default)
  --check              只列出愿望、用时、Agent 给用户确认，不出图 (List wish, time, and agent to confirm; draws nothing)
  --keep-long          用户坚持用超过 60 个字的原文 (The user insists on a long wish)
  --allow-sparse       首页本来就很空，仍要出图 (The home page is meant to be nearly empty)
  --allow-contact      用户同意公开联系方式后才加 (Only after the user agrees to show contact details)
`

export function parseWishArgs(argv) {
  const args = argv[0] === '--' ? argv.slice(1) : argv
  const text = { type: 'string' }
  const flag = { type: 'boolean', default: false }
  let values
  try {
    ;({ values } = parseArgs({ args, options: {
      wish: text, 'wish-file': text, agent: text, lang: text, layout: text, url: text,
      'allow-contact': flag, 'keep-long': flag, 'allow-sparse': flag, check: flag, help: { type: 'boolean', short: 'h', default: false },
    } }))
  } catch (error) {
    fail(`参数不对：${error.message}`, 'Run pnpm wish:card --help to see the options.')
  }
  if (values.help) return { help: true }
  if ((values.wish === undefined) === (values['wish-file'] === undefined)) fail('请用 --wish 或 --wish-file 给出愿望，二选一。', 'Pass the wish with either --wish or --wish-file.')
  let raw = values.wish
  if (raw === undefined) {
    try {
      raw = readFileSync(values['wish-file'], 'utf8')
    } catch {
      fail(`读不到文件 ${values['wish-file']}。`, `Could not read ${values['wish-file']}.`)
    }
  }
  if (!/[\p{L}\p{N}]/u.test(raw)) fail('愿望是空的。', 'The wish is empty.')
  const contacts = findContacts(raw)
  if (contacts.length && !values['allow-contact']) {
    const names = { phone: ['手机号', 'a phone number'], email: ['邮箱', 'an email address'], wechat: ['微信号', 'a WeChat ID'] }
    fail(`愿望里好像有${contacts.map(kind => names[kind][0]).join('、')}，图片发出去就收不回来。请先问用户要不要删掉；用户确定要留，再加 --allow-contact。`,
      `The wish seems to contain ${contacts.map(kind => names[kind][1]).join(' and ')}. A posted picture cannot be taken back. Ask the user whether to remove it, and add --allow-contact only if they want to keep it.`)
  }
  const lang = detectLanguage(raw, values.lang)
  const layout = values.layout ?? (lang === 'zh' || lang === 'ja' ? 'letter' : 'plain')
  if (!['letter', 'plain'].includes(layout)) fail('--layout 只能是 letter 或 plain。', '--layout must be letter or plain.')
  if (layout === 'letter' && lang !== 'zh' && lang !== 'ja') fail('信笺竖排只支持中文和日文，请用 --layout plain。', 'The letter layout is for Chinese and Japanese only. Use --layout plain.')
  if (isLongWish(raw, lang) && !values['keep-long']) {
    fail('这句愿望超过 60 个字，在手机上会看不清。请先帮用户缩成一句短的，让他确认；用户坚持用原文，再加 --keep-long。',
      'This wish is over 60 characters (about 40 words) and will be hard to read on a phone. Suggest one shorter sentence and let the user confirm it. Add --keep-long only if they insist on the original.')
  }
  const agent = values.agent?.replace(/[\p{Cc}\s]+/gu, ' ').trim() || null
  if (agent && graphemes(agent).length > 40) fail('--agent 的名字太长，请缩短。', 'The --agent name is too long. Please shorten it.')
  return { wish: normalizeWish(raw, lang, layout), lang, layout, agent, url: values.url, check: values.check, allowSparse: values['allow-sparse'] }
}

export async function runWishCard(argv = process.argv.slice(2), cwd = process.cwd()) {
  const options = parseWishArgs(argv)
  if (options.help) {
    process.stdout.write(HELP)
    return
  }
  const { wish, lang, layout, agent } = options
  let home = ''
  try {
    home = readFileSync(join(cwd, 'src/routes/index.tsx'), 'utf8')
  } catch {
    // Older or customized projects may keep their home page elsewhere.
  }
  if (hasPlaceholderHome(home)) fail('首页还是「搭建中」的占位页。请先把 src/routes/index.tsx 换成真正的产品页面，再出图。', 'The home page is still the "building" placeholder. Replace src/routes/index.tsx with the real product first.')
  const url = previewAddress(options.url, cwd)
  const duration = readWishDuration(cwd)
  const time = duration === null ? null : formatDuration(duration, lang)
  const shown = [
    `愿望 / Wish: ${wish}`,
    `用时 / Time: ${time ?? '没有可靠记录，图上不显示 (no reliable record, not shown)'}`,
    `Agent: ${agent ?? '没有填，图上不显示 (not given, not shown)'}`,
  ]
  if (options.check) {
    process.stdout.write([
      '请把下面三样一起给用户确认，再去掉 --check 出图。 / Let the user confirm all three, then run again without --check.',
      ...shown, '',
    ].join('\n'))
    return
  }
  const browser = await openBrowser()
  let result
  try {
    result = await renderCards({ browser, url, lang, layout, wish, agent, time, allowSparse: options.allowSparse })
  } finally {
    // Chrome can take over ten seconds to shut down by itself, so do not wait for it.
    await Promise.race([browser.close().catch(() => {}), new Promise(resolve => setTimeout(resolve, 1000))])
  }
  if (result.requests.length) throw new Error(`The card page tried to load: ${result.requests.join(', ')}`)
  const output = join(cwd, OUTPUT_DIR)
  mkdirSync(output, { recursive: true })
  // Older projects may not list this folder in their own .gitignore.
  writeFileSync(join(output, '.gitignore'), '*\n')
  writeFileSync(join(output, 'wide.png'), result.wide)
  writeFileSync(join(output, 'tall.png'), result.tall)
  writeFileSync(join(output, 'caption.txt'), formatCaptionFile(buildCaptions({ wish, lang, agent, time }), lang))
  process.stdout.write([
    `许愿成绩单已生成 / Wish card ready: ${['wide.png', 'tall.png', 'caption.txt'].map(name => `${OUTPUT_DIR}/${name}`).join(', ')}`,
    ...shown,
    `截图来自 / Photographed: ${url} (${result.title || 'untitled'})`,
    '请先自己看一遍两张图，再交给用户，不要替用户发布。 / Look at both pictures before handing them over, and do not post them for the user.',
    '',
  ].join('\n'))
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  await runWishCard().catch(error => {
    process.stderr.write(`${error instanceof WishCardError ? error.message : error?.stack ?? error}\n`)
    process.exitCode = 1
  })
  // Playwright ends the browser it started and removes the temporary profile when this process exits.
  process.exit()
}
