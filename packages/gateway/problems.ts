import type { Target } from '@repoperch/contracts'

export class GatewayError extends Error {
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

export const invalid = () => new GatewayError(400, 'INVALID_QUERY', 'Invalid request parameters.')
export const unauthorized = () => new GatewayError(401, 'AUTH_REQUIRED', 'Sign in to continue.')
export const forbidden = () => new GatewayError(403, 'FORBIDDEN', 'This request is not authorized.')
export const missing = () => new GatewayError(404, 'TARGET_MISSING', 'This target is unavailable.')
export const expiredCursor = () =>
  new GatewayError(410, 'CURSOR_EXPIRED', 'Refresh the list to continue.')
export const limited = () => new GatewayError(429, 'RATE_LIMITED', 'Try again later.', true)
export const agentError = () =>
  new GatewayError(502, 'AGENT_RESPONSE_INVALID', 'The host returned an invalid reply.')
export const offline = () => new GatewayError(503, 'HOST_OFFLINE', 'The host is offline.', true)
export const busy = () => new GatewayError(503, 'BUSY', 'The host is busy. Try again later.', true)
export const timeout = () =>
  new GatewayError(504, 'READ_TIMEOUT', 'The host did not respond in time.', true)
export const sameTarget = (a: Target, b: Target) =>
  a.host === b.host && a.repo === b.repo && a.worktree === b.worktree
