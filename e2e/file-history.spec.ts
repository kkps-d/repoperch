import { expect, test } from '@playwright/test'
import { createServer } from '@repoperch/server'
import { join } from 'node:path'
import { startUI } from '../scripts/vite'
import { repository } from '../tests/fixtures/repository'

test('file history traces renames and blame follows the original line in a pinned version', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const repo = repository('file-history')
  let server: Awaited<ReturnType<typeof createServer>> | undefined
  let ui: Awaited<ReturnType<typeof startUI>> | undefined
  try {
    const original = Array.from({ length: 125 }, (_, i) => `Original line ${i + 1}\n`).join('')
    repo.write('old name.txt', original)
    repo.write('removed.txt', 'Parent version of removed file\n')
    repo.git('add', '.')
    repo.git('commit', '-m', 'Add originals')
    const root = repo.git('rev-parse', 'HEAD')
    repo.git('mv', 'old name.txt', 'new name.txt')
    repo.git('commit', '-m', 'Rename review file')
    repo.write('new name.txt', 'Committed addition\n' + original)
    repo.git('add', '.')
    repo.git('commit', '-m', 'Edit renamed file')
    repo.git('rm', 'removed.txt')
    repo.git('commit', '-m', 'Delete the second file')
    repo.write('new name.txt', 'Working edit\n' + original)
    repo.write('untracked.txt', 'Untracked content\n')
    const head = repo.git('rev-parse', 'HEAD')
    const refs = repo.git('show-ref')
    const status = repo.git('status', '--porcelain')
    server = await createServer({
      repositories: [repo.path],
      localDataDirectory: join(repo.root, 'registry'),
    })
    ui = await startUI(await server.listen({ host: '127.0.0.1', port: 0 }))
    await page.goto(ui.resolvedUrls!.local[0])
    const graph = page.getByRole('listbox', { name: 'Commit history' })
    const dialog = page.getByRole('dialog', { name: 'File history' })
    const revisions = dialog.locator('.revisions-feed')
    await graph.getByText('Edit renamed file', { exact: true }).click()
    await page
      .locator('.commit-detail .file-row')
      .filter({ hasText: 'new name.txt' })
      .click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'History…', exact: true }).click()
    await expect(
      revisions.getByRole('button').filter({ hasText: 'Rename review file' }),
    ).toContainText('old name.txt → new name.txt')
    await expect(dialog.locator('.diff .code')).toContainText('Committed addition')
    await revisions.getByRole('button').filter({ hasText: 'Add originals' }).click()
    await expect(dialog.locator('.diff .code')).toContainText('Original line 1')
    await expect(dialog.locator('.diff .code')).not.toContainText('Committed addition')
    await page.keyboard.press('Escape')

    await page.getByRole('tab', { name: 'Changes', exact: true }).click()
    await page
      .locator('main .file-row')
      .filter({ hasText: 'new name.txt' })
      .click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Blame/Timeline…' }).click()
    await expect(dialog.locator('.attribution')).toContainText('Committed addition')
    await dialog.getByRole('spinbutton', { name: 'Line number' }).fill('110')
    await dialog.getByRole('button', { name: 'Go to line' }).click()
    const attributed = dialog.locator('[data-line="110"]')
    await expect(attributed).toHaveAttribute('data-highlighted', 'true')
    await expect(attributed).toContainText('Original line 109')
    const previousTop = await dialog
      .locator('.attribution')
      .evaluate((element) => element.scrollTop)
    await attributed.getByRole('button', { name: /Line 110 attributed to Fixture/ }).click()
    await expect(dialog.locator('.timeline-head')).toContainText('old name.txt')
    await expect(dialog.locator('[data-line="109"]')).toHaveAttribute('data-highlighted', 'true')
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(attributed).toHaveAttribute('data-highlighted', 'true')
    await expect
      .poll(() => dialog.locator('.attribution').evaluate((element) => element.scrollTop))
      .toBe(previousTop)
    await attributed.getByRole('button').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Reveal in RepoPerch' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(graph.locator('[aria-selected=true]')).toContainText('Add originals')
    await expect(graph.locator('[aria-selected=true]')).toContainText(root.slice(0, 7))

    await graph.getByText('Delete the second file', { exact: true }).click()
    await page
      .locator('.commit-detail .file-row')
      .filter({ hasText: 'removed.txt' })
      .click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Blame/Timeline…' }).click()
    await expect(dialog.locator('.attribution')).toContainText('Parent version of removed file')
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: /^Local Changes/ }).click()
    await page
      .locator('main .file-row')
      .filter({ hasText: 'untracked.txt' })
      .click({ button: 'right' })
    await expect(page.getByRole('menuitem', { name: 'Open', exact: true })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /History…|Blame\/Timeline…/ })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page
      .locator('main .file-row')
      .filter({ hasText: 'new name.txt' })
      .click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Blame/Timeline…' }).click()
    await expect(dialog.locator('.attribution')).toContainText('Committed addition')
    await expect(dialog.locator('.attribution')).not.toContainText('Working edit')
    expect(repo.git('rev-parse', 'HEAD')).toBe(head)
    expect(repo.git('show-ref')).toBe(refs)
    expect(repo.git('status', '--porcelain')).toBe(status)

    repo.write('new name.txt', 'A newer committed version\n')
    repo.git('add', 'new name.txt')
    repo.git('commit', '-m', 'Advance HEAD during file review')
    await dialog.getByRole('radio', { name: 'File', exact: true }).click()
    await expect(dialog.locator('.attribution')).toContainText('Committed addition')
    await expect(dialog.locator('.attribution')).not.toContainText('A newer committed version')
  } finally {
    await page.close()
    await ui?.close()
    await server?.close()
    repo.dispose()
  }
})
