import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, lstat, realpath, readFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { Checkout } from '@forkette/contracts'

export class ReadError extends Error {
  readonly status: number
  readonly code: string
  readonly retryable: boolean
  constructor(status: number, code: string, message: string, retryable = false) {
    super(message)
    this.status = status
    this.code = code
    this.retryable = retryable
  }
}

export const unsupported = () =>
  new ReadError(422, 'UNSUPPORTED', 'This repository or file cannot be read safely.')
export const missing = () => new ReadError(404, 'TARGET_MISSING', 'This checkout is unavailable.')
export const stale = () =>
  new ReadError(409, 'SNAPSHOT_CHANGED', 'The checkout changed. Refresh the file list.', true)
export const unavailable = () =>
  new ReadError(
    422,
    'OBJECT_UNAVAILABLE',
    'A required Git object or repository record is unavailable.',
  )

export function hash(...values: (string | Buffer)[]) {
  const digest = createHash('sha256')
  for (const value of values)
    digest
      .update(String(Buffer.byteLength(value)))
      .update(':')
      .update(value)
  return digest.digest('hex')
}

export async function stat(path: string) {
  try {
    return await lstat(path, { bigint: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function executable(path?: string) {
  if (path && !isAbsolute(path)) throw unsupported()
  const name = process.platform === 'win32' ? 'git.exe' : 'git'
  const candidates = path
    ? [path]
    : (process.env.PATH ?? '')
        .split(delimiter)
        .filter(isAbsolute)
        .map((dir) => join(dir, name))
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK)
      return await realpath(candidate)
    } catch {
      // Continue searching only absolute PATH entries.
    }
  }
  throw new ReadError(503, 'HOST_OFFLINE', 'Git is unavailable.')
}

const flags = [
  '--no-lazy-fetch',
  '--no-optional-locks',
  '--no-pager',
  '--no-replace-objects',
  '--literal-pathspecs',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.untrackedCache=false',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'maintenance.auto=false',
  '-c',
  'gc.auto=0',
  '-c',
  'submodule.recurse=false',
  '-c',
  'protocol.allow=never',
  '-c',
  'status.submoduleSummary=false',
]

export async function gitReader(path?: string, exactSafeDirectory = false) {
  const git = await executable(path)
  const bin = dirname(git)
  const env = {
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
    PATH: bin,
    LC_ALL: 'C',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: '',
    GIT_PROTOCOL_FROM_USER: '0',
  }
  let workers = 0
  const queue: (() => void)[] = []
  const canceled = () => new ReadError(409, 'BUSY', 'Read canceled.', true)
  const timeout = () => new ReadError(504, 'READ_TIMEOUT', 'Git timed out.', true)
  async function acquire(signal?: AbortSignal) {
    if (signal?.aborted) throw canceled()
    if (workers < 4) {
      workers++
      return
    }
    if (queue.length >= 32) throw new ReadError(409, 'BUSY', 'All Git workers are busy.', true)
    await new Promise<void>((accept, reject) => {
      const finish = () => {
        clearTimeout(deadline)
        signal?.removeEventListener('abort', cancel)
      }
      const next = () => {
        finish()
        accept()
      }
      const fail = (error: ReadError) => {
        finish()
        queue.splice(queue.indexOf(next), 1)
        reject(error)
      }
      const cancel = () => fail(canceled())
      const deadline = setTimeout(() => fail(timeout()), 10000)
      queue.push(next)
      signal?.addEventListener('abort', cancel, { once: true })
    })
  }
  async function run(
    cwd: string,
    args: string[],
    limit = 8 * 1024 * 1024,
    signal?: AbortSignal,
    options?: { input?: string; allowedExitCodes?: readonly number[] },
  ) {
    // A literal trailing /* would make safe.directory trust every repository below it.
    if (exactSafeDirectory && (cwd.endsWith('/*') || cwd.endsWith('\\*'))) throw unsupported()
    const started = Date.now()
    await acquire(signal)
    try {
      if (signal?.aborted) throw canceled()
      const remaining = 10000 - (Date.now() - started)
      if (remaining <= 0) throw timeout()
      return await new Promise<Buffer>((accept, reject) => {
        const trust = exactSafeDirectory && cwd !== bin ? ['-c', 'safe.directory=' + cwd] : []
        const child = spawn(git, [...flags, ...trust, ...args], {
          cwd,
          env,
          shell: false,
          windowsHide: true,
          stdio: [options?.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        })
        const chunks: Buffer[] = []
        let bytes = 0
        let failure: ReadError | undefined
        function stop(error: ReadError) {
          failure ??= error
          child.kill('SIGKILL')
        }
        const cancel = () => stop(canceled())
        const deadline = setTimeout(() => stop(timeout()), remaining)
        signal?.addEventListener('abort', cancel)
        if (signal?.aborted) cancel()
        child.stdout!.on('data', (chunk: Buffer) => {
          bytes += chunk.length
          if (bytes > limit) stop(unsupported())
          else chunks.push(chunk)
        })
        child.stderr!.resume()
        child.stdin?.on('error', (error: NodeJS.ErrnoException) => {
          if (error.code !== 'EPIPE') stop(unavailable())
        })
        child.stdin?.end(options?.input)
        child.on('error', () => {
          failure = unavailable()
        })
        child.on('close', (code) => {
          clearTimeout(deadline)
          signal?.removeEventListener('abort', cancel)
          if (failure) reject(failure)
          else if (code !== 0 && (code === null || !options?.allowedExitCodes?.includes(code)))
            reject(unavailable())
          else accept(Buffer.concat(chunks))
        })
      })
    } finally {
      const next = queue.shift()
      if (next) next()
      else workers--
    }
  }
  try {
    await run(bin, ['--version'])
  } catch {
    throw new ReadError(
      503,
      'HOST_OFFLINE',
      'Git must support --no-lazy-fetch and the required read-only flags. Check the Git installation.',
    )
  }
  return Object.assign(run, {
    worktreePaths: (file: string) =>
      run(
        bin,
        ['config', '--no-includes', '--file', file, '--null', '--get-all', 'core.worktree'],
        65536,
      ),
    configKeys: (file: string) =>
      run(bin, ['config', '--no-includes', '--file', file, '--name-only', '--null', '--list']),
  })
}

export type Git = Awaited<ReturnType<typeof gitReader>>
export type Repository = {
  checkout: Checkout
  root: string
  gitDir: string
  common: string
  identity: string
}
export type ReadGuard = (paths: readonly string[]) => Promise<void> | void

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

async function metadata(path: string) {
  const info = await stat(path)
  if (!info?.isFile() || info.size > 65536n) throw unsupported()
  return (await readFile(path, 'utf8')).replace(/\r?\n$/, '')
}

async function canonicalDirectory(path: string) {
  if (!(await stat(path))?.isDirectory() || !samePath(await realpath(path), path))
    throw unsupported()
  return path
}

// Verify both directions of a worktree or submodule link before reading objects.
async function directories(root: string, scope?: ReadGuard) {
  const marker = join(root, '.git')
  const entry = await stat(marker)
  if (!entry || entry.isDirectory()) {
    const common = entry ? marker : root
    return { gitDir: common, common }
  }
  const link = await metadata(marker)
  if (!link.startsWith('gitdir: ')) throw unsupported()
  const linked = resolve(root, link.slice(8))
  await scope?.([linked])
  const gitDir = await canonicalDirectory(linked)
  if (!(await stat(join(gitDir, 'commondir')))) {
    // A standard initialized submodule uses <parent>/.git/modules/<relative path>.
    for (let parent = dirname(root); parent !== dirname(parent); parent = dirname(parent)) {
      if (samePath(gitDir, join(parent, '.git', 'modules', relative(parent, root)))) {
        return { gitDir, common: gitDir, moduleRoot: root }
      }
    }
    throw unsupported()
  }
  const shared = resolve(gitDir, await metadata(join(gitDir, 'commondir')))
  await scope?.([shared])
  const common = await canonicalDirectory(shared)
  if (
    dirname(gitDir) !== join(common, 'worktrees') ||
    resolve(gitDir, await metadata(join(gitDir, 'gitdir'))) !== marker
  )
    throw unsupported()
  return { gitDir, common }
}

async function checkConfig(git: Git, gitDir: string, common: string, moduleRoot?: string) {
  let verified = false
  for (const path of [join(common, 'config'), join(gitDir, 'config.worktree')]) {
    const info = await stat(path)
    if (!info) continue
    if (!info.isFile()) throw unsupported()
    // Inspect config before status can run an attribute-selected clean or process filter.
    const keys = await git.configKeys(path)
    for (const key of keys.toString().split('\0')) {
      if (/^(?:filter\..+\.(?:clean|process)|include\.path|includeif\..+\.path)$/i.test(key))
        throw unsupported()
      if (key.toLowerCase() !== 'core.worktree') continue
      if (!moduleRoot || path !== join(common, 'config') || verified) throw unsupported()
      const values = (await git.worktreePaths(path)).toString().split('\0')
      if (values.length !== 2 || !values[0] || !samePath(resolve(common, values[0]), moduleRoot))
        throw unsupported()
      verified = true
    }
  }
  if (moduleRoot && !verified) throw unsupported()
  for (const path of [
    join(common, 'objects'),
    join(common, 'objects', 'info'),
    join(common, 'refs'),
    join(common, 'packed-refs'),
    join(gitDir, 'HEAD'),
    join(gitDir, 'index'),
  ]) {
    if ((await stat(path))?.isSymbolicLink()) throw unsupported()
  }
  if (await stat(join(common, 'objects', 'info', 'alternates'))) throw unsupported()
}

export async function discover(
  git: Git,
  registered: string,
  options: {
    hostId?: string
    scope?: ReadGuard
    signal?: AbortSignal
  } = {},
): Promise<Repository> {
  options.signal?.throwIfAborted()
  await options.scope?.([registered])
  let root = await realpath(registered)
  while (true) {
    await options.scope?.([root])
    if (
      (await stat(join(root, '.git'))) ||
      ((await stat(join(root, 'HEAD'))) && (await stat(join(root, 'objects'))))
    )
      break
    if (dirname(root) === root) throw missing()
    root = dirname(root)
  }
  const { gitDir, common, moduleRoot } = await directories(root, options.scope)
  await options.scope?.([gitDir, common, join(common, 'objects')])
  const identity = (await Promise.all([root, gitDir, common].map(directoryIdentity))).join('/')
  await checkConfig(git, gitDir, common, moduleRoot)
  const details = await git(
    root,
    [
      'rev-parse',
      '--is-bare-repository',
      '--absolute-git-dir',
      '--path-format=absolute',
      '--git-common-dir',
      '--show-object-format',
    ],
    undefined,
    options.signal,
  )
  const [bare, directory, shared, objectFormat] = details.toString().trimEnd().split('\n')
  if (
    resolve(directory) !== gitDir ||
    resolve(shared) !== common ||
    (objectFormat !== 'sha1' && objectFormat !== 'sha256')
  )
    throw unsupported()
  if (bare === 'false') {
    const top = await git(root, ['rev-parse', '--show-toplevel'], undefined, options.signal)
    if (resolve(top.toString().replace(/\n$/, '')) !== root) throw unsupported()
  } else if (bare !== 'true' || gitDir !== root) throw unsupported()
  const target = {
    host: options.hostId ?? 'local',
    repo: hash(common),
    worktree: hash(gitDir),
  }
  const checkout: Checkout = {
    target,
    linked: !samePath(gitDir, common),
    name: basename(root),
    displayPath: root,
    bare: bare === 'true',
    objectFormat,
  }
  return { checkout, root, gitDir, common, identity }
}
