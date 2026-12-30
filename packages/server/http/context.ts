import { type createHttp } from './setup.ts'
import { type createRepositories } from '../service/repositories.ts'
import { type createSnapshots } from '../service/snapshots.ts'
import { type createPagination } from '../service/pagination.ts'
import { type historyReader } from '../history/reader.ts'
import { type fileReader } from '../files/reader.ts'
import { type createRepositoryEvents } from '../events/index.ts'
import { type Git } from '../git/index.ts'

export type RouteContext = ReturnType<typeof createHttp> & {
  git: Git
  repositories: Awaited<ReturnType<typeof createRepositories>>
  snapshots: ReturnType<typeof createSnapshots>
  pagination: ReturnType<typeof createPagination>
  history: ReturnType<typeof historyReader>
  files: ReturnType<typeof fileReader>
  events: ReturnType<typeof createRepositoryEvents>
}
