import { test, expect } from '@playwright/test'

test('quick status opens branch comparison, swaps and reveals an exclusive commit', async ({
  page,
}) => {
  await page.goto('/?demo=1')
  await page.locator('.clone-trigger').click()
  const menu = page.locator('.clone-menu')
  await expect(menu).toContainText('Diverged')
  await menu.getByLabel('Compare branch').selectOption('topic')
  await expect(menu).toContainText('Same tip')
  await menu.getByLabel('Compare branch').selectOption('main')
  await expect(menu).toContainText('Diverged')
  await menu.getByRole('button', { name: 'Compare branches' }).click()
  const detail = page.locator('.clone-compare')
  await expect(detail).toContainText('Branches have diverged')
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toHaveCount(1)
  await expect(page.getByRole('contentinfo', { name: 'Workspace status' }).locator('.connection')).toHaveText('Connected')
  await detail.getByRole('button', { name: 'Swap sides' }).click()
  await detail.getByLabel('Left branch').selectOption('topic')
  await expect(detail.getByLabel('Right branch')).toHaveValue('main')
  await detail.locator('.clone-commit').first().click()
  await expect(page.locator('.repo-tab.active')).toContainText('forge')
  await expect(page.locator('.routes .chosen')).toHaveText('All Commits')
})

test('overview filters groups, remembers startup, unlinks and confirms suggested matches', async ({
  page,
}) => {
  await page.goto('/?demo=1')
  const overview = page.getByRole('button', { name: 'Repositories', exact: true })
  await overview.click()
  await expect(page.locator('.clone-table')).toContainText('Diverged')
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toHaveCount(1)
  await page.getByPlaceholder('Filter repositories').fill('unknown')
  await expect(page.getByText('No matching repositories.')).toBeVisible()
  await page.getByPlaceholder('Filter repositories').clear()
  await page.getByLabel('Open Repositories on startup').check()
  await page.goto('/?demo=1')
  await expect(page.locator('.clone-table')).toBeVisible()
  await page.getByRole('button', { name: 'Manage group' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /Unlink studio/ }).click()
  await dialog.getByRole('button', { name: 'Link', exact: true }).click()
  await expect(dialog.getByRole('button', { name: /Unlink studio/ })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Compare branches' }).click()
  await expect(page.locator('.clone-compare')).toContainText('Branches have diverged')
})

test('mobile can open comparison and return to the overview', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?demo=1')
  await page.getByRole('button', { name: 'Clones', exact: true }).click()
  await page.locator('.clone-menu').getByRole('button', { name: 'Compare branches' }).click()
  await expect(page.locator('.clone-compare')).toContainText('Branches have diverged')
  await expect(page.locator('.clone-compare')).toBeVisible()
  await page.locator('.clone-compare').getByRole('button', { name: 'Refresh' }).click()
  expect(
    await page.locator('.clone-compare').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThan(3)
  await page.getByRole('button', { name: 'Repositories', exact: true }).click()
  await expect(page.locator('.clone-table')).toContainText('Diverged')
  await page.locator('.clone-overview').getByRole('button', { name: 'Refresh' }).click()
  expect(
    await page.locator('.clone-overview').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThan(3)
})

test('links independent repositories on one local host and remembers branch mappings', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Repositories', exact: true }).click()
  await page.getByRole('button', { name: 'Link clones', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const choose = async (field: string, name: string) => {
    const picker = dialog.getByLabel(field, { exact: true })
    const value = await picker
      .locator('option')
      .filter({ hasText: name })
      .first()
      .getAttribute('value')
    await picker.selectOption(value!)
  }
  await choose('First repository', ' / demo ')
  await choose('Second repository', ' / history ')
  await dialog.getByRole('button', { name: 'Link repositories' }).click()
  const branch = dialog.getByLabel(/Branch for .* \/ history /)
  await branch.selectOption('topic')
  await expect(branch).toHaveValue('topic')
  await dialog.getByRole('button', { name: 'Compare', exact: true }).click()
  await expect(page.locator('.clone-compare')).toContainText('Unrelated histories')
  await expect(page.getByLabel('Right branch')).toHaveValue('topic')
  await page.reload()
  await page.getByRole('button', { name: 'Compare clones', exact: true }).click()
  await expect(page.getByLabel('Right branch')).toHaveValue('topic')
  await expect(page.locator('.clone-compare')).toContainText('Unrelated histories')
})
