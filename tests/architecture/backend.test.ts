import { readdirSync, readFileSync } from 'node:fs'
import { posix as path } from 'node:path'
import ts from 'typescript'
import { expect, test } from 'vitest'

// The gateway image contains only the gateway and contracts. Standalone must
// work without loading an agent, and discovery without either transport.
const dependencies: Record<string, string[]> = {
  contracts: [],
  discovery: ['contracts'],
  server: ['contracts', 'discovery'],
  agent: ['contracts', 'discovery', 'server'],
  gateway: ['contracts'],
}

test('backend modules respect deployment boundaries and avoid contract barrel cycles', () => {
  const violations: string[] = []
  for (const [owner, allowed] of Object.entries(dependencies)) {
    const root = 'packages/' + owner
    for (const entry of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      const file = path.join(root, entry.replaceAll('\\', '/'))
      if (!file.endsWith('.ts') || file.includes('/node_modules/')) continue
      const source = readFileSync(file, 'utf8')
      for (const { fileName: specifier } of ts.preProcessFile(source, true, true).importedFiles) {
        if (specifier.startsWith('@forkette/')) {
          if (!allowed.includes(specifier.slice('@forkette/'.length)))
            violations.push(file + ' imports ' + specifier)
        } else if (specifier.startsWith('.')) {
          const target = path.join(path.dirname(file), specifier)
          if (
            !target.startsWith(root + '/') ||
            (owner === 'contracts' && target === 'packages/contracts/index.ts')
          )
            violations.push(file + ' imports ' + specifier)
        }
      }
    }
  }
  expect(violations).toEqual([])
})
