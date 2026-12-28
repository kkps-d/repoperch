import { createServer } from '@forkette/server'
import { startUI } from '../scripts/vite.ts'
import { partiallyStaged } from '../tests/repository.ts'

export default async function start() {
  const repo = partiallyStaged()
  const server = await createServer({ repositories: [repo.path] })
  try {
    const api = await server.listen({ host: '127.0.0.1', port: 0 })
    const ui = await startUI(api)
    process.env.FORKETTE_BASE_URL = ui.resolvedUrls!.local[0]
    process.env.FORKETTE_TEST_REPO = repo.path
    return async () => {
      await Promise.all([ui.close(), server.close()])
      repo.dispose()
    }
  } catch (error) {
    await server.close()
    repo.dispose()
    throw error
  }
}
