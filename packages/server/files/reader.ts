import { hash, ReadError, type Git, type Repository } from '../git/index.ts'
import type { historyReader } from '../history/reader.ts'
import type { Traversal } from '../history/traversal.ts'
import { revisionFiles } from './revision.ts'
import { fileHistoryReader } from './history.ts'
import { blameReader } from './blame.ts'
const cursorExpired = () => new ReadError(410, 'CURSOR_EXPIRED', 'Refresh the list to continue.')
export type Paging = { cursor?: string; limit: number }
export type Input = {
  repo: Repository
  traversal: Traversal
  oid: string
  signal: AbortSignal
}
type HistoryOffset = { oid: string; path: Buffer }
type Cursor = { key: string; state: HistoryOffset | number }

export function fileReader(git: Git, history: ReturnType<typeof historyReader>) {
  const cursors = new Map<string, Cursor>()
  function cursor(key: string, id?: string) {
    if (!id) return undefined
    const result = cursors.get(id)
    if (!result || result.key !== key) throw cursorExpired()
    return result.state
  }

  function next(key: string, state: Cursor['state']) {
    const id =
      typeof state === 'number' ? hash(key, String(state)) : hash(key, state.oid, state.path)
    if (cursors.size >= 1024) cursors.delete(cursors.keys().next().value!)
    cursors.set(id, { key, state })
    return id
  }

  function key(input: Input, resource: string, path: Buffer | undefined, limit: number) {
    return hash(input.traversal.nonce, resource, input.oid, path ?? '', String(limit))
  }

  const context = { git, history, cursor, next, key }
  const { tree, blob } = revisionFiles(context)
  return { tree, blob, fileHistory: fileHistoryReader(context), blame: blameReader(context, blob) }
}

export type FileContext = {
  git: Git
  history: ReturnType<typeof historyReader>
  cursor: (key: string, id?: string) => Cursor['state'] | undefined
  next: (key: string, state: Cursor['state']) => string
  key: (input: Input, resource: string, path: Buffer | undefined, limit: number) => string
}
export type { HistoryOffset }
