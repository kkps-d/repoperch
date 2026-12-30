import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { expect, test, vi } from 'vitest'
import { createHandles } from '../../packages/discovery/handles.ts'

test('directory handles expire, stay scoped and cannot be reused across service instances', async () => {
  const root = realpathSync(tmpdir())
  const volumes = {
    roots: async () => [root],
    allows: async (path: string) => path === root,
    scope: vi.fn(async () => {}),
  }
  const first = createHandles(volumes)
  const second = createHandles(volumes)
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  try {
    const { handle } = await first.location('owner', root)
    const expired = { status: 410, code: 'CURSOR_EXPIRED' }
    await expect(first.validated('other', handle)).rejects.toMatchObject(expired)
    await expect(second.validated('owner', handle)).rejects.toMatchObject(expired)
    expect(volumes.scope).not.toHaveBeenCalled()
    await expect(first.validated('owner', handle)).resolves.toMatchObject({ path: root })
    expect(volumes.scope).toHaveBeenCalledWith([root])
    clock.mockReturnValue(now + 10 * 60_000)
    await expect(first.validated('owner', handle)).rejects.toMatchObject(expired)
  } finally {
    clock.mockRestore()
  }
})
