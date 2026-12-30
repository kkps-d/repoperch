import { useEffect, useRef, useState } from 'react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Checkout as RegisteredCheckout, Host, Target } from '@repoperch/contracts'
import { identity, type AnyCheckout, type Provider } from '@/data/model'
import { checkout, readHosts } from '@/data/live'
import { pruneLocalClones } from '@/features/clones/use-clones'
import { workspaceKey, type Account } from '@/features/session/Session'

export type Navigation = {
  route?: Target
  navigate: (target?: Target, replace?: boolean) => void
}

const inventoryNotice = 'repoperch.inventory-notice'
export type AppProps = Navigation & { provider: Provider<AnyCheckout>; account?: Account }

export function useInventory({ provider, account, ...navigation }: AppProps) {
  const namespace = account ? 'lan.' + account.userId : provider.namespace
  const standalone = !account && provider.namespace === 'live'
  const canManage = !!account || standalone
  const inventory = ['inventory', namespace]
  const client = useQueryClient()
  const [manager, setManager] = useState<'manage' | 'browse'>()
  const [managerSelection, setManagerSelection] = useState(0)
  const hosts = useQuery({
    queryKey: ['hosts', namespace],
    queryFn: canManage ? ({ signal }) => readHosts(signal) : skipToken,
    refetchInterval: account ? 8000 : false,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: account ? 'always' : false,
  })
  const result = useQuery({
    queryKey: inventory,
    queryFn: ({ signal }) => provider.inventory(signal),
    refetchInterval: canManage ? 8000 : false,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: canManage ? 'always' : false,
  })
  const previous = useRef<AnyCheckout[]>([])

  function purge(items: AnyCheckout[]) {
    for (const item of items) {
      void client.cancelQueries({ queryKey: ['checkout', identity(item)] })
      client.removeQueries({ queryKey: ['checkout', identity(item)] })
    }
  }

  useEffect(() => {
    if (!result.data) return
    const visible = new Set(result.data.map(identity))
    purge(previous.current.filter((item) => !visible.has(identity(item))))
    if (standalone) pruneLocalClones(client, namespace, result.data)
    if (canManage && !result.data.length && previous.current.length) {
      if (standalone && navigation.route) {
        const key = identity(navigation.route)
        if (previous.current.some((item) => identity(item) === key))
          navigation.navigate(undefined, true)
      }
      try {
        localStorage.removeItem(workspaceKey(namespace))
      } catch {
        // Ignore unavailable storage.
      }
    }
    previous.current = result.data
  }, [result.data])

  useEffect(() => {
    if (!canManage) return
    const reconcile = (event: StorageEvent) => {
      if (event.key === inventoryNotice) {
        void client.invalidateQueries({
          queryKey: ['clone-groups', namespace],
        })
        void result.refetch()
        if (account) void hosts.refetch()
      }
    }
    window.addEventListener('storage', reconcile)
    return () => window.removeEventListener('storage', reconcile)
  }, [namespace, canManage])

  function publishInventory() {
    if (account) void client.invalidateQueries({ queryKey: ['clone-groups', namespace] })
    void result.refetch()
    if (account) void hosts.refetch()
    try {
      localStorage.setItem(inventoryNotice, crypto.randomUUID())
    } catch {
      // Other tabs continue polling.
    }
  }

  async function add(item: RegisteredCheckout) {
    const capabilities = hosts.data?.find((host) => host.id === item.target.host)?.capabilities
    await client.cancelQueries({ queryKey: inventory })
    client.setQueryData<AnyCheckout[]>(inventory, (current = []) =>
      current.some((entry) => identity(entry) === identity(item.target))
        ? current
        : [...current, checkout(item, capabilities)],
    )
    openManagedCheckout(item.target)
    publishInventory()
  }

  function openManagedCheckout(target: Target) {
    setManagerSelection((selection) => selection + 1)
    navigation.navigate(target)
    setManager(undefined)
  }

  async function remove(target: Target | string) {
    const matches = (item: AnyCheckout) =>
      typeof target === 'string' ? item.host === target : identity(item) === identity(target)
    await client.cancelQueries({ queryKey: inventory })
    if (typeof target === 'string') {
      await client.cancelQueries({ queryKey: ['hosts', namespace] })
      client.setQueryData<Host[]>(['hosts', namespace], (current) =>
        current?.filter((host) => host.id !== target),
      )
    }
    const cached = client.getQueryData<AnyCheckout[]>(inventory)
    purge(cached?.filter(matches) ?? [])
    client.setQueryData<AnyCheckout[]>(inventory, (current) =>
      current?.filter((item) => !matches(item)),
    )
    publishInventory()
  }

  return {
    namespace,
    standalone,
    canManage,
    hosts,
    result,
    manager,
    setManager,
    managerSelection,
    add,
    remove,
    openManagedCheckout,
  }
}
