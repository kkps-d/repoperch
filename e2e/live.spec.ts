import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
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
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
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
  const path = join(process.env.REPOPERCH_TEST_REPO!, 'file with spaces.txt')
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
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  await expect(page.locator('main')).toContainText('options.ts')
  await page.reload()
  await expect(page.locator('main')).toContainText('options.ts')
  expect(requests).toEqual([])
})

test('retries an expired comparison using fresh metadata and the selected side', async ({
  page,
}) => {
  // Exercise manual recovery without a watcher racing the deliberate stale read.
  await page.route('**/events', (route) => route.abort())
  await page.goto('/')
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  await expect(page.locator('main .diff .code')).toContainText('working version')
  const path = join(process.env.REPOPERCH_TEST_REPO!, 'untracked.txt')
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

test('a failed snapshot refresh keeps the previous diff until retry succeeds', async ({ page }) => {
  await page.route('**/events', (route) => route.abort())
  await page.goto('/')
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  const diff = page.locator('main .diff .code')
  await expect(diff).toContainText('working version')
  const top = await diff.evaluate((el) => el.getBoundingClientRect().top)
  const path = join(process.env.REPOPERCH_TEST_REPO!, 'file with spaces.txt')
  try {
    await page.route('**/diff?*', (route) => route.abort(), { times: 1 })
    writeFileSync(path, 'new snapshot content\n')
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('Showing cached data')
    await expect(diff).toContainText('working version')
    expect(await diff.evaluate((el) => el.getBoundingClientRect().top)).toBe(top)
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(diff).toContainText('new snapshot content')
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(await diff.evaluate((el) => el.getBoundingClientRect().top)).toBe(top)
  } finally {
    writeFileSync(path, 'working version\n')
  }
})

test('a same-length edit updates the active diff without moving the selection', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  const diff = page.locator('main .diff .code')
  await expect(diff).toContainText('working version')
  const path = join(process.env.REPOPERCH_TEST_REPO!, 'file with spaces.txt')
  try {
    writeFileSync(path, 'updated version\n')
    await expect(diff).toContainText('updated version', { timeout: 8000 })
    await expect(diff).toContainText('index version')
    await expect(page.locator('.file-row[aria-current=true]')).toHaveAttribute(
      'title',
      'file with spaces.txt',
    )
    const lines = Array.from({ length: 150 }, (_, i) => 'agent line ' + i).join('\n')
    writeFileSync(path, lines)
    await expect(diff).toContainText('agent line 149')
    await diff.evaluate((el) => {
      el.scrollTop = 500
    })
    writeFileSync(path, lines + '\nnext edit')
    await expect(diff).toContainText('next edit')
    expect(await diff.evaluate((el) => el.scrollTop)).toBeGreaterThan(400)
  } finally {
    writeFileSync(path, 'working version\n')
  }
})

async function openHistory(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByRole('option', { name: /Local \/ history/ }).click()
  await page.getByRole('button', { name: 'All Commits', exact: true }).first().click()
  const graph = page.getByRole('listbox', { name: 'Commit history' })
  await expect(graph).toContainText('Merge topic for review')
  return graph
}

test('compares revisions ancestor first, swaps the patch and handles a longer range', async ({
  page,
}) => {
  const graph = await openHistory(page)
  const merge = graph.getByText('Merge topic for review', { exact: true })
  await merge.click()
  await page.getByRole('tab', { name: 'File Tree', exact: true }).click()
  await graph.getByText('Main change', { exact: true }).click({ modifiers: ['Control'] })
  const rows = graph.locator('[aria-selected=true]')
  await expect(rows).toHaveCount(2)
  const changes = page.getByRole('tab', { name: 'Changes', exact: true })
  await expect(changes).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'Commit', exact: true })).toBeDisabled()
  await expect(page.getByRole('tab', { name: 'File Tree', exact: true })).toBeDisabled()
  const from = page.getByRole('group', { name: 'From commit' })
  await expect(from).toContainText('Main change')
  await expect(page.locator('main .diff .line.add')).toContainText('from topic branch')
  await page.getByRole('button', { name: 'Swap', exact: true }).click()
  await expect(from).toContainText('Merge topic for review')
  await expect(page.locator('main .diff .line.remove')).toContainText('from topic branch')
  await page.reload()
  await expect(rows).toHaveCount(2)
  await expect(from).toContainText('Merge topic for review')
  await expect(page.locator('main .diff .line.remove')).toContainText('from topic branch')
  await merge.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Swap', exact: true }).click()
  await expect(page.locator('main .diff .line.add')).toContainText('from topic branch')
  await merge.click()
  await expect(changes).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Shift+ArrowDown')
  await expect(rows).toHaveCount(2)
  await page.keyboard.press('Shift+ArrowDown')
  await expect(rows).toHaveCount(3)
  await expect(page.getByText('3 commits selected')).toBeVisible()
  await expect(changes).toBeDisabled()
  await merge.click()
  await expect(rows).toHaveCount(1)
  await expect(changes).toBeEnabled()
  await expect(from).toHaveCount(0)
})

test('compares a branch with the selected revision and reviews either side of its merge base', async ({
  page,
}) => {
  const graph = await openHistory(page)
  await graph.getByText('Main change', { exact: true }).click()
  const topic = page.locator('.live-navigator').getByText('topic', { exact: true })
  await topic.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Compare with Selected Commit' }).click()
  const inspector = page.locator('.inspector')
  await expect(inspector).toContainText('main.txt')
  await expect(inspector).toContainText('feature.txt')
  await page.getByRole('combobox', { name: 'Comparison mode' }).selectOption('merge-base')
  await expect(inspector).not.toContainText('main.txt')
  await expect(page.locator('main .diff .line.add')).toContainText('from topic branch')
  await page.getByRole('button', { name: 'Swap', exact: true }).click()
  await expect(page.locator('main .diff .line.add')).toContainText('from main branch')
  await expect(inspector).not.toContainText('feature.txt')
  await topic.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Compare with HEAD' }).click()
  await expect(page.getByRole('group', { name: 'From commit' })).toContainText(
    'Merge topic for review',
  )
  await expect(page.locator('main .diff .line.remove')).toContainText('from main branch')
})

test('reveals the origin of a line from a merged snapshot in the full graph', async ({ page }) => {
  const graph = await openHistory(page)
  await graph.getByText('Merge topic for review').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Show File Tree' }).click()
  const file = page.locator('[data-tree-entry]').filter({ hasText: 'feature.txt' })
  await file.click()
  await expect(page.locator('[aria-label="Snapshot file"]')).toContainText('from topic branch')
  await file.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Blame/Timeline…' }).click()
  const dialog = page.getByRole('dialog', { name: 'File history' })
  await expect(dialog.locator('.attribution')).toContainText('from topic branch')
  await dialog.getByRole('button', { name: /Line 1 attributed/ }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Reveal in RepoPerch' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(graph.locator('[aria-selected=true]')).toContainText('Topic change')
})

test('commit search submits on Enter and links results to the full graph and inspector', async ({
  page,
}) => {
  const graph = await openHistory(page)
  const queries: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname.endsWith('/search')) queries.push(url.searchParams.get('query')!)
  })
  const tabs = page.getByRole('tablist', { name: 'Repository navigator' })
  await tabs.getByRole('tab', { name: 'References' }).press('ArrowRight')
  await expect(tabs.getByRole('tab', { name: 'Search Commits' })).toHaveAttribute('aria-selected', 'true')
  const field = page.getByRole('textbox', { name: 'Search commits' })
  await expect(field).toBeFocused()
  await field.fill('rEVieW')
  expect(queries).toEqual([])
  await field.press('Enter')
  const results = page.locator('.search-result')
  await expect(results).toHaveCount(2)
  await expect(results.first()).toHaveAttribute('aria-current', 'true')
  await expect(graph.locator('mark')).toHaveCount(2)
  await results.last().click()
  await expect(graph.locator('[aria-selected=true]')).toContainText('Root for browser review')
  await expect(page.locator('.commit-detail h2 mark')).toHaveText('review')
  await expect(graph).toContainText('Topic change')
  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(results).toHaveCount(0)
  await expect(graph.locator('mark')).toHaveCount(0)
  await page.getByRole('button', { name: 'Search by' }).click()
  await page.getByRole('menuitemradio', { name: 'Diff Content' }).click()
  await field.fill('original content')
  await field.press('Enter')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('base.txt')
  await field.fill('absent in all changes')
  await field.press('Enter')
  await expect(page.locator('.commit-search')).toContainText('No matches')
  await page.getByRole('button', { name: 'Recent Queries' }).click()
  await page.getByRole('menuitem', { name: /rEVieW/ }).click()
  await expect(results).toHaveCount(2)
})

test('search jumps beyond the first graph page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByRole('option', { name: /Local \/ long-history/ }).click()
  const graph = page.getByRole('listbox', { name: 'Commit history' })
  await expect(graph).toContainText('Archive entry 125')
  await page.keyboard.press('Control+f')
  const input = page.getByRole('textbox', { name: 'Search commits' })
  await expect(input).toBeFocused()
  await input.fill('entry 9')
  await input.press('Enter')
  await expect(page.locator('.search-result')).toHaveCount(11)
  await page.locator('.search-result').last().click()
  await expect(graph.locator('[aria-selected=true]')).toContainText('Archive entry 9')
  await expect(page.locator('.commit-detail h2')).toHaveText('Archive entry 9')
})

test('history compares a real merge to either parent and a root to the empty tree', async ({
  page,
}) => {
  const graph = await openHistory(page)
  await graph.getByText('Merge topic for review', { exact: true }).click()
  const parents = page
    .locator('.inspector .metadata button[title]')
    .filter({ hasText: /^[0-9a-f]{12}$/ })
  await expect(parents).toHaveCount(2)
  await parents.nth(1).click()
  await expect(graph.locator('[aria-selected=true]')).toContainText('Topic change')
  await page.getByRole('button', { name: 'Back to previous commit' }).click()
  await expect(graph.locator('[aria-selected=true]')).toContainText('Merge topic for review')
  await page.getByRole('tab', { name: 'Changes', exact: true }).click()
  const diff = page.locator('main .diff .code')
  await expect(diff).toContainText('from topic branch')
  const parent = page.getByRole('button', { name: 'Parent', exact: true })
  await parent.click()
  await page.getByRole('menuitemradio', { name: /^Parent 2/ }).click()
  await expect(diff).toContainText('from main branch')
  await parent.click()
  await page.getByRole('menuitemradio', { name: 'All', exact: true }).click()
  await expect(page.locator('.file-list .file-row')).toHaveCount(2)
  await expect(diff).toContainText('from main branch')
  await graph.getByText('Root for browser review', { exact: true }).click()
  await expect(diff).toContainText('original content')
  await page
    .getByRole('button', { name: /^Local Changes/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'All Commits', exact: true }).first().click()
  await expect(graph.locator('[aria-selected=true]')).toContainText('Root for browser review')
})

test('a ref update is offered separately while reviewing an older commit', async ({ page }) => {
  const graph = await openHistory(page)
  await graph.getByText('Topic change', { exact: true }).click()
  const tag = (...args: string[]) =>
    execFileSync('git', ['-c', 'tag.gpgSign=false', 'tag', ...args], {
      cwd: process.env.REPOPERCH_HISTORY_REPO!,
      env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
    })
  tag('review-marker')
  try {
    const show = page.getByRole('button', { name: /Show new history/i })
    await expect(show).toBeVisible({ timeout: 8000 })
    await expect(graph.locator('[aria-selected=true]')).toContainText('Topic change')
    await show.click()
    await expect(graph).toContainText('review-marker')
    await expect(graph.locator('[aria-selected=true]')).toContainText('Topic change')
  } finally {
    tag('-d', 'review-marker')
  }
})

test('switching checkouts while a history read is pending isolates the next view', async ({
  page,
}) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const received = page.waitForRequest('**/commits/*/changes?*')
  await page.route('**/commits/*/changes?*', async (route) => {
    await held
    await route.continue().catch(() => {})
  })
  try {
    await openHistory(page)
    await received
    await page.getByRole('button', { name: 'Open', exact: true }).click()
    await page.getByRole('option', { name: /Local \/ demo/ }).click()
    await page.getByRole('button', { name: /^Local Changes/ }).first().click()
    await expect(page.locator('main .diff .code')).toContainText('working version')
  } finally {
    release()
  }
  await expect(page.locator('main')).not.toContainText('Merge topic for review')
})

test('reconnect reconciles edits missed while the stream was offline', async ({ page }) => {
  let offline = true
  await page.route('**/events', (route) => (offline ? route.abort() : route.continue()))
  await page.goto('/')
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  const diff = page.locator('main .diff .code')
  await expect(diff).toContainText('working version')
  await expect(page.getByText(/Connection lost/)).toBeVisible()
  const path = join(process.env.REPOPERCH_TEST_REPO!, 'file with spaces.txt')
  try {
    writeFileSync(path, 'changed while disconnected\n')
    offline = false
    await expect(diff).toContainText('changed while disconnected', {
      timeout: 10000,
    })
    await expect(page.getByText(/Connection lost/)).toHaveCount(0)
  } finally {
    writeFileSync(path, 'working version\n')
  }
})

test('the live graph loads another page as the reviewer reaches the end', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByRole('option', { name: /Local \/ long-history/ }).click()
  await page.getByRole('button', { name: 'All Commits', exact: true }).first().click()
  const graph = page.getByRole('listbox', { name: 'Commit history' })
  await expect(graph).toContainText('Archive entry 125')
  const pageTwo = page.waitForResponse(
    (response) => response.url().includes('/history?cursor=') && response.ok(),
  )
  await graph.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await pageTwo
  await expect(async () => {
    await graph.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expect(graph.getByText('Archive entry 1', { exact: true })).toBeVisible({ timeout: 500 })
  }).toPass({ timeout: 5000 })
  await graph.getByText('Archive entry 1', { exact: true }).click()
  await expect(graph.locator('[aria-selected=true]')).toContainText('Archive entry 1')
})

test('plus lists only recent checkouts and closing the active tab works on the first click', async ({
  page,
}) => {
  await page.goto('/')
  const plus = page.getByRole('button', {
    name: 'Open repository',
    exact: true,
  })
  const menu = page.getByRole('menu')
  const tabs = page.locator('.repo-tab:not(.overview-tab)')
  await expect(tabs).toHaveCount(1)
  await plus.click()
  await expect(menu.getByRole('menuitem')).toHaveCount(2)
  await expect(menu).toContainText('Local / demo')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await menu.getByText('Browse folders').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await page.getByRole('option', { name: /Local \/ history/ }).click()
  await expect(tabs).toHaveCount(2)
  await page.getByRole('button', { name: 'Close Local / history', exact: true }).click()
  await expect(tabs).toHaveCount(1)
  await expect(page.locator('.repo-tab.active')).toContainText('demo')
  await page.getByRole('button', { name: 'Close Local / demo', exact: true }).click()
  await expect(tabs).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Repositories' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Repositories' })).toBeVisible()
  await plus.click()
  await expect(menu.getByRole('menuitem')).toHaveCount(3)
  await menu.getByText('Local / history').click()
  await expect(page.locator('.repo-tab.active')).toContainText('history')
  await expect(tabs).toHaveCount(1)
})

for (const width of [1440, 390]) {
  test('history refresh and retry keep the reading panes fixed at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.route('**/events', (route) => route.abort())
    await page.goto('/')
    await expect(page.locator('.commit-row').first()).toBeVisible()
    await expect(page.locator('.commit-detail .file-row').first()).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const bar = page.getByRole('contentinfo', { name: 'Workspace status' })
    await expect(bar).toHaveCount(1)
    await expect(bar.locator('.connection')).toBeVisible()
    expect(await bar.boundingBox()).toEqual({ x: 0, y: 870, width, height: 30 })
    const positions = () => page.locator('.toolbar, .graph-scroll, .commit-row:first-child, main > .divider, .inspector .tabs, aside, .body, .workspace-status').evaluateAll(
      (elements) => elements.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect()
        return [x, y, width, height]
      }),
    )
    const before = await positions()
    let fail!: () => void
    const blocked = new Promise<void>((resolve) => { fail = resolve })
    await page.route('**/history', async (route) => {
      await blocked
      await route.abort()
    }, { times: 1 })
    if (width >= 1000) {
      await expect(page.getByRole('button', { name: 'Branches', exact: true })).toBeVisible()
      await page.route('**/navigator', async (route) => {
        await blocked
        await route.continue()
      }, { times: 1 })
    } else {
      await page.getByRole('button', { name: 'More', exact: true }).click()
    }
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(bar).toContainText('Checking for new history…')
    if (width >= 1000) await expect(bar).toContainText('Updating references…')
    expect(await positions()).toEqual(before)
    fail()
    await expect(bar.getByRole('alert')).toContainText('Could not load new history')
    if (width < 1000) {
      await bar.getByRole('button', { name: 'More status messages' }).click()
      const back = bar.getByRole('button', { name: 'Previous status messages' })
      await expect(back).toBeEnabled()
      await back.click()
    }
    expect(await positions()).toEqual(before)
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByText('Checking for new history…')).toHaveCount(0)
    expect(await positions()).toEqual(before)
  })
}
