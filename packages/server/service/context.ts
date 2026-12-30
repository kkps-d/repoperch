import type { Target } from '@repoperch/contracts'
import { type createRepositories } from './repositories.ts'
import { type createSnapshots } from './snapshots.ts'
import { type createPagination } from './pagination.ts'
import { type historyReader } from '../history/reader.ts'
import { type fileReader } from '../files/reader.ts'
import { type Git } from '../git/index.ts'

export type ReadContext = {
  git: Git
  repositories: Awaited<ReturnType<typeof createRepositories>>
  snapshots: ReturnType<typeof createSnapshots>
  pagination: ReturnType<typeof createPagination>
  history: ReturnType<typeof historyReader>
  files: ReturnType<typeof fileReader>
}

export type ReadRequest = {
  target: Target
  query: unknown
  oid?: string
  scope: string
  signal: AbortSignal
}
