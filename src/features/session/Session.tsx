import { PendingState, ReadError } from '@/components/ReadState'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { sessionSchema, type SessionStatus } from '@repoperch/contracts'
import { z } from 'zod'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Brand } from '@/components/Brand'
import { Input } from '@/components/ui/input'
import { ApiError, request, sessionLost } from '@/data/api'

export type Account = NonNullable<SessionStatus['session']> & {
  signOut(): Promise<void>
}

export const workspaceKey = (namespace: string) => 'repoperch.' + namespace + '.workspace.v2'
const sessionNoticeKey = 'repoperch.session-notice'

type Access = SessionStatus | { mode: 'local' }

export function Session({ children }: { children: (account?: Account) => ReactNode }) {
  const client = useQueryClient()
  const current = useRef<Access>(undefined)
  const running = useRef<AbortController>(undefined)
  const [access, setAccess] = useState<Access>()
  const [error, setError] = useState('')

  function clearSession(announce: boolean) {
    running.current?.abort()
    const previous = current.current
    const signedOut = { mode: 'lan', session: null } as const
    current.current = signedOut
    setAccess(signedOut)
    client.clear()
    toast.dismiss()
    try {
      if (previous?.mode === 'lan' && previous.session)
        localStorage.removeItem(workspaceKey('lan.' + previous.session.userId))
      if (announce) localStorage.setItem(sessionNoticeKey, 'out:' + crypto.randomUUID())
    } catch {
      // The active tab still clears its in-memory state.
    }
  }

  function accept(next: Access) {
    current.current = next
    setAccess(next)
    setError('')
  }

  async function check() {
    if (running.current && !running.current.signal.aborted) return
    const controller = new AbortController()
    running.current = controller
    try {
      const { data } = await request('/session', sessionSchema, {
        signal: controller.signal,
        checkAuth: false,
      })
      if (controller.signal.aborted) return
      if (current.current?.mode === 'lan' && current.current.session && !data.session)
        clearSession(true)
      else accept(data)
    } catch (issue) {
      if (controller.signal.aborted) return
      if (issue instanceof ApiError && issue.status === 404 && current.current === undefined)
        accept({ mode: 'local' })
      else if (current.current === undefined) setError('Could not connect to RepoPerch.')
    } finally {
      if (running.current === controller) running.current = undefined
    }
  }

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (current.current?.mode === 'lan') void check()
    }, 15_000)
    const onFocus = () => {
      if (current.current?.mode === 'lan') void check()
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key !== sessionNoticeKey || current.current?.mode !== 'lan') return
      if (event.newValue?.startsWith('out:')) clearSession(false)
      else void check()
    }
    const lost = () => {
      if (current.current?.mode === 'lan' && current.current.session) clearSession(true)
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onFocus)
    window.addEventListener('storage', onStorage)
    sessionLost.addEventListener('lost', lost)
    void check()
    return () => {
      running.current?.abort()
      window.clearInterval(interval)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onFocus)
      window.removeEventListener('storage', onStorage)
      sessionLost.removeEventListener('lost', lost)
    }
  }, [])

  const session = access?.mode === 'lan' ? access.session : undefined
  const csrf = session?.csrfToken
  useEffect(() => {
    if (!csrf) return
    const controller = new AbortController()
    let last = Date.now()
    const activity = (event: Event) => {
      if (!event.isTrusted || Date.now() - last < 60_000) return
      last = Date.now()
      void request('/session/activity', z.unknown(), {
        method: 'POST',
        csrf,
        signal: controller.signal,
      }).catch(() => {})
    }
    window.addEventListener('pointerdown', activity)
    window.addEventListener('keydown', activity)
    return () => {
      controller.abort()
      window.removeEventListener('pointerdown', activity)
      window.removeEventListener('keydown', activity)
    }
  }, [csrf])

  if (!access) {
    return (
      <>
        <header aria-hidden>
          <div className="toolbar">
            <Brand />
          </div>
          <div className="tab-strip" />
        </header>
        <div className="session-shell">
          {error ? (
            <ReadError
              actions={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setError('')
                    void check()
                  }}
                >
                  Retry
                </Button>
              }
            >
              {error}
            </ReadError>
          ) : (
            <PendingState>Connecting to RepoPerch…</PendingState>
          )}
        </div>
      </>
    )
  }
  if (access.mode === 'local') return children()
  if (session)
    return children({
      ...session,
      async signOut() {
        try {
          await request('/session', z.unknown(), {
            method: 'DELETE',
            csrf: session.csrfToken,
            checkAuth: false,
          })
        } catch (issue) {
          if (!(issue instanceof ApiError && issue.status === 401)) throw issue
        }
        clearSession(true)
      },
    })
  return (
    <SignIn
      signIn={async (username, password, signal) => {
        running.current?.abort()
        const { data } = await request('/session', sessionSchema, {
          method: 'POST',
          checkAuth: false,
          signal,
          body: JSON.stringify({ username, password }),
        })
        if (!data.session || signal.aborted) return
        running.current?.abort()
        accept(data)
        try {
          localStorage.setItem(sessionNoticeKey, 'in:' + crypto.randomUUID())
        } catch {
          // Other tabs check the session on focus.
        }
      }}
    />
  )
}

function SignIn({
  signIn,
}: {
  signIn(username: string, password: string, signal: AbortSignal): Promise<void>
}) {
  const controller = useRef<AbortController>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    document.title = 'Sign in — RepoPerch'
    return () => controller.current?.abort()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const { currentTarget } = event
    const values = new FormData(currentTarget)
    const pending = new AbortController()
    controller.current = pending
    setError('')
    setBusy(true)
    try {
      await signIn(String(values.get('username')), String(values.get('password')), pending.signal)
    } catch (issue) {
      if (!pending.signal.aborted) {
        const status = issue instanceof ApiError ? issue.status : undefined
        setError(
          status === 401
            ? 'The username or password is incorrect.'
            : status === 429
              ? 'Too many attempts. Try again later.'
              : 'Could not sign in. Try again.',
        )
      }
    } finally {
      if (!pending.signal.aborted) setBusy(false)
    }
  }

  return (
    <main className="session-shell">
      <form className="session-card" onSubmit={submit}>
        <Brand />
        <h1>Sign in</h1>
        <label>
          Username
          <Input name="username" autoComplete="username" required autoFocus />
        </label>
        <label>
          Password
          <Input type="password" name="password" autoComplete="current-password" required />
        </label>
        <div className="session-status">{error && <ReadError>{error}</ReadError>}</div>
        <Button type="submit" variant="default" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </main>
  )
}
