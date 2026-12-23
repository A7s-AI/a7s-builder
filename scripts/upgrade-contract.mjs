import { createRequire } from 'node:module'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractTopLevelRuntimeExports } from './export-scanner.mjs'

const template = fileURLToPath(new URL('../template/', import.meta.url))
const require = createRequire(import.meta.url)
export const accountFile = 'src/commerce/account-custom.tsx'

function compiler() {
  // Only the Builder checkout supplies the compiler. Do not resolve anything
  // from the customer's package, tsconfig, node_modules or build scripts.
  return require(join(template, 'node_modules/typescript/lib/typescript.js'))
}

function validAccount(source, outputs) {
  if (!extractTopLevelRuntimeExports(source).has('accountCustomization') || /@ts-(?:nocheck|ignore|expect-error)\b/.test(source)) return false
  const ts = compiler()
  const options = {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX, strict: true, skipLibCheck: true, noEmit: true, allowImportingTsExtensions: true,
    resolveJsonModule: true, types: [],
  }
  const files = new Map()
  const folders = new Set()
  for (const [file, bytes] of outputs) {
    if (!file.startsWith('src/')) continue
    const path = join(template, file)
    files.set(path, bytes)
    for (let dir = dirname(path); dir.startsWith(template); dir = dirname(dir)) folders.add(dir)
  }
  const entry = join(template, accountFile)
  files.set(entry, Buffer.from(source))
  const contract = join(template, 'src/commerce/account-custom.types.ts')
  const host = ts.createCompilerHost(options)
  const dependencies = join(template, 'node_modules')
  const trusted = path => resolve(path).startsWith(dependencies + sep)
  host.readFile = name => files.get(resolve(name))?.toString('utf8') ?? (trusted(name) ? ts.sys.readFile(name) : undefined)
  host.fileExists = name => files.has(resolve(name)) || (trusted(name) && ts.sys.fileExists(name))
  host.directoryExists = name => folders.has(resolve(name)) || resolve(name) === dependencies ||
    (trusted(name) && ts.sys.directoryExists(name))
  host.getDirectories = name => trusted(name) ? ts.sys.getDirectories(name) : []
  host.realpath = name => resolve(name)
  host.getCurrentDirectory = () => template
  host.getSourceFile = (name, language) => {
    const text = host.readFile(name)
    return text === undefined ? undefined : ts.createSourceFile(name, text, language, true)
  }
  const program = ts.createProgram([entry, contract], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)
  const types = program.getSourceFile(contract)
  if (!file || !types || program.getSyntacticDiagnostics(file).length || program.getSemanticDiagnostics(file).length ||
      program.getSemanticDiagnostics(types).length) return false
  const exported = (unit, name) => checker.getExportsOfModule(checker.getSymbolAtLocation(unit))
    .find(symbol => symbol.name === name)
  const value = exported(file, 'accountCustomization')
  const type = exported(types, 'AccountCustomization')
  if (!value || !type) return false
  const symbol = value.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(value) : value
  const declaration = symbol.valueDeclaration
  if (!declaration || declaration.getSourceFile() !== file || !ts.isVariableDeclaration(declaration) || !declaration.initializer) return false
  const actual = checker.getTypeOfSymbolAtLocation(symbol, declaration)
  const required = checker.getDeclaredTypeOfSymbol(type)
  const unsafe = ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never
  if ((actual.flags | checker.getTypeAtLocation(declaration.initializer).flags) & unsafe) return false
  // An inferred object with just backLink is structurally assignable, but
  // callers must also be able to access the other optional callbacks.
  return checker.isTypeAssignableTo(actual, required) &&
    required.getProperties().every(property => actual.getProperty(property.name))
}

export function contractIssue(file, source, expected, outputs) {
  if (!source.trim()) return 'Empty file. Restore the required implementation.'
  if (/^(?:\s*)(?:<{7}|>{7}|\|{7}|={7})(?:\s|$)/m.test(source)) return 'Resolve all merge conflict markers first.'
  if (file === accountFile) {
    try {
      if (validAccount(source, outputs)) return
    } catch { /* Fail closed without exposing compiler diagnostics or customer source. */ }
    return 'Export a usable accountCustomization value typed as AccountCustomization. Check Builder template dependencies and run the site typecheck.'
  }
  if (/\.[cm]?[jt]sx?$/.test(file)) {
    const actual = extractTopLevelRuntimeExports(source)
    const missing = [...extractTopLevelRuntimeExports(expected)].filter(name => !actual.has(name))
    if (missing.length) return 'Restore required exports: ' + missing.join(', ')
  }
  if (file === 'package.json') {
    try {
      const manifest = JSON.parse(source)
      const upstream = JSON.parse(expected)
      for (const key of ['scripts', 'dependencies', 'devDependencies']) {
        const missing = Object.keys(upstream[key] ?? {}).filter(name => !manifest[key]?.[name])
        if (missing.length) return 'Restore required ' + key + ': ' + missing.join(', ')
      }
    } catch { return 'Resolve the invalid package manifest.' }
  }
}
