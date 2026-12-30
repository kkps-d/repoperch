import type { ReadResource } from '@repoperch/contracts'
import type { LinkResolver } from '../navigator.ts'
import type { ReadContext, ReadRequest } from './context.ts'
import { createChangeReads } from './changes.ts'
import { createHistoryReads } from './history.ts'
import { createCompareReads } from './compare.ts'
import { createFilesReads } from './files.ts'
import { createHostReads } from './hosts.ts'

export function createReads(context: ReadContext, scoped: boolean, link: LinkResolver) {
  const operations = {
    ...createChangeReads(context, scoped),
    ...createHistoryReads(context),
    ...createCompareReads(context),
    ...createFilesReads(context),
    ...createHostReads(context, link),
  } satisfies Record<ReadResource, (request: ReadRequest) => Promise<unknown>>

  return async function read(resource: ReadResource, request: ReadRequest) {
    request.signal.throwIfAborted()
    const body = await operations[resource](request)
    request.signal.throwIfAborted()
    return body
  }
}

export type ReadOperation = ReturnType<typeof createReads>
