import { directorySchema, locationsSchema } from '@repoperch/contracts'
import { request } from '@/data/api'
import type { PickerSource } from './types'

export const hostPath = (host: string) => '/hosts/' + encodeURIComponent(host)

export function createPickerSource(
  hostId: string,
  csrf?: string,
  preferredParents: string[] = [],
): PickerSource {
  const path = hostPath(hostId)
  return {
    async locations(signal) {
      const { data } = await request(path + '/locations', locationsSchema, {
        signal,
      })
      const preferred = new Set(preferredParents)
      return data.items.sort(
        (a, b) => Number(preferred.has(b.displayPath)) - Number(preferred.has(a.displayPath)),
      )
    },
    async browse(input, signal) {
      const { data } = await request(path + '/browse', directorySchema, {
        method: 'POST',
        csrf,
        body: JSON.stringify(input),
        signal,
      })
      return data
    },
  }
}
