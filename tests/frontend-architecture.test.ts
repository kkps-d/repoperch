import { readdirSync, readFileSync } from 'node:fs'
import { posix as path } from 'node:path'
import ts from 'typescript'
import { expect, test } from 'vitest'

// Check imports without loading browser code or needing a running Git service.
function dependencies(file: string) {
  const source = ts.createSourceFile(
    file,
    readFileSync('src/' + file, 'utf8'),
    ts.ScriptTarget.Latest,
  )
  const imports: string[] = []
  function visit(node: ts.Node) {
    const specifier =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : undefined
    if (specifier && ts.isStringLiteral(specifier)) {
      const name = specifier.text
      if (name.startsWith('@/')) imports.push(name.slice(2))
      else if (name.startsWith('.')) imports.push(path.join(path.dirname(file), name))
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return imports
}

test('frontend dependencies point toward shared modules and isolate demo data', () => {
  const violations: string[] = []
  const graph = new Map<string, string[]>()
  for (const entry of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    const file = entry.replaceAll('\\', '/')
    if (!/\.tsx?$/.test(file)) continue
    const layer = file.split('/')[0]
    const imports = dependencies(file)
    graph.set(file.replace(/\.tsx?$/, ''), imports)
    for (const dependency of imports) {
      const target = dependency.split('/')[0]
      if (
        (target === 'app' && layer !== 'app' && file !== 'main.tsx') ||
        (target === 'features' && !['features', 'app'].includes(layer)) ||
        (target === 'components' && ['data', 'lib'].includes(layer)) ||
        (dependency.startsWith('data/mock/') &&
          !file.startsWith('data/mock/') &&
          !(file === 'main.tsx' && dependency === 'data/mock/provider'))
      ) {
        violations.push(file + ' imports ' + dependency)
      }
    }
  }

  // A type-only back edge can also tie a helper to a consuming component.
  const visited = new Set<string>()
  function checkCycles(file: string, stack: string[]) {
    if (stack.includes(file)) {
      violations.push([...stack.slice(stack.indexOf(file)), file].join(' -> '))
      return
    }
    if (visited.has(file)) return
    visited.add(file)
    for (const next of graph.get(file) ?? []) checkCycles(next, [...stack, file])
  }
  for (const file of graph.keys()) checkCycles(file, [])
  expect(violations).toEqual([])
})
