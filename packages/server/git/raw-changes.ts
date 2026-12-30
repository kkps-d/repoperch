import { isUtf8 } from 'node:buffer'
import { oidSchema } from '@repoperch/contracts'
import { unavailable } from './errors.ts'
export function display(raw: string) {
  return raw.replace(/[\\\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, (char) => {
    if (char === '\\') return '\\\\'
    if (char === '\n') return '\\n'
    if (char === '\t') return '\\t'
    if (char === '\r') return '\\r'
    return '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')
  })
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
