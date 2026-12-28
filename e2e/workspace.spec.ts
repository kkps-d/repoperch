import { test, expect, type Page } from '@playwright/test'

// Replace only the composition root. All UI and query code runs unchanged.
async function withProvider(page: Page, setup: string) {
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
      import { mount } from '/src/mount.tsx'
      import { mockProvider } from '/src/data/mock.ts'
      const provider = mockProvider()
      const load = provider.inventory
      ${setup}
      mount(provider)
    `,
    }),
  )
  await page.goto('/')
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
  await expect(page.locator('main')).toContainText('options.ts')
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Showing cached data')
  await expect(page.locator('main')).toContainText('options.ts')
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('deep links, graph navigation and per-target state survive reload', async ({ page }) => {
  await page.goto('/?host=forge&repo=archive&worktree=default')
  const graph = page.getByRole('listbox', { name: 'Commit history' })
  await graph.press('End')
  await expect(page.locator('#commit-99999')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.inspector')).toContainText('5001 changed files')
  await page.waitForFunction(() =>
    localStorage.getItem('forkette.mock.workspace.v2')?.includes('[99999]'),
  )
  await page.reload()
  await expect(page.locator('#commit-99999')).toHaveAttribute('aria-selected', 'true')
})

test('linked worktrees have separate state and file history opens from local changes', async ({
  page,
}) => {
  await page.goto('/')
  const files = page.locator('main .file-row')
  await files.filter({ hasText: 'options.ts' }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'History…', exact: true }).click()
  const history = page.getByRole('dialog', { name: 'File history' })
  await expect(history).toContainText('src/options.ts')
  await history.getByRole('button', { name: 'Blame', exact: true }).click()
  await expect(history).toContainText('interface Options')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'atlas-docs', exact: true }).click()
  await expect(page).toHaveURL(/worktree=docs/)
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

test('simulated staging updates the working files without switching targets', async ({
  page,
}) => {
  await page.goto('/')
  const paths = page.locator('main .file-row').filter({ hasText: 'options.ts' })
  await expect(paths).toHaveCount(2)
  await page.getByRole('button', { name: 'View', exact: true }).click()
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
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('textbox', { name: 'Search commits' }).fill('unknown')
  await expect(page.getByRole('alert')).toContainText('search results')
  await expect(page.getByText('No matches')).toHaveCount(0)
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByText('No matches')).toBeVisible()
})
