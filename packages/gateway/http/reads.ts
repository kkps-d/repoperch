import { envelopeSchema, oidSchema, readResourceSchema } from '@repoperch/contracts'
import { reads } from '@repoperch/contracts/reads'
import { agentError, invalid, sameTarget } from '../problems.ts'
import { targetParams, targetPath } from './paths.ts'
import type { RouteContext } from './context.ts'

export function readRoutesForGateway({ web, requireSession, registered, work }: RouteContext) {
  for (const resource of readResourceSchema.options) {
    web.get(targetPath + reads[resource].path, async (request, reply) => {
      const session = requireSession(request)
      const target = registered(targetParams.parse(request.params))
      const oid =
        resource === 'commit' || resource === 'commitChanges'
          ? oidSchema.parse((request.params as { oid: string }).oid)
          : undefined
      const queryIndex = request.url.indexOf('?')
      const query = queryIndex < 0 ? '' : request.url.slice(queryIndex)
      if (query.length > 4096 || /[\r\n#]/.test(query)) throw invalid()
      const answer = await work.requestAgent(
        reply,
        session.id,
        target.host,
        'read',
        { target, resource, query, oid },
        target,
      )
      const result = envelopeSchema(reads[resource].response).safeParse(answer)
      if (!result.success || !result.data.target || !sameTarget(result.data.target, target))
        throw agentError()
      return result.data
    })
  }
}
