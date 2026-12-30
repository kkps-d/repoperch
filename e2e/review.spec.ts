import { writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { blue } from '../tests/fixtures/review-fixture'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

async function openReview(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByRole('option', { name: /Local \/ review/ }).click()
  const graph = page.getByRole('listbox', { name: 'Commit history' })
  await expect(graph).toContainText('First version', { timeout: 15000 })
  return graph
}

test('Gravatar requires consent and falls back to initials for missing pictures and offline', async ({
  page,
  context,
}) => {
  const hash = createHash('sha256').update('robin@example.invalid').digest('hex')
  const requests: string[] = []
  await page.route('https://gravatar.com/avatar/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url.pathname)
    const headers = { 'access-control-allow-origin': '*' }
    if (url.pathname === '/avatar/' + hash) {
      await route.fulfill({ headers, body: blue, contentType: 'image/png' })
    } else {
      await route.fulfill({ headers, status: 404 })
    }
  })
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/avatars')) requests.push('lookup')
  })
  const graph = await openReview(page)
  const row = graph.getByRole('option', { name: /Second version/ })
  const details = page.locator('.commit-detail .author-avatar')
  await row.click()
  await expect(details).toHaveText('R')
  const toggle = async () => {
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('button', { name: 'Gravatar', exact: true }).click()
    await page.getByRole('switch', { name: 'Use Gravatar' }).click()
    await page.keyboard.press('Escape')
  }
  expect(requests).toEqual([])
  await toggle()
  await expect(row.locator('.author-avatar img')).toHaveJSProperty('naturalWidth', 100)
  await expect(details.locator('img')).toHaveJSProperty('naturalWidth', 100)
  const missing = graph.getByRole('option', { name: /First version/ }).locator('.author-avatar')
  await expect
    .poll(() => requests.some((path) => path.startsWith('/avatar/') && !path.endsWith(hash)))
    .toBe(true)
  await expect(missing.locator('img')).toHaveCount(0)
  await expect(missing).toHaveText('F')
  await page.reload()
  await expect(details.locator('img')).toHaveJSProperty('naturalWidth', 100)
  await context.setOffline(true)
  await expect(page.locator('.author-avatar img')).toHaveCount(0)
  await expect(details).toHaveText('R')
  await context.setOffline(false)
  await expect(details.locator('img')).toHaveJSProperty('naturalWidth', 100)
  await toggle()
  await expect(page.locator('.author-avatar img')).toHaveCount(0)
})

test.describe('local commit dates', () => {
  test.use({ timezoneId: 'Pacific/Auckland' })

  test('shows the browser date and time across midnight in live and demo history', async ({
    page,
  }) => {
    const graph = await openReview(page)
    await expect(graph.getByRole('option', { name: /First version/ }).locator('.date')).toHaveText(
      '2024-01-02 01:00',
    )
    await page.goto('/?demo=1')
    await expect(page.locator('#commit-0 .date')).toHaveText('2026-06-27 02:36')
  })
})

test('compares a commit with the tracked working copy and returns to the parent diff', async ({
  page,
}) => {
  const graph = await openReview(page)
  await graph.getByText('First version', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Compare to Local Changes' }).click()
  const inspector = page.locator('.inspector')
  await expect(inspector.getByRole('group', { name: 'From commit' })).toContainText('First version')
  await expect(inspector.getByRole('group', { name: 'Local Changes' })).toBeVisible()
  await expect(inspector.getByRole('button', { name: 'Reverse Commits' })).toBeDisabled()
  for (const name of ['Commit', 'File Tree'])
    await expect(inspector.getByRole('tab', { name, exact: true })).toBeDisabled()
  await expect(inspector.locator('.file-row')).toHaveCount(4, { timeout: 12000 })
  await expect(inspector).not.toContainText('untracked.txt')
  await expect(inspector).toContainText('later.txt')
  await expect(inspector).toContainText('staged.txt')
  await expect(inspector.locator('.image-diff img')).toHaveCount(2)
  await inspector.locator('.file-row[title="partial.txt"]').click()
  const diff = inspector.locator('.diff .code')
  await expect(diff).toContainText('initial')
  await expect(diff).toContainText('Working text')
  await expect(diff).not.toContainText('Index text')
  const file = join(process.env.REPOPERCH_REVIEW_REPO!, 'partial.txt')
  try {
    writeFileSync(file, 'Updated text\n')
    await expect(diff).toContainText('Updated text', { timeout: 15000 })
    await expect(inspector.locator('.file-row.chosen')).toContainText('partial.txt')
  } finally {
    writeFileSync(file, 'Working text\n')
  }
  await graph.getByText('Second version', { exact: true }).click()
  await expect(inspector.getByRole('group', { name: 'Local Changes' })).toHaveCount(0)
  await expect(diff).toContainText('second revision')
})

test('renders native PNGs, swipes across them and blends with the keyboard', async ({ page }) => {
  await openReview(page)
  await page
    .getByRole('button', { name: /^Local Changes/ })
    .first()
    .click()
  await page.locator('.file-row[title="colors.png"]').click()
  const viewer = page.locator('main .image-diff')
  await expect(viewer.getByRole('button', { name: 'Side-by-Side' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect
    .poll(() =>
      viewer
        .locator('img')
        .evaluateAll((images) =>
          images.map((img) => [
            (img as HTMLImageElement).naturalWidth,
            (img as HTMLImageElement).naturalHeight,
          ]),
        ),
    )
    .toEqual([
      [100, 80],
      [100, 80],
    ])
  await viewer.getByRole('button', { name: 'Swipe' }).click()
  const position = viewer.getByRole('slider', { name: 'Swipe position' })
  await expect(position).toHaveAttribute('aria-valuenow', '50')
  await position.press('ArrowRight')
  await expect(viewer.getByText('51%')).toBeVisible()
  await viewer.locator('.image-diff-swipe').click({ position: { x: 25, y: 30 } })
  await expect(position).toHaveAttribute('aria-valuenow', '25')
  await viewer.getByRole('button', { name: 'Onion Skin' }).click()
  const opacity = viewer.getByRole('slider', { name: 'Overlay opacity' })
  await expect(opacity).toHaveAttribute('aria-valuenow', '100')
  await opacity.press('ArrowLeft')
  await expect(viewer.locator('.image-diff-overlay-layer')).toHaveCSS('opacity', '0.99')
})

test('filters repository statistics by inclusive author dates and resets the report', async ({
  page,
}) => {
  await openReview(page)
  await page.getByRole('button', { name: 'Repository: review' }).click()
  await page.getByRole('button', { name: 'Repository Statistics…' }).click()
  const report = page.getByRole('dialog', { name: 'Repository Statistics' })
  await expect(report.locator('.statistics-total')).toHaveText('2 commits')
  for (const name of [
    'Commits per month',
    'All contributors',
    'Top contributors',
    'Commits per weekday',
    'Commits per day hour',
  ])
    await expect(report.getByRole('heading', { name })).toHaveCount(1)
  await report.getByLabel('Start date').fill('2024-02-15')
  await report.getByRole('button', { name: 'Apply date range' }).click()
  await expect(report.locator('.statistics-total')).toHaveText('1 commit')
  await expect(report).toContainText('Robin')
  await expect(report).not.toContainText('Fixture')
  await report.getByLabel('End date').fill('2024-01-01')
  await expect(report.getByRole('button', { name: 'Apply date range' })).toBeDisabled()
  await report.getByRole('button', { name: 'All dates' }).click()
  await expect(report.locator('.statistics-total')).toHaveText('2 commits')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => report.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await report.getByRole('heading', { name: 'Commits per day hour' }).scrollIntoViewIfNeeded()
  await expect(report.getByLabel('Start date')).toBeInViewport({ ratio: 1 })
  await expect(report.getByRole('button', { name: 'Apply date range' })).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(report).toHaveCount(0)
})
