import { api, empty, envelope } from './paths.ts'
import type { RouteContext } from './context.ts'

export function cloneGroupRoutes({ web, store, requireSession }: RouteContext) {
  web.get(api + '/clone-groups', async (request) => {
    const session = requireSession(request)
    empty.parse(request.query)
    return envelope(store.cloneGroups(session.userId))
  })
  web.put(api + '/clone-groups', async (request) => {
    const session = requireSession(request)
    empty.parse(request.query)
    const groups = store.saveCloneGroups(session.userId, request.body)
    store.touch(session.id)
    return envelope(groups)
  })
}
