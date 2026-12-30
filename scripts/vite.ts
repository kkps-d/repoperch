import { createServer } from 'vite'

export async function startUI(api: string, port?: number) {
  const ui = await createServer({
    server: {
      host: '127.0.0.1',
      port,
      strictPort: port !== undefined && !!process.env.REPOPERCH_PORT,
      watch: port === undefined ? null : {},
      cors: false,
      proxy: { '/api/v1/': { target: api, changeOrigin: false } },
    },
  })
  try {
    return await ui.listen()
  } catch (error) {
    await ui.close()
    throw error
  }
}
