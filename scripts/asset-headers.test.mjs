import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { assetHeaders } from '../template/scripts/asset-headers.ts'

function generate(files, { name = 'client', publicDir = '' } = {}) {
  const emitted = []
  const bundle = Object.fromEntries(files.map(([fileName, immutable = true]) => [fileName, { fileName, immutable }]))
  assetHeaders.generateBundle.call({
    environment: { name, config: { publicDir } },
    emitFile: file => emitted.push(file),
  }, {}, bundle)
  return emitted
}

test('only fingerprinted client code, styles and fonts get exact immutable rules', () => {
  const files = [
    'assets/MarketingLayout-C-RrMxEi.css',
    'assets/blog._slug-CUWHZDHa.js',
    'assets/font-latin-eXO_dkmS.woff2',
  ]
  const result = generate([
    ...files.map(name => [name]),
    ['assets/static-20240101.js', false],
    ['assets/fixed.css'],
    ['assets/style-12345678.css.map'],
    ['assets/index-12345678.html'],
    ['assets/*-12345678.js'],
    ['sample/test-12345678.js'],
  ])
  assert.deepEqual(result, [{
    type: 'asset',
    fileName: '_headers',
    source: files.map(name => '/' + name + '\n  Cache-Control: public, max-age=31536000, immutable\n').join(''),
  }])
})

test('skip SSR, empty bundles and existing header policies', t => {
  const files = [['assets/entry-CbCiYF4x.js']]
  assert.deepEqual(generate(files, { name: 'ssr' }), [])
  assert.deepEqual(generate([]), [])
  assert.deepEqual(generate([...files, ['_headers', false]]), [])
  const publicDir = mkdtempSync(join(tmpdir(), 'starter-headers-'))
  t.after(() => rmSync(publicDir, { recursive: true, force: true }))
  writeFileSync(join(publicDir, '_headers'), '/assets/*\n  Cache-Control: no-store\n')
  assert.deepEqual(generate(files, { publicDir }), [])
})

test('stay within the Workers rule limit independently of bundle order', () => {
  const files = Array.from({ length: 105 }, (_, i) => ['assets/chunk-' + String(i).padStart(8, '0') + '.js'])
  const [{ source }] = generate(files)
  assert.equal(source.match(/^\/assets\//gm).length, 100)
  assert.equal(generate(files.reverse())[0].source, source)
})
