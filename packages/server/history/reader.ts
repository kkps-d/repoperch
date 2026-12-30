import type { Git } from '../git/index.ts'
import { createHistoryCache } from './cache.ts'
import { changeReader } from './changes.ts'
import { commitReader } from './commits.ts'
import { comparisonReader } from './comparison.ts'
import { graphReader } from './graph.ts'
import { searchReader } from './search.ts'

export function historyReader(git: Git) {
  const cache = createHistoryCache(git)
  const changes = changeReader(git, cache)
  return {
    page: graphReader(git, cache),
    search: searchReader(git, cache),
    compare: comparisonReader(git, cache, changes),
    ...commitReader(git, cache),
    changes: changes.changes,
    fileChange: changes.fileChange,
    issue: cache.issue,
    path: cache.path,
    pathInfo: cache.pathInfo,
    comparison: cache.comparison,
    forget: cache.forget,
  }
}
