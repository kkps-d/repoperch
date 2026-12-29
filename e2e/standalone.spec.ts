import { expect, test } from '@playwright/test'
import { createServer } from '@forkette/server'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { startUI } from '../scripts/vite'
import { partiallyStaged } from '../tests/repository'

test('standalone browses a local worktree, opens real changes and forgets without deleting files', async ({
  page,
  context,
}) => {
  test.setTimeout(60000)
  // Use a separate registry and origin. Other browser tests rely on their seed inventory.
  const fixture = partiallyStaged()
  const linked = join(fixture.root, 'linked checkout')
  const registry = join(fixture.root, 'state')
  fixture.git('worktree', 'add', '-b', 'linked', linked)
  const forget = (path: string) => ({ name: 'Forget ' + realpathSync.native(path), exact: true })
  const file = join(linked, 'local.txt')
  writeFileSync(file, 'new content\n')
  const server = await createServer({ repositories: [fixture.path], localDataDirectory: registry })
  let ui: Awaited<ReturnType<typeof startUI>> | undefined
  try {
    const api = await server.listen({ host: '127.0.0.1', port: 0 })
    ui = await startUI(api)
    const origin = ui.resolvedUrls!.local[0]
    await page.goto(origin)
    await expect(page.locator('main')).toContainText('working version')
    await page.getByRole('button', { name: 'Repositories', exact: true }).click()
    await expect(page.locator('.overview-tab')).toHaveClass(/active/)
    await page.keyboard.press('Control+k')
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Browse folders' }).click()
    await expect(dialog).toHaveAccessibleName('Open repository')
    await dialog.getByRole('button', { name: 'demo', exact: true }).click()
    await expect(dialog.getByText('Linked worktrees')).toBeVisible()
    await dialog
      .getByLabel('Preview')
      .getByRole('button', { name: /linked checkout/ })
      .click()
    await expect(dialog.getByText('linked', { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(dialog.getByRole('button', { name: 'demo', exact: true })).toBeVisible()
    const search = dialog.getByPlaceholder('Search this folder')
    await search.fill('linked')
    await expect(dialog.getByRole('button', { name: 'demo', exact: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'linked checkout', exact: true }).click()
    await expect(dialog.getByText('linked', { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Add and open' }).click()
    await expect(page.locator('main')).toContainText('new content')
    await page.reload()
    await expect(page.locator('main')).toContainText('new content')
    const peer = await context.newPage()
    await peer.goto(page.url())
    await expect(peer.locator('main')).toContainText('new content')
    await page.getByRole('button', { name: 'Manage local repositories' }).click()
    await dialog.getByRole('button', forget(linked)).click()
    await dialog.getByRole('button', { name: 'Forget checkout', exact: true }).click()
    await expect(peer.locator('.repo-tab').filter({ hasText: 'linked checkout' })).toHaveCount(0)
    await expect(dialog.getByRole('button', forget(linked))).toHaveCount(0)
    await dialog.getByRole('button', forget(fixture.path)).click()
    await dialog.getByRole('button', { name: 'Forget checkout', exact: true }).click()
    await expect(page.locator('.repo-tab')).toHaveCount(0)
    await page.reload()
    await expect(
      page.getByRole('button', { name: 'Browse folders', exact: true }).first(),
    ).toBeVisible()
    expect(readFileSync(file, 'utf8')).toBe('new content\n')
    expect(fixture.git('worktree', 'list')).toContain('linked checkout')
    await peer.close()
  } finally {
    await page.close()
    await ui?.close()
    await server.close()
    fixture.dispose()
  }
})
