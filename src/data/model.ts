import type {
  Change as ApiChange,
  CommitDetail,
  Diff,
  GraphRow as ApiGraphRow,
  NavigatorData,
  CompareQuery,
  ComparePage,
  CompareWorkingQuery,
  CompareWorkingPage,
  SearchPage,
  SearchQuery,
  TreePage,
  RevisionBlob,
  FileHistoryPage,
  BlamePage,
  Statistics,
  StatisticsQuery,
  Status,
  Target,
} from '@repoperch/contracts'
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
export type Change = {
  path: string
  before?: string
  after?: string
  status: string
  remote?: ApiChange
}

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
interface Repository extends Target {
  name: string
  path: string
  generation: string
  bare: boolean
  tabSuffix?: string
}
export interface Checkout extends Repository {
  live?: false
  branch: string
  head: number
  dirty: boolean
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
export type Snapshot = { status: Status; files: Working }
export type HistoryPage = {
  generation: string
  items: ApiGraphRow[]
  nextCursor: string | null
  head: Status['head']
  upstream: Status['upstream']
}
export type DiffOptions = {
  comparisonId: string
  snapshot: string
  context: number
  ignore: boolean
  expanded: boolean
}
export type FilePin = { generation: string; oid: string; pathId: string }
type FilePage = FilePin & { cursor?: string; limit?: number }
export interface LiveCheckout extends Repository {
  live: true
  avatarsEnabled: boolean
  avatars(generation: string, oids: string[], signal: AbortSignal): Promise<Record<string, string>>
  filesEnabled: boolean
  compareEnabled: boolean
  compare(input: CompareQuery, signal: AbortSignal): Promise<ComparePage>
  compareWorkingEnabled: boolean
  compareWorking(input: CompareWorkingQuery, signal: AbortSignal): Promise<CompareWorkingPage>
  statisticsEnabled: boolean
  statistics(input: StatisticsQuery, signal: AbortSignal): Promise<Statistics>
  tree(
    input: Omit<FilePage, 'pathId'> & { pathId?: string },
    signal: AbortSignal,
  ): Promise<TreePage>
  blob(input: FilePin, signal: AbortSignal): Promise<RevisionBlob>
  fileHistory(input: FilePage, signal: AbortSignal): Promise<FileHistoryPage>
  blame(input: FilePage, signal: AbortSignal): Promise<BlamePage>
  linked?: boolean
  navigator(signal: AbortSignal): Promise<{ data: NavigatorData; generation?: string }>
  snapshot(signal: AbortSignal): Promise<Snapshot>
  diff(options: DiffOptions, signal: AbortSignal): Promise<Diff>
  history(cursor: string | null, signal: AbortSignal, stash?: string): Promise<HistoryPage>
  search(input: SearchQuery, signal: AbortSignal): Promise<SearchPage>
  commit(oid: string, generation: string, signal: AbortSignal): Promise<CommitDetail>
  commitChanges(
    oid: string,
    generation: string,
    parent: number | undefined,
    signal: AbortSignal,
  ): Promise<Change[]>
}
export type AnyCheckout = Checkout | LiveCheckout
export interface Provider<T extends AnyCheckout = Checkout> {
  namespace: string
  inventory(signal: AbortSignal): Promise<T[]>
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
