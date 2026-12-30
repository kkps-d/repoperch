import type { Checkout, Target } from '@repoperch/contracts'
import type { localLocations } from './locations.ts'
export type Repository = {
  checkout: Checkout
  root: string
  gitDir: string
  common: string
  identity: string
}

export type Volumes = ReturnType<typeof localLocations>
export interface RepositoryAccess {
  inspect(path: string, signal?: AbortSignal): Promise<Repository>
  worktrees(
    repo: Repository,
    signal: AbortSignal,
  ): Promise<{ output: Buffer; branch?: string; remote?: string }>
  registerCheckout(repo: Repository): void
  forget(target: Target): void
  resolveLinks(resolve: (scope: string, path: string) => Promise<string | null>): void
}
