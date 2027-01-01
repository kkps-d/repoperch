import { test, expect, type Page } from '@playwright/test'

// Replace only the composition root. All UI and query code runs unchanged.
async function withProvider(page: Page, setup: string) {
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
      import { mount } from '/src/app/mount.tsx'
      import { mockProvider } from '/src/data/mock/provider.ts'
      const provider = mockProvider()
      const load = provider.inventory
      ${setup}
      mount(provider)
    `,
    }),
  )
  await page.goto('/?demo=1')
}

test('loads inventory, retries an error, refreshes empty results', async ({ page }) => {
  await withProvider(
    page,
    `
    let attempt = 0
    provider.inventory = async signal => {
      if (++attempt === 1) throw new Error('unavailable')
      if (attempt === 2) return []
      return load(signal)
    }
  `,
  )
  await expect(page.getByRole('alert')).toContainText('repositories')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByText('No repositories available')).toBeVisible()
  await page.getByRole('button', { name: 'Refresh' }).click()
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  await expect(page.locator('main')).toContainText('options.ts')
})

test('a slow worktree never replaces another tab and browser back restores it', async ({
  page,
}) => {
  await withProvider(
    page,
    `
    provider.inventory = async signal => {
      const items = await load(signal)
      const read = items[0].working
      let first = true
      items[0].working = async signal => {
        if (!first) return read(signal)
        first = false
        await new Promise(resolve => window.releaseRead = resolve)
        return {Unstaged:[{path:'stale.txt',after:'stale',status:'?'}]}
      }
      return items
    }
  `,
  )
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  await expect(page.getByText('Loading local changes…')).toBeVisible()
  await page.locator('.repo-tab').filter({ hasText: 'studio' }).locator('button').first().click()
  await expect(page).toHaveURL(/host=studio/)
  await page.evaluate('window.releaseRead()')
  await page.getByRole('button', { name: 'Local Changes', exact: true }).click()
  await expect(page.locator('main')).toContainText('Working tree clean')
  await page.goBack()
  await expect(page.locator('main')).toContainText('options.ts')
  await expect(page.locator('main')).not.toContainText('stale.txt')
})

test('refresh failure keeps previous content and allows retry', async ({ page }) => {
  await withProvider(
    page,
    `
    provider.inventory = async signal => {
      const items = await load(signal)
      const read = items[0].working
      let n=0
      items[0].working = async signal => {
        if (++n === 2) throw new Error('unavailable')
        return read(signal)
      }
      return items
    }
  `,
  )
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  await expect(page.locator('main')).toContainText('options.ts')
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  const bar = page.getByRole('contentinfo', { name: 'Workspace status' })
  await expect(bar.getByRole('alert')).toContainText('Showing cached data')
  await expect(page.locator('main')).toContainText('options.ts')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(bar).toContainText('Refreshed')
})

test('a file filter with no matches keeps both Local Changes sections', async ({ page }) => {
  await page.goto('/?demo=1')
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  await page.getByPlaceholder('Filter files').fill('missing.txt')
  const sections = page.locator('.file-group')
  await expect(sections).toHaveCount(2)
  await expect(sections.first()).toContainText('Unstaged')
  await expect(sections.last()).toContainText('Staged')
  await expect(sections.getByText('No matching files')).toHaveCount(2)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.locator('main .file-row.chosen')).toContainText('options.ts')
})

test('deep links, graph navigation and per-target state survive reload', async ({ page }) => {
  await page.goto('/?host=forge&repo=archive&worktree=default&demo=1')
  const graph = page.getByRole('listbox', { name: 'Commit history' })
  await graph.press('End')
  await expect(page.locator('#commit-99999')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.inspector')).toContainText('5001 changed files')
  await page.waitForFunction(() =>
    localStorage.getItem('repoperch.mock.workspace.v2')?.includes('[99999]'),
  )
  await page.reload()
  await expect(page.locator('#commit-99999')).toHaveAttribute('aria-selected', 'true')
})

test('linked worktrees have separate state and file history opens from local changes', async ({
  page,
}) => {
  await page.goto('/?demo=1')
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  const files = page.locator('main .file-row')
  await files.filter({ hasText: 'options.ts' }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'History…', exact: true }).click()
  const history = page.getByRole('dialog', { name: 'File history' })
  await expect(history).toContainText('src/options.ts')
  await history.getByRole('radio', { name: 'Blame', exact: true }).click()
  await expect(history).toContainText('interface Options')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'atlas-docs', exact: true }).click()
  await expect(page).toHaveURL(/worktree=docs/)
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  await expect(page.locator('main')).toContainText('usage.md')
  await expect(page.locator('main')).not.toContainText('options.ts')
  await page.goBack()
  await expect(page.locator('main .file-row.chosen')).toContainText('options.ts')
})

test('failed inspector reads can be retried without leaving the selected commit', async ({
  page,
}) => {
  await withProvider(
    page,
    `
    provider.inventory = async signal => {
      const items = await load(signal)
      const inspect = items[0].inspect
      let first = true
      items[0].inspect = async (...args) => {
        if (!first) return inspect(...args)
        first = false
        throw new Error('unavailable')
      }
      return items
    }
  `,
  )
  await page.getByRole('button', { name: 'All Commits', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('commit files')
  await expect(page.locator('#commit-0')).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.locator('.inspector')).toContainText('changed files')
})

test('simulated staging updates the working files without switching targets', async ({ page }) => {
  await page.goto('/?demo=1')
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  const paths = page.locator('main .file-row').filter({ hasText: 'options.ts' })
  await expect(paths).toHaveCount(2)
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: 'Mock scenarios' }).click()
  await page.getByRole('button', { name: 'Agent stages options.ts' }).click()
  await expect(paths).toHaveCount(1)
  await expect(paths).toHaveClass(/chosen/)
  await expect(page).toHaveURL(/host=forge&repo=atlas/)
})

test('renders no matches and recovers from an unavailable search', async ({ page }) => {
  await withProvider(
    page,
    `
    provider.inventory = async signal => {
      const items = await load(signal)
      let first = true
      items[0].search = async () => {
        if (!first) return []
        first = false
        throw new Error('unavailable')
      }
      return items
    }
  `,
  )
  await page.getByRole('tab', { name: 'Search', exact: true }).click()
  await page.getByRole('textbox', { name: 'Search commits' }).fill('unknown')
  await expect(page.getByRole('alert')).toContainText('search results')
  await expect(page.getByText('No matches')).toHaveCount(0)
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByText('No matches')).toBeVisible()
})

test('Quick Launch filters, selects with Enter and restores focus on dismissal', async ({
  page,
}) => {
  await page.goto('/?demo=1')
  const open = page.getByRole('button', { name: 'Open', exact: true })
  await open.click()
  const search = page.getByRole('combobox', { name: 'Search repositories and commands' })
  await expect(search).toBeFocused()
  const selected = page.getByRole('option', { selected: true })
  await expect(selected).toContainText('forge / atlas')
  await search.press('ArrowDown')
  await search.press('ArrowRight')
  await expect(selected).toHaveText('Compare clones')
  await search.press('ArrowLeft')
  await expect(selected).toContainText('studio / atlas')
  await search.fill('nonexistent')
  await expect(page.getByText('No repositories or commands found')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
  await page.keyboard.press('Control+k')
  await search.fill('atlas')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/host=studio&repo=atlas/)
})

test('file menu, whitespace toggle and preview have independent keyboard state', async ({
  page,
}) => {
  await page.goto('/?demo=1')
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  await page.getByRole('button', { name: 'File view options' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Hide Untracked Files' }).click()
  await expect(page.locator('.file-row').filter({ hasText: 'notes.txt' })).toHaveCount(0)
  const toggle = page.getByRole('button', { name: 'Show whitespace' })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  const chosen = page.locator('.file-row.chosen')
  await chosen.press('Space')
  const preview = page.getByRole('dialog', { name: 'File preview' })
  await expect(preview).toBeVisible()
  const close = preview.getByRole('button', { name: 'Close preview' })
  await expect(close.locator('.lucide-x')).toBeVisible()
  await preview.locator('.code').press('/')
  const find = preview.getByRole('textbox')
  await expect(find).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(find).toHaveCount(0)
  await expect(preview).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect(chosen).toBeFocused()
  await page.getByRole('button', { name: 'Open preview' }).click()
  await close.click()
  await expect(preview).toHaveCount(0)
})

test('Escape dismisses a revision menu before its history dialog', async ({ page }) => {
  await page.goto('/?demo=1')
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  const row = page.locator('.file-row.chosen')
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'History…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'File history' })
  await dialog.locator('.revisions-feed button').first().click({ button: 'right' })
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(row).toBeFocused()
})

test('panel toggles preserve the layout until reset from More', async ({ page }) => {
  await page.goto('/?demo=1')
  const tabs = page.locator('.tab-strip')
  await tabs.getByRole('button', { name: 'Hide navigator' }).click()
  await expect(page.locator('aside')).toHaveCount(0)
  await page.getByRole('button', { name: 'Collapse details' }).click()
  await expect(page.locator('.commit-detail')).toHaveCount(0)
  await page.reload()
  await tabs.getByRole('button', { name: 'Show navigator' }).click()
  await expect(page.locator('aside')).toBeVisible()
  await page.getByRole('button', { name: 'Show details' }).click()
  await expect(page.locator('.commit-detail')).toBeVisible()
  await tabs.getByRole('button', { name: 'Hide navigator' }).click()
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'More' }).getByRole('button')).toHaveText([
    '',
    'Reset layout',
    'Mock scenarios',
  ])
  await page.getByRole('button', { name: 'Reset layout' }).click()
  await expect(page.locator('aside')).toBeVisible()
})

test('mobile navigator and inspector tabs work with a keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/?demo=1')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  const more = page.getByRole('dialog', { name: 'More' })
  await expect(more.getByRole('button', { name: 'Refresh' })).toBeVisible()
  await expect(more.getByRole('button', { name: 'Find' })).toBeVisible()
  await expect(more.getByRole('button', { name: 'Hosts' })).toBeVisible()
  await more.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByRole('dialog', { name: 'Quick Launch' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Navigator' }).click()
  const sheet = page.getByRole('dialog', { name: 'Navigator' })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('tab', { name: 'Refs' }).press('ArrowRight')
  await expect(sheet.getByRole('tab', { name: 'Search' })).toHaveAttribute('aria-selected', 'true')
  await sheet.getByRole('button', { name: 'All Commits' }).click()
  await expect(sheet).toHaveCount(0)
  await page.getByRole('tab', { name: 'Commit', exact: true }).press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true')
})
