import { test, expect } from '@playwright/test'
import { dirname } from 'node:path'

for (const mode of ['file', 'folder']) {
  test(
    'picker selects a real ' + mode + ' without Git inspection or registration',
    async ({ page }) => {
      const operations: string[] = []
      page.on('request', (request) => {
        if (/\/(inspect|register|forget)$/.test(request.url())) operations.push(request.url())
      })
      const parent = dirname(process.env.REPOPERCH_TEST_REPO!)
      await page.goto('/e2e/picker.html?' + new URLSearchParams({ mode, parent }))
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const folder = button('demo')
      if (mode === 'file') {
        await folder.dblclick()
        await expect(button('file with spaces.txt')).toBeVisible()
        await button('Back').click()
        await expect(folder).toBeVisible()
        await button('Forward').click()
        const search = page.getByPlaceholder('Search this folder')
        await search.fill('spaces')
        await search.press('ArrowDown')
        await expect(button('Open file')).toBeEnabled()
        await page.keyboard.press('Enter')
        await expect(page.locator('output')).toHaveText('file file with spaces.txt')
      } else {
        await page.getByRole('radio', { name: 'Column view' }).click()
        await folder.click()
        await button('Select folder').click()
        await expect(page.locator('output')).toHaveText('directory demo')
      }
      expect(operations).toEqual([])
    },
  )
}
