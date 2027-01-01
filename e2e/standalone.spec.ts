import { expect, test } from '@playwright/test'
import { createServer } from '@repoperch/server'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { startUI } from '../scripts/vite'
import { partiallyStaged, repository } from '../tests/fixtures/repository'

test('navigator reveals a worktree tip, opens a separate tab and reviews a stash', async ({
  page,
}) => {
  test.setTimeout(60000)
  const repo = repository('app')
  const linked = join(repo.root, 'task', 'app')
  let server: Awaited<ReturnType<typeof createServer>> | undefined
  let ui: Awaited<ReturnType<typeof startUI>> | undefined
  try {
    repo.write('file.txt', 'base\n')
    repo.git('add', '.')
    repo.git('commit', '-m', 'Initial version')
    repo.git('tag', '-a', 'release', '-m', 'Release')
    repo.git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    repo.git('worktree', 'add', '-b', 'feature/task', linked)
    repo.git('-C', linked, 'commit', '--allow-empty', '-m', 'Worktree tip')
    repo.write('file.txt', 'stashed edit\n')
    repo.git('stash', 'push', '-m', 'saved work')
    repo.write('dirty.txt', 'pending')
    const refs = repo.git('show-ref')
    server = await createServer({
      repositories: [repo.path],
      localDataDirectory: join(repo.root, 'registry'),
    })
    ui = await startUI(await server.listen({ host: '127.0.0.1', port: 0 }))
    await page.goto(ui.resolvedUrls!.local[0])
    const nav = page.locator('.live-navigator')
    const graph = page.getByRole('listbox', { name: 'Commit history' })
    const selected = graph.locator('[aria-selected=true]')
    await expect(selected).toContainText('Initial version')
    await expect(nav.locator('.ref-heading')).toHaveText([
      'Worktrees',
      'Branches',
      'Remotes',
      'Tags',
      'Stashes',
      'Submodules',
    ])
    const wt = nav.getByRole('button', { name: 'app (task)', exact: true })
    await wt.click()
    await expect(selected).toContainText('Worktree tip')
    await expect(page.locator('.repo-tab:not(.overview-tab)')).toHaveCount(1)
    await nav.getByRole('button', { name: 'Tags', exact: true }).click()
    await nav.getByRole('button', { name: 'release', exact: true }).click()
    await expect(selected).toContainText('Initial version')
    await nav.getByText(/saved work/).click()
    await expect(page.locator('main .diff .code')).toContainText('stashed edit')
    await page.getByText('Return to All Commits').click()
    await wt.dblclick()
    await expect(page.locator('.repo-tab:not(.overview-tab)')).toHaveCount(2)
    await expect(page.locator('.repo-tab.active')).toContainText('app (task)')
    await expect(selected).toContainText('Worktree tip')
    await expect(nav.getByRole('button', { name: 'task', exact: true })).toHaveAttribute(
      'aria-current',
      'true',
    )
    await nav.getByRole('button', { name: 'app', exact: true }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: "Open 'app'" }).click()
    await expect(page.locator('.repo-tab:not(.overview-tab)')).toHaveCount(2)
    await expect(nav.getByRole('button', { name: 'main', exact: true }).first()).toHaveAttribute(
      'aria-current',
      'true',
    )
    expect(repo.git('show-ref')).toBe(refs)
  } finally {
    await page.close()
    await ui?.close()
    await server?.close()
    repo.dispose()
  }
})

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
    await page
      .getByRole('button', { name: /^Local Changes/ })
      .first()
      .click()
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
    await page
      .getByRole('button', { name: /^Local Changes/ })
      .first()
      .click()
    await expect(page.locator('main')).toContainText('new content')
    await page.reload()
    await expect(page.locator('main')).toContainText('new content')
    const peer = await context.newPage()
    await peer.goto(page.url())
    await expect(peer.locator('main')).toContainText('new content')
    await page.getByRole('button', { name: 'Manage local repositories' }).click()
    await page.setViewportSize({ width: 320, height: 640 })
    const checkout = dialog.getByRole('button', { name: /linked checkout/ }).first()
    await expect(checkout).toBeVisible()
    expect(await checkout.evaluate((row) => row.scrollWidth <= row.clientWidth + 1)).toBe(true)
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
