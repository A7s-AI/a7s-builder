import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

// Release tree IDs also work in mirrors with a different commit graph. Never
// authorize writes using a project-supplied revision or a local tag alone.
const releases = new Map([
  ['1.1.4', '9897d8657774cafed6d57e4b7d8f5c08f65a2b80'],
  ['1.2.0', 'f94ab7a437a0ed0ae9e0583c28728928eecc0a50'],
  ['1.2.1', '96a449965b93fcffd3864184629ee9bd16f88dfb'],
  ['1.3.0', 'f0fee8625162c0c0ba6505da46208368fa3aef2c'],
  ['1.4.0', '493e52041af7b4e40a03000f172aeedb6721158c'],
  ['1.4.1', 'b4e0b6f5d360ffd111fb6c2a0a0ab5b736b7cd1a'],
  ['1.4.2', '6f4b33bba42f94d75c5c4a8950021d04f7b01762'],
  ['1.4.3', '2388d098a6c4b7870bdc667b69a77f0a268cc5dd'],
  ['1.5.0', '567abdb17dd4c3cd6659d2239080db5a0779c5b1'],
  ['1.5.1', '1b4eff4b14cbb9380c9c5b0e0ea8cdc845e6cbde'],
  ['1.6.0', '6d68bed8936277c7983f8ac11748700dd2542805'],
  ['1.7.0', '548b2a2a10b72257ab2250e7b498621b54c93986'],
  ['1.7.1', 'efc91ec78bfe4b90e8fb7aa343cfa8655b52118b'],
])

export const TRUSTED_RELEASE_TREES = new Map(releases)

function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, '--no-replace-objects', '--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
    encoding: 'utf8', env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
    stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024,
  }).replace(/\r?\n$/, '')
}

export function trustedRelease(root, meta, revision) {
  if (!revision || (meta.source !== revision && meta.source !== 'archive') || !/^[a-f0-9]{40}$/.test(revision)) return false
  if (meta.source === revision && revision === git(root, 'rev-parse', 'HEAD')) return true
  const tree = git(root, 'rev-parse', revision + '^{tree}')
  if (tree === releases.get(meta.version)) return true
  // Some installations share the version marker but ship updated template assets.
  return meta.version === '1.5.0' &&
    git(root, 'rev-parse', revision + ':template') === 'b835b7179c59777358047c2584b2bb9cc650374a' &&
    git(root, 'rev-parse', revision + ':modules') === '30ab231a57fee4d82b769a102e4ddca1de4eeb0b'
}

export function blobId(bytes) {
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex')
}

export function blobs(root, revision) {
  const files = new Map()
  for (const entry of git(root, 'ls-tree', '-rz', revision, '--', 'template', 'modules').split('\0')) {
    const match = /^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry)
    if (match) files.set(match[2], match[1])
  }
  return files
}

export async function inspectGitWorktree(target) {
  if (!target) throw new Error('Set --target to a clean project Git root.')
  const path = resolve(target)
  if ((await lstat(path)).isSymbolicLink()) throw new Error('Refusing symbolic link at project root.')
  if (!await lstat(join(path, '.git')).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })) {
    let parent = dirname(path)
    while (dirname(parent) !== parent) {
      if (await lstat(join(parent, '.git')).catch(error => {
        if (error.code !== 'ENOENT') throw error
      })) throw new Error('Use a project root outside another Git worktree.')
      parent = dirname(parent)
    }
    return { tracked: false, dirtyRaw: '', dirtyPaths: [] }
  }
  await checkPath(path, '.git')
  if (await realpath(git(path, 'rev-parse', '--show-toplevel')) !== await realpath(path)) {
    throw new Error('Select the project Git root.')
  }
  const dirtyRaw = git(path, '-c', 'core.quotePath=false', 'status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none')
  const rawZ = execFileSync(
    'git',
    ['-C', path, '--no-replace-objects', '--no-optional-locks', '-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=none'],
    {
      encoding: 'utf8',
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 16 * 1024 * 1024,
    },
  )
  const dirtyPaths = []
  const tokens = rawZ.split('\0')
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i]
    if (!entry) continue
    const status = entry.slice(0, 2)
    const file = entry.slice(3)
    if (file) dirtyPaths.push(file)
    if (status.includes('R') || status.includes('C')) {
      const orig = tokens[++i]
      if (orig) dirtyPaths.push(orig)
    }
  }
  git(path, 'rev-parse', '--verify', 'HEAD')
  return { tracked: true, dirtyRaw, dirtyPaths }
}

export const GENERATED_EXEMPT_FILES = new Set(['src/routeTree.gen.ts'])

export async function requireClean(target, { allowedDirty, ignoreGenerated = true } = {}) {
  const { tracked, dirtyRaw, dirtyPaths } = await inspectGitWorktree(target)
  if (!tracked) return false
  if (!dirtyRaw) return true
  const isAllowed = file =>
    (ignoreGenerated && GENERATED_EXEMPT_FILES.has(file)) ||
    Boolean(allowedDirty && allowedDirty.has(file))
  if (dirtyPaths.length > 0 && dirtyPaths.every(isAllowed)) {
    return true
  }
  throw new Error('Use a clean Git root. Review and commit or restore these paths:\n' + dirtyRaw)
}

// Git status alone omits ignored files and may hide assume-unchanged
// entries. Every existing replacement must have a recoverable HEAD blob.
export function requireTracked(target, changes) {
  const entries = new Map()
  for (const entry of git(target, 'ls-tree', '-rz', 'HEAD').split('\0')) {
    const match = /^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry)
    if (match) entries.set(match[2], match[1])
  }
  for (const { file, before, after } of changes) {
    if (before === null) continue
    const oid = entries.get(file)
    if (!oid || (!before.equals(after) && oid !== blobId(before))) {
      throw new Error('Expected a tracked recovery point in HEAD: ' + file)
    }
  }
}

export async function assertBuilder(root) {
  const tracked = blobs(root, 'HEAD')
  if (!tracked.size || git(root, 'status', '--porcelain', '--untracked-files=all', '--', 'template', 'modules', 'package.json')) {
    throw new Error('Use a clean Builder checkout with verified release files.')
  }
  return tracked
}

export async function checkPath(target, relativePath) {
  let cursor = target
  for (const part of relativePath.split('/')) {
    cursor = join(cursor, part)
    const item = await lstat(cursor).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (item?.isSymbolicLink()) throw new Error('Refusing symbolic link: ' + relativePath)
  }
}

async function compare(target, file, before) {
  await checkPath(target, file)
  const path = join(target, file)
  const stat = await lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (before === null && !stat) return 0o644
  if (!before || !stat?.isFile() || stat.nlink !== 1 || !(await readFile(path)).equals(before)) {
    throw new Error('File changed or linked. Review and retry: ' + file)
  }
  return stat.mode & 0o777
}

// Check the whole batch before writing, then recheck at each atomic install.
// When hooks are provided, each temporary path is journaled externally before
// creation so a SIGKILL mid-batch can safely resume or clean ONLY listed temps.
export async function install(target, changes, options = {}) {
  const { onTempCreated, onFileWritten } = options
  for (const change of changes) await compare(target, change.file, change.before)
  const written = []
  for (const { file, before, after } of changes) {
    if (before?.equals(after)) continue
    const path = join(target, file)
    const mode = await compare(target, file, before)
    await mkdir(dirname(path), { recursive: true })
    const tempRel = file + '.upgrade-' + randomUUID()
    const temp = join(target, tempRel)
    if (onTempCreated) await onTempCreated(file, tempRel)
    try {
      await writeFile(temp, after, { flag: 'wx', mode, flush: true })
      await compare(target, file, before)
      if (before) await rename(temp, path)
      else await link(temp, path)
      written.push(file)
      if (onFileWritten) await onFileWritten(file)
    } finally {
      await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error })
    }
  }
  return written
}

export async function metadataChanges(target, meta, patch) {
  if (Object.keys(meta).some(key => !Object.hasOwn(patch.starterJson, key)) ||
      typeof meta.name !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(meta.name)) {
    throw new Error('Review customized starter.json fields before continuing.')
  }
  const before = JSON.stringify(meta, null, 2) + '\n'
  const after = JSON.stringify(patch.starterJson, null, 2) + '\n'
  const changes = []
  // The JSON marker is the commit point. A crash between renames can only
  // leave the exact new generated TS alongside the old marker.
  for (const [file, prefix] of [['src/starter-meta.ts', 'export const starter = '], ['starter.json', '']]) {
    await checkPath(target, file)
    if (!(await lstat(join(target, file))).isFile()) throw new Error('Invalid metadata path: ' + file)
    const original = await readFile(join(target, file))
    const next = Buffer.from(prefix + after)
    if (!original.equals(Buffer.from(prefix + before)) && !original.equals(next)) {
      throw new Error('Review customized metadata before continuing: ' + file)
    }
    changes.push({ file, before: original, after: next })
  }
  return changes
}
