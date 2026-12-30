import { randomUUID } from 'node:crypto'
import type { Dirent } from 'node:fs'
import { access, constants, opendir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { DirectoryEntry, BrowseInput } from '@repoperch/contracts'
import { gone, removed, ReadError, filesystemIssue } from './errors.ts'
import { directoryInfo, samePath, stat } from './paths.ts'
import type { Repository, Volumes } from './types.ts'
import type { Handles } from './handles.ts'
const directoryPage = 125
export function createBrowser(
  volumes: Volumes,
  registrations: ReadonlyMap<string, Repository>,
  { location, validated, cursors, issueCursor }: Handles,
) {
  async function locations(scope: string, shortcuts: string[] = []) {
    const paths = (await volumes.roots()).slice(0, 256)
    const items = await Promise.all(paths.map((path) => location(scope, path)))
    async function shortcut(path: string, favorite = false, label?: string) {
      if (paths.length >= 256) return false
      try {
        if (!(await volumes.allows(path))) return false
        if (favorite && !(await stat(path))?.isDirectory()) return false
        const canonical = await realpath(path)
        if (!(await volumes.allows(canonical))) return false
        if (paths.some((existing) => samePath(existing, canonical))) return true
        if (favorite) await access(canonical, constants.R_OK | constants.X_OK)
        const item = await location(scope, canonical)
        items.push(label ? { ...item, name: label } : item)
        paths.push(canonical)
        return true
      } catch (error) {
        if (!(filesystemIssue(error) instanceof ReadError)) throw error
        return false
      }
    }
    const home = homedir()
    if (await shortcut(home, true, 'Home')) {
      for (const name of ['Desktop', 'Downloads', 'Documents']) {
        await shortcut(join(home, name), true)
      }
    }
    for (const repo of registrations.values()) await shortcut(dirname(repo.root))
    for (const path of shortcuts) await shortcut(path)
    return { items }
  }

  async function describeEntry(
    scope: string,
    path: string,
    entry: Dirent,
  ): Promise<DirectoryEntry> {
    const { name } = entry
    const unavailable = { name, handle: null, candidate: false }
    if (/[\p{Cc}]/u.test(name))
      return { ...unavailable, name: name.replace(/[\p{Cc}]/gu, '�'), kind: 'other' }
    if (entry.isSymbolicLink()) return { ...unavailable, kind: 'link' }
    if (!entry.isDirectory() && !entry.isFile()) return { ...unavailable, kind: 'other' }
    const kind = entry.isFile() ? 'file' : 'directory'
    const child = join(path, name)
    if (!(await volumes.allows(child))) return { ...unavailable, kind }
    try {
      if (kind === 'file') {
        const info = await stat(child)
        if (!info?.isFile()) return { ...unavailable, kind }
        const size = Number(info.size)
        return {
          ...unavailable,
          kind,
          // Page-local selection key. Only folder handles enter the server's handle table.
          handle: randomUUID(),
          modifiedAt: info.mtime.toISOString(),
          size: Number.isSafeInteger(size) ? size : undefined,
        }
      }
      const { identity, mtime } = await directoryInfo(child)
      const marker = await stat(join(child, '.git'))
      const candidate = Boolean(
        marker?.isDirectory() ||
        marker?.isFile() ||
        ((await stat(join(child, 'HEAD')))?.isFile() &&
          (await stat(join(child, 'objects')))?.isDirectory()),
      )
      return {
        name,
        kind,
        modifiedAt: mtime.toISOString(),
        handle: (await location(scope, child, identity)).handle,
        candidate,
      }
    } catch (error) {
      if (!(filesystemIssue(error) instanceof ReadError)) throw error
      return { ...unavailable, kind }
    }
  }

  async function browse(scope: string, input: BrowseInput, signal: AbortSignal) {
    const folder = await validated(scope, input.handle)
    const path = folder.path
    const info = await stat(path)
    if (!info?.isDirectory()) throw removed()
    const version = `${info.mtimeNs}:${info.ctimeNs}`
    const hidden = input.hidden ?? false
    const cursor = input.cursor ? cursors.get(input.cursor) : undefined
    if (
      input.cursor &&
      (!cursor ||
        cursor.scope !== scope ||
        cursor.expiresAt <= Date.now() ||
        cursor.path !== path ||
        cursor.identity !== folder.identity ||
        cursor.hidden !== hidden ||
        cursor.version !== version)
    )
      throw gone()
    const crumbs = [await location(scope, path, folder.identity)]
    for (let parent = dirname(path); parent !== crumbs[0].displayPath; parent = dirname(parent)) {
      if (!(await volumes.allows(parent))) break
      crumbs.unshift(await location(scope, parent))
    }
    const entries: Dirent[] = []
    let seen = 0
    let nextCursor: string | null = null
    const directory = await opendir(path)
    for await (const entry of directory) {
      signal.throwIfAborted()
      if (seen++ < (cursor?.offset ?? 0)) continue
      const name = entry.name
      if (!hidden && name.startsWith('.')) continue
      if (entries.length === directoryPage) {
        nextCursor = issueCursor({
          ...folder,
          hidden,
          version,
          offset: seen - 1,
        })
        break
      }
      entries.push(entry)
    }
    const items: DirectoryEntry[] = []
    for (let i = 0; i < entries.length; i += 8) {
      signal.throwIfAborted()
      const batch = entries.slice(i, i + 8)
      const descriptions = await Promise.all(
        batch.map((entry) => describeEntry(scope, path, entry)),
      )
      items.push(...descriptions)
    }
    await validated(scope, input.handle)
    const last = crumbs.length - 1
    return {
      location: crumbs[last],
      breadcrumbs: crumbs,
      parent: crumbs[last - 1] ?? null,
      items,
      nextCursor,
    }
  }

  return { locations, browse }
}
