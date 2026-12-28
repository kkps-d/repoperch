import { test, expect } from '@playwright/test'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

test('real checkout reads each comparison on demand and refreshes a selected path', async ({
  page,
}) => {
  const diffs: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('/diff')) diffs.push(url.searchParams.get('comparisonId')!)
  })
  await page.goto('/')
  const diff = page.locator('main .diff .code')
  await expect(diff).toContainText('working version')
  await expect(diff).toContainText('index version')
  expect(diffs).toHaveLength(1)
  const files = page.locator('.file-row[title="file with spaces.txt"]')
  await expect(files).toHaveCount(2)
  await files.last().click()
  await expect(diff).toContainText('committed version')
  await expect(diff).toContainText('index version')
  await expect(diff).not.toContainText('working version')
  expect(new Set(diffs).size).toBe(2)
  await page.locator('.file-row[title="untracked.txt"]').click()
  await expect(diff).toContainText('not staged')
  await files.first().click()
  const path = join(process.env.FORKETTE_TEST_REPO!, 'file with spaces.txt')
  try {
    writeFileSync(path, 'another edit by an agent\n')
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(diff).toContainText('another edit by an agent')
    await expect(files.first()).toHaveAttribute('aria-current', 'true')
    await page.reload()
    await expect(diff).toContainText('another edit by an agent')
  } finally {
    writeFileSync(path, 'working version\n')
  }
})

test('demo is explicit and never contacts the Git service', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/')) requests.push(request.url())
  })
  await page.goto('/?demo=1')
  await expect(page.locator('main')).toContainText('options.ts')
  await page.reload()
  await expect(page.locator('main')).toContainText('options.ts')
  expect(requests).toEqual([])
})

test('retries an expired comparison using fresh metadata and the selected side', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('main .diff .code')).toContainText('working version')
  const path = join(process.env.FORKETTE_TEST_REPO!, 'untracked.txt')
  try {
    writeFileSync(path, 'written after status\n')
    await page.locator('.file-row[title="untracked.txt"]').click()
    await expect(page.getByRole('alert')).toContainText('checkout changed')
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.locator('main .diff .code')).toContainText('written after status')
  } finally {
    writeFileSync(path, 'not staged\n')
  }
})
