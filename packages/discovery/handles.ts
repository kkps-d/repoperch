import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { basename } from 'node:path'
import { gone, removed } from './errors.ts'
import { directoryIdentity, samePath } from './paths.ts'
import type { Volumes } from './types.ts'
const handleLife = 10 * 60_000
const maxHandles = 16_000
type Folder = {
  scope: string
  expiresAt: number
  path: string
  identity: string
}
type Cursor = Folder & { offset: number; hidden: boolean; version: string }

export function createHandles(volumes: Volumes) {
  const handles = new Map<string, Folder>()
  const cursors = new Map<string, Cursor>()
  function issue<T extends Folder>(map: Map<string, T>, value: Omit<T, 'expiresAt'>) {
    if (map.size >= maxHandles) map.delete(map.keys().next().value!)
    const key = randomUUID()
    map.set(key, { ...value, expiresAt: Date.now() + handleLife } as T)
    return key
  }

  async function location(scope: string, path: string, identity?: string) {
    const handle = issue(handles, {
      scope,
      path,
      identity: identity ?? (await directoryIdentity(path)),
    })
    return { name: basename(path) || path, handle, displayPath: path }
  }

  async function validated(scope: string, handle: string) {
    const folder = handles.get(handle)
    if (!folder || folder.scope !== scope || folder.expiresAt <= Date.now()) throw gone()
    await volumes.scope([folder.path])
    if (
      !samePath(await realpath(folder.path), folder.path) ||
      (await directoryIdentity(folder.path)) !== folder.identity
    )
      throw removed()
    return folder
  }

  return {
    location,
    validated,
    cursors,
    issueCursor: (value: Omit<Cursor, 'expiresAt'>) => issue(cursors, value),
  }
}
export type Handles = ReturnType<typeof createHandles>
