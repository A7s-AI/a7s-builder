import { quoteShellPath } from './lib/cli-output.mjs'

export const PRESET_FEATURES = ['launch-assistant', 'image', 'video', 'tts', 'agent-api', 'media', 'a7s']
export const PAID_FEATURES = new Set(['commerce', 'credit-packs'])
export const ZERO_MATCH_NOTICE =
  'No matching modules inferred; generating the base app only. / 没有匹配的模块，只会生成基础应用。'

/**
 * Detects a coarse display language for human-facing CLI notices so skip/confirmation
 * messages match the user's wish language naturally.
 */
export function detectWishLanguage(brief = '') {
  const text = String(brief ?? '')
  if (/[\u3040-\u30ff]/.test(text)) return 'ja'
  if (/[\uac00-\ud7af]/.test(text)) return 'ko'
  if (/[\p{Script=Han}]/u.test(text)) return 'zh'
  if (/\b(?:ohne|bezahlen|anmeldung|monat|euro|einkaufszettel|buchen|kostenlos)\b/i.test(text)) return 'de'
  if (/\b(?:sans|inscription|abonnement|mensuel|gratuit|vendre|paiement)\b/i.test(text)) return 'fr'
  if (/\b(?:sin|registro|pagos|pago|dep[oó]sito|facturas|reservas|lista\s+de\s+tareas)\b/i.test(text)) return 'es'
  if (/\b(?:assinatura|pagamento|cart[aã]o|clube\s+de|mensal|sem\s+cadastro)\b/i.test(text)) return 'pt'
  return 'en'
}

/**
 * Formats an actionable zero-match notice in the same language as the user's wish,
 * showing an explicit `--modules` command example.
 */
export function formatZeroMatchNotice(brief = '') {
  const lang = detectWishLanguage(brief)
  if (lang === 'zh') {
    return '没有匹配的模块，只会生成基础应用。如果希望直接带上对应能力，可以用 `--modules image,commerce`（或 `--modules marketing,commerce`）显式指定。'
  }
  return 'No matching modules inferred; generating the base app only. Pass explicit modules such as `--modules image,commerce` (or `--modules marketing,commerce`) if you want built-in features.'
}

/**
 * Formats a clear notice when the user explicitly declined accounts/payments so the
 * conservative infer engine skipped `commerce` and tells them how to add it later.
 */
export function formatCommerceSkippedNotice(brief = '', target = '<dir>') {
  const cmd = `pnpm create:starter --target ${target} --add commerce`
  switch (detectWishLanguage(brief)) {
    case 'zh':
      return `按你说的，没有装账户和支付；以后要加，运行 \`${cmd}\`。`
    case 'ja':
      return `ご指定どおりアカウントと決済は入れませんでした。後で追加する場合は \`${cmd}\` を実行してください。`
    case 'ko':
      return `요청하신 대로 계정과 결제는 설치하지 않았습니다. 나중에 추가하려면 \`${cmd}\` 를 실행하세요.`
    case 'de':
      return `Wie gewünscht ohne Konten und Zahlungen erstellt. Später hinzufügen mit: \`${cmd}\``
    case 'fr':
      return `Comptes et paiements ignorés comme demandé. Pour les ajouter plus tard : \`${cmd}\``
    case 'es':
      return `Se omitieron cuentas y pagos tal como pediste. Para añadirlos después, ejecuta: \`${cmd}\``
    case 'pt':
      return `Contas e pagamentos omitidos como pedido. Para adicionar depois, execute: \`${cmd}\``
    default:
      return `Skipped accounts & payments as you asked. To add them later, run: ${cmd}`
  }
}

/**
 * Formats a single unified footer notice whenever a `--brief` scaffold finishes without
 * installing `commerce` (`none`, `declined`, or interactive `(y/N)` declined).
 * Always prints a real, copy-pasteable `--add commerce` command and never duplicates.
 */
export function formatNoCommerceFooterNotice(brief = '', target = '<dir>') {
  const cmd = `pnpm create:starter --target ${quoteShellPath(target)} --add commerce`
  switch (detectWishLanguage(brief)) {
    case 'zh':
      return `这次没有装账户和支付。需要登录或收款，运行：${cmd}`
    case 'ja':
      return `アカウントと決済はインストールしていません。ログインや決済を追加するには次を実行してください：${cmd}`
    case 'ko':
      return `계정 및 결제 모듈은 설치하지 않았습니다. 로그인이나 결제가 필요하면 다음을 실행하세요: ${cmd}`
    case 'de':
      return `Konten und Zahlungen wurden nicht installiert. Für Anmeldung oder Zahlungen später ausführen: ${cmd}`
    case 'fr':
      return `Les comptes et paiements n’ont pas été installés. Pour les ajouter plus tard, exécutez : ${cmd}`
    case 'es':
      return `No se instalaron cuentas ni pagos. Para añadir inicio de sesión o pagos, ejecuta: ${cmd}`
    case 'pt':
      return `Contas e pagamentos não foram instalados. Para adicionar login ou pagamentos depois, execute: ${cmd}`
    default:
      return `Accounts & payments were not installed. To add sign-in or payments later, run: ${cmd}`
  }
}

/**
 * Formats the single interactive TTY confirmation prompt when a wish mentions
 * commerce/account concepts without explicitly declining them. Defaults to NO `(y/N)`.
 */
export function formatCommerceQuestionPrompt(brief = '') {
  const lang = detectWishLanguage(brief)
  if (lang === 'zh') {
    return '愿望里提到了账号或收费相关内容，要不要装账户和支付模块（commerce）？(y/N) '
  }
  return 'Your wish mentions accounts, billing, or payments. Include accounts & payments (`commerce`)? (y/N) '
}

/**
 * Builds two copy-pasteable explicit `pnpm create:starter` commands for non-TTY / Agent
 * callers when commerce intent needs confirmation. The command WITH `commerce` is ALWAYS first.
 */
export function buildCommerceConfirmationCommands({
  target = '<dir>',
  baseModules = [],
  briefPath = null,
  productConfigArg = null,
  theme = null,
  design = null,
  name = null,
  includeCreditPacks = false,
} = {}) {
  const safeBase = [...new Set(baseModules.filter(m => !PAID_FEATURES.has(m)))]
  const withCommerceModules = [
    ...safeBase,
    'commerce',
    ...(includeCreditPacks ? ['credit-packs'] : []),
  ]

  const extra = []
  if (briefPath) extra.push(`--brief ${quoteShellPath(briefPath)}`)
  if (productConfigArg) extra.push(`--product-config ${quoteShellPath(productConfigArg)}`)
  if (theme) extra.push(`--theme ${quoteShellPath(theme)}`)
  if (design) extra.push(`--design ${quoteShellPath(design)}`)
  if (name) extra.push(`--name ${quoteShellPath(name)}`)
  const suffix = extra.length > 0 ? ' ' + extra.join(' ') : ''
  const quotedTarget = quoteShellPath(target)

  const withCommerce = `pnpm create:starter --target ${quotedTarget} --modules ${withCommerceModules.join(',')}${suffix}`
  const withoutCommerce =
    safeBase.length > 0
      ? `pnpm create:starter --target ${quotedTarget} --modules ${safeBase.join(',')}${suffix}`
      : briefPath
        ? `pnpm create:starter --target ${quotedTarget} --modules ""${suffix}`
        : `pnpm create:starter --target ${quotedTarget}${suffix}`

  return [withCommerce, withoutCommerce]
}

/**
 * Formats a clear non-TTY prompt telling the caller nothing was written to disk and
 * giving the two explicit commands (with `commerce` listed FIRST).
 */
export function formatCommerceConfirmationNotice({ brief = '', commands = [] } = {}) {
  const [withCommerce, withoutCommerce] = commands
  const lang = detectWishLanguage(brief)
  if (lang === 'zh') {
    return [
      '愿望里提到了账号、收费、订阅、账单或价格相关内容；为避免误装或漏装，当前未写入任何文件。请按需要直接运行下面两条命令之一：',
      `  1) 需要账户和支付（推荐含 commerce）：${withCommerce}`,
      `  2) 不需要账户和支付（仅基础/其他模块）：${withoutCommerce}`,
    ].join('\n')
  }
  return [
    'Your wish mentions accounts, payments, pricing, subscriptions, or bills; nothing was written to disk so we do not guess. Run one of these two explicit commands:',
    `  1) With accounts & payments (commerce): ${withCommerce}`,
    `  2) Without accounts & payments: ${withoutCommerce}`,
  ].join('\n')
}

function splitClauses(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split(
      /(?:[。！？!?;；,，、\n]+|\b(?:but|however|except|though|although|then|afterwards?|danach|ensuite|puis|luego|despu[eé]s|depois)\b|但是|不过|然而|除了|之后|以后|随后)/i,
    )
    .map(part => part.trim())
    .filter(Boolean)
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
    /\b(?:no|without|skip|do not|don['’]t)\s+(?:(?:add|enable|use|integrate)\s+)?(?:(?:any|new|download|export)\s+)?(?:a7s|analytics|tracking)\b/i,
    /\b(?:do not|don['’]t)\s+(?:track|measure|count)\b[^.!?;\n]{0,24}\b(?:downloads?|exports?)\b/i,
    /\b(?:keep|retain)\s+(?:(?:my|our|the)\s+)?(?:existing|current)\s+(?:analytics|tracking|selection)\b/i,
  ].some(pattern => pattern.test(brief))
}

// Explicit "No AI" guard prevents auto-selecting any AI media generation module.
function skipsAi(brief) {
  return /\b(?:no|without|skip|avoid|don['’]t\s+(?:use|add|want|include))\s+(?:any\s+)?ai(?:\s+(?:stuff|features?|tools?|models?|generation|media))?\b|(?:不(?:想要|需要|要|用|含|带)|无(?:需|须)|别用)\s*(?:任何)?\s*ai\b/i.test(
    brief,
  )
}

const speech =
  /\b(?:tts|text[ -]?to[ -]?speech|voice[ -]?overs?|narration|narrate[ds]?|narrating|(?:articles?|blogs?|texts?|posts?|notes?|docs?)\s+(?:to|into)\s+(?:a\s+)?podcasts?|(?:turn|convert|transform)\s+[^.!?;\n]{1,40}\s+into\s+(?:a\s+)?(?:podcasts?|audio)|podcast\s+(?:audio|generator|creator|maker|studio|episodes?))\b|配音|语音|旁白|朗读|(?:文章|博客|文字|文本|笔记)[^。！？；，,\n]{0,8}(?:变成?|转为?|生成|做成)[^。！？；，,\n]{0,8}(?:播客|音频)|(?:转|变|生成)播客|播客(?:生成|音频|制作)/i
const mediaFeatures = [
  [
    /\b(?:posters?|avatars?|headshots?|images?|ai\s+(?:logo|headshot|avatar|portrait)|logo\s+(?:maker|generator|creator|designer)|(?:headshot|avatar|portrait)\s+(?:generator|creator|maker|studio))\b|图片|图像|海报|头像|自拍(?:生成|转|变|做)(?:头像|肖像|写真)|logo\s*生成|标志生成|图标生成/i,
    'image',
  ],
  [/videos?|films?|短片|视频/i, 'video'],
  [speech, 'tts'],
]
// Captions can be part of a list, but never imply a voice track.
const mediaTerm = new RegExp([...mediaFeatures.map(([pattern]) => pattern.source), 'captions?|字幕'].join('|'), 'gi')
const omit =
  /(?:\b(?:no\s+need\s+for|no|without|skip|not|non|neither|don['’]t)[ -]+(?:(?:add|use|generate|include|any|a|an|online)\s+)*|(?:也\s*)?(?:不(?:想要|需要|要|用|必|带|加|含)?|无(?:需|须)?|跳过)\s*(?:任何|生成|添加|在线|线上)?\s*)$/i
const listJoin = /^[ \t]*(?:[,，、/&]|[,，]?[ \t]*(?:and|or|nor|和|或|与|及|以及))[ \t]*$/i

// Consumption-oriented video intents (watching/unlocking videos for members/students)
// must NEVER trigger the AI video generator module (`video`).
const CONSUMPTIVE_VIDEO_RE =
  /\b(?:member[ -]?only|members?[ -]?only|subscribers?[ -]?only|paid|exclusive|private|course|lesson|tutorial|training|recorded|on[ -]?demand|streaming|watch(?:ing)?|unlock(?:ing)?)\s+(?:[\w-]+\s+){0,2}videos?\b|\b(?:sell(?:ing)?\s+(?:[\w-]+\s+){0,2})?video\s+(?:courses?|lessons?|tutorials?|library|libraries|catalog|catalogue|archive|club|membership|hosting|streaming|playback|player|lectures?)\b|\b(?:watch|stream|unlock)\s+(?:[\w-]+\s+){0,2}videos?\b|(?:会员(?:专属|专享|可见|看)?|付费(?:看|观看|解锁)?|卖课|卖|售卖|出售|课程|教学|录播|点播|观看|解锁|在线看)\s*(?:视频课(?:程)?|看视频|视频|课程视频)|视频(?:课(?:程)?|教程|合集|专栏|库|会员|点播|观看)/i

// Explicit video creation / AI generation or direct media-asset intents that map to `video`.
const GENERATIVE_VIDEO_RE =
  /\b(?:generate|generating|create|creating|make|making|render|rendering|produce|producing|edit|editing|export|exporting|download|downloading|narrate|narrated|narrating|captioned|ai|text[ -]?to[ -]?video|image[ -]?to[ -]?video|promo|launch|15[ -]?second)\s+(?:[\w-]+\s+){0,4}(?:videos?(?!\s+(?:site|website|platform|portal|hub|community|app|product|courses?|lessons?|tutorials?|library|libraries)\b)|films?|clips?)\b|\b(?:video|film)\s+(?:generator|generation|creator|maker|editor|studio|renderer|synthesis|tool|clips?)\b|\bfilms?\b|(?:生成|制作|合成|渲染|剪辑|输出|产出|下载|做一条|做一段|自动做|AI|新|旧|已有)\s*(?:[\u4e00-\u9fff0-9a-zA-Z-]{0,12})?(?:视频(?!网站|平台|社区|站点|产品|应用|门户|课|教程|合集|专栏|库|会员|点播|观看)|短片)|短片|(?:视频|短片)\s*(?:生成(?:器)?|制作|合成|剪辑|工具|工作台)|(?:配音|字幕|旁白)\s*(?:的)?\s*视频|视频\s*(?:的)?\s*(?:配音|字幕|旁白)/i

// Broad/ambiguous video-site wishes where it is unclear whether the user wants
// member video hosting (`commerce`) or AI video generation (`video`).
const AMBIGUOUS_VIDEO_RE =
  /\b(?:video\s+(?:site|website|platform|portal|hub|community|app|product)|videos?\s+for\s+(?:my|our|the)\s+(?:community|site|app|users))\b|^\s*(?:videos?|视频)\s*$|视频(?:网站|平台|社区|站点|产品|应用|门户)/i

const VIDEO_MENTION_RE = /\b(?:videos?|films?)\b|短片|视频/i

function stripVideoTerms(text) {
  return text.replace(/\b(?:videos?|films?)\b|短片|视频/gi, ' ')
}

function requestedMedia(brief) {
  let end = 0
  let omitted = false
  let downloading = false
  return brief.replace(mediaTerm, (term, offset) => {
    const gap = brief.slice(end, offset)
    end = offset + term.length
    const linked = listJoin.test(gap) && !/^narrate$/i.test(term)
    omitted = omit.test(gap) || (linked && omitted)
    const clause = gap.split(/[.!?;,。！？；，\n]|\b(?:but|then)\b|但|然后/i).at(-1)
    const sameObject = linked || /^\s*(?:with|的)?\s*$/i.test(gap)
    downloading = /\bdownload\b|下载/i.test(clause) || (sameObject && downloading)
    return omitted || (downloading && speech.test(term)) ? ' ' : term
  })
}

// Non-commerce email/newsletter forms are stripped before commerce mention detection so
// "email signup form" and "newsletter signup" do not trigger an account/payment prompt.
const EMAIL_FORM_ONLY_RE = /\b(?:email|newsletter|waitlist|mailing\s+list)\s+sign[ -]?ups?(?:\s+forms?)?\b/gi

// 8-language clause-level negation / rejection markers.
// Note: Chinese `不限` ("unlimited", e.g. 不限次数的包月健身课) is a positive quantifier, NOT a refusal.
const CLAUSE_NEGATION_RE =
  /\b(?:no\s+need(?:\s+for)?|nobody\s+(?:should|needs?\s+to|has\s+to)|no|not|n['’]t|don['’]t|doesn['’]t|didn['’]t|won['’]t|can['’]t|cannot|shouldn['’]t|should\s+not|without|never|zero|hate|skip|avoid|decline|refuse|free\s+forever)\b|(?:暂时不(?:考虑|接|做|收|要)?|先不(?:接|做|收|加|要)?|千万别|不(?!限)(?:对外|向用户|涉及|支持|想让|想要|需要|打算|要求|允许|考虑|要|用|必|想|做|加|含|提供|收|带|卖)?|没(?:有|做)?|无(?:需|须)?|别(?:让|做|加|接|要)?|免(?:注册|登录|费)?|跳过|拒绝|谢绝|讨厌)|なし(?:で)?|不要|いらない|しない|無し|없이|없음|불필요|\b(?:ohne|kein|keine|keinen|keiner|nicht|niemals|sans|aucun|aucune|pas\s+de|jamais|sin|ning[uú]n|ninguna|nunca|sem|nenhum|nenhuma|n[aã]o)\b/i

// Phrases asserting that the product is NOT free (e.g. "Not free: customers pay $5") are positive
// monetization mentions and must NEVER be treated as declining commerce.
const NOT_FREE_RE =
  /\b(?:not|isn['’]t|is\s+not|aren['’]t|are\s+not|no\s+longer)\s+free\b|不免费|不是免费的?|并非免费/i

// Broad 8-language commerce/account vocabulary for the three-state classifier:
// - Not mentioned at all -> 'none' (direct scaffold, no commerce)
// - Mentioned ONLY in negated/refusal clauses -> 'declined' (skip commerce + clear notice)
// - Mentioned in ANY unnegated clause -> 'ask' (never guess; prompt on TTY or print 2 commands on non-TTY)
const COMMERCE_MENTION_RE =
  /\b(?:login|log\s*in|sign[ -]?in|sign[ -]?ups?|register(?:ing|ed)?|registration|accounts?|members?|memberships?|subscriptions?|subscrib(?:e|ing|er)|pay(?:ing|s|ment|ments|wall)?|paid|billing|bills?|invoices?|checkout|charge|charging|pric(?:e|es|ing)|cost|fee|fees|tip|tips|tipping|donate|donations?|deposits?|sell(?:ing)?|purchas(?:e|es|ing)|prepaid|wallet|top[ -]?ups?|credits?|credit\s+packs?|refunds?|in[ -]?app\s+purchases?|trial\s+(?:class|lesson|session)s?|class\s+packs?|lesson\s+(?:booking|packs?)|bookings?|reservations?|rent|dues)\b|(?:[$€£¥₩]\s*\d+|\d+\s*(?:usd|eur|euro|euros|gbp|dollars?|bucks|rmb|cny|元|块|円|원))|登录|登陆|注册|账号|账户|会员|订阅|付费|收费|收款|收钱|支付|付款|结账|买断|包月|包年|月付|年付|打赏|定金|订金|押金|充值|积分(?:包)?|账单|发票|退款|课包|课时(?:包)?|次卡|月卡|季卡|年卡|试听课|约(?:试听课?|课|排课)|排课|预约|买(?:课|会员|套餐|单)|卖(?:视频课|课程|课|东西|商品|会员|服务)|售卖|出售|价格|价钱|单次付费|按次收费|按次付费|内购|付费墙|会員登録|会員|ログイン|決済|月額|年額|課金|有料|支払い|請求書|購読|サブスク|購入|회원가입|회원|로그인|결제|구독|유료|충전|청구서|구매|\b(?:anmeldung|anmelden|registrier(?:en|ung)|bezahl(?:en|ung)|zahlung|karte|abo|abonnement|mitglied(?:schaft)?|rechnung(?:en)?|kauf(?:en)?|preis(?:e)?|euro|euros|inscription|inscrire|connexion|compte|paiement|payer|vendre|vente|facture(?:s)?|tarif(?:s)?|prix|acheter|achat|registro|registrar(?:se)?|iniciar\s+sesi[oó]n|cuenta|pago|pagos|pagar|dep[oó]sito|suscripci[oó]n|factura(?:s)?|precio(?:s)?|comprar|vender|cadastro|cadastrar|conta|assinatura|pagamento|cart[aã]o|fatura(?:s)?|pre[cç]o)\b/i

// Phrases like "free trial" / "免费试用" / "kostenlos testen" introduce a trial before
// a paid tier and are NOT a refusal of payments.
const FREE_TRIAL_INTRO_RE =
  /\b(?:free\s+trial|kostenlos\s+testen|essai\s+gratuit|prueba\s+gratuita|teste\s+gr[aá]tis)\b|免费试用|免费体验|無料体験|무료\s*체험/i

// 8-language explicit in-person / offline settlement markers (no online checkout needed).
const OFFLINE_PAYMENT_RE =
  /到店(?:付款|支付|结账|结算|付费|收款|付钱|交钱|再付)|线下(?:付款|支付|结账|结算|付费|收款|交易)|现场(?:付款|支付|结账|结算|付费|收款)|门店(?:付款|支付|结账)|当面(?:付款|支付|结算)|货到付款|现金(?:付款|支付|结账)|現地(?:決済|支払い)|来店(?:時)?(?:払い|決済)|현장\s*결제|방문\s*결제|\b(?:pay(?:ing|ment|s)?\s+(?:in\s+person|at\s+(?:the\s+)?(?:store|shop|salon|clinic|venue|desk|counter|front\s+desk)|on\s+(?:arrival|site|delivery)|offline|cash)|cash\s+(?:only|on\s+(?:arrival|delivery))|in[ -]person\s+payment|offline\s+payment|vor\s+Ort\s+bezahlen|Barzahlung\s+vor\s+Ort|paiement\s+sur\s+place|payer\s+sur\s+place|pago\s+en\s+(?:tienda|persona|el\s+local)|pagar\s+en\s+(?:tienda|persona)|pagamento\s+(?:presencial|na\s+loja|no\s+local))\b/i

// Pure booking/appointment phrasing (without online payment/account keywords).
const BOOKING_ONLY_MENTION_RE =
  /预约|约时间|约号|排班|排期|挂号|予約|예약|\b(?:bookings?|reservations?|appointments?|termin(?:e|buchung)?|r[eé]servations?|rendez[- ]vous|citas?|reservas?|agendamentos?)\b/i

// Strong online commerce or account terms that must still prompt for commerce even when
// offline settlement is mentioned elsewhere (e.g., deposits, class packs, login accounts).
const STRONG_ONLINE_COMMERCE_RE =
  /\b(?:login|log\s*in|sign[ -]?in|sign[ -]?ups?|register(?:ing|ed)?|registration|accounts?|members?|memberships?|subscriptions?|subscrib(?:e|ing|er)|paywall|billing|bills?|invoices?|checkout|deposits?|prepaid|wallet|top[ -]?ups?|credits?|credit\s+packs?|class\s+packs?|lesson\s+packs?|in[ -]?app\s+purchases?|donate|donations?|tip|tips|tipping|online\s+pay(?:ment|ing)?)\b|(?:[$€£¥₩]\s*\d+|\d+\s*(?:usd|eur|euro|euros|gbp|dollars?|bucks|rmb|cny|元|块|円|원))|登录|登陆|注册|账号|账户|会员|订阅|在线(?:付|支付|收款|结账)|线上(?:付|支付|收款|结账)|买断|包月|包年|月付|年付|打赏|定金|订金|押金|充值|积分(?:包)?|账单|发票|课包|课时(?:包)?|次卡|月卡|季卡|年卡|试听课|买(?:课|会员|套餐|单)|卖(?:视频课|课程|课|东西|商品|会员|服务)|售卖|出售|按次收费|按次付费|内购|付费墙|会員登録|ログイン|月額|年額|サブスク|회원가입|로그인|구독|충전|\b(?:anmeldung|anmelden|registrier(?:en|ung)|abo|abonnement|mitglied(?:schaft)?|rechnung(?:en)?|inscription|inscrire|connexion|compte|facture(?:s)?|registro|registrar(?:se)?|iniciar\s+sesi[oó]n|cuenta|dep[oó]sito|suscripci[oó]n|factura(?:s)?|cadastro|cadastrar|conta|assinatura|fatura(?:s)?)\b/i

/**
 * Three-state clause-level commerce classifier:
 * - 'none': wish never mentions online accounts/payments (including in-person-only bookings).
 * - 'declined': wish explicitly declines accounts/payments and has no unnegated commerce clause.
 * - 'ask': wish mentions commerce/account terms in an unnegated clause (never guesses!).
 */
export function analyzeCommerceIntent(brief) {
  const clauses = splitClauses(brief)
  const hasOfflinePayment = OFFLINE_PAYMENT_RE.test(brief)
  let hasUnnegatedMention = false
  let hasNegatedRefusal = false

  for (const clause of clauses) {
    const cleaned = clause.replace(EMAIL_FORM_ONLY_RE, ' ').trim()
    if (!cleaned) continue
    if (NOT_FREE_RE.test(cleaned)) {
      hasUnnegatedMention = true
      continue
    }
    const isStrongOnline = STRONG_ONLINE_COMMERCE_RE.test(cleaned)
    if (!isStrongOnline && OFFLINE_PAYMENT_RE.test(cleaned)) {
      continue
    }
    if (hasOfflinePayment && !isStrongOnline && BOOKING_ONLY_MENTION_RE.test(cleaned)) {
      continue
    }
    if (!COMMERCE_MENTION_RE.test(cleaned)) continue

    // A "free trial" clause ("免费试用 7 天" / "Free trial" / "Kostenlos testen") is not a refusal.
    const isTrialClause = FREE_TRIAL_INTRO_RE.test(cleaned)
    const strippedTrial = isTrialClause ? cleaned.replace(FREE_TRIAL_INTRO_RE, ' ') : cleaned
    const hasNegation = CLAUSE_NEGATION_RE.test(strippedTrial)

    if (hasNegation) {
      hasNegatedRefusal = true
    } else {
      hasUnnegatedMention = true
    }
  }

  if (hasUnnegatedMention) {
    return { decision: 'ask', wantsCommerce: false, declinedCommerce: false }
  }
  if (hasNegatedRefusal) {
    return { decision: 'declined', wantsCommerce: false, declinedCommerce: true }
  }
  return { decision: 'none', wantsCommerce: false, declinedCommerce: false }
}

function wantsCreditPacks(brief) {
  for (const clause of splitClauses(brief)) {
    if (!/credit packs?|积分包/i.test(clause)) continue
    if (CLAUSE_NEGATION_RE.test(clause)) continue
    return true
  }
  return false
}

function wantsMarketing(brief) {
  for (const clause of splitClauses(brief)) {
    if (
      !/(?:官网(?:落地页)?|落地页|着陆页|营销(?:页|外壳|站点)?|定价页|价格页|博客|更新日志|候补名单|等待名单|邮件订阅|\b(?:landing\s+page|pricing\s+page|marketing\s+(?:site|shell|pages?)|blog|changelog|waitlist|newsletter)\b)/i.test(
        clause,
      )
    ) {
      continue
    }
    if (CLAUSE_NEGATION_RE.test(clause)) continue
    return true
  }
  return false
}

function wantsSandbox(brief) {
  const termsRe =
    /(?:代码沙箱|容器沙箱|python\s*沙箱|沙箱|代码执行|代码解释器|隔离执行|(?:运行|执行)\s*(?:python|javascript|typescript|代码)|\b(?:code\s+sandbox|container\s+sandbox|python\s+sandbox|sandbox|code\s+interpreter|code\s+execution|container\s+execution|isolated\s+execution|(?:run|execute)\s+(?:python|code|scripts?))\b)/i
  for (const clause of splitClauses(brief)) {
    if (!termsRe.test(clause)) continue
    if (CLAUSE_NEGATION_RE.test(clause)) continue
    return true
  }
  return false
}

/**
 * Infers preferred color mode from a natural-language wish/brief.
 * Returns 'dark' | 'light' | null (null means keep default 'system').
 */
export function inferColorMode(brief) {
  if (typeof brief !== 'string' || !brief.trim()) return null
  const skipDark = /(?:不(?:要|用)|非)\s*(?:暗色|深色|暗黑|黑夜)|\b(?:no|not|without)\s+dark(?:\s+mode|\s+theme)?\b/i
  const wantsDark = /(?:暗色(?:模式|主题|风)?|深色(?:模式|主题|风)?|暗黑(?:模式|主题|风)?|黑夜模式|\bdark(?:\s+mode|\s+theme)?\b)/i
  if (wantsDark.test(brief) && !skipDark.test(brief)) return 'dark'

  const skipLight = /(?:不(?:要|用)|非)\s*(?:浅色|亮色|日间)|\b(?:no|not|without)\s+light(?:\s+mode|\s+theme)?\b/i
  const wantsLight = /(?:浅色(?:模式|主题|风)?|亮色(?:模式|主题|风)?|日间模式|\blight(?:\s+mode|\s+theme)?\b)/i
  if (wantsLight.test(brief) && !skipLight.test(brief)) return 'light'
  return null
}

export function formatAmbiguityNotice(ambiguities) {
  if (!Array.isArray(ambiguities) || ambiguities.length === 0) return ''
  const lines = []
  for (const item of ambiguities) {
    lines.push(`歧义提示 (${item.topic}): ${item.reason}`)
    for (const option of item.options) {
      lines.push(`  - ${option.label}: ${option.flag}`)
    }
  }
  return lines.join('\n')
}

/**
 * Infers A7s Builder modules from a product brief/wish using a strict three-state
 * commerce policy (`none` / `declined` / `ask`) so `--brief` never guesses commerce:
 * - `none`: no commerce/account terms -> direct scaffold
 * - `declined`: explicit refusal -> skip commerce with clear add-later command
 * - `ask`: commerce/account terms mentioned -> prompt on TTY, or stop without writing
 *   on non-TTY and print two copy-pasteable explicit commands (`commerce` first).
 */
export function inferWithDiagnostics(brief, { target = '<dir>' } = {}) {
  const analyticsAllowed = !skipsAnalytics(brief)
  const explicitAnalytics =
    analyticsAllowed &&
    [
      /\b(?:a7s|analytics|user\s+behavior|behavior\s+analytics)\b/i,
      /(?:接入|启用|加|要|看)\s*(?:统计|网站分析)|(?:访问|下载|导出|转化)\s*(?:统计|分析)|用户行为|行为分析/,
      /(?:^|[。！？；，、\n])\s*统计\s*(?=$|[。！？；，、\n])/,
    ].some(pattern => pattern.test(brief))
  const measureDownloads = analyticsAllowed && wantsDownloadMeasurement(brief)
  const rawMedia = requestedMedia(brief)
  const hasExplicitLaunch = /launch assistant|发布助手|リリースアシスタント|출시 도우미|出시 도우미/i.test(brief)

  const ambiguities = []
  let media = rawMedia
  if (VIDEO_MENTION_RE.test(rawMedia)) {
    const isConsumptive = CONSUMPTIVE_VIDEO_RE.test(brief)
    const isGenerative =
      hasExplicitLaunch ||
      GENERATIVE_VIDEO_RE.test(brief) ||
      (/posters?|avatars?|images?|图片|图像|海报|头像/i.test(rawMedia) && speech.test(rawMedia))
    if (isConsumptive && !isGenerative) {
      media = stripVideoTerms(rawMedia)
    } else if (!isGenerative && AMBIGUOUS_VIDEO_RE.test(brief)) {
      media = stripVideoTerms(rawMedia)
      ambiguities.push({
        topic: 'video',
        reason:
          'Wish mentions videos without specifying whether users watch/unlock videos or generate AI videos. / 愿望提到视频，但未明确是会员看视频还是 AI 生成视频，请按实际场景显式指定模块：',
        options: [
          {
            label: '会员看视频 / 课程内容站 (Member/course video playback)',
            flag: '--modules commerce,marketing',
            modules: ['commerce', 'marketing'],
          },
          {
            label: 'AI 视频生成工具 (AI video generator)',
            flag: '--modules video',
            modules: ['video'],
          },
        ],
      })
    }
  }

  const aiSkipped = skipsAi(brief)
  const inferred = aiSkipped
    ? []
    : mediaFeatures.filter(([pattern]) => pattern.test(media)).map(([, feature]) => feature)

  for (const [pattern, feature] of [
    [/agent api|agent 接口/i, 'agent-api'],
    [/real media|live generation|真实生成|真实媒体/i, 'media'],
  ]) {
    if (aiSkipped && feature === 'media') continue
    if (pattern.test(brief)) inferred.push(feature)
  }

  const commerceIntent = analyzeCommerceIntent(brief)
  const includeCreditPacks = wantsCreditPacks(brief)
  if (wantsMarketing(brief)) inferred.push('marketing')
  if (wantsSandbox(brief)) inferred.push('sandbox')
  if (explicitAnalytics || measureDownloads) inferred.push('a7s')

  const skippedNotices = []
  if (commerceIntent.decision === 'declined') {
    skippedNotices.push(formatCommerceSkippedNotice(brief, target))
  }

  const hasLaunchCombo =
    !aiSkipped && inferred.includes('image') && inferred.includes('video') && inferred.includes('tts')

  let modules
  if ((hasExplicitLaunch && !aiSkipped) || hasLaunchCombo) {
    const core = explicitAnalytics ? PRESET_FEATURES : ['launch-assistant']
    modules = [
      ...new Set([
        ...core,
        ...inferred.filter(
          feature =>
            feature === 'a7s' ||
            feature === 'media' ||
            feature === 'marketing' ||
            feature === 'sandbox' ||
            feature === 'agent-api' ||
            PAID_FEATURES.has(feature),
        ),
      ]),
    ]
  } else {
    modules = [...new Set(inferred)]
  }

  const suggestedCommands =
    commerceIntent.decision === 'ask'
      ? buildCommerceConfirmationCommands({ target, baseModules: modules, includeCreditPacks })
      : []

  return {
    modules,
    commerceDecision: commerceIntent.decision,
    needsConfirmation: commerceIntent.decision === 'ask',
    includeCreditPacks,
    suggestedCommands,
    ambiguities,
    skippedNotices,
  }
}

/**
 * Infers non-commerce A7s Builder modules from a product brief/wish.
 * Commerce decisions require explicit confirmation (`inferWithDiagnostics(brief).commerceDecision === 'ask'`).
 */
export function infer(brief) {
  return inferWithDiagnostics(brief).modules
}
