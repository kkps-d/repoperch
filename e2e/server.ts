import { createServer } from '@repoperch/server'
import { startUI } from '../scripts/vite.ts'
import { partiallyStaged, repository } from '../tests/fixtures/repository.ts'
import { reviewFixture } from '../tests/fixtures/review-fixture.ts'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

export default async function start() {
  const repo = partiallyStaged()
  const history = repository('history')
  history.write('base.txt', 'original content\n')
  history.git('add', '.')
  history.git('commit', '-m', 'Root for browser review')
  history.git('tag', 'v1')
  history.git('switch', '-c', 'topic')
  history.write('feature.txt', 'from topic branch\n')
  history.git('add', '.')
  history.git('commit', '-m', 'Topic change')
  history.git('switch', 'main')
  history.write('main.txt', 'from main branch\n')
  history.git('add', '.')
  history.git('commit', '-m', 'Main change')
  history.git('merge', '--no-ff', 'topic', '-m', 'Merge topic for review')
  const long = repository('long-history')
  // One process builds enough real commits to cross a history page boundary.
  const input = Array.from({ length: 125 }, (_, i) => {
    const subject = 'Archive entry ' + (i + 1)
    return [
      'commit refs/heads/main',
      'committer Fixture <test@example.invalid> ' + (1700000000 + i) + ' +0000',
      'data ' + subject.length,
      subject,
      '',
    ].join('\n')
  }).join('\n')
  execFileSync('git', ['fast-import', '--quiet'], {
    cwd: long.path,
    input,
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
    },
  })
  const review = reviewFixture()
  const server = await createServer({
    repositories: [repo.path, history.path, long.path, review.path],
    localDataDirectory: join(repo.root, 'registry'),
  })
  try {
    const api = await server.listen({ host: '127.0.0.1', port: 0 })
    const ui = await startUI(api)
    process.env.REPOPERCH_BASE_URL = ui.resolvedUrls!.local[0]
    process.env.REPOPERCH_REVIEW_REPO = review.path
    process.env.REPOPERCH_TEST_REPO = repo.path
    process.env.REPOPERCH_HISTORY_REPO = history.path
    return async () => {
      await Promise.all([ui.close(), server.close()])
      repo.dispose()
      history.dispose()
      long.dispose()
      review.dispose()
    }
  } catch (error) {
    await server.close()
    repo.dispose()
    history.dispose()
    long.dispose()
    review.dispose()
    throw error
  }
}
