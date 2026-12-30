import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Git writes are confined to disposable fixtures. Ignore developer hooks and signing defaults.
export function repository(name = 'demo') {
  const root = mkdtempSync(join(tmpdir(), 'repoperch test '))
  const path = join(root, name)
  mkdirSync(path)
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'core.autocrlf=false',
        '-c',
        'core.hooksPath=' + join(root, 'no-hooks'),
        ...args,
      ],
      {
        cwd: path,
        encoding: 'utf8',
        env: {
          ...env,
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: join(root, 'no-config'),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    ).trim()
  git('init', '-b', 'main')
  const write = (filename: string, data: string | Buffer) =>
    writeFileSync(join(path, filename), data)
  const dispose = () => rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  return { root, path, git, write, dispose }
}

export function partiallyStaged() {
  const repo = repository()
  repo.write('file with spaces.txt', 'committed version\n')
  repo.git('add', '--', 'file with spaces.txt')
  repo.git('commit', '-m', 'base')
  repo.write('file with spaces.txt', 'index version\n')
  repo.git('add', '--', 'file with spaces.txt')
  repo.write('file with spaces.txt', 'working version\n')
  repo.write('untracked.txt', 'not staged\n')
  return repo
}
