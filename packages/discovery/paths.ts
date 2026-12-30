import { lstat } from 'node:fs/promises'
import { missing } from './errors.ts'
export async function stat(path: string) {
  try {
    return await lstat(path, { bigint: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export function samePath(a: string, b: string) {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

export async function directoryInfo(path: string) {
  const info = await stat(path)
  if (!info?.isDirectory()) throw missing()
  return { identity: `${info.dev}:${info.ino}:${info.birthtimeNs}`, mtime: info.mtime }
}

export async function directoryIdentity(path: string) {
  return (await directoryInfo(path)).identity
}
