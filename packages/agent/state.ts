import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { samePath } from '../server/git.ts'

export async function statePath(path: string) {
  const directory = resolve(path)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const info = await lstat(directory)
  if (
    !info.isDirectory() ||
    !samePath(await realpath(directory), directory) ||
    (process.platform !== 'win32' && ((info.mode & 0o077) !== 0 || info.uid !== process.getuid?.()))
  ) {
    throw new Error('The agent state directory must be private and owned by the service account.')
  }
  return directory
}

export async function readState<T extends z.ZodType>(
  directory: string,
  name: string,
  schema: T,
): Promise<z.infer<T> | null> {
  const path = join(directory, name)
  let info
  try {
    info = await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  if (
    !info.isFile() ||
    info.size > 8 * 1024 * 1024 ||
    (process.platform !== 'win32' && ((info.mode & 0o077) !== 0 || info.uid !== process.getuid?.()))
  ) {
    throw new Error(`Agent state file ${name} must be private and owned by the service account.`)
  }
  return schema.parse(JSON.parse(await readFile(path, 'utf8')))
}

export async function writeState(directory: string, name: string, data: unknown, initial = false) {
  const value = JSON.stringify(data)
  if (Buffer.byteLength(value) > 8 * 1024 * 1024) throw new Error('Agent state is too large.')
  const path = join(directory, name)
  if (initial) {
    await writeFile(path, value, { flag: 'wx', mode: 0o600, flush: true })
    return
  }
  const pending = join(directory, `.${name}.${randomUUID()}`)
  try {
    await writeFile(pending, value, { flag: 'wx', mode: 0o600, flush: true })
    await rename(pending, path)
  } finally {
    await rm(pending, { force: true })
  }
}
