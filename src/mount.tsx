import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { targetSchema } from '@forkette/contracts'
import { App } from './App'
import { MenuProvider } from './Menu'
import type { AnyCheckout, Provider } from './data/model'
import { createClient } from './data/queries'

export function mount(provider: Provider<AnyCheckout>) {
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
      return (
        <App
          provider={provider}
          route={search.host ? search : undefined}
          navigate={({ host, repo, worktree }, replace) => {
            const demo = provider.namespace === 'mock' ? { demo: 1 } : {}
            void navigate({
              to: '/',
              search: { host, repo, worktree, ...demo },
              replace,
            })
          }}
        />
      )
    },
  })
  const router = createRouter({ routeTree: root.addChildren([workspace]) })
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={client}>
      <TooltipProvider delayDuration={450}>
        <MenuProvider>
          <RouterProvider router={router} />
        </MenuProvider>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>,
  )
}
