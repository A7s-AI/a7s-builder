export const locales = {
  en: ['English', 'en', 'en_US', 'EN'],
  zh: ['简体中文', 'zh-CN', 'zh_CN', '中文'],
  ja: ['日本語', 'ja', 'ja_JP', 'JA'],
  ko: ['한국어', 'ko', 'ko_KR', 'KO'],
  de: ['Deutsch', 'de', 'de_DE', 'DE'],
  es: ['Español', 'es', 'es_ES', 'ES'],
  fr: ['Français', 'fr', 'fr_FR', 'FR'],
  pt: ['Português', 'pt', 'pt_BR', 'PT'],
}

export const root = 'https://builder.a7s.ai'
export const homePath = lang => (lang === 'en' ? '/' : `/${lang}/`)
export const startDocUrl = `${root}/start.md`
export const repo = 'https://github.com/A7s-AI/a7s-builder'
export const raphaelUrl = 'https://raphael.app/'
export const contactEmail = 'builder@a7s.ai'

export const localeKey = token => {
  const key = (token ?? '').trim().toLowerCase().split(/[-_]/)[0]
  return Object.hasOwn(locales, key) ? key : undefined
}

export function language(header = '') {
  return (header || '').split(',').map(pair => {
    const [name, q = '1'] = pair.split(/;\s*q=/i)
    return [localeKey(name), Number(q)]
  }).filter(([key, q]) => key && q > 0 && q <= 1)
    .sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'en'
}
