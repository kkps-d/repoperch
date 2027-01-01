import { spawn } from 'node:child_process'
import { access, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import { ReadError } from '@repoperch/discovery'
import { unsupported, unavailable } from './errors.ts'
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
    options?: {
      input?: string
      allowedExitCodes?: readonly number[]
      workingTree?: boolean
    },
  ) {
    // Read just the effective line-ending policy. Loading host config into status
    // or diff would also enable host-defined filters and other external programs.
    if (options?.workingTree) {
      const setting = await execute(
        cwd,
        ['config', '--no-includes', '--get', 'core.autocrlf'],
        128,
        signal,
        { allowedExitCodes: [1] },
        {
          ...env,
          GIT_CONFIG_NOSYSTEM: '0',
          GIT_CONFIG_GLOBAL: undefined,
          HOME: process.env.HOME ?? process.env.USERPROFILE,
          XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
        },
      )
      const value = setting.toString().trim().toLowerCase()
      if (['true', 'false', 'input', 'yes', 'no', 'on', 'off', '1', '0'].includes(value))
        args = ['-c', 'core.autocrlf=' + value, ...args]
    }
    return execute(cwd, args, limit, signal, options, env)
  }

  async function execute(
    cwd: string,
    args: string[],
    limit: number,
    signal: AbortSignal | undefined,
    options: { input?: string; allowedExitCodes?: readonly number[] } | undefined,
    childEnv: NodeJS.ProcessEnv,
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
          env: childEnv,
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
