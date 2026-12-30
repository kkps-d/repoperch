import { envelopeSchema, issueSchema } from '@repoperch/contracts'
import type { z } from 'zod'

export const api = '/api/v1'
export const sessionLost = new EventTarget()

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export function checkSession(response: Response) {
  if (response.status === 401) sessionLost.dispatchEvent(new Event('lost'))
}

export async function request<T extends z.ZodType>(
  path: string,
  schema: T,
  options?: RequestInit & { csrf?: string; checkAuth?: boolean },
) {
  const headers = new Headers(options?.headers)
  headers.set('X-RepoPerch', '1')
  if (options?.csrf) headers.set('X-RepoPerch-CSRF', options.csrf)
  if (options?.body) headers.set('Content-Type', 'application/json')
  const response = await fetch(api + path, { ...options, headers, cache: 'no-store' })
  if (options?.checkAuth !== false) checkSession(response)
  const json = await response.json().catch(() => ({}))
  if (!response.ok) {
    const issue = issueSchema.safeParse(json?.error)
    throw new ApiError(
      issue.success ? issue.data.code : 'request_failed',
      issue.success ? issue.data.message : 'Request failed',
      response.status,
    )
  }
  return envelopeSchema(schema).parse(json)
}
