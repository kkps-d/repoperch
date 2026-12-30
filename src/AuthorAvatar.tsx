import { useEffect, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { avatarBatchSize, type GraphRow } from '@forkette/contracts'
import type { LiveCheckout } from './data/model'
import { targetKey } from './data/queries'
import './author-avatar.css'

export function useGravatarPreference(workspaceKey: string) {
  const key = workspaceKey + '.gravatar'
  function read() {
    try {
      return localStorage.getItem(key) === 'on'
    } catch {
      return false
    }
  }
  const [enabled, setEnabled] = useState(read)
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const connection = () => setOnline(navigator.onLine)
    const storage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setEnabled(read())
    }
    window.addEventListener('online', connection)
    window.addEventListener('offline', connection)
    window.addEventListener('storage', storage)
    return () => {
      window.removeEventListener('online', connection)
      window.removeEventListener('offline', connection)
      window.removeEventListener('storage', storage)
    }
  }, [key])
  function toggle() {
    setEnabled(!enabled)
    try {
      if (enabled) localStorage.removeItem(key)
      else localStorage.setItem(key, 'on')
    } catch {
      // The preference remains available in this tab.
    }
  }
  return { enabled, online, toggle }
}

// Use stable batches around the rendered rows, including a deep selection before its page loads.
export function useAvatarHashes(
  target: LiveCheckout,
  generation: string | undefined,
  rows: GraphRow[],
  start: number,
  end: number,
  selected: string | undefined,
) {
  const batches: string[][] = []
  if (generation && target.avatarsEnabled) {
    const first = Math.floor(start / avatarBatchSize) * avatarBatchSize
    for (let offset = first; offset < end; offset += avatarBatchSize) {
      batches.push(rows.slice(offset, offset + avatarBatchSize).map((row) => row.oid))
    }
    if (selected && !batches.some((batch) => batch.includes(selected))) batches.push([selected])
  }
  const results = useQueries({
    queries: batches.map((oids) => ({
      queryKey: [...targetKey(target), 'avatars', generation, oids],
      queryFn: ({ signal }) => target.avatars(generation!, oids, signal),
    })),
  })
  return Object.assign({}, ...results.map((result) => result.data)) as Record<string, string>
}

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toLocaleUpperCase()
}

function GravatarImage({ hash }: { hash: string }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading')
  if (status === 'failed') return null
  return (
    <img
      alt=""
      src={'https://gravatar.com/avatar/' + hash + '?s=64&d=404&r=g'}
      referrerPolicy="no-referrer"
      crossOrigin="anonymous"
      loading="lazy"
      style={{ opacity: status === 'loaded' ? 1 : 0 }}
      onLoad={() => setStatus('loaded')}
      onError={() => setStatus('failed')}
    />
  )
}

export function AuthorAvatar({ name, hash }: { name: string; hash?: string }) {
  return (
    <span className="author-avatar" aria-hidden="true">
      {initials(name) || '·'}
      {hash && <GravatarImage key={hash} hash={hash} />}
    </span>
  )
}
