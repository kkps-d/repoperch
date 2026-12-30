import {
  browseInputSchema,
  checkoutSchema,
  directorySchema,
  forgetInputSchema,
  inspectionSchema,
  inspectInputSchema,
  locationsSchema,
} from '@repoperch/contracts'
import { agentError, busy, invalid } from '../problems.ts'
import { empty, envelope, hostParams, hostPath, targetParams } from './paths.ts'
import type { RouteContext } from './context.ts'

export function discoveryRoutes({ web, store, requireSession, registered, work }: RouteContext) {
  const registering = new Set<string>()
  async function changeRegistration<T>(host: string, change: () => Promise<T>) {
    if (registering.has(host)) throw busy()
    registering.add(host)
    try {
      return await change()
    } finally {
      registering.delete(host)
    }
  }

  web.get(hostPath + '/locations', async (request, reply) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    empty.parse(request.query)
    const locations = locationsSchema.safeParse(
      await work.requestAgent(reply, session.id, host, 'roots', {}),
    )
    if (!locations.success) throw agentError()
    return envelope(locations.data)
  })
  web.post(hostPath + '/browse', async (request, reply) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const input = browseInputSchema.parse(request.body)
    store.touch(session.id)
    const directory = directorySchema.safeParse(
      await work.requestAgent(reply, session.id, host, 'browse', input),
    )
    if (!directory.success) throw agentError()
    return envelope(directory.data)
  })
  web.post(hostPath + '/inspect', async (request, reply) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const input = inspectInputSchema.parse(request.body)
    store.touch(session.id)
    const inspection = inspectionSchema.safeParse(
      await work.requestAgent(reply, session.id, host, 'inspect', input),
    )
    if (
      !inspection.success ||
      !targetParams.safeParse(inspection.data.checkout.target).success ||
      inspection.data.checkout.target.host !== host
    )
      throw agentError()
    return envelope(inspection.data)
  })
  web.post(hostPath + '/register', async (request, reply) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const input = inspectInputSchema.parse(request.body)
    store.touch(session.id)
    return changeRegistration(host, async () => {
      const checkout = checkoutSchema.safeParse(
        await work.requestAgent(reply, session.id, host, 'add', input),
      )
      if (
        !checkout.success ||
        !targetParams.safeParse(checkout.data.target).success ||
        checkout.data.target.host !== host
      )
        throw agentError()
      store.register(checkout.data)
      return envelope(checkout.data)
    })
  })
  web.post(hostPath + '/forget', async (request, reply) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const { target } = forgetInputSchema.parse(request.body)
    if (target.host !== host) throw invalid()
    targetParams.parse(target)
    store.touch(session.id)
    return changeRegistration(host, async () => {
      registered(target)
      await work.requestAgent(reply, session.id, host, 'forget', { target }, target)
      store.forget(target)

      work.forget(target)
      return envelope({})
    })
  })
}
