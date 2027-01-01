import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { InvalidationArea } from '@repoperch/contracts'
import { useCheckoutEvents } from '@/data/events'
import { identity, type AnyCheckout, type LiveCheckout } from '@/data/model'
import { historyHeadQuery, historyQuery, snapshotQuery, targetKey, workingQuery } from '@/data/queries'

type RefreshOptions = {
  target: AnyCheckout
  visible: boolean
  namespace: string
  disconnected: boolean
  showWorking: boolean
  label: string
  hostName: (id: string) => string
  closePanel: () => void
  simulation?: { advance: () => void; recordUpdate: () => void }
}

export function useCheckoutRefresh({
  target,
  visible,
  namespace,
  disconnected,
  showWorking,
  label,
  hostName,
  closePanel,
  simulation,
}: RefreshOptions) {
  const client = useQueryClient()
  const checkoutKey = identity(target)

  const [manualHistoryRefresh, setManualHistoryRefresh] = useState<{
    key: string
    time: number
  }>()
  const subscription = useMemo(
    () => (visible && target.live ? target : undefined),
    [checkoutKey, target.generation, visible],
  )
  const events = useCheckoutEvents(subscription, (areas, checkout, signal) =>
    reconcile(checkout, areas, signal),
  )
  async function reconcile(
    checkout: LiveCheckout,
    areas: InvalidationArea[],
    signal?: AbortSignal,
  ) {
    void client.invalidateQueries({
      queryKey: [...targetKey(checkout), 'clones'],
    })
    const refs = areas.includes('refs') || areas.includes('resync')
    if (refs)
      void client.invalidateQueries({
        queryKey: [...targetKey(checkout), 'statistics'],
        refetchType: 'active',
      })
    if (refs || areas.includes('paths'))
      void client.invalidateQueries({
        queryKey: [...targetKey(checkout), 'navigator'],
      })
    const local = async () => {
      if (checkout.bare) return
      const query = snapshotQuery(checkout)
      const before = client.getQueryData(query.queryKey)?.status.snapshot
      await client.invalidateQueries(
        { queryKey: query.queryKey },
        { throwOnError: true, cancelRefetch: false },
      )
      if (signal?.aborted) return
      const after = client.getQueryData(query.queryKey)?.status.snapshot
      if (after && after === before) {
        await client.invalidateQueries(
          { queryKey: [...targetKey(checkout), 'diff', after] },
          { throwOnError: true, cancelRefetch: false },
        )
      }
    }
    const history = historyQuery(checkout)
    const probe = historyHeadQuery(checkout)
    const reads: Promise<unknown>[] = [local()]
    if (refs && client.getQueryData(history.queryKey)) {
      reads.push(
        client.fetchQuery({
          ...probe,
          queryFn: ({ signal: querySignal }) =>
            checkout.history(null, signal ? AbortSignal.any([signal, querySignal]) : querySignal),
        }),
      )
    }
    const result = await Promise.allSettled(reads)
    const failure = result.find((read) => read.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  }
  async function refresh() {
    closePanel()
    if (disconnected) toast.warning(hostName(target.host) + ' is offline')
    else {
      simulation?.advance()
      try {
        if (target.live) {
          const inventory = ['inventory', namespace]
          await client.invalidateQueries({ queryKey: inventory }, { throwOnError: true })
          const updated = client.getQueryData<AnyCheckout[]>(inventory)
          if (!updated?.some((item) => identity(item) === identity(target))) return
          await reconcile(target, ['resync'])
          setManualHistoryRefresh({ key: checkoutKey, time: Date.now() })
        } else {
          await client.invalidateQueries({ queryKey: targetKey(target) }, { throwOnError: true })
        }

        simulation?.recordUpdate()
        toast.success('Refreshed · ' + label)
      } catch {
        // A visible read failure already has a persistent retry action.
        const working = target.live ? snapshotQuery(target) : workingQuery(target)
        if (!showWorking || client.getQueryState(working.queryKey)?.status !== 'error')
          toast.error('Refresh failed · ' + label)
      }
    }
  }
  return { events, refresh, manualHistoryRefresh }
}
