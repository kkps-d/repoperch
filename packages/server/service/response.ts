import type { Target } from '@repoperch/contracts'
import { z } from 'zod'
import { ReadError, missing, unavailable } from '../git/index.ts'
import { invalid } from './validation.ts'

export function envelope<T>(data: T, target?: Target, generation?: string) {
  return { data, observedAt: new Date().toISOString(), target, generation }
}

export function failure(error: unknown, requestId: string) {
  const issue =
    error instanceof ReadError
      ? error
      : error instanceof z.ZodError
        ? invalid()
        : (error as NodeJS.ErrnoException)?.code === 'ENOENT'
          ? missing()
          : unavailable()
  const { code, message, retryable, status } = issue
  return { status, body: { error: { code, message, retryable, requestId } } }
}
