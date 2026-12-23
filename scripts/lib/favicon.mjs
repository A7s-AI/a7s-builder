// Zero-purple curated palette tokens matching template/src/theme.ts
const FAVICON_PALETTES = {
  vercel: {
    light: { bg: '#171717', fg: '#ffffff', ring: '#2e2e2e' },
    dark: { bg: '#f0f2f4', fg: '#0a0a0b', ring: '#d4d8dd' },
  },
  apple: {
    light: { bg: '#0071e3', fg: '#ffffff', ring: '#1f85eb' },
    dark: { bg: '#2997ff', fg: '#00152b', ring: '#5cb0ff' },
  },
  claude: {
    light: { bg: '#b85635', fg: '#ffffff', ring: '#cf6d4b' },
    dark: { bg: '#d97757', fg: '#141413', ring: '#e49276' },
  },
  airbnb: {
    light: { bg: '#e00b41', fg: '#ffffff', ring: '#ef2f60' },
    dark: { bg: '#e21448', fg: '#ffffff', ring: '#f03e6b' },
  },
  supabase: {
    light: { bg: '#10b981', fg: '#071510', ring: '#28cc95' },
    dark: { bg: '#3ecf8e', fg: '#0a1712', ring: '#62daa4' },
  },
  wise: {
    light: { bg: '#163300', fg: '#9fe870', ring: '#244d06' },
    dark: { bg: '#9fe870', fg: '#0e1a0a', ring: '#b8f092' },
  },
  ibm: {
    light: { bg: '#0f62fe', fg: '#ffffff', ring: '#347bff' },
    dark: { bg: '#4589ff', fg: '#0a0f1a', ring: '#6aa1ff' },
  },
  clickhouse: {
    light: { bg: '#141414', fg: '#faff69', ring: '#2b2b2b' },
    dark: { bg: '#faff69', fg: '#0a0a0a', ring: '#e8ee52' },
  },
  posthog: {
    light: { bg: '#f7a501', fg: '#23251d', ring: '#d99000' },
    dark: { bg: '#f7a501', fg: '#1a1c15', ring: '#ffbb33' },
  },
  resend: {
    light: { bg: '#0e0f12', fg: '#ffffff', ring: '#26282e' },
    dark: { bg: '#fcfdff', fg: '#000000', ring: '#d8dde6' },
  },
  'editorial-paper': {
    light: { bg: '#8f2429', fg: '#faf8f3', ring: '#a83439' },
    dark: { bg: '#c94a4e', fg: '#141311', ring: '#d8666a' },
  },
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/**
 * Extracts a safe single-character brand mark supporting Latin and CJK scripts.
 */
export function extractFaviconGlyph(name) {
  const cleaned = typeof name === 'string' ? name.replace(/[\x00-\x1f\x7f]/g, '').trim() : ''
  const chars = Array.from(cleaned)
  const glyph = chars.find(ch => /[\p{L}\p{N}]/u.test(ch)) ?? chars[0] ?? 'A'
  return /[a-z]/i.test(glyph) ? glyph.toUpperCase() : glyph
}

/**
 * Renders a minimal, Apple-grade rounded-squircle SVG favicon derived from
 * the product name and active zero-purple design preset.
 */
export function renderFaviconSvg({ name = 'Launch Studio', preset = 'vercel', colorMode = 'system' } = {}) {
  const palette = FAVICON_PALETTES[preset] ?? FAVICON_PALETTES.vercel
  const polarity = colorMode === 'dark' ? 'dark' : 'light'
  const colors = palette[polarity]
  const glyph = extractFaviconGlyph(name)
  const isCjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(glyph)
  const fontSize = isCjk ? 16 : 18
  const y = isCjk ? 21.5 : 22

  const label = typeof name === 'string' && name.trim() ? name.trim() : 'Launch Studio'

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">',
    `  <title>${escapeXml(label)}</title>`,
    `  <rect x="1" y="1" width="30" height="30" rx="8" fill="${colors.bg}" stroke="${colors.ring}" stroke-width="1"/>`,
    `  <text x="16" y="${y}" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', sans-serif" font-size="${fontSize}" font-weight="600" fill="${colors.fg}">${escapeXml(glyph)}</text>`,
    '</svg>',
    '',
  ].join('\n')
}
