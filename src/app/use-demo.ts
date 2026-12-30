import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AnyCheckout, Provider } from '@/data/model'
import { workingQuery } from '@/data/queries'

export function useDemo(provider: Provider<AnyCheckout>, targets: AnyCheckout[], active: number) {
  const client = useQueryClient()

  const demo = import.meta.env.DEV ? provider.scenarios : undefined
  const [simulate, setSimulate] = useState(false)
  const [observed, setObserved] = useState('')
  const [offline, setOffline] = useState(false)
  const live = simulate && active === demo?.target
  function recordUpdate() {
    setObserved(new Date().toLocaleTimeString())
  }
  function observe() {
    if (!demo) return
    demo.advance()
    void client.invalidateQueries({
      queryKey: workingQuery(targets[demo.target]).queryKey,
    })
    recordUpdate()
  }
  useEffect(() => {
    if (!live) return
    const poll = () => {
      if (!document.hidden) observe()
    }
    const interval = window.setInterval(poll, 5000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [live])

  return { demo, live, offline, setOffline, simulate, setSimulate, observed, observe, recordUpdate }
}
