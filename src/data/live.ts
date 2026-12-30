import {
  avatarHashesSchema,
  changeSchema,
  checkoutSchema,
  commitDetailSchema,
  diffSchema,
  hostSchema,
  historyPageSchema,
  navigatorSchema,
  pageSchema,
  comparePageSchema,
  compareWorkingPageSchema,
  searchPageSchema,
  treePageSchema,
  revisionBlobSchema,
  fileHistoryPageSchema,
  blamePageSchema,
  statusSchema,
  statisticsSchema,
  type Checkout,
  type Target,
} from '@repoperch/contracts'
import { z } from 'zod'
import { identity, type Change, type LiveCheckout, type Provider } from './model'
import { request } from './api'

export { ApiError } from './api'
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
export const fileChange = (remote: z.output<typeof changeSchema>): Change => ({
  path: remote.displayPath,
  status: badges[remote.kind],
  remote,
})

async function read<T extends z.ZodType>(
  url: string,
  schema: T,
  signal: AbortSignal,
  target?: Target,
  generation?: string,
) {
  const result = await request(url, schema, { signal })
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

export function checkoutFeatures(capabilities: readonly string[]) {
  return {
    avatarsEnabled: capabilities.includes('avatars'),
    filesEnabled: capabilities.includes('files'),
    compareEnabled: capabilities.includes('compare'),
    compareWorkingEnabled: capabilities.includes('compare-working'),
    statisticsEnabled: capabilities.includes('statistics'),
  }
}

export function checkout(item: Checkout, capabilities: readonly string[] = []): LiveCheckout {
  const { target } = item
  const url =
    '/hosts/' +
    encodeURIComponent(target.host) +
    '/repositories/' +
    encodeURIComponent(target.repo) +
    '/worktrees/' +
    encodeURIComponent(target.worktree)
  function fileUrl(route: string, input: Parameters<LiveCheckout['tree']>[0]) {
    const { generation, oid, pathId, cursor, limit } = input
    const params = new URLSearchParams({ generation, oid })
    if (pathId) params.set('pathId', pathId)
    if (cursor) params.set('cursor', cursor)
    if (limit !== undefined) params.set('limit', String(limit))
    return url + '/' + route + '?' + params
  }
  return {
    ...target,
    live: true,
    ...checkoutFeatures(capabilities),
    async avatars(generation, oids, signal) {
      const query = new URLSearchParams({ generation, oids: oids.join(',') })
      return (await read(url + '/avatars?' + query, avatarHashesSchema, signal, target, generation))
        .data
    },
    async statistics(input, signal) {
      const params = new URLSearchParams()
      if (input.start) params.set('start', input.start)
      if (input.end) params.set('end', input.end)
      const path = url + '/statistics' + (params.size ? '?' + params : '')
      return (await read(path, statisticsSchema, signal, target)).data
    },
    async tree(input, signal) {
      return (await read(fileUrl('tree', input), treePageSchema, signal, target, input.generation))
        .data
    },
    async blob(input, signal) {
      return (
        await read(fileUrl('blob', input), revisionBlobSchema, signal, target, input.generation)
      ).data
    },
    async fileHistory(input, signal) {
      return (
        await read(
          fileUrl('file-history', input),
          fileHistoryPageSchema,
          signal,
          target,
          input.generation,
        )
      ).data
    },
    async blame(input, signal) {
      return (
        await read(fileUrl('blame', input), blamePageSchema, signal, target, input.generation)
      ).data
    },
    linked: item.linked,
    name: item.name,
    path: item.displayPath,
    bare: item.bare,
    generation: item.objectFormat,
    tabSuffix: item.displayPath.split(/[\\/]/).at(-1) === item.name ? undefined : item.displayPath,
    navigator(signal) {
      return read(url + '/navigator', navigatorSchema, signal, target)
    },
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
    async history(cursor, signal, stash) {
      const query = cursor
        ? '?' + new URLSearchParams({ cursor })
        : stash
          ? '?' + new URLSearchParams({ stash })
          : ''
      const { data, generation } = await read(
        url + '/history' + query,
        historyPageSchema,
        signal,
        target,
      )
      if (!generation) throw new Error('Missing history generation')
      return { ...data, generation }
    },
    async compare(input, signal) {
      const params = new URLSearchParams()
      for (const [key, value] of Object.entries(input)) {
        if (value !== undefined) params.set(key, String(value))
      }
      return (
        await read(url + '/compare?' + params, comparePageSchema, signal, target, input.generation)
      ).data
    },
    async compareWorking(input, signal) {
      const { generation, from, cursor, limit } = input
      const params = new URLSearchParams({ generation, from })
      if (cursor) params.set('cursor', cursor)
      if (limit !== undefined) params.set('limit', String(limit))
      return (
        await read(url + '/compare-working?' + params, compareWorkingPageSchema, signal, target, generation)
      ).data
    },
    async search(input, signal) {
      const { generation, query, mode, scope, cursor } = input
      const params = new URLSearchParams({ generation, query, mode, scope })
      if (cursor) params.set('cursor', cursor)
      if (input.limit !== undefined) params.set('limit', String(input.limit))
      return (await read(url + '/search?' + params, searchPageSchema, signal, target, generation))
        .data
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

export async function readHosts(signal: AbortSignal) {
  return (await read('/hosts', z.array(hostSchema), signal)).data
}

export function liveProvider(): Provider<LiveCheckout> {
  return {
    namespace: 'live',
    async inventory(signal) {
      const hosts = await readHosts(signal)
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
        const host = hosts.find((host) => host.id === item.target.host)
        const target = checkout(item, host?.capabilities)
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
