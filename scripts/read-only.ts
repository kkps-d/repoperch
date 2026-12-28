import { ReadError } from '../packages/server/git.ts'
import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'

// This preflight rejects visibly writable registrations. It cannot replace
// a read-only mount or a service account denied writes throughout the tree.
export async function assertReadOnly(paths: readonly string[], probe: () => string) {
  if (process.getuid?.() === 0) throw new Error('Run the agent as an unprivileged account')
  if (!paths.length) return
  const unique = [...new Set(paths)]
  if (process.platform === 'win32') {
    const ps = join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32/WindowsPowerShell/v1.0/powershell.exe',
    )
    try {
      await promisify(execFile)(ps, ['-NoProfile', '-NonInteractive', '-Command', probe()], {
        env: { ...process.env, FORKETTE_PROBE: JSON.stringify(unique) },
        timeout: 8000,
        windowsHide: true,
      })
    } catch {
      throw new ReadError(
        403,
        'FORBIDDEN',
        'A read-only Windows service account is required for this checkout',
      )
    }
    return
  }
  for (const path of unique) {
    await access(path, constants.R_OK)
    try {
      await access(path, constants.W_OK)
    } catch (error) {
      if (['EACCES', 'EROFS'].includes((error as NodeJS.ErrnoException).code ?? '')) continue
      throw error
    }
    throw new ReadError(
      403,
      'FORBIDDEN',
      'The agent has write access. Use a read-only mount or restricted account.',
    )
  }
}
