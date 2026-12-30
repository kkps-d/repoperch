import { createServer } from '@repoperch/server'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { z } from 'zod'

const dev = process.argv[2] === 'dev'
const args = process.argv.slice(3)
const configuredRepositories = process.env.REPOPERCH_REPOSITORIES
const port = z.coerce
  .number()
  .int()
  .min(1)
  .max(65535)
  .parse(process.env.REPOPERCH_PORT ?? (dev ? 5173 : 4317))
const repositories = z
  .array(z.string().trim().min(1))
  .parse(args.length ? args : JSON.parse(configuredRepositories ?? '["."]'))
const localDataDirectory = z
  .string()
  .trim()
  .min(1)
  .parse(process.env.REPOPERCH_LOCAL_DATA ?? join(homedir(), '.repoperch', 'local'))
const host = '127.0.0.1'
const app = await createServer({
  repositories,
  gitPath: process.env.REPOPERCH_GIT,
  localDataDirectory,
  addStartupRepositories: args.length > 0 || configuredRepositories !== undefined,
  onSkippedStartupRepository(path, error) {
    if (args.length || configuredRepositories !== undefined)
      console.warn(
        `Skipping checkout ${path}. ${error instanceof Error ? error.message : error}`,
      )
  },
})
let stopUI: (() => Promise<void>) | undefined

try {
  if (dev) {
    const { startUI } = await import('./vite.ts')
    const api = await app.listen({ host, port: 0 })
    const ui = await startUI(api, port)
    stopUI = () => ui.close()
    ui.printUrls()
  } else {
    const root = resolve(import.meta.dirname, '../dist')
    if (!existsSync(resolve(root, 'index.html')))
      throw new Error('Run pnpm build before pnpm start.')
    const { default: serveStatic } = await import('@fastify/static')
    app.register(serveStatic, { root })
    console.log('RepoPerch listening on', await app.listen({ host, port }))
  }
} catch (error) {
  await app.close()
  throw error
}

async function shutdown() {
  await Promise.all([stopUI?.(), app.close()])
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
