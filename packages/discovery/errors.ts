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

export const missing = () => new ReadError(404, 'TARGET_MISSING', 'This checkout is unavailable.')
export const gone = () =>
  new ReadError(410, 'CURSOR_EXPIRED', 'Open the folder again to refresh its location.')
export const removed = () =>
  new ReadError(409, 'TARGET_MISSING', 'The folder changed. Browse to it again.')
export const denied = () =>
  new ReadError(403, 'FORBIDDEN', 'The service account cannot access this folder.')

export function filesystemIssue(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'ENOENT' || code === 'ENOTDIR') return removed()
  if (code === 'EACCES' || code === 'EPERM') return denied()
  return error
}

export function withFilesystemErrors<Args extends unknown[], Result>(
  run: (...args: Args) => Promise<Result>,
) {
  return async (...args: Args) => {
    try {
      return await run(...args)
    } catch (error) {
      throw filesystemIssue(error)
    }
  }
}
