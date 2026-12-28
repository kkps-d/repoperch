import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { isAbsolute, join, normalize, parse, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { ReadError } from '../server/git.ts'

const exec = promisify(execFile)
const linuxLocal = new Set([
  'bcachefs',
  'btrfs',
  'erofs',
  'exfat',
  'ext2',
  'ext3',
  'ext4',
  'f2fs',
  'fuseblk',
  'hfs',
  'hfsplus',
  'iso9660',
  'jfs',
  'nilfs2',
  'ntfs',
  'ntfs3',
  'overlay',
  'ramfs',
  'reiserfs',
  'squashfs',
  'tmpfs',
  'udf',
  'ufs',
  'vfat',
  'xfs',
  'zfs',
])
const specialLinux = /^\/(?:dev|proc|sys)(?:\/|$)/
const safePath = (path: string) =>
  isAbsolute(path) && normalize(path) === path && !/[\p{Cc}]/u.test(path)

type Mount = { path: string; local: boolean }

async function mounts(): Promise<Mount[]> {
  switch (process.platform) {
    case 'linux': {
      const contents = await readFile('/proc/self/mountinfo', 'utf8')
      return contents
        .trim()
        .split('\n')
        .flatMap((line) => {
          const [first, second] = line.split(' - ')
          const path = first
            .split(' ')[4]
            ?.replace(/\\([0-7]{3})/g, (_, octal: string) =>
              String.fromCharCode(parseInt(octal, 8)),
            )
          const type = second?.split(' ')[0]
          return path && type
            ? [
                {
                  path,
                  local: linuxLocal.has(type) && !specialLinux.test(path),
                },
              ]
            : []
        })
    }
    case 'darwin': {
      const { stdout } = await exec('/sbin/mount', [], {
        timeout: 5000,
        maxBuffer: 1024 * 1024,
      })
      return stdout.split('\n').flatMap((line) => {
        const record = /^.*? on (.*) \(([^()]*)\)$/.exec(line)
        return record
          ? [
              {
                path: record[1],
                local: record[2].split(', ').includes('local'),
              },
            ]
          : []
      })
    }
    case 'win32': {
      const powershell = join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      )
      const { stdout } = await exec(
        powershell,
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '[System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -in 2,3,5 -and $_.IsReady } | Select-Object -ExpandProperty Name',
        ],
        { timeout: 5000, maxBuffer: 65536, windowsHide: true },
      )
      return stdout
        .trim()
        .split(/\r?\n/)
        .filter((line) => /^[A-Z]:\\$/i.test(line))
        .map((drive) => ({ path: drive.toUpperCase(), local: true }))
    }
    default:
      return []
  }
}

export function localLocations() {
  let current: Promise<Mount[]> | undefined
  let refresh = 0
  async function locations() {
    if (!current || Date.now() >= refresh) {
      refresh = Date.now() + 2500
      current = mounts().then((items) => items.sort((a, b) => b.path.length - a.path.length))
    }
    return current
  }
  async function allows(path: string) {
    if (!safePath(path) || (process.platform === 'linux' && specialLinux.test(path))) return false
    if (process.platform === 'win32' && !/^[A-Z]:\\/i.test(path)) return false
    const all = await locations()
    const match = all.find((item) => {
      const child = relative(item.path, path)
      return child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child)
    })
    return match?.local === true
  }
  return {
    allows,
    async scope(paths: readonly string[]) {
      for (const path of paths) {
        if (!(await allows(path)))
          throw new ReadError(403, 'FORBIDDEN', 'This filesystem location is unavailable.')
      }
    },
    async roots() {
      return (await locations())
        .filter(({ path, local }) => local && parse(path).root === path)
        .map(({ path }) => path)
    },
  }
}
