import { isAbsolute, relative } from 'node:path'

export function quoteShellPath(value) {
  const raw = String(value ?? '')
  if (!raw) return '""'
  if (/^[A-Za-z0-9_./:@+-]+$/.test(raw)) return raw
  return `"${raw.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

export function formatDisplayTarget(target, cwd = process.cwd()) {
  if (!target) return '.'
  if (!isAbsolute(target)) return target
  const rel = relative(cwd, target)
  if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return `./${rel}`
  return target
}

/**
 * Formats a concise, human-friendly summary of what was created and the exact 3 commands
 * to run next. Written to stderr so stdout remains strict machine-parseable JSON.
 */
export function formatCreateSummary({
  target,
  productName,
  modules = [],
  preset,
  isAdditive = false,
  written = 0,
  kept = 0,
  createdDevVars = false,
  installRegistry = null,
  cwd = process.cwd(),
}) {
  const displayTarget = formatDisplayTarget(target, cwd)
  const moduleSummary = preset
    ? `${preset} (${modules.join(', ')})`
    : modules.length > 0
      ? modules.join(', ')
      : '基础应用 (base)'
  const actionLabel = isAdditive ? '已更新项目' : '已创建项目'
  const lines = [
    '',
    `${actionLabel}：${productName} (${displayTarget})`,
    `已安装模块：${moduleSummary}（写入 ${written} 个文件${kept > 0 ? `，保留已有 ${kept} 个文件` : ''}${createdDevVars ? '，已自动生成本地 .dev.vars' : ''}）`,
    '',
    '接下来按顺序完成首稿并启动本地预览 (Next steps):',
    `  cd ${quoteShellPath(displayTarget)}`,
    ...(installRegistry
      ? [
          `  pnpm install --frozen-lockfile --registry=${installRegistry}`,
          '  # 国内下载更快。用的是同一份锁文件，每个包照样核对校验值；不想用就去掉 --registry 参数。',
          '  # (Faster in mainland China. Same lockfile, and every package is still checked against it. Remove --registry to opt out.)',
        ]
      : ['  pnpm install --frozen-lockfile']),
    '  # 先把 src/routes/index.tsx 换成你的产品界面，再跑首稿自检 (Replace src/routes/index.tsx first):',
    '  pnpm run first-draft:check',
    '  pnpm dev',
    '',
  ]
  return lines.join('\n')
}

/**
 * Formats a concise human-readable dry-run (`--plan`) summary, explicitly listing every
 * existing file that would be overwritten.
 */
export function formatPlanSummary({
  target,
  wouldWrite = 0,
  wouldOverwrite = [],
  kept = 0,
  undecidedName,
  cwd = process.cwd(),
}) {
  const displayTarget = formatDisplayTarget(target, cwd)
  const newFiles = Math.max(0, wouldWrite - wouldOverwrite.length)
  const lines = [
    '',
    `预览计划 (--plan)：${displayTarget}`,
    `预计新增 ${newFiles} 个文件，改写 ${wouldOverwrite.length} 个已有文件，保留 ${kept} 个已有文件（未写入磁盘）。`,
  ]
  if (undecidedName) {
    lines.push(`项目名 ${undecidedName} 的后缀在正式生成时才随机产生，用 --name 可以自己定。(The suffix is drawn when the project is created. Use --name to choose the name.)`)
  }
  if (wouldOverwrite.length > 0) {
    lines.push('以下已有文件将被改写 (Existing files that would be overwritten):')
    for (const file of wouldOverwrite) {
      lines.push(`  - ${file}`)
    }
  }
  lines.push('')
  return lines.join('\n')
}
