import { createServer } from 'vite'

export default async function start() {
  const server = await createServer({
    server: { host: '127.0.0.1', port: 0, watch: null },
  })
  await server.listen()
  process.env.FORKETTE_BASE_URL = server.resolvedUrls!.local[0]
  return () => server.close()
}
