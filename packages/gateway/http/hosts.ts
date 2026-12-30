import { z } from 'zod'
import { hostNameSchema, type Host } from '@repoperch/contracts'
import { expiredCursor } from '../problems.ts'
import { pairingMs, secretDigest, type Device } from '../storage/store.ts'
import { api, empty, envelope, hostParams, hostPath, opaqueToken, tokenFormat } from './paths.ts'
import type { RouteContext } from './context.ts'

const inventoryQuery = z.strictObject({
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(1).max(250)).default(100),
  cursor: z.string().regex(tokenFormat).optional(),
})
const capabilities = [
  'status',
  'changes',
  'diff',
  'history',
  'navigator',
  'events',
  'discovery',
  'clones',
]

export function hostRoutes({ web, store, agents, requireSession, device }: RouteContext) {
  const cursors = new Map<
    string,
    {
      scope: string
      host: string
      limit: number
      inventory: string
      offset: number
      expires: number
    }
  >()

  function hostData(device: Device): Host {
    return {
      id: device.id,
      name: device.name,
      online: agents.online(device.id),
      lastContact: new Date(device.last_contact).toISOString(),
      capabilities: [...capabilities, ...agents.reads(device.id)],
    }
  }

  web.get(api + '/hosts', async (request) => {
    requireSession(request)
    empty.parse(request.query)
    return envelope(store.devices().map(hostData))
  })
  web.patch(hostPath, async (request) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const { name } = z.strictObject({ name: hostNameSchema }).parse(request.body)
    device(host)
    store.rename(host, name)
    store.touch(session.id)
    return envelope(hostData(device(host)))
  })
  web.delete(hostPath, async (request) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    empty.parse(request.body ?? {})
    device(host)
    store.revokeHost(host)
    agents.revoke(host)
    store.touch(session.id)
    console.info('Revoked RepoPerch host', host)
    return envelope({})
  })
  web.get(hostPath + '/repositories', async (request) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const query = inventoryQuery.parse(request.query)
    device(host)
    const items = store.inventory(host)
    const inventory = secretDigest(JSON.stringify(items))
    const cursor = query.cursor && cursors.get(query.cursor)
    const now = Date.now()
    if (
      query.cursor &&
      (!cursor ||
        cursor.scope !== session.id ||
        cursor.host !== host ||
        cursor.expires <= now ||
        cursor.limit !== query.limit ||
        cursor.inventory !== inventory)
    )
      throw expiredCursor()
    const offset = cursor ? cursor.offset : 0
    const next = offset + query.limit
    const nextCursor = next < items.length ? opaqueToken() : null
    if (nextCursor) {
      if (cursors.size >= 1024) cursors.delete(cursors.keys().next().value!)
      cursors.set(nextCursor, {
        scope: session.id,
        host,
        limit: query.limit,
        inventory,
        offset: next,
        expires: now + pairingMs,
      })
    }
    return envelope({ items: items.slice(offset, next), nextCursor })
  })
}
