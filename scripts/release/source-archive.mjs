// Builds the source archive that builder.a7s.ai offers next to `git clone`.
// Everything is read from one commit, never from the working tree, so the same tag always gives the same bytes.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { sourceListDigest } from '../lib/release-source.mjs'

export const ARCHIVE_DIRECTORY = 'a7s-builder'
export const RELEASE_MARKER = 'a7s-release.json'
const SAMPLES = 'template/public/sample/'
// Only the video and launch-assistant features copy these. The generator downloads them when it needs them.
export const LARGE_SAMPLES = ['launch-film.mp4', 'launch-film-no-music.mp4', 'launch-kit.zip']

// Not needed to create, extend or upgrade a project.
function leftOut(path) {
  return path.startsWith('website/') || path.startsWith('docs/') || path.startsWith('.github/') || path.startsWith('.changesets/') ||
    path.startsWith('scripts/fixtures/') || /^scripts\/.+\.(?:test|integration)\.mjs$/.test(path) ||
    LARGE_SAMPLES.some(name => path === SAMPLES + name)
}

function git(root, args, input) {
  return execFileSync('git', ['-C', root, '--no-replace-objects', ...args], { input, maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'] })
}

function readCommit(root, ref) {
  const commit = git(root, ['rev-parse', '--verify', ref + '^{commit}']).toString().trim()
  const entries = git(root, ['ls-tree', '-r', '-z', '--full-tree', commit]).toString('utf8').split('\0').filter(Boolean).map(line => {
    const [, mode, type, id, path] = /^(\d+) (\w+) ([a-f0-9]+)\t([\s\S]+)$/.exec(line)
    if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) throw new Error(`Unsupported entry in the source archive: ${path}`)
    return { path, id, executable: mode === '100755' }
  })
  const bytes = git(root, ['cat-file', '--batch'], entries.map(entry => entry.id).join('\n') + '\n')
  let at = 0
  for (const entry of entries) {
    const end = bytes.indexOf(10, at)
    const size = Number(bytes.toString('latin1', at, end).split(' ')[2])
    entry.bytes = bytes.subarray(end + 1, end + 1 + size)
    at = end + 1 + size + 1
  }
  return { commit, time: Number(git(root, ['show', '-s', '--format=%ct', commit]).toString()), entries }
}

// Plain ustar: fixed owner, order and time, so nothing depends on the machine that builds it.
function tarEntry(path, bytes, { executable = false, time }) {
  const full = Buffer.from(`${ARCHIVE_DIRECTORY}/${path}`)
  let split = 0
  if (full.length > 100) {
    split = full.indexOf(47, full.length - 101)
    if (split < 1 || split > 155) throw new Error(`Path is too long for the source archive: ${path}`)
  }
  const header = Buffer.alloc(512)
  const octal = (value, offset, length) => header.write(value.toString(8).padStart(length - 1, '0') + '\0', offset, 'latin1')
  full.copy(header, 0, split ? split + 1 : 0)
  octal(executable ? 0o755 : 0o644, 100, 8)
  octal(0, 108, 8)
  octal(0, 116, 8)
  octal(bytes.length, 124, 12)
  octal(time, 136, 12)
  header.write('        0', 148, 'latin1')
  header.write('ustar\0' + '00', 257, 'latin1')
  if (split) full.copy(header, 345, 0, split)
  header.write(header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0') + '\0 ', 148, 'latin1')
  return [header, bytes, Buffer.alloc((512 - bytes.length % 512) % 512)]
}

export function buildSourceArchive({ root, ref = 'HEAD' }) {
  const { commit, time, entries } = readCommit(root, ref)
  const read = path => entries.find(entry => entry.path === path)?.bytes
  const version = JSON.parse(read('package.json').toString('utf8')).version
  const samples = LARGE_SAMPLES.map(name => {
    const bytes = read(SAMPLES + name)
    if (!bytes) throw new Error(`Sample file missing: ${name}`)
    return { name, bytes }
  })
  const packed = entries.filter(entry => !leftOut(entry.path))
  const marker = {
    version,
    commit,
    files: sourceListDigest(packed.map(entry => entry.path)),
    samples: Object.fromEntries(samples.map(({ name, bytes }) => [name, createHash('sha256').update(bytes).digest('hex')])),
  }
  const files = [
    { path: RELEASE_MARKER, bytes: Buffer.from(JSON.stringify(marker, null, 2) + '\n') },
    ...packed,
  ]
  const tar = Buffer.concat([...files.flatMap(file => tarEntry(file.path, file.bytes, { executable: file.executable, time })), Buffer.alloc(1024)])
  const archive = gzipSync(tar, { level: 9 })
  archive[9] = 255 // The header names the operating system. Keep it neutral so that macOS and Linux give the same bytes.
  return { version, commit, samples, tar, archive }
}
