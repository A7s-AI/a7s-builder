import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { planStarterUpgrade } from './upgrade.mjs'

const repoRoot = fileURLToPath(new URL('../', import.meta.url))
const templateDir = join(repoRoot, 'template')
const createScript = join(repoRoot, 'scripts/create.mjs')
const posters = [1280, 640, 960].map(width => `public/sample/poster-${width}.webp`)
const jpeg = 'public/sample/poster.jpg'
const hero = 'src/blocks/hero.tsx'
const navigation = 'tests/marketing/navigation.spec.ts'

function assertManualPoster(plan) {
  assert.ok(plan.needsAgentMerge.includes(hero))
  assert.ok(plan.needsAgentMerge.includes(navigation))
  for (const paths of [plan.autoUpgrade, plan.newFiles]) {
    assert.ok(!paths.includes(hero))
    assert.ok(!paths.includes(navigation))
    assert.deepEqual(paths.filter(file => file.startsWith('public/sample/')), [])
  }
  return plan.notes.find(note => note.includes(hero))
}

test('upgrade plans add only missing marketing hero images and preserve custom samples', async t => {
  const target = await mkdtemp(join(tmpdir(), 'a7s-hero-'))
  t.after(() => rm(target, { recursive: true, force: true }))
  execFileSync(process.execPath, [createScript, '--target', target, '--modules', 'image,marketing'])
  const plan = () => planStarterUpgrade({ target, repoRoot })
  const samples = join(target, 'public/sample')
  await rm(samples, { recursive: true })
  const missing = await plan()
  assert.deepEqual(missing.newFiles, posters)
  assert.deepEqual(missing.autoUpgrade, posters)
  assert.deepEqual(await plan(), missing)

  await mkdir(samples)
  const custom = Buffer.from([0, 255, 13, 10, 128])
  await writeFile(join(target, posters[2]), custom)
  const partial = await plan()
  assert.match(assertManualPoster(partial), /src="\/sample\/poster-960\.webp"/)
  assert.ok(partial.userOwned.includes(posters[2]))
  assert.deepEqual(await plan(), partial)
  assert.deepEqual(await readFile(join(target, posters[2])), custom)

  await rm(join(target, posters[2]))
  for (const file of missing.newFiles) {
    await copyFile(join(templateDir, file), join(target, file))
    assert.deepEqual(await readFile(join(target, file)), await readFile(join(templateDir, file)))
  }
  const done = await plan()
  assert.deepEqual(done.newFiles, [])
  assert.deepEqual(done.autoUpgrade, [])
  assert.deepEqual(done.needsAgentMerge, [])
  await symlink(join(templateDir, jpeg), join(target, jpeg))
  await assert.rejects(plan(), /Refusing symbolic link: public\/sample\/poster\.jpg/)
  await rm(samples, { recursive: true })
  await symlink(join(templateDir, 'public/sample'), samples, 'junction')
  await assert.rejects(plan(), /Refusing symbolic link: public\/sample\/poster-/)
})

test('image projects without marketing do not get hero images on upgrade', async t => {
  const target = await mkdtemp(join(tmpdir(), 'a7s-image-'))
  t.after(() => rm(target, { recursive: true, force: true }))
  execFileSync(process.execPath, [createScript, '--target', target, '--modules', 'image'])
  const plan = await planStarterUpgrade({ target, repoRoot })
  assert.deepEqual(plan.newFiles, [])
  assert.deepEqual(plan.autoUpgrade, [])
  assert.ok(!plan.userOwned.some(file => file.startsWith('public/sample/')))
})

// With release history available, exercise the complete plan against both original generators.
for (const [version, revision] of [
  ['1.1.4', 'fa50fe975dd556203b3d71c1d836d518ee42dbe5'],
  ['1.3.0', 'd3cffb1f5156a3ddc5dc98b50134fbce328d7dad'],
  ['1.4.1', 'ddb68a8481de28420d6924ce92cbcd31a6006758'],
]) {
  test(`the v${version} upgrade plan alone supplies every marketing hero source`, async t => {
    const git = ['-C', repoRoot, '--no-replace-objects']
    if (spawnSync('git', [...git, 'cat-file', '-e', revision], { stdio: 'ignore' }).status !== 0) {
      return t.skip(`Requires the public v${version} commit`)
    }
    const root = await mkdtemp(join(tmpdir(), 'a7s-legacy-hero-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    const legacy = join(root, 'legacy')
    const target = join(root, 'app')
    const stock = join(root, 'stock')
    const archive = join(root, 'legacy.tar')
    await mkdir(legacy)
    execFileSync('git', [...git, 'archive', '-o', archive, revision])
    execFileSync('tar', ['-xf', archive, '-C', legacy])
    const args = ['--name', 'legacy-hero', '--modules', 'image,marketing,commerce']
    execFileSync(process.execPath, [join(legacy, 'scripts/create.mjs'), '--target', target, ...args])
    // An archive lacks the source SHA that the same generator records in a checkout.
    const marker = join(target, 'starter.json')
    const meta = JSON.parse(await readFile(marker, 'utf8'))
    assert.equal(meta.version, version)
    await writeFile(marker, JSON.stringify({ ...meta, source: revision }))
    const home = join(target, 'src/routes/index.tsx')
    await writeFile(home, '// Custom home\n')
    const original = await readFile(join(target, jpeg))
    const custom = Buffer.from(original)
    custom[custom.length - 10] ^= 1
    await t.test('a same-length custom JPEG blocks stock posters and an automatic hero replacement', async () => {
      await writeFile(join(target, jpeg), custom)
      const owner = await planStarterUpgrade({ target, repoRoot })
      const note = assertManualPoster(owner)
      assert.match(note, /src="\/sample\/poster\.jpg"/)
      assert.match(note, /remove srcSet/i)
      assert.match(note, /640.*960.*1280/)
      assert.deepEqual(await readFile(join(target, jpeg)), custom)
    })
    await writeFile(join(target, jpeg), original)
    const plan = await planStarterUpgrade({ target, repoRoot })
    assert.deepEqual(plan.conflicts, [])
    // The only manual merges are uncustomized generated files. Use the matching
    // project as a byte source, copying only paths explicitly named by the plan.
    execFileSync(process.execPath, [createScript, '--target', stock, ...args])
    for (const file of [...plan.autoUpgrade, ...plan.needsAgentMerge]) {
      await mkdir(dirname(join(target, file)), { recursive: true })
      await copyFile(join(stock, file), join(target, file))
    }
    await writeFile(marker, JSON.stringify(plan.starterMetaPatch.starterJson))
    await writeFile(join(target, 'src/starter-meta.ts'), plan.starterMetaPatch.starterMetaTs)
    assert.deepEqual(plan.newFiles.filter(path => path.startsWith('public/sample/')), posters)
    const hero = await readFile(join(target, 'src/blocks/hero.tsx'), 'utf8')
    for (const file of posters) {
      assert.ok(plan.autoUpgrade.includes(file))
      assert.ok(hero.includes(file.slice('public'.length)))
      assert.deepEqual(await readFile(join(target, file)), await readFile(join(templateDir, file)))
    }
    assert.equal(await readFile(home, 'utf8'), '// Custom home\n')
    const repeat = await planStarterUpgrade({ target, repoRoot })
    assert.deepEqual(repeat.autoUpgrade, [])
    assert.deepEqual(repeat.needsAgentMerge, [])
  })
}

test('responsive upgrades never mix custom artwork with sample widths', async t => {
  const target = await mkdtemp(join(tmpdir(), 'a7s-responsive-'))
  t.after(() => rm(target, { recursive: true, force: true }))
  execFileSync(process.execPath, [createScript, '--target', target, '--modules', 'image,marketing,commerce'])
  const marker = join(target, 'starter.json')
  const meta = JSON.parse(await readFile(marker, 'utf8'))
  await writeFile(marker, JSON.stringify({ ...meta, version: '1.4.2', source: 'archive' }))
  const plan = () => planStarterUpgrade({ target, repoRoot })
  const jpg = join(target, jpeg)
  await writeFile(jpg, 'owner JPEG')
  await t.test('a custom JPEG with all three official WebPs gets a warning and no silent switch', async () => {
    const note = assertManualPoster(await plan())
    assert.match(note, /official WebP/i)
    assert.match(note, /src="\/sample\/poster\.jpg"/)
    for (const file of posters) assert.deepEqual(await readFile(join(target, file)), await readFile(join(templateDir, file)))
  })
  await t.test('a broken JPEG-only 1.4.2 site gets a direct JPEG source', async () => {
    for (const file of posters) await rm(join(target, file))
    const note = assertManualPoster(await plan())
    assert.match(note, /src="\/sample\/poster\.jpg"/)
    assert.match(note, /remove srcSet/i)
    assert.equal(await readFile(jpg, 'utf8'), 'owner JPEG')
  })
  await t.test('an owner WebP with a custom JPEG has a single local fallback', async () => {
    await writeFile(join(target, posters[2]), 'custom-960')
    await copyFile(join(templateDir, posters[0]), join(target, posters[0]))
    const note = assertManualPoster(await plan())
    assert.match(note, /src="\/sample\/poster\.jpg"/)
    assert.match(note, /srcSet="\/sample\/poster-960\.webp 960w"/)
    assert.match(note, /remove srcSet once/)
    assert.ok(!note.includes('/sample/poster-1280.webp'))
  })
  await copyFile(join(templateDir, jpeg), jpg)
  for (const widths of [[640], [960], [1280], [640, 960], [640, 1280], [960, 1280], [640, 960, 1280]]) {
    await t.test(`preserves owner widths ${widths} with missing or mixed samples`, async () => {
      for (const mixed of [false, true]) {
        for (const width of [640, 960, 1280]) {
          const file = `public/sample/poster-${width}.webp`
          if (widths.includes(width)) await writeFile(join(target, file), 'custom-' + width)
          else if (mixed) await copyFile(join(templateDir, file), join(target, file))
          else await rm(join(target, file), { force: true })
        }
        const p = await plan()
        if (widths.length < 3) {
          const note = assertManualPoster(p)
          const selected = [...note.matchAll(/\/sample\/poster-(\d+)\.webp/g)].map(match => Number(match[1]))
          assert.deepEqual([...new Set(selected)].sort((a, b) => a - b), widths)
        } else {
          assert.ok(!p.needsAgentMerge.includes(hero))
        }
        for (const width of widths) {
          const file = `public/sample/poster-${width}.webp`
          assert.ok(p.userOwned.includes(file))
          assert.equal(await readFile(join(target, file), 'utf8'), 'custom-' + width)
        }
        assert.deepEqual(p.newFiles, [])
      }
    })
  }
})

test('adding marketing protects custom posters in both preview and apply', async t => {
  const root = await mkdtemp(join(tmpdir(), 'a7s-add-marketing-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  function add(target, preview = false) {
    const result = spawnSync(process.execPath, [
      createScript, '--target', target, '--add', 'marketing', ...(preview ? ['--plan'] : []),
    ], { encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' } })
    assert.equal(result.status, 0, result.stderr)
    const summary = JSON.parse(result.stdout)
    assert.deepEqual(summary.modules, ['marketing'])
    const warning = result.stderr
      .split('\n')
      .filter(line => {
        const trimmed = line.trim()
        if (!trimmed) return false
        if (/^(?:预览计划|预计新增|以下已有文件将被改写|已创建项目|已更新项目|已安装模块|接下来运行这 3 条命令|接下来按顺序完成首稿|# 先把 src\/routes\/index\.tsx|-\s+\S|cd\s+|pnpm\s+)/.test(trimmed)) {
          return false
        }
        return true
      })
      .join('\n')
      .trim()
    return { count: preview ? summary.wouldWrite : summary.written, warning }
  }

  await t.test('rejects linked posters before installing any marketing files', async () => {
    const target = join(root, 'linked')
    execFileSync(process.execPath, [createScript, '--target', target, '--modules', 'image'])
    await writeFile(join(target, jpeg), 'custom JPEG')
    await symlink(join(templateDir, posters[0]), join(target, posters[0]))
    for (const flags of [['--plan'], []]) {
      const result = spawnSync(process.execPath, [createScript, '--target', target, '--add', 'marketing', ...flags], { encoding: 'utf8' })
      assert.equal(result.status, 1)
      assert.match(result.stderr, /Refusing symbolic link: public\/sample\/poster-1280\.webp/)
      await assert.rejects(readFile(join(target, hero)), { code: 'ENOENT' })
    }
  })

  for (const [name, installed, customJpeg, ownerWidths, stockWidths] of [
    ['existing JPEG only', true, true, [], []],
    ['first install with JPEG', false, true, [], []],
    ['already backfilled', true, true, [], [640, 960, 1280]],
    ['partial WebP', false, false, [640, 960], []],
    ['mixed WebP', true, false, [960], [1280]],
    ['complete owner WebP', true, false, [640, 960, 1280], []],
    ['stock JPEG', true, false, [], [960]],
    ['no samples', false, false, [], []],
  ]) {
    await t.test(name, async () => {
      const target = join(root, name)
      execFileSync(process.execPath, [createScript, '--target', target, '--modules', installed ? 'image,marketing' : 'image'])
      const post = file => join(target, 'public/sample', file)
      const custom = customJpeg || ownerWidths.length > 0
      if (customJpeg) await writeFile(post('poster.jpg'), 'custom JPEG')
      else if (!installed || ownerWidths.length === 3) await rm(post('poster.jpg'))
      for (const width of [640, 960, 1280]) {
        const path = post(`poster-${width}.webp`)
        if (ownerWidths.includes(width)) await writeFile(path, 'custom ' + width)
        else if (!stockWidths.includes(width)) await rm(path, { force: true })
      }
      const config = join(target, 'site.config.json')
      await writeFile(config, '{"seo":{"siteName":"Custom"}}\n')
      const original = installed ? await readFile(join(target, hero)) : null
      const snapshot = () => Promise.all([jpeg, ...posters, 'site.config.json'].map(file =>
        readFile(join(target, file)).then(bytes => createHash('sha256').update(bytes).digest('hex')).catch(err => {
          if (err.code === 'ENOENT') return null
          throw err
        })))
      const before = await snapshot()
      const preview = add(target, true)
      assert.deepEqual(await snapshot(), before)
      if (!installed) await assert.rejects(readFile(join(target, hero)), { code: 'ENOENT' })
      const applied = add(target)
      assert.deepEqual(applied, preview)
      if (custom) {
        assert.deepEqual(await snapshot(), before)
        assert.match(applied.warning, /currentSrc/)
        assert.match(applied.warning, /640.*960.*1280/)
        if (stockWidths.length) assert.match(applied.warning, /official WebP/i)
        if (customJpeg) assert.match(applied.warning, /src="\/sample\/poster\.jpg"/)
      } else {
        assert.equal(applied.warning, '')
        for (const file of [jpeg, ...posters]) {
          assert.deepEqual(await readFile(join(target, file)), await readFile(join(templateDir, file)))
        }
      }
      if (installed) assert.deepEqual(await readFile(join(target, hero)), original)
      else if (custom) {
        const source = await readFile(join(target, hero), 'utf8')
        assert.ok(!source.includes('poster-1280.webp'))
        if (customJpeg) assert.ok(source.includes('src="/sample/poster.jpg"') && !source.includes('srcSet='))
        else assert.ok(source.includes('srcSet="/sample/poster-640.webp 640w, /sample/poster-960.webp 960w"'))
      }
      assert.deepEqual(add(target), { count: 0, warning: applied.warning })
      if (custom) assert.deepEqual(await snapshot(), before)
    })
  }
})
