import type { Target } from '@forkette/contracts'
export type Tree = Record<string, string>
export type Revision = {
  id: string
  author: string
  date: string
  subject: string
  body?: string
  parents: number[]
  tree: Tree
}
export type Ref = { name: string; tip: number; group: string }
export type Change = { path: string; before?: string; after?: string; status: string }

export type Working = Record<string, Change[]>
export type Entry = { index: number; file: Change; owners: number[] }
export type GraphRow = {
  node: { index: number; color: string }
  column: number
  edges: { from: number; to: number; color: string; top: boolean }[]
  connected: boolean
}
export interface GraphIndex {
  count: number
  position(index: number): number
  indexAt(offset: number): number
  rowAt(offset: number): GraphRow
}
export type Inspection = {
  to: number
  from?: number
  kind: 'changes' | 'tree' | 'working'
}
// Numeric revision handles are local to this immutable history generation.
export interface Checkout extends Target {
  name: string
  branch: string
  path: string
  generation: string
  head: number
  bare: boolean
  dirty: boolean
  tabSuffix?: string
  operation?: string
  initialFile?: string
  refs: Ref[]
  revision(index: number): Omit<Revision, 'tree'>
  graph(scope: number | null): GraphIndex
  working(signal: AbortSignal): Promise<Working>
  search(mode: string, text: string, signal: AbortSignal): Promise<number[]>
  inspect(input: Inspection, working: Working | undefined, signal: AbortSignal): Promise<Change[]>
  timeline(start: number, path: string, signal: AbortSignal): Promise<Entry[]>
}
export interface Provider {
  namespace: string
  inventory(signal: AbortSignal): Promise<Checkout[]>
  defaults?: number[]
  scenarios?: {
    target: number
    host: string
    advance(): void
    reset(): void
    actions: { name: string; run(): void }[]
  }
}
export const identity = (t: Target) => JSON.stringify([t.host, t.repo, t.worktree])
