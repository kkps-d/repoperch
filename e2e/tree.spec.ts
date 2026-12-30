import { expect as baseExpect, test } from '@playwright/test'
import { createServer } from '@repoperch/server'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { startUI } from '../scripts/vite'
import { repository } from '../tests/fixtures/repository'

const expect = baseExpect.configure({ timeout: 12_000 })

test('revision tree loads on demand and restores a pinned file across history and restart', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const repo = repository('revision-tree')
  let api: Awaited<ReturnType<typeof createServer>> | undefined
  let ui: Awaited<ReturnType<typeof startUI>> | undefined
  const serverOptions = {
    repositories: [repo.path],
    localDataDirectory: join(repo.root, 'registry'),
  }
  const path = 'src/nested/z-last.txt'
  const pinned = '\uFEFFLatest committed snapshot\r\nSecond line\r\n'
  try {
    mkdirSync(join(repo.path, 'src/nested'), { recursive: true })
    for (let index = 0; index < 104; index++) {
      repo.write(`src/nested/file-${String(index).padStart(3, '0')}.txt`, 'filler\n')
    }
    repo.write('asset.dat', Buffer.from([0, 1, 2, 3]))
    repo.git('add', '.')
    repo.git('commit', '-m', 'Snapshot root')
    repo.write(path, 'Earlier committed snapshot\n')
    repo.git('add', '.')
    repo.git('commit', '-m', 'Add selected file')
    repo.write(path, pinned)
    repo.git('add', '.')
    repo.git('commit', '-m', 'Update selected file')
    repo.write(path, 'Working tree replacement\n')

    api = await createServer(serverOptions)
    const apiOrigin = await api.listen({ host: '127.0.0.1', port: 0 })
    ui = await startUI(apiOrigin)
    const origin = ui.resolvedUrls!.local[0]
    const requests: URL[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (/\/(tree|blob)$/.test(url.pathname)) requests.push(url)
    })
    await page.goto(origin)
    const graph = page.getByRole('listbox', { name: 'Commit history' })
    const treeTab = page.getByRole('tab', { name: 'File Tree' })
    const list = page.getByRole('group', { name: 'Snapshot files' })
    const viewer = page.getByRole('region', { name: 'Snapshot file' })
    const src = list.getByRole('button', { name: 'src', exact: true })
    const nested = list.getByRole('button', { name: 'nested', exact: true })
    const leaf = list.getByRole('button', { name: 'z-last.txt', exact: true })

    await graph.getByText('Snapshot root', { exact: true }).click()
    await treeTab.click()
    await expect(src).toHaveAttribute('aria-expanded', 'false')
    expect(
      requests.map((url) => [url.pathname.split('/').at(-1), url.searchParams.has('pathId')]),
    ).toEqual([['tree', false]])
    await src.press('ArrowRight')
    await expect(nested).toHaveAttribute('aria-expanded', 'false')
    await src.press('ArrowRight')
    await expect(nested).toBeFocused()
    await nested.press('Enter')
    await expect(list.getByRole('button', { name: 'file-103.txt' })).toHaveCount(0)
    await list.getByRole('button', { name: 'Load more' }).click()
    await expect(list.getByRole('button', { name: 'file-103.txt' })).toBeVisible()
    await list.getByRole('button', { name: 'asset.dat' }).click()
    await expect(viewer).toContainText('Binary file · 4 bytes')
    await expect(viewer.getByRole('button', { name: 'Save as…' })).toHaveCount(0)

    await graph.getByText('Update selected file', { exact: true }).click()
    await page.getByRole('tab', { name: 'Commit', exact: true }).click()
    await page
      .locator('.commit-detail .file-row')
      .filter({ hasText: path })
      .click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Show in File Tree' }).click()
    await expect(treeTab).toHaveAttribute('aria-selected', 'true')
    await expect(leaf).toHaveAttribute('aria-current', 'true')
    await expect(viewer.locator('code')).toContainText('Latest committed snapshot')
    await leaf.press('Shift+F10')
    await expect(page.getByRole('menuitem', { name: 'History…', exact: true })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Blame/Timeline…' })).toBeVisible()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save as…' }).click()
    const saved = await download
    expect(saved.suggestedFilename()).toBe('z-last.txt')
    expect(readFileSync((await saved.path())!)).toEqual(Buffer.from(pinned))

    await graph.getByText('Snapshot root', { exact: true }).click()
    await expect(viewer).toContainText('Path is absent at this revision')
    await expect(viewer).toContainText(path)
    await graph.getByText('Add selected file', { exact: true }).click()
    await expect(viewer.locator('code')).toContainText('Earlier committed snapshot')
    await expect(leaf).toHaveAttribute('aria-current', 'true')

    await page.goto('about:blank')
    await api.close()
    api = await createServer(serverOptions)
    await api.listen({ host: '127.0.0.1', port: Number(new URL(apiOrigin).port) })
    requests.length = 0
    await page.goto(origin)
    await expect(treeTab).toHaveAttribute('aria-selected', 'true')
    await expect(viewer.locator('code')).toContainText('Earlier committed snapshot')
    expect(requests.map((url) => url.pathname.split('/').at(-1))).toEqual([
      'tree',
      'tree',
      'tree',
      'tree',
      'blob',
    ])
  } finally {
    await page.close()
    await ui?.close()
    await api?.close()
    repo.dispose()
  }
})
