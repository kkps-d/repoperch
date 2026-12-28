import {
  changeSchema,
  checkoutSchema,
  commitDetailSchema,
  diffSchema,
  envelopeSchema,
  hostSchema,
  historyPageSchema,
  issueSchema,
  pageSchema,
  statusSchema,
  type Checkout,
  type Target,
} from '@forkette/contracts'
import { z } from 'zod'
import { identity, type Change, type LiveCheckout, type Provider } from './model'

const api = '/api/v1'
const sides = {
  Unstaged: 'unstaged',
  Staged: 'staged',
  Conflicts: 'conflict',
} as const
const badges = {
  add: 'A',
  modify: 'M',
  delete: 'D',
  rename: 'R',
  copy: 'C',
  type: 'T',
  conflict: '!',
  untracked: '?',
}
const fileChange = (remote: z.output<typeof changeSchema>): Change => ({
  path: remote.displayPath,
  status: badges[remote.kind],
  remote,
})

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

async function read<T extends z.ZodType>(
  url: string,
  schema: T,
  signal: AbortSignal,
  target?: Target,
  generation?: string,
) {
  const response = await fetch(api + url, {
    signal,
    cache: 'no-store',
    headers: { 'X-Forkette': '1' },
  })
  const json = await response.json()
  if (!response.ok) {
    const issue = issueSchema.safeParse(json.error)
    if (issue.success) throw new ApiError(issue.data.code, issue.data.message)
    throw new Error('Request failed')
  }
  const result = envelopeSchema(schema).parse(json)
  if (target && (!result.target || identity(result.target) !== identity(target))) {
    throw new Error('Unexpected checkout')
  }
  if (generation && result.generation !== generation)
    throw new Error('Snapshot changed. Refresh the checkout.')
  return result
}

async function pages<T extends z.ZodType>(
  url: string,
  schema: T,
  signal: AbortSignal,
  target?: Target,
  generation?: string,
) {
  const items: z.output<T>[] = []
  const cursors = new Set<string>()
  let cursor: string | null = null
  do {
    const path: string = cursor
      ? url + (url.includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(cursor)
      : url
    const { data } = await read(path, pageSchema(schema), signal, target, generation)
    items.push(...data.items)
    cursor = data.nextCursor
    if (cursor && cursors.has(cursor)) throw new Error('Repeated page cursor')
    if (cursor) cursors.add(cursor)
  } while (cursor)
  return items
}

function checkout(item: Checkout): LiveCheckout {
  const { target } = item
  const url =
    '/hosts/' +
    encodeURIComponent(target.host) +
    '/repositories/' +
    encodeURIComponent(target.repo) +
    '/worktrees/' +
    encodeURIComponent(target.worktree)
  return {
    ...target,
    live: true,
    name: item.name,
    path: item.displayPath,
    bare: item.bare,
    generation: item.objectFormat,
    tabSuffix: item.displayPath.split(/[\\/]/).at(-1) === item.name ? undefined : item.displayPath,
    async snapshot(signal) {
      const { data: status, generation } = await read(url + '/status', statusSchema, signal, target)
      if (generation !== status.snapshot) throw new Error('Invalid status snapshot')
      const sections = await Promise.all(
        Object.entries(sides).map(async ([name, side]) => {
          const count = status.counts[side === 'conflict' ? 'conflicts' : side]
          const query = new URLSearchParams({
            snapshot: status.snapshot,
            side,
          })
          const changes = count
            ? await pages(url + '/changes?' + query, changeSchema, signal, target, generation)
            : []
          if (changes.length !== count)
            throw new Error('Incomplete change list. Refresh the checkout.')
          const files = changes.map(fileChange)
          return [name, files] as const
        }),
      )
      return {
        status,
        files: Object.fromEntries(
          sections.filter(([name, files]) => name !== 'Conflicts' || files.length),
        ),
      }
    },
    async diff(options, signal) {
      const query = new URLSearchParams({
        comparisonId: options.comparisonId,
        context: String(options.context),
        whitespace: options.ignore ? 'ignore' : 'exact',
        size: options.expanded ? 'expanded' : 'normal',
      })
      const { data } = await read(
        url + '/diff?' + query,
        diffSchema,
        signal,
        target,
        options.snapshot,
      )
      if (data.comparisonId !== options.comparisonId) throw new Error('Unexpected comparison')
      return data
    },
    async history(cursor, signal) {
      const query = cursor ? '?' + new URLSearchParams({ cursor }) : ''
      const { data, generation } = await read(
        url + '/history' + query,
        historyPageSchema,
        signal,
        target,
      )
      if (!generation) throw new Error('Missing history generation')
      return { ...data, generation }
    },
    async commit(oid, generation, signal) {
      const query = new URLSearchParams({ generation })
      const { data } = await read(
        url + '/commits/' + encodeURIComponent(oid) + '?' + query,
        commitDetailSchema,
        signal,
        target,
        generation,
      )
      if (data.oid !== oid) throw new Error('Unexpected commit')
      return data
    },
    async commitChanges(oid, generation, parent, signal) {
      const query = new URLSearchParams({ generation })
      if (parent !== undefined) query.set('parent', String(parent))
      const changes = await pages(
        url + '/commits/' + encodeURIComponent(oid) + '/changes?' + query,
        changeSchema,
        signal,
        target,
        generation,
      )
      return changes.map(fileChange)
    },
  }
}

export function liveProvider(): Provider<LiveCheckout> {
  return {
    namespace: 'live',
    async inventory(signal) {
      const { data: hosts } = await read('/hosts', z.array(hostSchema), signal)
      const repositories = await Promise.all(
        hosts.map(async (host) => {
          const items = await pages(
            '/hosts/' + encodeURIComponent(host.id) + '/repositories',
            checkoutSchema,
            signal,
          )
          if (items.some((item) => item.target.host !== host.id)) throw new Error('Unexpected host')
          return items
        }),
      )
      const items = repositories.flat()
      return items.map((item) => {
        const target = checkout(item)
        if (
          items.some(
            (other) =>
              other !== item && other.name === item.name && other.target.host === item.target.host,
          )
        ) {
          target.tabSuffix = item.displayPath
        }
        return target
      })
    },
  }
}
