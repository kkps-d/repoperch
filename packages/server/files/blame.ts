import { isUtf8 } from 'node:buffer'
import type { BlameLine, BlamePage } from '@repoperch/contracts'
import { unavailable, unsupported } from '../git/index.ts'
import type { FileContext, Input, Paging } from './reader.ts'
import { width, type revisionFiles } from './revision.ts'
const MiB = 1024 * 1024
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

export function blameReader(
  { git, history, cursor, next, key }: FileContext,
  blob: ReturnType<typeof revisionFiles>['blob'],
) {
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

  return blame
}
