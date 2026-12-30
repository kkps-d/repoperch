import { randomUUID } from 'node:crypto'
import { agentMessageSchema } from '@repoperch/contracts'
import {
  certificateRequest,
  updateCertificate,
  validateCertificate,
  type Identity,
} from './enrollment.ts'
import { requestTimeout, type Send } from '../connection/transport.ts'

const renewBefore = 7 * 24 * 60 * 60_000

export function createRenewal(
  identity: Identity,
  directory: string,
  send: Send,
  terminate: () => void,
  log: (message: string) => void,
) {
  let renewed = identity
  let writing: Promise<void> | undefined
  let renewalId: string | undefined
  let renewalTimer: ReturnType<typeof setTimeout> | undefined
  const validTo = validateCertificate(identity, false).validToDate.getTime()
  function renew() {
    if (renewalId || validTo - Date.now() > renewBefore) return
    renewalId = randomUUID()
    renewalTimer = setTimeout(() => terminate(), requestTimeout)
    send({
      type: 'renew',
      id: renewalId,
      csr: certificateRequest(identity.key),
    })
  }

  function renewalResponse(data: unknown) {
    if (!renewalId || writing) return false
    const parsed = agentMessageSchema.safeParse(data)
    if (!parsed.success || parsed.data.type !== 'result' || parsed.data.id !== renewalId)
      return false
    const { body, status } = parsed.data
    clearTimeout(renewalTimer)
    if (
      status === 200 &&
      body &&
      typeof body === 'object' &&
      'certificate' in body &&
      typeof body.certificate === 'string'
    ) {
      writing = updateCertificate(directory, identity, body.certificate)
        .then((next) => {
          renewed = next
          log('Agent certificate renewed.')
        })
        .catch(() => {
          log('Agent certificate renewal could not be saved.')
        })
        .finally(() => terminate())
    } else {
      log('Gateway rejected agent certificate renewal.')
    }
    return true
  }

  return {
    renew,
    renewalResponse,
    async close() {
      clearTimeout(renewalTimer)
      await writing
      return renewed
    },
  }
}
