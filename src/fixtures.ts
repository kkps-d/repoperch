export type Tree = Record<string, string>
export type Revision = {
  id: string
  author: string
  date: string
  subject: string
  body?: string
  parents: number[]
  tree: Tree
}
export const options = 'src/options.ts'
export const usage = 'docs/usage.md'
export const settings = (limit: number) => `export interface Options {
  limit: number
  timeout: number
  cursor?: string
  signal?: AbortSignal
  retry?: boolean
  headers?: Record<string, string>
  cache?: boolean
}

// Default number of results per page.
const limit = ${limit}

export const defaults: Options = {
  limit,
  timeout: 3000,
}

export function resolveOptions(overrides: Partial<Options> = {}): Options {
  return { ...defaults, ...overrides }
}`

export const guide = [
  '# Usage',
  '',
  'Use a cursor to fetch consecutive pages without repeating results.',
  '',
  '```ts',
  "import { createClient } from 'atlas'",
  '',
  'const client = createClient({ limit: 10 })',
  'const first = await client.fetch()',
  'if (first.nextCursor) {',
  '  const second = await client.fetch({ cursor: first.nextCursor })',
  '  console.log(second.items)',
  '}',
  '```',
].join('\n')
export const targets = [
  { host: 'forge', name: 'atlas', branch: 'main', head: 0, path: '/work/atlas' },
  { host: 'studio', name: 'atlas', branch: 'main', head: 1, path: '/work/atlas' },
  { host: 'forge', name: 'atlas', branch: 'docs', head: 2, path: '/work/atlas-docs' },
  { host: 'forge', name: 'archive', branch: 'main', head: 0, path: '/work/archive' },
  { host: 'studio', name: 'scratch', branch: 'main', head: -1, path: '/work/scratch' },
  { host: 'studio', name: 'release', branch: 'Detached', head: 3, path: '/work/release' },
  { host: 'forge', name: 'mirror', branch: 'main', head: 0, path: '/repos/mirror.git' },
]
export type Target = (typeof targets)[number]
export function oid(seed: number) {
  let value = seed + 435
  return Array.from({ length: 5 }, () => {
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b) >>> 0
    return value.toString(16).padStart(8, '0')
  }).join('')
}
const authors = ['Mira Chen', 'Sam Rivera', 'Jonas Weber', 'Priya Shah', 'Alex Kim']
const subjects = [
  "Merge branch 'topic' into main",
  'Add request options and timeout defaults',
  'Support cursor pagination in the client',
  'Handle empty responses from the API',
  "Merge branch 'fix/retries' into main",
  'Guard against duplicate retry attempts',
  'Normalize response headers',
  'Document the client configuration',
  'Extract token parsing into a helper',
  "Merge branch 'feature/cache' into main",
  'Invalidate cached responses on refresh',
  'Add an in-memory response cache',
  'Use a stable key for cached requests',
  'Update the release notes for v1',
  'Handle missing credentials gracefully',
  'Move network helpers into the client',
  'Format the error response body',
  'Add integration tests for request timeouts',
  'Read the endpoint from environment variables',
  'Replace fetch mocks with fixtures',
  'Add a basic example to the README',
  'Configure the build pipeline',
  'Introduce the Atlas client',
]
function buildHistory() {
  const history: Revision[] = []
  for (let index = subjects.length - 1; index >= 0; index--) {
    const parents =
      index === 0
        ? [1, 2]
        : index === 4
          ? [5, 6]
          : index === 9
            ? [10, 12]
            : index === 1 || index === 5 || index === 10
              ? [index + 2]
              : index === subjects.length - 1
                ? []
                : [index + 1]
    const tree: Tree = { ...history[parents[0]]?.tree }
    if (index === 22) tree['README.md'] = '# Atlas\n\nA small HTTP client for TypeScript.'
    else if (index === 3) {
      tree[options] = settings(3)
      tree['src/client.ts'] = 'export const client = createClient()'
    } else if (index === 1 || index === 0) {
      tree[options] = settings(5)
      tree['src/timeout.ts'] = 'export const timeout = 3000'
    }
    if (index === 2 || index === 0) {
      tree['src/client.ts'] += '\nexport const nextPage = client.cursor()'
      tree['src/pagination.ts'] =
        'export function paginate(cursor: string) {\n  return client.fetch({ cursor })\n}'
      tree['tests/pagination.test.ts'] =
        'test("starts at the first page", () => {\n  expect(paginate("")).toBeDefined()\n})'
      if (index === 2) tree[options] = settings(4)
    }
    if (index > 3 && index < 22) {
      const path = ['src/core.ts', 'tests/client.test.ts', 'docs/api.md', 'src/headers.ts'][index % 4]
      tree[path] = (tree[path] ?? '') + '// ' + subjects[index] + '\n'
      if (parents.length > 1) Object.assign(tree, history[parents[1]].tree)
    }
    const date = new Date(
      Date.UTC(2026, 5, 26, 14, 36) - (index === 1 ? 2 : index === 2 ? 1 : index) * 4100000,
    )
    history[index] = {
      id: oid(index),
      subject: subjects[index],
      parents,
      tree,
      author: authors[index % 5],
      date: date.toISOString().slice(0, 16).replace('T', ' '),
      body:
        index === 0
          ? 'Bring cursor pagination into the client and keep the request defaults from main.\nThe pagination tests cover the first page and cursor handling.'
          : undefined,
    }
  }
  return history
}
export const history = buildHistory()
// A repeating octopus merge and nested fork let the viewport reuse lane geometry.
export function archiveParents(index: number) {
  if (index >= 99998) return []
  if (index === 99997) return [99999, 99998]
  const n = index % 20
  if (n === 0) return [index + 1, index + 2, index + 3]
  if (n === 1) return [index + 3, index + 4]
  if (n === 2 || n === 3) return [index + 4]
  if (n === 4 || n === 5) return [index + 3]
  if (n === 6) return [index + 2]
  return [index + 1]
}
let generated: Change[] | undefined
export function archiveFiles() {
  return (generated ??= Array.from({ length: 5000 }, (_, i) => ({
    path: 'packages/module-' + Math.floor(i / 50) + '/src/component-' + i + '.ts',
    status: '',
    after: 'export const component = ' + i + '\n',
  })))
}
// The package tree is shared by all descendants of the package root.
export function hasPackages(index: number | undefined) {
  return index !== undefined && index !== 99998
}
export function packageChanges(from: number | undefined, to: number): Change[] {
  if (hasPackages(from) === hasPackages(to)) return []
  return archiveFiles().map(({ path, after }) =>
    hasPackages(to) ? { path, status: 'A', after } : { path, status: 'D', before: after },
  )
}
export function searchArchive(mode: string, query: string) {
  const result: number[] = []
  const match = (s: string) => s.toLowerCase().includes(query)
  if (mode === 'Path') {
    if (match('archive.txt')) return Array.from({ length: 100000 }, (_, i) => i)
    if (archiveFiles().some((f) => match(f.path))) return [99999]
    return []
  }
  // Query the synthetic fields directly without constructing 100,000 revision trees.
  const flags = (mode === 'Author' ? authors : subjects).map(match)
  for (let i = 0; i < 100000; i++) {
    if (mode === 'Changed text') {
      if (
        (i === 99999 && archiveFiles().some((f) => match(f.after!))) ||
        match('Archive entry ' + (100000 - i)) ||
        archiveParents(i)
          .slice(0, 1)
          .some((p) => match('Archive entry ' + (100000 - p)))
      )
        result.push(i)
    } else if (
      mode === 'Message' && i % 20 === 0
        ? match('Merge API, client and documentation branches')
        : flags[i % flags.length]
    )
      result.push(i)
  }
  return result
}
export function revision(target: number, index: number): Revision {
  if (target === 3)
    return {
      id: oid(index + 1000),
      subject:
        index % 20 === 0
          ? 'Merge API, client and documentation branches'
          : subjects[index % subjects.length],
      author: authors[index % 5],
      date: new Date(Date.UTC(2026, 5, 26) - index * 3600000)
        .toISOString()
        .slice(0, 16)
        .replace('T', ' '),
      parents: archiveParents(index),
      tree: { 'archive.txt': 'Archive entry ' + (100000 - index) },
    }
  const commit = history[index]
  return target === 1 ? { ...commit, id: oid(index + 100) } : commit
}
export type Ref = { name: string; tip: number; group: string }
export function refs(target: number): Ref[] {
  if (target === 4) return []
  const head = targets[target].head
  const list: Ref[] = [
    { name: 'main', tip: target === 1 ? 1 : 0, group: 'Branches' },
    { name: 'topic', tip: 2, group: 'Branches' },
    { name: 'fix/retries', tip: 6, group: 'Branches' },
    { name: 'feature/cache', tip: 12, group: 'Branches' },
    { name: 'origin/main', tip: target === 1 ? 1 : 0, group: 'Remotes' },
    { name: 'origin/topic', tip: 2, group: 'Remotes' },
    { name: 'v1', tip: 3, group: 'Tags' },
    { name: 'v0.9', tip: 13, group: 'Tags' },
    { name: 'WIP on main', tip: head, group: 'Stashes' },
  ]
  if (target === 2) list.unshift({ name: 'docs', tip: 2, group: 'Branches' })
  return list
}
export type Change = { path: string; before?: string; after?: string; status: string }
export function changes(from: Tree, to: Tree): Change[] {
  return [...new Set([...Object.keys(from), ...Object.keys(to)])].sort().flatMap((path) => {
    const before = from[path],
      after = to[path]
    if (before === after) return []
    return [
      { path, before, after, status: before === undefined ? 'A' : after === undefined ? 'D' : 'M' },
    ]
  })
}
export function local(target: number, step: number, tick = 0): Record<string, Change[]> {
  if (target === 4) return { Unstaged: [{ path: 'README.md', status: '?', after: '# Scratch' }] }
  if (target === 2)
    return {
      Conflicts: [
        {
          path: usage,
          status: '!',
          before: guide,
          after: guide + '\n\n<<<<<<< HEAD\nNew examples\n=======\nUsage notes\n>>>>>>> docs',
        },
      ],
    }
  if (target !== 0) return {}
  const staged = step > 1 ? 14 : 10
  const working =
    settings(tick ? 12 + tick : step ? 14 : 12)
      .replace('limit: number', 'limit:  number')
      .replace('timeout: 3000', 'timeout: 4500') +
    `

export interface RetryPolicy {
  attempts: number
  baseDelay: number
  maxDelay: number
}

export const defaultPolicy: RetryPolicy = {
  attempts: 3,
  baseDelay: 250,
  maxDelay: 5000,
}

export function retryDelay(attempt: number, policy = defaultPolicy) {
  return Math.min(
    policy.maxDelay,
    policy.baseDelay * 2 ** attempt,
  )
}

export async function retry<T>(
  run: () => Promise<T>,
  policy = defaultPolicy,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run()
    } catch (error) {
      if (attempt + 1 >= policy.attempts) throw error
      const delay = retryDelay(attempt, policy)
      await new Promise(resolve => setTimeout(resolve, delay))
    }
  }
}`
  return {
    Unstaged: [
      ...(step > 1 ? [] : [{ path: options, status: 'M', before: settings(10), after: working }]),
      { path: 'notes.txt', status: '?', after: 'Check pagination with the next release.' },
    ],
    Staged: [
      { path: usage, status: 'A', after: guide },
      { path: options, status: 'M', before: settings(5), after: settings(staged) },
    ],
  }
}
