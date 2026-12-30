import type { createHttp } from './setup.ts'
import type { ReadContext } from '../service/context.ts'
import type { createRepositoryEvents } from '../events/index.ts'

export type RouteContext = ReturnType<typeof createHttp> &
  ReadContext & {
    events: ReturnType<typeof createRepositoryEvents>
  }
