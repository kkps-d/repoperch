import { constants } from 'node:fs'
import { open, readlink } from 'node:fs/promises'
import { isUtf8 } from 'node:buffer'
import { diffArrays } from 'diff'
import type { Diff } from '@repoperch/contracts'
import { hash, stale, unavailable, type Git, type Repository } from '../git/index.ts'
import { imagePreview } from './images.ts'
import { fileVersion, type Input, type Pair } from './status.ts'

type Options = {
  comparisonId: string
  context: number
  whitespace: 'exact' | 'ignore'
  size: 'normal' | 'expanded'
}

async function load(
  git: Git,
  root: string,
  input: Input | null,
  limit: number,
  signal: AbortSignal,
) {
  if (!input) return { endpoint: null, data: Buffer.alloc(0) }
  const { label, version, path, mode } = input
  if (mode === '160000')
    return {
      endpoint: { label, version, bytes: null },
      data: Buffer.from(version),
    }
  const bytes =
    input.bytes ?? Number((await git(root, ['cat-file', '-s', version], 64, signal)).toString())
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw unavailable()
  const endpoint = { label, version, bytes }
  if (bytes > limit) return { endpoint, data: null }
  if (!path) {
    const data = await git(root, ['cat-file', 'blob', version], limit, signal)
    if (data.length !== bytes) throw unavailable()
    return { endpoint, data }
  }
  if (mode === '120000') {
    const data = await readlink(path, { encoding: 'buffer' })
    return { endpoint: { ...endpoint, version: hash(mode, data) }, data }
  }
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  )
  try {
    // Verify the open descriptor itself in case the path was replaced after status.
    const info = await file.stat({ bigint: true })
    if (!info.isFile() || fileVersion(info) !== version) throw stale()
    const data = Buffer.alloc(bytes)
    let offset = 0
    while (offset < bytes) {
      const { bytesRead } = await file.read(data, offset, bytes - offset, offset)
      if (!bytesRead) throw stale()
      offset += bytesRead
    }
    if (fileVersion(await file.stat({ bigint: true })) !== version) throw stale()
    return { endpoint: { ...endpoint, version: hash(mode, data) }, data }
  } finally {
    await file.close()
  }
}

type Line = Diff['hunks'][number]['lines'][number]
function hunks(before: string, after: string, options: Options, maxLines: number) {
  const left = before.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const right = after.match(/[^\n]*\n|[^\n]+$/g) ?? []
  if (left.length > maxLines || right.length > maxLines) return null
  const changes = diffArrays(left, right, {
    timeout: 500,
    comparator: (a, b) =>
      options.whitespace === 'ignore' ? a.replace(/\s/g, '') === b.replace(/\s/g, '') : a === b,
  })
  if (!changes) return null
  const rows: Line[] = []
  let old = 0
  let current = 0
  for (const part of changes) {
    for (const value of part.value) {
      const ending = value.endsWith('\r\n') ? 'crlf' : value.endsWith('\n') ? 'lf' : 'none'
      rows.push({
        kind: part.added ? 'add' : part.removed ? 'delete' : 'context',
        oldLine: part.added ? null : ++old,
        newLine: part.removed ? null : ++current,
        text: value.slice(0, value.length - (ending === 'crlf' ? 2 : ending === 'lf' ? 1 : 0)),
        ending,
      })
    }
  }
  const result: Diff['hunks'] = []
  let start = 0
  let end = 0
  let count = 0
  function flush() {
    if (!end) return
    const lines = rows.slice(start, end)
    count += lines.length
    result.push({
      oldStart:
        lines.find((line) => line.oldLine !== null)?.oldLine ?? rows[start - 1]?.oldLine ?? 0,
      newStart:
        lines.find((line) => line.newLine !== null)?.newLine ?? rows[start - 1]?.newLine ?? 0,
      lines,
    })
  }
  for (const [index, row] of rows.entries()) {
    if (row.kind === 'context') continue
    const first = Math.max(0, index - options.context)
    if (first > end) {
      flush()
      start = first
    }
    end = Math.min(rows.length, index + options.context + 1)
  }
  flush()
  return count > maxLines ? null : result
}

export async function preview(
  git: Git,
  repo: Repository,
  pair: Pair,
  options: Options,
  signal: AbortSignal,
): Promise<Diff> {
  const expanded = options.size === 'expanded'
  const limit = (expanded ? 8 : 2) * 1024 * 1024
  const left = await load(git, repo.root, pair.left, limit, signal)
  const right = await load(git, repo.root, pair.right, limit, signal)
  const result: Diff = {
    comparisonId: options.comparisonId,
    left: left.endpoint,
    right: right.endpoint,
    kind: 'large',
    truncated: true,
    hunks: [],
    before: null,
    after: null,
  }
  if (!left.data || !right.data) return result
  const sides = [left.data, right.data]
  if (sides.some((data) => data.includes(0) || !isUtf8(data))) {
    const oldImage = pair.left ? imagePreview(pair.left.mode, left.data) : null
    const newImage = pair.right ? imagePreview(pair.right.mode, right.data) : null
    if ((oldImage || newImage) && (!pair.left || oldImage) && (!pair.right || newImage))
      return {
        ...result,
        kind: 'image',
        truncated: false,
        images: { left: oldImage, right: newImage },
      }
    return { ...result, kind: 'binary', truncated: false }
  }
  const before = left.data.toString()
  const after = right.data.toString()
  const lines = hunks(before, after, options, expanded ? 40000 : 10000)
  if (!lines) return result
  const modes = [pair.left?.mode, pair.right?.mode]
  let kind: Diff['kind'] = 'text'
  if (modes.includes('160000')) kind = 'submodule'
  else if (modes.includes('120000')) kind = 'symlink'
  else if (
    [before, after].some((text) =>
      /^version https:\/\/git-lfs.github.com\/spec\/v1\r?\noid sha256:[a-f0-9]{64}\r?\nsize \d+/i.test(
        text,
      ),
    )
  )
    kind = 'lfs'
  else if (before === after && pair.left && pair.right && modes[0] !== modes[1]) kind = 'mode'
  return {
    ...result,
    kind,
    truncated: false,
    before: pair.left ? before : null,
    after: pair.right ? after : null,
    hunks: lines,
  }
}
