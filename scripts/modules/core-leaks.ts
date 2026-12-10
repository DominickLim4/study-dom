import ts from 'typescript'

// The guard of the module registry (run by core-leaks.test.ts, in `npm test`): a module that moved
// to the registry is not named again by the app's core, outside the one line that puts it in the
// list of modules (src/app/modules.ts). The core is src/app, src/kernel and src/main.tsx, without
// their tests and test helpers (tests name modules to check them).
//
// It reads the source with the TypeScript compiler, not as text, and counts as naming a module:
//   - an import (static, dynamic or of a type) of '@/features/<id>' or below it;
//   - a text equal to '<id>' or 'nav.<id>', or starting with '<id>.' (its commands); or equal to
//     '/<slug>' or '#/<slug>', or starting with one of these and then '/' or '?' (its addresses);
//   - the name of a property equal to '<id>' (`{ readings: … }`, `strings.nav.readings`).
// Comments, and names that only resemble the id ('reading', `ReadingProvider`, `readings` as a
// variable), do not count.

export interface GuardedModule {
  id: string
  /** The first segment of its URLs; null for a module without a route. */
  slug: string | null
}

/** One place where the core names a module. */
export interface Leak {
  /** From the root, with '/'. */
  file: string
  /** What names it: the import's specifier, the text or the property's name. */
  token: string
  line: number
}

/** A place the core may still name a module until a task moves that part to the registry. */
export interface LeakException {
  file: string
  token: string
  /** How many places in the file, exactly. */
  count: number
  /** The task that removes it ('T6', 'B2'). */
  until: string
  why: string
}

/** The list of modules: the one file where a module's import belongs. */
const MODULE_LIST = 'src/app/modules.ts'

const CORE = ['src/app', 'src/kernel']
const ENTRY = 'src/main.tsx'
const OUTSIDE = [/\.test\.tsx?$/u, /^src\/app\/testing\//u]

function isCore(file: string): boolean {
  const inside = file === ENTRY || CORE.some((dir) => file.startsWith(`${dir}/`))
  return inside && /\.tsx?$/u.test(file) && !OUTSIDE.some((pattern) => pattern.test(file))
}

/** The files of the core, from `root`, with '/' and sorted. */
export function coreFiles(root: string): string[] {
  const base = root.replace(/[\\/]+$/u, '')
  return ts.sys
    .readDirectory(base, ['.ts', '.tsx'], undefined, [...CORE.map((dir) => `${dir}/**/*`), ENTRY])
    .map((path) => path.replace(/\\/gu, '/').slice(base.replace(/\\/gu, '/').length + 1))
    .filter(isCore)
    .sort()
}

function namesModule(text: string, modules: readonly GuardedModule[]): boolean {
  return modules.some(({ id, slug }) => {
    if (text === id || text === `nav.${id}` || text.startsWith(`${id}.`)) return true
    if (slug === null) return false
    return [`/${slug}`, `#/${slug}`].some(
      (address) =>
        text === address || text.startsWith(`${address}/`) || text.startsWith(`${address}?`),
    )
  })
}

function importsModule(specifier: string, modules: readonly GuardedModule[]): boolean {
  return modules.some(
    ({ id }) => specifier === `@/features/${id}` || specifier.startsWith(`@/features/${id}/`),
  )
}

/** The literal a node imports, when it is the specifier of an import or an export. */
function isSpecifier(node: ts.Node): boolean {
  const parent = node.parent
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) {
    return parent.moduleSpecifier === node
  }
  if (ts.isCallExpression(parent)) {
    return parent.expression.kind === ts.SyntaxKind.ImportKeyword && parent.arguments[0] === node
  }
  // `typeof import('…')`: the literal sits in a literal type.
  return ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)
}

/** Whether an identifier is the name of a property: declared, given, read or taken apart. */
function isPropertyName(node: ts.Identifier): boolean {
  const parent = node.parent
  if (
    ts.isPropertyAssignment(parent) ||
    ts.isShorthandPropertyAssignment(parent) ||
    ts.isPropertySignature(parent) ||
    ts.isPropertyDeclaration(parent) ||
    ts.isMethodDeclaration(parent) ||
    ts.isMethodSignature(parent) ||
    ts.isGetAccessorDeclaration(parent) ||
    ts.isSetAccessorDeclaration(parent) ||
    ts.isEnumMember(parent)
  ) {
    return parent.name === node
  }
  if (ts.isPropertyAccessExpression(parent)) return parent.name === node
  if (ts.isQualifiedName(parent)) return parent.right === node
  if (ts.isBindingElement(parent) && ts.isObjectBindingPattern(parent.parent)) {
    return (parent.propertyName ?? parent.name) === node
  }
  return false
}

/** Every place where the source of `file` names one of the modules. */
export function findLeaks(file: string, text: string, modules: readonly GuardedModule[]): Leak[] {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const leaks: Leak[] = []
  const add = (node: ts.Node, token: string) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
    leaks.push({ file, token, line })
  }
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (isSpecifier(node)) {
        // The list of modules is where a module's import belongs.
        if (file !== MODULE_LIST && importsModule(node.text, modules)) add(node, node.text)
      } else if (namesModule(node.text, modules)) {
        add(node, node.text)
      }
    } else if (ts.isTemplateHead(node)) {
      // The start of a template: '#/leituras/' in `#/leituras/${path}`.
      if (namesModule(node.text, modules)) add(node, node.text)
    } else if (ts.isIdentifier(node)) {
      if (isPropertyName(node) && modules.some(({ id }) => id === node.text)) add(node, node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return leaks
}

/** Every place where the core, read from `root`, names one of the modules. */
export function findCoreLeaks(root: string, modules: readonly GuardedModule[]): Leak[] {
  const base = root.replace(/[\\/]+$/u, '')
  return coreFiles(base).flatMap((file) => {
    const text = ts.sys.readFile(`${base}/${file}`)
    if (text === undefined) throw new Error(`cannot read ${file}`)
    return findLeaks(file, text, modules)
  })
}

export interface LeakReport {
  /** Names in a file more often than listed (or not listed at all). */
  unlisted: { file: string; token: string; found: number; listed: number; lines: number[] }[]
  /** Exceptions that name more places than there are: the work moved on, the list must follow. */
  leftover: { file: string; token: string; found: number; listed: number; until: string }[]
}

/** The places against the exceptions, which must match them exactly, file by file and token. */
export function checkLeaks(
  leaks: readonly Leak[],
  exceptions: readonly LeakException[],
): LeakReport {
  const key = (file: string, token: string) => `${file}\u0000${token}`
  const found = new Map<string, Leak[]>()
  for (const leak of leaks) {
    const list = found.get(key(leak.file, leak.token)) ?? []
    list.push(leak)
    found.set(key(leak.file, leak.token), list)
  }
  const listed = new Map(exceptions.map((entry) => [key(entry.file, entry.token), entry]))
  const unlisted: LeakReport['unlisted'] = []
  for (const places of found.values()) {
    const first = places[0]
    if (first === undefined) continue
    const allowed = listed.get(key(first.file, first.token))?.count ?? 0
    if (places.length > allowed) {
      unlisted.push({
        file: first.file,
        token: first.token,
        found: places.length,
        listed: allowed,
        lines: places.map((place) => place.line),
      })
    }
  }
  const leftover: LeakReport['leftover'] = []
  for (const entry of exceptions) {
    const count = found.get(key(entry.file, entry.token))?.length ?? 0
    if (count < entry.count) {
      leftover.push({
        file: entry.file,
        token: entry.token,
        found: count,
        listed: entry.count,
        until: entry.until,
      })
    }
  }
  return { unlisted, leftover }
}
