import type { CloneGroups, CloneObservation } from '@repoperch/contracts'
import type { AnyCheckout } from '@/data/model'

export type CloneProps = {
  checkouts: AnyCheckout[]
  current: AnyCheckout
  hostName: (host: string) => string
  online: (host: string) => boolean
  groups: CloneGroups
  groupMembers: (id: string) => AnyCheckout[]
  observations: Record<string, CloneObservation | undefined>
  observedAt: Record<string, number>
  loading: boolean
  refreshing: boolean
  error: string
  reference: string
  setReference: (host: string) => void
  groupBranches: Record<string, string>
  setGroupBranch: (id: string, branch: string) => void
  startup: boolean
  setStartup: (on: boolean) => void
  manage: () => void
  overview: () => void
  compare: (left: AnyCheckout, right: AnyCheckout) => void
  open: (item: AnyCheckout, oid?: string) => void
  refresh: () => void
  onMenuOpen: (open: boolean) => void
  pair: [AnyCheckout, AnyCheckout] | null
  branches: [string, string]
  setBranches: (branches: [string, string]) => void
  pairData: [CloneObservation | undefined, CloneObservation | undefined]
  pairObservedAt: [number | undefined, number | undefined]
  swap: () => void
}
