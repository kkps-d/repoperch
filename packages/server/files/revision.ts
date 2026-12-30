import { isUtf8 } from 'node:buffer'
import type { RevisionBlob, TreeEntry } from '@repoperch/contracts'
import { ReadError, unavailable, unsupported, type Git, type Repository } from '../git/index.ts'
import { pathLabel } from '../git/raw-changes.ts'
import type { FileContext, Input, Paging } from './reader.ts'
const MiB = 1024 * 1024
const textLimit = MiB
const pathMissing = () =>
  new ReadError(404, 'PATH_MISSING', 'This path is unavailable in the selected revision.')
export type Entry = {
  name: Buffer
  oid: string
  mode: string
  kind: TreeEntry['kind']
}
export function width(repo: Repository) {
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

export async function lookup(git: Git, input: Input, path: Buffer) {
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

export function revisionFiles({ git, history, cursor, next, key }: FileContext) {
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

  return { tree, blob }
}
