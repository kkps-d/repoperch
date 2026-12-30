import {
  avatarHashesSchema,
  navigatorSchema,
  changeSchema,
  cloneSchema,
  commitDetailSchema,
  diffSchema,
  envelopeSchema,
  historyPageSchema,
  searchPageSchema,
  comparePageSchema,
  compareWorkingPageSchema,
  statisticsSchema,
  treePageSchema,
  revisionBlobSchema,
  fileHistoryPageSchema,
  blamePageSchema,
  oidSchema,
  pageSchema,
  statusSchema,
  type ReadResource,
} from '@forkette/contracts'
import { agentError, invalid, sameTarget } from '../problems.ts'
import { targetParams, targetPath } from './paths.ts'
import type { RouteContext } from './context.ts'

const resources = {
  navigator: navigatorSchema,
  clones: cloneSchema,
  status: statusSchema,
  changes: pageSchema(changeSchema),
  history: historyPageSchema,
  avatars: avatarHashesSchema,
  search: searchPageSchema,
  compare: comparePageSchema,
  'compare-working': compareWorkingPageSchema,
  statistics: statisticsSchema,
  tree: treePageSchema,
  blob: revisionBlobSchema,
  'file-history': fileHistoryPageSchema,
  blame: blamePageSchema,
  commit: commitDetailSchema,
  commitChanges: pageSchema(changeSchema),
  diff: diffSchema,
} as const
const readRoutes = {
  navigator: '/navigator',
  clones: '/clones',
  status: '/status',
  changes: '/changes',
  history: '/history',
  avatars: '/avatars',
  search: '/search',
  compare: '/compare',
  'compare-working': '/compare-working',
  statistics: '/statistics',
  tree: '/tree',
  blob: '/blob',
  'file-history': '/file-history',
  blame: '/blame',
  commit: '/commits/:oid',
  commitChanges: '/commits/:oid/changes',
  diff: '/diff',
} satisfies Record<ReadResource, string>

export function readRoutesForGateway({ web, requireSession, registered, work }: RouteContext) {
  for (const resource of Object.keys(readRoutes) as ReadResource[]) {
    web.get(targetPath + readRoutes[resource], async (request, reply) => {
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
      const result = envelopeSchema(resources[resource]).safeParse(answer)
      if (!result.success || !result.data.target || !sameTarget(result.data.target, target))
        throw agentError()
      return result.data
    })
  }
}
