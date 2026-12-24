// The checkout is either a Git clone or the archive from builder.a7s.ai, which carries a small marker file instead of `.git`.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const DOWNLOADS = 'https://builder.a7s.ai/download'

export function readReleaseMarker(root) {
  try {
    const marker = JSON.parse(readFileSync(join(root, 'a7s-release.json'), 'utf8'))
    return /^[a-f0-9]{40}$/.test(marker?.commit) ? marker : null
  } catch {
    return null
  }
}

/** Digest of the file names that new projects are built from. */
export function sourceListDigest(paths) {
  const names = paths.filter(path => /^(?:template|modules)\//.test(path)).sort()
  return createHash('sha256').update(names.join('\n')).digest('hex')
}

function listFiles(directory, prefix) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = prefix + entry.name
    if (['node_modules', '.DS_Store', '.cloudflare', '.tanstack', 'dist'].includes(entry.name)) return []
    return entry.isDirectory() ? listFiles(join(directory, entry.name), path + '/') : [path]
  })
}

// Unpacking over an older folder replaces its files but leaves behind the ones that no longer exist,
// and those would end up in the new project. Never delete anything here: the folder belongs to the user.
export function assertUnmixedSource(root) {
  const marker = readReleaseMarker(root)
  if (!marker) return
  const samples = Object.keys(marker.samples ?? {}).flatMap(name => [`template/public/sample/${name}`, `template/public/sample/${name}.download`])
  const files = ['template', 'modules'].flatMap(name => listFiles(join(root, name), name + '/')).filter(path => !samples.includes(path))
  if (!existsSync(join(root, '.git')) && sourceListDigest(files) === marker.files) return
  throw new Error('这个 a7s-builder 文件夹里混着另一个版本的文件：压缩包解到了旧文件夹上。请把它改名（例如 a7s-builder-old），再重跑下载命令。你的项目不受影响。' +
    `（This a7s-builder folder mixes files from two versions, because the download was unpacked over an older folder. Rename it, for example to a7s-builder-old, and run the download command again. Your projects are not affected. Folder: ${root}）`)
}

// Read the marker first: an unpacked archive may sit inside someone else's Git repository.
export function sourceRevision(root) {
  const marker = readReleaseMarker(root)
  if (marker) return marker.commit
  try { return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() }
  catch { return 'archive' }
}

// curl follows the user's proxy settings, which fetch() in Node does not.
function download(url, file) {
  execFileSync('curl', ['-fL', '--connect-timeout', '15', '-m', '300', '--retry', '1', '-o', file, url], { stdio: ['ignore', 'ignore', 'inherit'] })
}

// The address follows the content, not the version, so an archive keeps working after the next release.
export function sampleUrl(name, sha256) {
  return `${DOWNLOADS}/samples/${sha256.slice(0, 16)}/${name}`
}

/** Large samples are left out of the archive. Returns the ones that are neither here nor downloadable by name. */
export function missingLargeSamples(root, names) {
  const samples = readReleaseMarker(root)?.samples ?? {}
  return names.filter(name => Object.hasOwn(samples, name) && !existsSync(join(root, 'template/public/sample', name)))
}

export function downloadLargeSamples(root, names, { fetchFile = download } = {}) {
  const { samples } = readReleaseMarker(root)
  for (const name of names) {
    const url = sampleUrl(name, samples[name])
    const file = join(root, 'template/public/sample', name)
    const partial = file + '.download'
    process.stderr.write(`Downloading sample ${name} / 正在下载示例文件 ${name}\n`)
    try {
      fetchFile(url, partial)
      if (createHash('sha256').update(readFileSync(partial)).digest('hex') !== samples[name]) throw new Error('checksum mismatch')
      renameSync(partial, file)
    } catch (error) {
      rmSync(partial, { force: true })
      throw new Error(`示例文件 ${name} 下载失败，请重跑同一条命令；仍不行就改用 git clone。` +
        `（Could not download ${url}: ${error.message.split('\n')[0]}. Run the same command again, or use git clone instead.）`)
    }
  }
}
