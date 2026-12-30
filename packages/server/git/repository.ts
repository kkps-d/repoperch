import { realpath, readFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import type { Checkout } from '@repoperch/contracts'
import { directoryIdentity, missing, samePath, stat, type Repository } from '@repoperch/discovery'
import { unsupported } from './errors.ts'
import { hash } from './hash.ts'
import type { Git } from './runner.ts'
export type ReadGuard = (paths: readonly string[]) => Promise<void> | void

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
