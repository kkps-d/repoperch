import { isUtf8 } from 'node:buffer'
import { cloneGraphLimit, cloneSchema, type CloneObservation } from '@repoperch/contracts'
import {
  hash,
  ReadError,
  unavailable,
  unsupported,
  type Git,
  type Repository,
} from './git/index.ts'
import { readRefs } from './git/refs.ts'
import { display } from './git/raw-changes.ts'
import { scan } from './changes/status.ts'

// Only normalize provider paths with known SSH and HTTPS equivalents.
function remoteUrl(raw: string) {
  const value = raw.split(/[?#]/, 1)[0]
  if (/[\s\\\p{Cc}]/u.test(value)) return
  const url = /^(https?|ssh|git):\/\/([^/]+)\/(.+)$/i.exec(value)
  const scp = url ? null : /^([^/:]+):([^/:][^:@]*)$/.exec(value)
  if (!url && !scp) return
  const protocol = url ? url[1].toLowerCase() : 'scp'
  const authority = (url?.[2] ?? scp![1]).split('@').at(-1)!
  const host = /^([a-z0-9.-]+)(?::([0-9]{1,5}))?$/i.exec(authority)
  if (!host || (scp && host[1].length === 1)) return
  const hostname = host[1].toLowerCase()
  const port = host[2] ? Number(host[2]) : undefined
  if (port !== undefined && (!port || port > 65535)) return
  const path = url?.[3] ?? scp![2]
  if (path.split('/').some((part) => !part || part === '.' || part === '..' || part === '.git'))
    return
  if (
    ['github.com', 'gitlab.com', 'bitbucket.org'].includes(hostname) &&
    ((protocol === 'https' && (!port || port === 443)) ||
      (protocol === 'ssh' && (!port || port === 22)) ||
      protocol === 'scp') &&
    /^[\w.-]+\/[\w.-]+$/.test(path)
  )
    return hostname + '/' + path.replace(/\.git$/, '')
  return protocol + '://' + hostname + (port ? ':' + port : '') + '/' + path
}

async function remotes(git: Git, repo: Repository, signal: AbortSignal) {
  const output = await git(
    repo.root,
    [
      'config',
      '--local',
      '--no-includes',
      '--null',
      '--get-regexp',
      '^(remote\\..+\\.url|url\\..+\\.insteadof)$',
    ],
    1024 * 1024,
    signal,
    { allowedExitCodes: [1] },
  )
  if (!isUtf8(output)) throw unsupported()
  const pairs = new Map<string, { name: string; url: string }>()
  const rewrites: string[] = []
  const records = output.toString().split('\0')
  if (records.pop() !== '') throw unavailable()
  for (const entry of records) {
    if (entry.startsWith('url.')) rewrites.push(entry.slice(entry.indexOf('\n') + 1))
  }
  for (const entry of records) {
    const match = /^remote\.(.+)\.url\n(.*)$/.exec(entry)
    if (!match || rewrites.some((prefix) => match[2].startsWith(prefix))) continue
    const url = remoteUrl(match[2])
    if (url) pairs.set(match[1] + '\0' + url, { name: match[1], url })
  }
  return { remotes: [...pairs.values()], config: hash(output) }
}

async function inventory(git: Git, repo: Repository, signal: AbortSignal) {
  const state = await readRefs(git, repo, signal, true)
  const { remotes: urls, config } = await remotes(git, repo, signal)
  const branches = new Map<string, string>()
  for (const [oid, refs] of state.refs) {
    for (const ref of refs) {
      if (ref.startsWith('refs/heads/')) branches.set(ref.slice('refs/heads/'.length), oid)
    }
  }
  return {
    head: state.head,
    branches,
    remotes: urls,
    shallow: state.shallow,
    generation: hash(state.generation, config),
  }
}

async function ancestry(
  git: Git,
  repo: Repository,
  tip: string,
  shallow: Set<string>,
  signal: AbortSignal,
): Promise<Pick<CloneObservation, 'graph' | 'limitation'>> {
  try {
    const output = await git(
      repo.root,
      [
        'log',
        '--topo-order',
        '--max-count=' + (cloneGraphLimit + 1),
        '--no-show-signature',
        '--no-notes',
        '--no-decorate',
        '--no-use-mailmap',
        '--no-patch',
        '--encoding=UTF-8',
        '-z',
        '--format=%H%x00%P%x00%aI%x00%s',
        tip,
        '--',
      ],
      4 * 1024 * 1024,
      signal,
    )
    const fields = output.toString().split('\0')
    if (fields.pop() !== '' || fields.length % 4 || fields[0] !== tip) throw unavailable()
    const graph = []
    for (let i = 0; i < fields.length && graph.length < cloneGraphLimit; i += 4) {
      const [oid, parents, authoredAt, subject] = fields.slice(i, i + 4)
      const date = new Date(authoredAt)
      if (Number.isNaN(date.valueOf())) throw unavailable()
      graph.push({
        oid,
        parents: !parents || shallow.has(oid) ? [] : parents.split(' '),
        ...(shallow.has(oid) ? { shallow: true as const } : {}),
        subject: display(subject).slice(0, 512),
        authoredAt: date.toISOString(),
      })
    }
    if (fields.length > cloneGraphLimit * 4) return { graph, limitation: 'limit' }
    return {
      graph,
      limitation: graph.some(({ oid }) => shallow.has(oid)) ? 'shallow' : null,
    }
  } catch (error) {
    if (!(error instanceof ReadError) || signal.aborted) throw error
    if (error.code === 'READ_TIMEOUT') return { graph: [], limitation: 'timeout' }
    if (error.code === 'OBJECT_UNAVAILABLE') return { graph: [], limitation: 'missing' }
    if (error.code === 'UNSUPPORTED') return { graph: [], limitation: 'limit' }
    throw error
  }
}

export async function observeClone(
  git: Git,
  repo: Repository,
  branch: string | undefined,
  signal: AbortSignal,
) {
  const { head, branches, remotes, generation, shallow } = await inventory(git, repo, signal)
  // Resolve only registered local refs. No revision syntax or caller-supplied OID reaches Git.
  const tip = branch ? (branches.get(branch) ?? null) : head.kind === 'unborn' ? null : head.oid
  const data: CloneObservation = {
    head,
    branches: [...branches.keys()].sort(),
    remotes,
    objectFormat: repo.checkout.objectFormat,
    counts: null,
    tip,
    graph: [],
    limitation: null,
  }
  if (branch !== undefined) {
    if (!repo.checkout.bare) {
      const { status, changes } = await scan(git, repo, signal)
      const untracked = changes.unstaged.filter(({ kind }) => kind === 'untracked').length
      data.counts = {
        ...status.counts,
        untracked,
        unstaged: status.counts.unstaged - untracked,
      }
    }
    if (tip) Object.assign(data, await ancestry(git, repo, tip, shallow, signal))
    if ((await inventory(git, repo, signal)).generation !== generation)
      throw new ReadError(409, 'BUSY', 'Refs changed during comparison. Try again.', true)
  }
  return { data: cloneSchema.parse(data), generation }
}
