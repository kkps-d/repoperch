import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { targetSchema } from '@repoperch/contracts'
import { App } from './App'
import { MenuProvider } from '@/components/Menu'
import type { AnyCheckout, Provider } from '@/data/model'
import { createClient } from '@/data/queries'
import { Session, type Account } from '@/features/session/Session'

export function mount(provider: Provider<AnyCheckout>, detectSession = false) {
  const client = createClient()
  const root = createRootRoute()
  const workspace = createRoute({
    getParentRoute: () => root,
    path: '/',
    validateSearch: (value) => ({
      ...targetSchema.catch({ host: '', repo: '', worktree: '' }).parse(value),
      ...(provider.namespace === 'mock' ? { demo: 1 } : {}),
    }),
    component: function WorkspaceRoute() {
      const search = workspace.useSearch()
      const navigate = workspace.useNavigate()
      const render = (account?: Account) => (
        <MenuProvider key={account?.userId ?? provider.namespace}>
          <App
            provider={provider}
            account={account}
            route={search.host ? search : undefined}
            navigate={(target, replace) => {
              const demo = provider.namespace === 'mock' ? { demo: 1 } : {}
              void navigate({
                to: '/',
                search: {
                  host: target?.host ?? '',
                  repo: target?.repo ?? '',
                  worktree: target?.worktree ?? '',
                  ...demo,
                },
                replace,
              })
            }}
          />
        </MenuProvider>
      )
      return detectSession ? <Session>{render}</Session> : render()
    },
  })
  const router = createRouter({ routeTree: root.addChildren([workspace]) })
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={client}>
      <TooltipProvider delayDuration={450}>
        <RouterProvider router={router} />
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>,
  )
}
