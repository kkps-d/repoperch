import { randomUUID } from 'node:crypto'
import { hash, ReadError } from '../git/index.ts'

function expiredCursor() {
  return new ReadError(410, 'CURSOR_EXPIRED', 'Refresh the list to continue.')
}

export function createPagination() {
  const cursors = new Map<
    string,
    {
      key: string
      offset: number
      history?: { target: string; generation: string }
    }
  >()
  const nonce = randomUUID()

  function page<T>(
    items: T[],
    query: { limit: number; cursor?: string },
    key: string,
    history?: { target: string; generation: string },
  ) {
    key = hash(key, String(query.limit))
    const cursor = query.cursor && cursors.get(query.cursor)
    if (query.cursor && (!cursor || cursor.key !== key)) {
      throw expiredCursor()
    }
    const offset = cursor ? cursor.offset : 0
    const next = offset + query.limit
    const nextCursor = next < items.length ? hash(nonce, key, String(next)) : null
    if (nextCursor) {
      if (cursors.size >= 1024) cursors.delete(cursors.keys().next().value!)
      cursors.set(nextCursor, { key, offset: next, history })
    }
    return { items: items.slice(offset, next), nextCursor }
  }

  function commitGeneration(target: string, query: { cursor?: string; generation?: string }) {
    const prior = query.cursor ? cursors.get(query.cursor)?.history : undefined
    if (
      query.cursor &&
      (!prior ||
        prior.target !== target ||
        (query.generation && prior.generation !== query.generation))
    ) {
      throw expiredCursor()
    }
    return prior?.generation ?? query.generation
  }

  return { page, commitGeneration }
}
