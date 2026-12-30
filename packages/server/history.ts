import { isUtf8 } from 'node:buffer'
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { relatedHistory } from './navigator.ts'
import {
  oidSchema,
  type Change,
  type ComparePage,
  type CompareQuery,
  type Commit,
  type CommitDetail,
  type GraphRow,
  type SearchPage,
  type SearchQuery,
  type Status,
} from '@forkette/contracts'
import {
  hash,
  ReadError,
  stat,
  unavailable,
  unsupported,
  type Git,
  type Repository,
} from './git.ts'
import { blob, display, kinds, type Pair } from './status.ts'

const MiB = 1024 * 1024
const idle = 5 * 60 * 1000
const branchPrefix = 'refs/heads/'
const graphColors = 8
const revisionMissing = () =>
  new ReadError(404, 'REVISION_MISSING', 'This commit is unavailable in the selected history.')
const cursorExpired = () => new ReadError(410, 'CURSOR_EXPIRED', 'Refresh history to continue.')
const invalidParent = () => new ReadError(400, 'INVALID_QUERY', 'The selected parent is invalid.')

function lines(buffer: Buffer) {
  const entries = buffer.toString().split('\n')
  if (entries.pop() !== '') throw unavailable()
  return entries
}

async function shallowFile(repo: Repository) {
  const path = join(repo.common, 'shallow')
  const info = await stat(path)
  if (!info) return Buffer.alloc(0)
  if (!info.isFile() || info.size > BigInt(MiB)) throw unsupported()
  return readFile(path)
}

export async function symbolicHead(git: Git, repo: Repository, signal?: AbortSignal) {
  return (
    await git(repo.root, ['symbolic-ref', '-q', 'HEAD'], 4096, signal, {
      allowedExitCodes: [1],
    })
  )
    .toString()
    .trimEnd()
}

export async function readRefs(
  git: Git,
  repo: Repository,
  signal?: AbortSignal,
  branchesOnly = false,
) {
  const symbolic = await symbolicHead(git, repo, signal)
  const headOid = (
    await git(
      repo.root,
      ['rev-parse', '--verify', '--quiet', symbolic ? 'HEAD' : 'HEAD^{commit}'],
      256,
      signal,
      {
        allowedExitCodes: [1],
      },
    )
  )
    .toString()
    .trimEnd()
  const output = await git(
    repo.root,
    [
      'for-each-ref',
      '--sort=refname',
      '--format=%(objectname)%00%(objecttype)%00%(refname)',
      'refs/heads',
      ...(branchesOnly ? [] : ['refs/remotes', 'refs/tags']),
    ],
    4 * MiB,
    signal,
  )
  const entries = lines(output).map((line) => line.split('\0'))
  const headEntry = entries.find((entry) => entry[2] === symbolic)
  let head: Status['head']
  if (symbolic.startsWith(branchPrefix)) {
    if ((headEntry?.[0] ?? '') !== headOid)
      throw new ReadError(409, 'BUSY', 'HEAD changed during the history read.', true)
    const branch = symbolic.slice(branchPrefix.length)
    if (headEntry && headEntry[1] !== 'commit') throw unavailable()
    head = headOid ? { kind: 'branch', branch, oid: headOid } : { kind: 'unborn', branch }
  } else {
    if (symbolic || !oidSchema.safeParse(headOid).success) throw unavailable()
    head = { kind: 'detached', oid: headOid }
  }

  let upstream: Status['upstream'] = null
  if (!branchesOnly && head.kind === 'branch') {
    const tracking = await git(
      repo.root,
      ['for-each-ref', '--count=1', '--format=%(upstream)%00%(upstream:track)', '--', symbolic],
      4096,
      signal,
    )
    const [ref, track] = tracking.toString().trimEnd().split('\0')
    if (ref) {
      const ahead = track.match(/ahead (\d+)/)
      const behind = track.match(/behind (\d+)/)
      const missing = track === '[gone]'
      const known = !missing && (!track || !!ahead || !!behind)
      upstream = {
        ref: ref.replace(/^refs\/(?:remotes|heads)\//, ''),
        ahead: known ? Number(ahead?.[1] ?? 0) : null,
        behind: known ? Number(behind?.[1] ?? 0) : null,
        state: missing ? 'missing' : known ? 'available' : 'unknown',
      }
    }
  }

  const annotated = [...new Set(entries.filter((entry) => entry[1] === 'tag').map(([oid]) => oid))]
  const peeled = new Map<string, string>()
  if (annotated.length) {
    // Only OIDs resolved by for-each-ref are sent to the batch reader.
    const targets = lines(
      await git(
        repo.root,
        ['cat-file', '--batch-check=%(objectname) %(objecttype)'],
        4 * MiB,
        signal,
        {
          input: annotated.map((oid) => oid + '^{commit}\n').join(''),
        },
      ),
    )
    if (targets.length !== annotated.length) throw unavailable()
    for (const [index, entry] of targets.entries()) {
      const [oid, type] = entry.split(' ')
      if (type === 'commit' && oidSchema.safeParse(oid).success) peeled.set(annotated[index], oid)
    }
  }
  const refs = new Map<string, string[]>()
  if (head.kind === 'detached') refs.set(head.oid, ['HEAD'])
  for (const [oid, type, name] of entries) {
    const tip = type === 'commit' ? oid : peeled.get(oid)
    if (!tip) continue
    if (!oidSchema.safeParse(tip).success) throw unavailable()
    const labels = refs.get(tip)
    if (labels) labels.push(name)
    else refs.set(tip, [name])
  }
  const shallow = await shallowFile(repo)
  const related = branchesOnly
    ? { worktrees: [], stashes: [] }
    : await relatedHistory(git, repo, signal)
  for (const { oid } of related.worktrees) if (oid && !refs.has(oid)) refs.set(oid, [])
  const generation = hash(
    repo.checkout.target.worktree,
    JSON.stringify([head, upstream, [...refs]]),
    shallow,
  )
  return {
    generation,
    refs,
    head,
    upstream,
    shallow: new Set(lines(shallow)),
    ...related,
    names: entries.map(([, , name]) => name),
  }
}

type RefState = Omit<Awaited<ReturnType<typeof readRefs>>, 'names' | 'worktrees' | 'stashes'>
type TreeComparison = Omit<ComparePage, 'items' | 'nextCursor'>
type ChangeList = {
  traversal: Traversal
  key: string
  items: Change[]
  pairs: Map<string, Pair>
  rawPaths: Map<string, { path: Buffer; previous?: Buffer }>
}
type Lane = { oid: string; color: number }
type Checkpoint = { offset: number; lanes: Lane[]; color: number }
type Cursor = Checkpoint & { limit: number }
export type Traversal = RefState & {
  nonce: string
  target: string
  updated: number
  order: string[]
  branchOrder?: string[]
  orderBytes: number
  positions: Map<string, number>
  cursors: Map<string, Cursor>
  comparisons: string[]
}

function iso(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) throw unavailable()
  return date.toISOString()
}

function offset(value: string) {
  // Git can spell UTC as Z in strict ISO author and committer timestamps.
  if (value.endsWith('Z')) return 0
  const match = value.match(/([+-])(\d\d):(\d\d)$/)
  if (!match) throw unavailable()
  return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]))
}

const format = '%H%x00%an%x00%aI%x00%s'
const metadataSuffix = {
  summary: '',
  detail: '%x00%cn%x00%cI%x00%B',
  message: '%x00%B',
  author: '%x00%ae',
}
export async function metadata(
  git: Git,
  repo: Repository,
  oids: string[],
  fields: keyof typeof metadataSuffix,
  signal: AbortSignal,
) {
  return (
    await git(
      repo.root,
      [
        'log',
        '--no-walk=unsorted',
        '--stdin',
        '-z',
        '--no-show-signature',
        '--no-notes',
        '--no-decorate',
        '--no-use-mailmap',
        '--no-patch',
        '--encoding=UTF-8',
        '--format=format:' + format + metadataSuffix[fields],
        '--',
      ],
      8 * MiB,
      signal,
      { input: oids.join('\n') + '\n' },
    )
  )
    .toString()
    .split('\0')
}

async function commitParents(
  git: Git,
  repo: Repository,
  traversal: Traversal,
  oid: string,
  signal: AbortSignal,
) {
  const position = traversal.positions.get(oid)
  if (position === undefined) throw revisionMissing()
  let parents = traversal.order[position].split(' ').slice(1)
  if (traversal.shallow.has(oid)) {
    const object = await git(repo.root, ['cat-file', 'commit', oid], 8 * MiB, signal)
    parents = object
      .toString()
      .split('\n\n', 1)[0]
      .split('\n')
      .filter((line) => line.startsWith('parent '))
      .map((line) => line.slice(7))
  }
  if (parents.some((parent) => !oidSchema.safeParse(parent).success)) throw unavailable()
  return parents
}

function commit(
  traversal: Traversal,
  fields: string[],
  expected: string,
  parents: string[],
): Commit {
  const [oid, author, date, subject] = fields
  if (oid !== expected || subject === undefined) throw unavailable()
  return {
    oid,
    parents,
    author,
    authoredAt: iso(date),
    subject,
    refs: traversal.refs.get(oid) ?? [],
  }
}

function graphRow(
  node: Commit,
  state: Checkpoint,
  positions: Map<string, number>,
  shallow: boolean,
): GraphRow {
  const prior = state.lanes
  const occupied = prior.findIndex((lane) => lane.oid === node.oid)
  const connected = occupied !== -1
  const lane = connected ? occupied : prior.length
  const nextColor = () => state.color++ % graphColors
  const color = connected ? prior[lane].color : nextColor()
  const next = prior.filter((_, index) => index !== occupied)
  const pending = new Set(next.map((entry) => entry.oid))
  let insertion = lane
  for (const [index, oid] of node.parents.entries()) {
    if (shallow || !positions.has(oid) || pending.has(oid)) continue
    if (next.length >= 1024) throw unsupported()
    next.splice(insertion++, 0, {
      oid,
      color: index === 0 ? color : nextColor(),
    })
    pending.add(oid)
  }
  const columns = new Map(next.map((entry, index) => [entry.oid, index]))
  const edges: GraphRow['edges'] = []
  for (const [from, entry] of prior.entries()) {
    if (from !== occupied)
      edges.push({
        from,
        to: columns.get(entry.oid)!,
        color: entry.color,
        through: true,
      })
  }
  for (const parent of node.parents) {
    const to = shallow ? undefined : columns.get(parent)
    edges.push(
      to === undefined
        ? { from: lane, to: lane, color, boundary: true, parent }
        : { from: lane, to, color: next[to].color, parent },
    )
  }
  state.lanes = next
  return {
    ...node,
    lane,
    color,
    connected,
    incoming: prior.length,
    outgoing: next.length,
    edges,
  }
}

type CursorQuery = { limit: number; cursor?: string; stash?: string }

function branchOrder(traversal: Traversal) {
  if (traversal.branchOrder) return traversal.branchOrder
  if (traversal.head.kind === 'unborn') return []
  // Topological order visits every child before its parents, including merge parents.
  const pending = new Set([traversal.head.oid])
  const order: string[] = []
  for (const row of traversal.order) {
    const [oid, ...parents] = row.split(' ')
    if (!pending.delete(oid)) continue
    order.push(row)
    for (const parent of parents) pending.add(parent)
  }
  traversal.branchOrder = order
  return order
}

export function pathLabel(raw: Buffer) {
  return raw
    .toString('latin1')
    .split('/')
    .map((part) => {
      const bytes = Buffer.from(part, 'latin1')
      return isUtf8(bytes)
        ? display(bytes.toString())
        : Array.from(bytes, (byte) => '\\x' + byte.toString(16).padStart(2, '0')).join('')
    })
    .join('/')
}

export type RawChange = {
  oid: string
  oldMode: string
  newMode: string
  oldId: string
  newId: string
  kind: string
  path: Buffer
  previous?: Buffer
}
export function* rawChanges(
  output: Buffer,
  width: number,
  singleOid?: string,
  numstat?: Set<string>,
): Generator<RawChange> {
  let start = 0
  function read() {
    const end = output.indexOf(0, start)
    if (end < 0 || end === start) throw unavailable()
    const entry = output.subarray(start, end)
    start = end + 1
    return entry
  }
  let oid = singleOid
  while (start < output.length) {
    const headerBytes = read()
    const record = headerBytes.toString()
    if (numstat && !record.startsWith(':')) {
      // With -z, a rename or copy has an empty path followed by two paths.
      const stats = record.match(/^(?:\d+|-)\t(?:\d+|-)\t/)
      if (!stats) throw unavailable()
      let path = headerBytes.subarray(stats[0].length)
      if (!path.length) {
        read()
        path = read()
      }
      numstat.add(path.toString('base64'))
      continue
    }
    if (!singleOid && oidSchema.safeParse(record).success) {
      oid = record
      continue
    }
    const header = record.match(/^:(\d{6}) (\d{6}) ([a-f0-9]+) ([a-f0-9]+) ([ACDMRT])\d*$/)
    if (!oid || !header || header[3].length !== width || header[4].length !== width)
      throw unavailable()
    const [, oldMode, newMode, oldId, newId, kind] = header
    const first = read()
    const renamed = kind === 'R' || kind === 'C'
    const path = renamed ? read() : first
    yield {
      oid,
      oldMode,
      newMode,
      oldId,
      newId,
      kind,
      path,
      previous: renamed ? first : undefined,
    }
  }
}

// Git's -G matches added and removed lines. Quote every ERE operator and
// expand ASCII letters explicitly because the Git runner uses the C locale.
function literalPattern(query: string) {
  return query.replace(/[a-zA-Z]|[.*+?^${}()|[\]\\]/g, (char) =>
    /[a-zA-Z]/.test(char) ? '[' + char.toLowerCase() + char.toUpperCase() + ']' : '\\' + char,
  )
}

async function matchingPaths(
  git: Git,
  repo: Repository,
  oids: string[],
  query: SearchQuery,
  signal: AbortSignal,
) {
  const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
  const output = await git(
    repo.root,
    [
      'diff-tree',
      '--stdin',
      '--root',
      '-r',
      '-m',
      '--first-parent',
      '--raw',
      '-z',
      '--no-ext-diff',
      '--no-textconv',
      '--ignore-submodules=none',
      '--find-renames',
      '-l1000',
      '--abbrev=' + width,
      ...(query.mode === 'diff' ? ['-G' + literalPattern(query.query)] : []),
      '--',
    ],
    8 * MiB,
    signal,
    { input: oids.join('\n') + '\n' },
  )
  const matches = new Map<string, string[]>()
  const needle = query.query.toLowerCase()
  for (const { oid, path, previous } of rawChanges(output, width)) {
    if (
      query.mode === 'path' &&
      !path.toString().toLowerCase().includes(needle) &&
      !previous?.toString().toLowerCase().includes(needle)
    )
      continue
    const paths = matches.get(oid) ?? []
    if (paths.length < 10) paths.push(pathLabel(path))
    matches.set(oid, paths)
  }
  return matches
}

export function historyReader(git: Git) {
  const traversals = new Map<string, Traversal>()
  let storedRows = 0
  let storedBytes = 0
  const cursors = new Map<string, Traversal>()
  const searchCursors = new Map<string, { key: string; offset: number }>()
  const comparisons = new Map<
    string,
    {
      traversal: Traversal
      pair: Pair
      working?: { snapshot: string; from: string }
    }
  >()
  const paths = new Map<string, { target: string; path: Buffer }>()
  let pathBytes = 0
  const changeLists = new Map<string, ChangeList>()

  function discard(traversal: Traversal) {
    traversals.delete(traversal.generation)
    storedRows -= traversal.order.length
    storedBytes -= traversal.orderBytes
    for (const id of traversal.cursors.keys()) cursors.delete(id)
    for (const id of traversal.comparisons) comparisons.delete(id)
    for (const [key, list] of changeLists) {
      if (list.traversal === traversal) changeLists.delete(key)
    }
  }

  function removeIdle() {
    for (const traversal of traversals.values()) {
      if (Date.now() - traversal.updated > idle) discard(traversal)
    }
  }

  function deletePath(id: string, path: Buffer) {
    paths.delete(id)
    pathBytes -= path.length
  }

  function rememberPath(target: string, path: Buffer) {
    const id = hash(target, path)
    const prior = paths.get(id)
    if (prior) deletePath(id, prior.path)
    while (paths.size >= 50000 || pathBytes + path.length > 16 * MiB) {
      const [oldest, entry] = paths.entries().next().value!
      deletePath(oldest, entry.path)
    }
    paths.set(id, { target, path: prior?.path ?? Buffer.from(path) })
    pathBytes += path.length
    return id
  }

  function pathInfo(target: string, path: Buffer, remember = true) {
    const id = (raw: Buffer) => (remember ? rememberPath(target, raw) : hash(target, raw))
    const directoryPathIds: string[] = []
    for (let slash = path.indexOf(47); slash >= 0; slash = path.indexOf(47, slash + 1)) {
      directoryPathIds.push(id(path.subarray(0, slash)))
    }
    return {
      pathId: id(path),
      displayPath: pathLabel(path),
      directoryPathIds,
    }
  }

  function path(repo: Repository, id: string) {
    const target = repo.checkout.target.worktree
    const entry = paths.get(id)
    if (entry?.target !== target) return undefined
    rememberPath(target, entry.path)
    return entry.path
  }

  async function current(
    repo: Repository,
    signal: AbortSignal,
    generation?: string,
    stash?: string,
  ) {
    removeIdle()
    const target = repo.checkout.target.worktree
    if (generation) {
      const traversal = traversals.get(generation)
      if (!traversal || traversal.target !== target) throw cursorExpired()
      traversal.updated = Date.now()
      return traversal
    }
    const refs = await readRefs(git, repo, signal)
    if (stash) {
      const index = refs.stashes.findIndex((item) => item.oid === stash)
      if (index < 0) throw revisionMissing()
      refs.refs.set(stash, ['stash@{' + index + '}'])
      refs.generation = hash(refs.generation, stash, String(index))
    }
    let traversal = traversals.get(refs.generation)
    if (!traversal) {
      const roots = [...refs.refs.keys()]
      const output = roots.length
        ? await git(
            repo.root,
            ['rev-list', '--topo-order', '--parents', '--missing=allow-any', '--stdin', '--'],
            48 * MiB,
            signal,
            { input: roots.join('\n') + '\n' },
          )
        : Buffer.alloc(0)
      traversal = traversals.get(refs.generation)
      if (!traversal) {
        const order = lines(output)
        if (order.length > 250000) throw unsupported()
        while (
          traversals.size >= 12 ||
          storedRows + order.length > 500000 ||
          storedBytes + output.length > 96 * MiB
        ) {
          const oldest = [...traversals.values()].reduce((a, b) => (a.updated < b.updated ? a : b))
          discard(oldest)
        }
        const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
        const positions = new Map(order.map((row, position) => [row.slice(0, width), position]))
        traversal = {
          generation: refs.generation,
          refs: refs.refs,
          head: refs.head,
          upstream: refs.upstream,
          shallow: refs.shallow,
          nonce: randomUUID(),
          target,
          order,
          orderBytes: output.length,
          positions,
          updated: Date.now(),
          cursors: new Map(),
          comparisons: [],
        }
        traversals.set(traversal.generation, traversal)
        storedRows += order.length
        storedBytes += output.length
      }
    }
    traversal.updated = Date.now()
    return traversal
  }

  async function page(repo: Repository, query: CursorQuery, signal: AbortSignal) {
    removeIdle()
    const traversal = query.cursor
      ? cursors.get(query.cursor)
      : await current(repo, signal, undefined, query.stash)
    const checkpoint = query.cursor && traversal?.cursors.get(query.cursor)
    if (
      !traversal ||
      traversal.target !== repo.checkout.target.worktree ||
      (query.cursor && (!checkpoint || checkpoint.limit !== query.limit))
    )
      throw cursorExpired()
    traversal.updated = Date.now()
    const state = checkpoint ? { ...checkpoint } : { offset: 0, lanes: [], color: 0 }
    const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
    const oids = traversal.order
      .slice(state.offset, state.offset + query.limit)
      .map((row) => row.slice(0, width))
    const items: GraphRow[] = []
    if (oids.length) {
      const fields = await metadata(git, repo, oids, 'summary', signal)
      if (fields.length !== oids.length * 4) throw unavailable()
      for (const [index, oid] of oids.entries()) {
        const parents = await commitParents(git, repo, traversal, oid, signal)
        const shallow = traversal.shallow.has(oid)
        const node = commit(traversal, fields.slice(index * 4, index * 4 + 4), oid, parents)
        items.push(graphRow(node, state, traversal.positions, shallow))
      }
    }
    if (traversals.get(traversal.generation) !== traversal) throw cursorExpired()
    state.offset += oids.length
    const nextCursor =
      state.offset < traversal.order.length
        ? hash(traversal.nonce, 'graph cursor', String(query.limit), String(state.offset))
        : null
    if (nextCursor) {
      if (!traversal.cursors.has(nextCursor) && traversal.cursors.size >= 4096) {
        const oldest = traversal.cursors.keys().next().value!
        traversal.cursors.delete(oldest)
        cursors.delete(oldest)
      }
      traversal.cursors.set(nextCursor, { ...state, limit: query.limit })
      cursors.set(nextCursor, traversal)
    }
    return {
      generation: traversal.generation,
      data: {
        items,
        nextCursor,
        head: traversal.head,
        upstream: traversal.upstream,
      },
    }
  }

  async function search(
    repo: Repository,
    query: SearchQuery & { limit: number },
    signal: AbortSignal,
  ): Promise<SearchPage> {
    const traversal = await current(repo, signal, query.generation)
    const { mode, scope, limit, cursor } = query
    const key = hash(traversal.nonce, mode, scope, query.query, String(limit))
    const prior = cursor && searchCursors.get(cursor)
    if (cursor && (!prior || prior.key !== key)) throw cursorExpired()
    const order = scope === 'branch' ? branchOrder(traversal) : traversal.order
    const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
    const needle = query.query.toLowerCase()
    const items: SearchPage['items'] = []
    const start = prior ? prior.offset : 0
    // Bound the work even for a rare match. A page can advance without a hit.
    const batchSize = mode === 'diff' ? 64 : mode === 'path' ? 256 : 1024
    const rows = order.slice(start, start + batchSize)
    const oids = rows.map((row) => row.slice(0, width))
    const byPath = mode === 'path' || mode === 'diff'
    // Git treats a shallow boundary as a root. A diff there would falsely
    // report every file as newly added. Also skip unavailable first parents.
    const readable = byPath
      ? oids.filter((oid, index) => {
          const parent = rows[index].slice(width + 1, width * 2 + 1)
          return !traversal.shallow.has(oid) && (!parent || traversal.positions.has(parent))
        })
      : oids
    const matches =
      byPath && readable.length
        ? await matchingPaths(git, repo, readable, query, signal)
        : undefined
    const candidates = matches ? readable.filter((oid) => matches.has(oid)) : readable
    const fields = candidates.length
      ? await metadata(git, repo, candidates, byPath ? 'summary' : mode, signal)
      : []
    const stride = byPath ? 4 : 5
    if (fields.length !== candidates.length * stride) throw unavailable()
    let bytes = 0
    let scanned = start + oids.length
    for (const [index, oid] of candidates.entries()) {
      signal.throwIfAborted()
      const values = fields.slice(index * stride, (index + 1) * stride)
      if (values[0] !== oid) throw unavailable()
      if (
        mode === 'message' &&
        !oid.startsWith(needle) &&
        !values[4].toLowerCase().includes(needle)
      )
        continue
      if (
        mode === 'author' &&
        !values[1].toLowerCase().includes(needle) &&
        !values[4].toLowerCase().includes(needle)
      )
        continue
      const parents = await commitParents(git, repo, traversal, oid, signal)
      const item = {
        ...commit(traversal, values, oid, parents),
        paths: matches?.get(oid) ?? [],
      }
      bytes += Buffer.byteLength(JSON.stringify(item))
      if (bytes > 8 * MiB) throw unsupported()
      items.push(item)
      if (items.length === limit || bytes >= MiB) {
        scanned = start + oids.indexOf(oid) + 1
        break
      }
    }
    if (traversals.get(traversal.generation) !== traversal) throw cursorExpired()
    const nextCursor = scanned < order.length ? hash(key, String(scanned)) : null
    if (nextCursor) {
      if (searchCursors.size >= 1024) searchCursors.delete(searchCursors.keys().next().value!)
      searchCursors.set(nextCursor, { key, offset: scanned })
    }
    return {
      items,
      nextCursor,
      scanned,
      total: order.length,
      incomplete: readable.length < oids.length,
    }
  }

  async function detail(
    repo: Repository,
    oid: string,
    generation: string | undefined,
    signal: AbortSignal,
  ) {
    const traversal = await current(repo, signal, generation)
    const parents = await commitParents(git, repo, traversal, oid, signal)
    const fields = await metadata(git, repo, [oid], 'detail', signal)
    if (fields.length !== 7) throw unavailable()
    const node = commit(traversal, fields, oid, parents)
    const data: CommitDetail = {
      ...node,
      committer: fields[4],
      committedAt: iso(fields[5]),
      message: fields[6],
      authorOffsetMinutes: offset(fields[2]),
      committerOffsetMinutes: offset(fields[5]),
    }
    return { traversal, data }
  }

  async function pin(repo: Repository, generation: string, oid: string, signal: AbortSignal) {
    const traversal = await current(repo, signal, generation)
    if (!traversal.positions.has(oid)) throw revisionMissing()
    return traversal
  }

  async function avatars(
    repo: Repository,
    generation: string,
    oids: string[],
    signal: AbortSignal,
  ) {
    const traversal = await current(repo, signal, generation)
    if (oids.some((oid) => !traversal.positions.has(oid))) throw revisionMissing()
    const fields = await metadata(git, repo, oids, 'author', signal)
    if (fields.length !== oids.length * 5) throw unavailable()
    const hashes: Record<string, string> = {}
    for (const [index, oid] of oids.entries()) {
      if (fields[index * 5] !== oid) throw unavailable()
      const email = fields[index * 5 + 4].trim().toLowerCase()
      if (email) hashes[oid] = createHash('sha256').update(email).digest('hex')
    }
    return hashes
  }

  function fileChange(traversal: Traversal, parentKey: string, record: RawChange, remember = true) {
    return treeChange(
      traversal,
      hash('commit comparison', record.oid, parentKey),
      ['Parent ' + (parentKey || '1'), 'Commit'],
      record,
      remember,
    )
  }

  function treeChange(
    traversal: Traversal,
    key: string,
    [left, right]: readonly [string, string],
    { oldMode, newMode, oldId, newId, kind, path, previous }: RawChange,
    remember = true,
  ) {
    const info = pathInfo(traversal.target, path, remember)
    const comparisonId = hash(traversal.nonce, key, info.pathId)
    const pair = {
      left: blob(left, oldMode, oldId),
      right: blob(right, newMode, newId),
    }
    const change: Change = {
      ...info,
      previousPath: previous ? pathLabel(previous) : undefined,
      previousPathId: previous ? pathInfo(traversal.target, previous, remember).pathId : undefined,
      kind: kinds[kind],
      oldMode: pair.left?.mode ?? null,
      newMode: pair.right?.mode ?? null,
      comparisonId,
    }
    return { change, pair }
  }

  async function changes(
    repo: Repository,
    oid: string,
    generation: string | undefined,
    parent: number | undefined,
    signal: AbortSignal,
  ) {
    const traversal = await current(repo, signal, generation)
    const cacheKey = hash(traversal.nonce, oid, String(parent ?? 'default'))
    const cached = cachedChanges(cacheKey)
    if (cached) return cached
    const parents = await commitParents(git, repo, traversal, oid, signal)
    if (parent !== undefined && parent > parents.length) throw invalidParent()
    const base = parents[(parent ?? 1) - 1]
    // Shallow commits retain their real parent IDs for display. An object
    // left in the local store outside this traversal is not a readable base.
    if (base && !traversal.positions.has(base)) throw unavailable()
    const parentKey = base ? String(parent ?? 1) : ''
    const key = hash(traversal.nonce, oid, parentKey)
    return readChanges(
      repo,
      { traversal, oid, base, cacheKey, key },
      (record) => fileChange(traversal, parentKey, record, false),
      signal,
    )
  }

  function cachedChanges(cacheKey: string) {
    const cached = changeLists.get(cacheKey)
    if (cached) {
      changeLists.delete(cacheKey)
      changeLists.set(cacheKey, cached)
    }
    return cached
  }

  async function readChanges(
    repo: Repository,
    {
      traversal,
      oid,
      base,
      cacheKey,
      key,
    }: {
      traversal: Traversal
      oid: string
      base?: string
      cacheKey: string
      key: string
    },
    describe: (record: RawChange) => ReturnType<typeof fileChange>,
    signal: AbortSignal,
  ): Promise<ChangeList> {
    const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
    const output = await git(
      repo.root,
      [
        'diff-tree',
        '-r',
        '--no-commit-id',
        '--raw',
        '-z',
        '--no-ext-diff',
        '--no-textconv',
        '--ignore-submodules=none',
        '--find-renames',
        '-l1000',
        '--abbrev=' + width,
        ...(base ? [base, oid] : ['--root', oid]),
        '--',
      ],
      8 * MiB,
      signal,
    )
    const items: Change[] = []
    const pairs = new Map<string, Pair>()
    const rawPaths = new Map<string, { path: Buffer; previous?: Buffer }>()
    for (const record of rawChanges(output, width, oid)) {
      if (items.length >= 50000) throw unsupported()
      const { change, pair } = describe(record)
      items.push(change)
      pairs.set(change.comparisonId, pair)
      rawPaths.set(change.comparisonId, {
        path: record.path,
        previous: record.previous,
      })
    }
    const list = {
      traversal,
      key,
      items,
      pairs,
      rawPaths,
    }
    if (traversals.get(traversal.generation) !== traversal) throw cursorExpired()
    if (changeLists.size >= 8) changeLists.delete(changeLists.keys().next().value!)
    changeLists.set(cacheKey, list)
    return list
  }

  async function checkShallow(repo: Repository, traversal: Traversal) {
    const shallow = new Set(lines(await shallowFile(repo)))
    if (
      shallow.size !== traversal.shallow.size ||
      [...shallow].some((oid) => !traversal.shallow.has(oid))
    )
      throw cursorExpired()
  }

  async function timestampOrder(repo: Repository, from: string, to: string, signal: AbortSignal) {
    const output = await git(
      repo.root,
      ['rev-list', '--no-walk=unsorted', '--timestamp', from, to, '--'],
      256,
      signal,
    )
    const timestamps = new Map(
      lines(output).map((line) => {
        const [timestamp, oid] = line.split(' ')
        return [oid, Number(timestamp)]
      }),
    )
    const first = timestamps.get(from)
    const second = timestamps.get(to)
    if (
      first === undefined ||
      second === undefined ||
      !Number.isSafeInteger(first) ||
      !Number.isSafeInteger(second)
    )
      throw unavailable()
    return first < second || (first === second && from < to) ? [from, to] : [to, from]
  }

  async function compare(
    repo: Repository,
    query: CompareQuery,
    signal: AbortSignal,
  ): Promise<ChangeList & { comparison: TreeComparison }> {
    const { mode, generation, auto } = query
    let { from, to } = query
    const invalidBase = () =>
      new ReadError(400, 'INVALID_QUERY', 'The selected merge base is invalid.')
    if (mode === 'direct' && query.base) throw invalidBase()
    if (mode === 'merge-base' && auto)
      throw new ReadError(400, 'INVALID_QUERY', 'Automatic ordering requires direct mode.')
    const traversal = await current(repo, signal, generation)
    if (!traversal.positions.has(from) || !traversal.positions.has(to)) throw revisionMissing()
    const key = hash(traversal.nonce, 'compare page', from, to, mode, query.base ?? '', auto ?? '')
    let status: TreeComparison['status'] = 'ready'
    let bases: string[] = []
    let base: string | null = null
    if (mode === 'merge-base' || auto) {
      await checkShallow(repo, traversal)
      const candidates =
        from === to
          ? [from]
          : lines(
              await git(repo.root, ['merge-base', '--all', from, to], 1024 * 65, signal, {
                allowedExitCodes: [1],
              }),
            )
      if (candidates.length > 1024) throw unsupported()
      if (candidates.some((oid) => !traversal.positions.has(oid))) throw unavailable()
      if (auto) {
        if (candidates.includes(to)) [from, to] = [to, from]
        else if (!candidates.includes(from))
          [from, to] = await timestampOrder(repo, from, to, signal)
      } else {
        // Boundaries behind a known base cannot change the result. A boundary
        // in the remaining history may hide another best common ancestor.
        let incomplete = false
        if (traversal.shallow.size && !candidates.includes(from) && !candidates.includes(to)) {
          const roots = [from, to, ...candidates.map((oid) => '^' + oid)]
          const remaining = await git(repo.root, ['rev-list', '--stdin', '--'], 16 * MiB, signal, {
            input: roots.join('\n') + '\n',
          })
          incomplete = lines(remaining).some((oid) => traversal.shallow.has(oid))
        }
        if (incomplete) status = 'shallow'
        else if (!candidates.length) status = 'none'
        else {
          bases = candidates.sort()
          if (query.base && !bases.includes(query.base)) throw invalidBase()
          base = query.base ?? (bases.length === 1 ? bases[0] : null)
          if (!base) status = 'multiple'
        }
        if (query.base && !base) throw invalidBase()
      }
      await checkShallow(repo, traversal)
    }
    const comparison = { from, to, mode, base, bases, status }
    if (status !== 'ready')
      return {
        comparison,
        traversal,
        key,
        items: [],
        pairs: new Map(),
        rawPaths: new Map(),
      }
    const source = base ?? from
    const cacheKey = hash(traversal.nonce, 'compare trees', mode, source, to)
    const sourceLabel = (base ? 'Merge base ' : 'From ') + source.slice(0, 8)
    const list =
      cachedChanges(cacheKey) ??
      (await readChanges(
        repo,
        { traversal, oid: to, base: source, key, cacheKey },
        (record) =>
          treeChange(traversal, cacheKey, [sourceLabel, 'To ' + to.slice(0, 8)], record, false),
        signal,
      ))
    return { ...list, key, comparison }
  }

  function issue(
    traversal: Traversal,
    items: Change[],
    pairs: Map<string, Pair>,
    rawPaths?: Map<string, { path: Buffer; previous?: Buffer }>,
    working?: { snapshot: string; from: string },
  ) {
    if (traversals.get(traversal.generation) !== traversal) throw cursorExpired()
    for (const { comparisonId } of items) {
      const record = rawPaths?.get(comparisonId)
      if (record) {
        pathInfo(traversal.target, record.path)
        if (record.previous) pathInfo(traversal.target, record.previous)
      }
      if (comparisons.has(comparisonId)) continue
      comparisons.set(comparisonId, {
        traversal,
        pair: pairs.get(comparisonId)!,
        working,
      })
      traversal.comparisons.push(comparisonId)
      if (traversal.comparisons.length > 50000) comparisons.delete(traversal.comparisons.shift()!)
    }
  }

  function comparison(repo: Repository, id: string) {
    removeIdle()
    const entry = comparisons.get(id)
    if (!entry || entry.traversal.target !== repo.checkout.target.worktree) return undefined
    entry.traversal.updated = Date.now()
    return {
      generation: entry.traversal.generation,
      nonce: entry.traversal.nonce,
      pair: entry.pair,
      working: entry.working,
    }
  }

  return {
    page,
    search,
    compare,
    detail,
    avatars,
    changes,
    issue,
    fileChange,
    pin,
    path,
    pathInfo,
    comparison,
    forget(target: string) {
      for (const traversal of traversals.values()) {
        if (traversal.target === target) discard(traversal)
      }
      for (const [id, entry] of paths) if (entry.target === target) deletePath(id, entry.path)
    },
  }
}
