import { isUtf8 } from 'node:buffer'
import type {
  BlameLine,
  BlamePage,
  FileHistoryPage,
  FileRevision,
  RevisionBlob,
  TreeEntry,
} from '@forkette/contracts'
import { hash, ReadError, unavailable, unsupported, type Git, type Repository } from './git.ts'
import { metadata, pathLabel, rawChanges, type historyReader, type Traversal } from './history.ts'
import type { Pair } from './status.ts'

const MiB = 1024 * 1024
const textLimit = MiB
const pathMissing = () =>
  new ReadError(404, 'PATH_MISSING', 'This path is unavailable in the selected revision.')
const cursorExpired = () => new ReadError(410, 'CURSOR_EXPIRED', 'Refresh the list to continue.')
type Paging = { cursor?: string; limit: number }
type Input = {
  repo: Repository
  traversal: Traversal
  oid: string
  signal: AbortSignal
}
type Entry = {
  name: Buffer
  oid: string
  mode: string
  kind: TreeEntry['kind']
}
type HistoryOffset = { oid: string; path: Buffer }
type Cursor = { key: string; state: HistoryOffset | number }

function width(repo: Repository) {
  return repo.checkout.objectFormat === 'sha1' ? 40 : 64
}

async function directory(git: Git, input: Input, tree: string): Promise<Entry[]> {
  const { repo, signal } = input
  const output = await git(repo.root, ['ls-tree', '-z', '--full-tree', tree, '--'], 8 * MiB, signal)
  const entries: Entry[] = []
  for (let start = 0; start < output.length;) {
    const end = output.indexOf(0, start)
    const tab = output.indexOf(9, start)
    if (end < 0 || tab < 0 || tab >= end - 1) throw unavailable()
    const header = output
      .subarray(start, tab)
      .toString()
      .match(/^(040000 tree|100644 blob|100755 blob|120000 blob|160000 commit) ([a-f0-9]+)$/)
    const name = output.subarray(tab + 1, end)
    if (!header || header[2].length !== width(repo) || name.includes(47)) throw unavailable()
    const mode = header[1].slice(0, 6)
    const kind =
      mode === '040000'
        ? 'tree'
        : mode === '160000'
          ? 'submodule'
          : mode === '120000'
            ? 'symlink'
            : 'file'
    entries.push({ name, oid: header[2], mode, kind })
    if (entries.length > 50000) throw unsupported()
    start = end + 1
  }
  return entries
}

async function lookup(git: Git, input: Input, path: Buffer) {
  let oid = input.oid
  let levels = 0
  for (let start = 0; start < path.length;) {
    if (++levels > 256) throw unsupported()
    const slash = path.indexOf(47, start)
    const end = slash < 0 ? path.length : slash
    const segment = path.subarray(start, end)
    const entry = (await directory(git, input, oid)).find(({ name }) => name.equals(segment))
    if (!entry || (slash >= 0 && entry.kind !== 'tree')) throw pathMissing()
    if (slash < 0) return entry
    oid = entry.oid
    start = slash + 1
  }
  throw pathMissing()
}

function quotedPath(value: Buffer) {
  if (value[0] !== 34) return value
  if (value.at(-1) !== 34) throw unavailable()
  const result: number[] = []
  const escapes: Record<number, number> = {
    34: 34,
    92: 92,
    97: 7,
    98: 8,
    116: 9,
    110: 10,
    118: 11,
    102: 12,
    114: 13,
  }
  for (let index = 1; index < value.length - 1; index++) {
    const byte = value[index]
    if (byte !== 92) {
      result.push(byte)
      continue
    }
    const next = value[++index]
    if (escapes[next] !== undefined) {
      result.push(escapes[next])
      continue
    }
    const octal = value.subarray(index, index + 3).toString('ascii')
    if (!/^[0-3][0-7]{2}$/.test(octal)) throw unavailable()
    result.push(Number.parseInt(octal, 8))
    index += 2
  }
  return Buffer.from(result)
}

export function fileReader(git: Git, history: ReturnType<typeof historyReader>) {
  const cursors = new Map<string, Cursor>()
  function cursor(key: string, id?: string) {
    if (!id) return undefined
    const result = cursors.get(id)
    if (!result || result.key !== key) throw cursorExpired()
    return result.state
  }

  function next(key: string, state: Cursor['state']) {
    const id =
      typeof state === 'number' ? hash(key, String(state)) : hash(key, state.oid, state.path)
    if (cursors.size >= 1024) cursors.delete(cursors.keys().next().value!)
    cursors.set(id, { key, state })
    return id
  }

  function key(input: Input, resource: string, path: Buffer | undefined, limit: number) {
    return hash(input.traversal.nonce, resource, input.oid, path ?? '', String(limit))
  }

  async function tree(input: Input, path: Buffer | undefined, query: Paging) {
    const id = key(input, 'tree', path, query.limit)
    const offset = (cursor(id, query.cursor) as number | undefined) ?? 0
    const root = path && (await lookup(git, input, path))
    if (root && root.kind !== 'tree') throw pathMissing()
    const entries = await directory(git, input, root?.oid ?? input.oid)
    const ordered = [
      ...entries.filter((entry) => entry.kind === 'tree'),
      ...entries.filter((entry) => entry.kind !== 'tree'),
    ]
    const end = offset + query.limit
    const items = ordered.slice(offset, end).map(({ name, kind, mode, oid }): TreeEntry => ({
      ...history.pathInfo(
        input.traversal.target,
        path ? Buffer.concat([path, Buffer.from('/'), name]) : name,
      ),
      name: pathLabel(name),
      kind,
      mode,
      oid,
    }))
    return { items, nextCursor: end < ordered.length ? next(id, end) : null }
  }

  async function blob(input: Input, path: Buffer): Promise<RevisionBlob> {
    const entry = await lookup(git, input, path)
    const { mode, oid, kind } = entry
    if (kind === 'tree') throw pathMissing()
    const { pathId, displayPath } = history.pathInfo(input.traversal.target, path)
    const result = { pathId, displayPath, mode, oid }
    if (kind === 'submodule') return { ...result, kind, bytes: null, text: null }
    const { repo, signal } = input
    const size = (await git(repo.root, ['cat-file', '-s', oid], 64, signal)).toString()
    if (!/^\d+\n$/.test(size) || !Number.isSafeInteger(Number(size))) throw unavailable()
    const bytes = Number(size)
    if (bytes > textLimit) return { ...result, kind: 'large', bytes, text: null }
    const body = await git(repo.root, ['cat-file', 'blob', oid], textLimit, signal)
    if (body.length !== bytes) throw unavailable()
    if (!isUtf8(body) || body.includes(0))
      return { ...result, kind: kind === 'symlink' ? kind : 'binary', bytes, text: null }
    const text = body.toString()
    if (kind === 'symlink') return { ...result, kind, bytes, text }
    const lfs =
      /^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\noid sha256:[a-f0-9]{64}\r?\nsize \d+(?:\r?\n|$)/.test(
        text,
      )
    return { ...result, kind: lfs ? 'lfs' : 'text', bytes, text }
  }

  async function fileHistory(
    input: Input,
    initialPath: Buffer,
    query: Paging,
  ): Promise<FileHistoryPage> {
    const { repo, traversal, signal } = input
    const id = key(input, 'file history', initialPath, query.limit)
    const state = cursor(id, query.cursor) as HistoryOffset | undefined
    let oid: string | undefined = state?.oid ?? input.oid
    let path = state?.path ?? initialPath
    let incomplete = false
    const matches: Omit<FileRevision, 'author' | 'authoredAt' | 'subject'>[] = []
    const pairs = new Map<string, Pair>()
    let more = true
    // Compare complete trees for rename detection and match raw path bytes.
    // Stop each batch at a merge, where the next parent may change.
    for (let scanned = 0; oid && scanned < 256 && more;) {
      const batch: { oid: string; parents: string[] }[] = []
      while (oid && batch.length < 16) {
        if (traversal.shallow.has(oid)) {
          incomplete = true
          oid = undefined
          break
        }
        const position = traversal.positions.get(oid)
        if (position === undefined) {
          incomplete = true
          oid = undefined
          break
        }
        const [, ...parents] = traversal.order[position].split(' ')
        const [parent] = parents
        if (parent && !traversal.positions.has(parent)) {
          incomplete = true
          oid = undefined
          break
        }
        batch.push({ oid, parents })
        oid = parent
        if (parents.length > 1) break
      }
      if (!batch.length) break
      scanned += batch.length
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
          '--abbrev=' + width(repo),
          '--',
        ],
        8 * MiB,
        signal,
        { input: batch.map((commit) => commit.oid).join('\n') + '\n' },
      )
      const parentsByOid = new Map(batch.map((commit) => [commit.oid, commit.parents]))
      let matchedOid: string | undefined
      for (const record of rawChanges(output, width(repo))) {
        if (record.oid === matchedOid || !record.path.equals(path)) continue
        matchedOid = record.oid
        const parents = parentsByOid.get(record.oid)
        if (!parents) throw unavailable()
        const [parentOid, ...otherParents] = parents
        // If a merge takes the file unchanged from another parent, take
        // that history. Record a merge that resolves the file differently.
        let selectedParent: string | undefined
        for (const parent of otherParents.slice(0, 32)) {
          if (!traversal.positions.has(parent)) continue
          let entry: Entry | undefined
          try {
            entry = await lookup(git, { ...input, oid: parent }, path)
          } catch (error) {
            if (!(error instanceof ReadError) || error.code !== 'PATH_MISSING') throw error
          }
          if (
            (entry?.oid === record.newId && entry.mode === record.newMode) ||
            (!entry && record.newMode === '000000')
          ) {
            selectedParent = parent
            break
          }
        }
        if (selectedParent) {
          oid = selectedParent
          break
        }
        const { change, pair } = history.fileChange(traversal, parentOid ? '1' : '', record)
        const { pathId, displayPath, previousPath, previousPathId, kind, comparisonId } = change
        matches.push({
          oid: record.oid,
          pathId,
          displayPath,
          previousPath,
          previousPathId,
          kind,
          parentOid,
          comparisonId,
          change,
        })
        pairs.set(comparisonId, pair)
        if (record.kind === 'R' && record.previous) path = record.previous
        if (kind === 'add' || kind === 'copy' || matches.length === query.limit) {
          oid = kind === 'add' || kind === 'copy' ? undefined : parentOid
          // The next request will report a boundary if it has not reached it yet.
          if (oid || kind === 'add' || kind === 'copy') incomplete = false
          more = false
          break
        }
      }
    }
    const fields = matches.length
      ? await metadata(
          git,
          repo,
          matches.map((match) => match.oid),
          'summary',
          signal,
        )
      : []
    if (fields.length !== matches.length * 4) throw unavailable()
    const items = matches.map((match, index): FileRevision => {
      const [oid, author, date, subject] = fields.slice(index * 4, index * 4 + 4)
      if (oid !== match.oid || !Number.isFinite(Date.parse(date))) throw unavailable()
      return {
        ...match,
        author,
        authoredAt: new Date(date).toISOString(),
        subject,
      }
    })
    history.issue(
      traversal,
      items.flatMap(({ change }) => (change ? [change] : [])),
      pairs,
    )
    return {
      items,
      incomplete,
      nextCursor: oid ? next(id, { oid, path: Buffer.from(path) }) : null,
    }
  }

  async function blame(input: Input, path: Buffer, query: Paging): Promise<BlamePage> {
    const { repo, traversal, oid, signal } = input
    const id = key(input, 'blame', path, query.limit)
    const offset = (cursor(id, query.cursor) as number | undefined) ?? 0
    const source = await blob(input, path)
    if (source.kind !== 'text' || !isUtf8(path)) throw unsupported()
    if (!source.text) return { items: [], nextCursor: null }
    const sourceLines = source.text.split('\n')
    if (sourceLines.at(-1) === '') sourceLines.pop()
    const end = Math.min(sourceLines.length, offset + query.limit)
    const output = await git(
      repo.root,
      [
        '-c',
        'blame.ignoreRevsFile=',
        '-c',
        'core.quotePath=true',
        'blame',
        '--no-textconv',
        '--no-progress',
        '--root',
        '--line-porcelain',
        '--encoding=UTF-8',
        '-L',
        offset + 1 + ',' + end,
        oid,
        '--',
        path.toString(),
      ],
      8 * MiB,
      signal,
    )
    const items: BlameLine[] = []
    let header: RegExpMatchArray | null = null
    const fields = new Map<string, Buffer>()
    for (let start = 0; start < output.length;) {
      const newline = output.indexOf(10, start)
      if (newline < 0) throw unavailable()
      const entry = output.subarray(start, newline)
      start = newline + 1
      if (!header) {
        header = entry.toString().match(/^([a-f0-9]+) (\d+) (\d+)(?: \d+)?$/)
        if (!header || header[1].length !== width(repo) || !traversal.positions.has(header[1]))
          throw unavailable()
      } else if (entry[0] === 9) {
        const line = Number(header[3])
        const originalLine = Number(header[2])
        const text = entry.subarray(1).toString()
        const name = fields.get('filename')
        const date = fields.get('author-time')?.toString()
        if (
          !name?.length ||
          !date ||
          !/^-?\d+$/.test(date) ||
          !Number.isSafeInteger(originalLine) ||
          originalLine < 1 ||
          line !== offset + items.length + 1 ||
          text !== sourceLines[line - 1]
        )
          throw unavailable()
        const authoredAt = new Date(Number(date) * 1000)
        if (!Number.isFinite(authoredAt.valueOf())) throw unavailable()
        const { pathId, displayPath } = history.pathInfo(traversal.target, quotedPath(name))
        items.push({
          oid: header[1],
          pathId,
          displayPath,
          line,
          originalLine,
          text,
          author: fields.get('author')?.toString() ?? '',
          authoredAt: authoredAt.toISOString(),
          subject: fields.get('summary')?.toString() ?? '',
          boundary: fields.has('boundary') || traversal.shallow.has(header[1]),
        })
        header = null
        fields.clear()
      } else {
        const space = entry.indexOf(32)
        fields.set(
          entry.subarray(0, space < 0 ? entry.length : space).toString(),
          space < 0 ? Buffer.alloc(0) : entry.subarray(space + 1),
        )
      }
    }
    if (header || items.length !== end - offset) throw unavailable()
    return {
      items,
      nextCursor: end < sourceLines.length ? next(id, end) : null,
    }
  }

  return { tree, blob, fileHistory, blame }
}
