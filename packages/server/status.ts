import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isUtf8 } from 'node:buffer'
import type { Change, Side, Status } from '@forkette/contracts'
import { statusSchema } from '@forkette/contracts'
import {
  hash,
  ReadError,
  stale,
  stat,
  unavailable,
  unsupported,
  type Git,
  type Repository,
} from './git.ts'

export type Input = {
  label: string
  mode: string
  version: string
  path?: string
  bytes?: number
}
export type Pair = { left: Input | null; right: Input | null }
export type Snapshot = {
  status: Status
  changes: Record<Side, Change[]>
  pairs: Map<string, Pair>
  paths: Map<string, Buffer>
}

const nonce = randomUUID()
export const kinds: Record<string, Change['kind']> = {
  A: 'add',
  M: 'modify',
  D: 'delete',
  R: 'rename',
  C: 'copy',
  T: 'type',
}
export function display(raw: string) {
  return raw.replace(/[\\\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, (char) => {
    if (char === '\\') return '\\\\'
    if (char === '\n') return '\\n'
    if (char === '\t') return '\\t'
    if (char === '\r') return '\\r'
    return '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')
  })
}

export function blob(label: string, mode: string, oid: string): Input | null {
  if (mode === '000000') return null
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(oid) || /^0+$/.test(oid)) throw unavailable()
  return { label, mode, version: oid }
}

export function fileVersion(info: import('node:fs').BigIntStats) {
  return hash([info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs, info.mode].join(':'))
}

export async function working(root: string, raw: string, mode?: string): Promise<Input | null> {
  const segments = raw.split('/')
  if (
    segments.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        part.toLowerCase() === '.git' ||
        (process.platform === 'win32' && /[\\:]|[. ]$/.test(part)),
    )
  )
    throw unsupported()
  let path = root
  for (const [index, part] of segments.entries()) {
    path = join(path, part)
    const info = await stat(path)
    if (!info) return null
    if (index < segments.length - 1) {
      if (!info.isDirectory()) throw unsupported()
      continue
    }
    if (!info.isFile() && !info.isSymbolicLink()) throw unsupported()
    if (mode && info.isSymbolicLink() !== (mode === '120000')) throw unsupported()
    const version = fileVersion(info)
    return {
      label: 'Working tree',
      path,
      bytes: Number(info.size),
      version,
      mode: mode ?? (info.isSymbolicLink() ? '120000' : info.mode & 0o111n ? '100755' : '100644'),
    }
  }
  throw unsupported()
}

async function operation(gitDir: string) {
  if (await stat(join(gitDir, 'index.lock')))
    throw new ReadError(409, 'BUSY', 'Git is updating the index.', true)
  for (const [name, marker] of [
    ['Rebase', 'rebase-merge'],
    ['Rebase', 'rebase-apply'],
    ['Merge', 'MERGE_HEAD'],
    ['Cherry-pick', 'CHERRY_PICK_HEAD'],
    ['Revert', 'REVERT_HEAD'],
    ['Bisect', 'BISECT_LOG'],
    ['Sequencer', 'sequencer'],
  ]) {
    if (await stat(join(gitDir, marker))) return name
  }
  return null
}

function parseHeader(headers: Map<string, string>) {
  const branch = headers.get('branch.head')
  const oid = headers.get('branch.oid')
  if (!branch || !oid) throw unavailable()
  const head =
    oid === '(initial)'
      ? { kind: 'unborn', branch }
      : branch === '(detached)'
        ? { kind: 'detached', oid }
        : { kind: 'branch', oid, branch }
  const ref = headers.get('branch.upstream')
  const divergence = headers.get('branch.ab')?.match(/^\+(\d+) -(\d+)$/)
  const upstream = ref
    ? {
        ref,
        ahead: divergence ? Number(divergence[1]) : null,
        behind: divergence ? Number(divergence[2]) : null,
        state: divergence ? 'available' : 'unknown',
      }
    : null
  return { head, upstream }
}

// A branch can advance without changing the symbolic HEAD file. Check the
// resolved object as well as both files around the entire porcelain scan.
async function checkpoint(git: Git, repo: Repository, signal?: AbortSignal) {
  const [head, index, oid] = await Promise.all([
    stat(join(repo.gitDir, 'HEAD')),
    stat(join(repo.gitDir, 'index')),
    git(repo.root, ['rev-parse', '--revs-only', 'HEAD'], undefined, signal),
  ])
  return hash(head ? fileVersion(head) : '', index ? fileVersion(index) : '', oid)
}

export async function scan(git: Git, repo: Repository, signal?: AbortSignal): Promise<Snapshot> {
  if (repo.checkout.bare) throw unsupported()
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await checkpoint(git, repo, signal)
    const result = await scanOnce(git, repo, signal)
    if (before === (await checkpoint(git, repo, signal))) return result
  }
  throw new ReadError(409, 'BUSY', 'Git is updating the checkout.', true)
}

async function scanOnce(git: Git, repo: Repository, signal?: AbortSignal): Promise<Snapshot> {
  const { root, gitDir, checkout } = repo
  const state = await operation(gitDir)
  const output = await git(
    root,
    [
      'status',
      '--porcelain=v2',
      '--branch',
      '-z',
      '--untracked-files=all',
      '--ignore-submodules=all',
      '--renames',
    ],
    undefined,
    signal,
  )
  if (!isUtf8(output)) throw unsupported()
  const records = output.toString().split('\0')
  if (records.pop() !== '' || records.length > 50000) throw unsupported()
  const headers = new Map<string, string>()
  const changes: Record<Side, Change[]> = {
    staged: [],
    unstaged: [],
    conflict: [],
  }
  const versions: string[] = []
  const paths = new Map<string, Buffer>()
  const pending: { change: Change; pairs: Pair[] }[] = []
  const distinct = new Set<string>()
  for (let index = 0; index < records.length; index++) {
    signal?.throwIfAborted()
    const record = records[index]
    if (record.startsWith('# ')) {
      const separator = record.indexOf(' ', 2)
      headers.set(record.slice(2, separator), record.slice(separator + 1))
      continue
    }
    const fields = record.split(' ')
    const type = fields[0]
    const offset = ({ '1': 8, '2': 9, u: 10, '?': 1 } as Record<string, number>)[type]
    if (!offset || fields.length <= offset) throw unavailable()
    const raw = fields.slice(offset).join(' ')
    const previous = type === '2' ? records[++index] : undefined
    if (!raw || (type === '2' && !previous)) throw unavailable()
    const pathId = hash(checkout.target.worktree, raw)
    paths.set(pathId, Buffer.from(raw))
    distinct.add(pathId)
    function add(side: Side, kind: Change['kind'], pairs: Pair[]) {
      const { left, right } = pairs[0]
      const change: Change = {
        pathId,
        displayPath: display(raw),
        kind,
        comparisonId: '',
        oldMode: left?.mode ?? null,
        newMode: right?.mode ?? null,
      }
      if (side === 'staged' && previous) {
        change.previousPath = display(previous)
        change.previousPathId = hash(checkout.target.worktree, previous)
        paths.set(change.previousPathId, Buffer.from(previous))
      }
      changes[side].push(change)
      pending.push({ change, pairs })
    }
    if (type === '?') {
      const right = await working(root, raw)
      if (!right) throw stale()
      versions.push(right.version)
      add('unstaged', 'untracked', [{ left: null, right }])
      continue
    }
    const [x, y] = fields[1]
    if (type === 'u') {
      const base = blob('Base', fields[3], fields[7])
      const ours = blob('Ours', fields[4], fields[8])
      const theirs = blob('Theirs', fields[5], fields[9])
      const file = await working(root, raw, fields[6])
      versions.push(file?.version ?? '')
      const inputs = [ours, file, theirs, base].filter((item): item is Input => !!item)
      const pairs: Pair[] = []
      for (const [i, left] of inputs.entries()) {
        for (const right of inputs.slice(i + 1)) pairs.push({ left, right })
      }
      if (pairs.length === 0) pairs.push({ left: inputs[0] ?? null, right: null })
      add('conflict', 'conflict', pairs)
      continue
    }
    const head = blob('HEAD', fields[3], fields[6])
    const staged = blob('Index', fields[4], fields[7])
    if (x !== '.') {
      if (!kinds[x]) throw unsupported()
      add('staged', kinds[x], [{ left: head, right: staged }])
    }
    if (y !== '.') {
      if (!kinds[y]) throw unsupported()
      const right = await working(root, raw, fields[5])
      if ((y === 'D') !== !right) throw stale()
      versions.push(right?.version ?? '')
      add('unstaged', kinds[y], [{ left: staged, right }])
    }
  }
  if ((await operation(gitDir)) !== state) throw stale()
  const snapshot = hash(nonce, checkout.target.worktree, output, state ?? '', versions.join(':'))
  const status = statusSchema.parse({
    ...parseHeader(headers),
    operation: state,
    snapshot,
    counts: {
      distinct: distinct.size,
      staged: changes.staged.length,
      unstaged: changes.unstaged.length,
      conflicts: changes.conflict.length,
    },
  })
  const pairs = new Map<string, Pair>()
  for (const [index, { change, pairs: inputs }] of pending.entries()) {
    const handles = inputs.map((pair, position) => {
      const comparisonId = hash(snapshot, String(index), String(position))
      pairs.set(comparisonId, pair)
      return {
        left: pair.left?.label ?? 'Missing',
        right: pair.right?.label ?? 'Missing',
        comparisonId,
      }
    })
    change.comparisonId = handles[0].comparisonId
    if (change.kind === 'conflict') change.conflictPairs = handles
  }
  return { status, changes, pairs, paths }
}
