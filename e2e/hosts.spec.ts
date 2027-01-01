import { test, expect, type BrowserContext, type Page, type Route } from '@playwright/test'
import type { Checkout, Host } from '@repoperch/contracts'

const owner = {
  userId: 'f66de430-2d6d-4fd8-a833-c82b1223d209',
  username: 'reviewer',
  csrfToken: 'test-csrf',
}
const observedAt = '2026-12-28T16:00:00.000Z'
const app = (host: string, displayPath: string): Checkout => ({
  target: { host, repo: 'app', worktree: 'default' },
  name: 'app',
  displayPath,
  bare: false,
  objectFormat: 'sha1',
})
const location = (name: string, handle: string, displayPath: string) => ({
  name,
  handle,
  displayPath,
})
const root = location('Projects', 'root', '/projects')
const candidate = app('east', '/projects/app')
const other = app('west', '/work/app')
const leaf = location('app', 'app', candidate.displayPath)

async function simulate(context: BrowserContext, withRepositories = false) {
  let signedIn = false
  let expireOnRefresh = false
  let hosts: Host[] = [
    { id: 'east', name: 'East', online: true, lastContact: observedAt, capabilities: [] },
    { id: 'west', name: 'West', online: true, lastContact: observedAt, capabilities: [] },
  ]
  let checkouts = withRepositories ? [candidate, other] : []
  let shownHidden = false
  const reply = (route: Route, data: unknown, fields = {}) =>
    route.fulfill({ json: { observedAt, data, ...fields } })
  const issue = (route: Route, status: number, code: string, message: string) =>
    route.fulfill({
      status,
      json: { error: { code, message, retryable: false, requestId: 'test' } },
    })
  await context.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.slice('/api/v1'.length)
    const method = request.method()
    const posted = request.postDataJSON()
    if (path === '/session' && method === 'GET')
      return reply(route, { mode: 'lan', session: signedIn ? owner : null })
    if (path === '/session' && method === 'POST') {
      if (posted.password !== 'correct password')
        return issue(route, 401, 'UNAUTHORIZED', 'Invalid credentials')
      signedIn = true
      return reply(route, { mode: 'lan', session: owner })
    }
    if (expireOnRefresh && path === '/hosts') signedIn = false
    if (!signedIn) return issue(route, 401, 'UNAUTHORIZED', 'Sign in required')
    if (method !== 'GET' && request.headers()['x-repoperch-csrf'] !== owner.csrfToken)
      return issue(route, 403, 'FORBIDDEN', 'Missing CSRF token')
    if (path === '/session' && method === 'DELETE') {
      signedIn = false
      return reply(route, { mode: 'lan', session: null })
    }
    if (path === '/session/activity') return reply(route, {})
    if (path === '/pairings')
      return reply(route, {
        code: 'T6TK-8EYQ',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        gateway: 'https://192.168.1.50:4317',
        fingerprint: 'B4:2C:26:EF',
      })
    if (path === '/hosts') return reply(route, hosts)
    const [, , id, resource, , , , read] = path.split('/')
    const host = hosts.find((item) => item.id === id)
    if (!host) return issue(route, 404, 'HOST_UNKNOWN', 'Host unavailable')
    if (!resource && method === 'PATCH') {
      host.name = posted.name
      return reply(route, host)
    }
    if (!resource && method === 'DELETE') {
      hosts = hosts.filter((item) => item !== host)
      checkouts = checkouts.filter((item) => item.target.host !== host.id)
      return reply(route, {})
    }
    if (resource === 'locations') return reply(route, { items: [root] })
    if (resource === 'browse') {
      shownHidden = posted.hidden
      const folder = posted.handle === 'root' ? root : leaf
      return reply(route, {
        location: folder,
        breadcrumbs: folder === root ? [root] : [root, leaf],
        parent: folder === root ? null : root,
        items:
          folder === root
            ? posted.cursor
              ? [{ name: 'notes.txt', kind: 'file', handle: null, candidate: false }]
              : [
                  { name: 'app', kind: 'directory', handle: leaf.handle, candidate: true },
                  ...(shownHidden
                    ? [{ name: '.secret', kind: 'file', handle: null, candidate: false }]
                    : []),
                ]
            : [],
        nextCursor: folder === root && !posted.cursor ? 'page2' : null,
      })
    }
    if (resource === 'inspect') {
      if (posted.handle !== leaf.handle)
        return issue(route, 409, 'NOT_A_REPOSITORY', 'This folder is outside a Git checkout.')
      return reply(route, { checkout: candidate, linked: [] })
    }
    if (resource === 'register') {
      if (!checkouts.includes(candidate)) checkouts.push(candidate)
      return reply(route, candidate)
    }
    if (resource === 'forget') {
      checkouts = checkouts.filter((item) => item.target.host !== posted.target.host)
      return reply(route, {})
    }
    if (resource === 'repositories' && !read)
      return reply(route, {
        items: checkouts.filter((item) => item.target.host === host.id),
        nextCursor: null,
      })
    if (!host.online) return issue(route, 503, 'HOST_OFFLINE', 'Host is offline')
    const target = app(host.id, '').target
    const metadata = { target, generation: host.id + '-snapshot' }
    const names = [host.id + '-first.txt', host.id + '-second.txt']
    if (read === 'events')
      return route.fulfill({
        contentType: 'text/event-stream',
        body: 'event: watch\ndata: live\n\n',
      })
    if (read === 'status')
      return reply(
        route,
        {
          snapshot: metadata.generation,
          head: { kind: 'unborn', branch: host.id + '-branch' },
          upstream: null,
          counts: { distinct: 2, staged: 0, unstaged: 2, conflicts: 0 },
          operation: null,
        },
        metadata,
      )
    if (read === 'changes')
      return reply(
        route,
        {
          items: names.map((name) => ({
            pathId: name,
            comparisonId: name,
            displayPath: name,
            kind: 'untracked',
            oldMode: null,
            newMode: '100644',
          })),
          nextCursor: null,
        },
        metadata,
      )
    if (read === 'diff') {
      const name = new URL(request.url()).searchParams.get('comparisonId')!
      const lines = Array.from({ length: 100 }, (_, i) => ({
        kind: 'add',
        oldLine: null,
        newLine: i + 1,
        text: name + ' line ' + (i + 1),
        ending: 'lf',
      }))
      return reply(
        route,
        {
          comparisonId: name,
          left: null,
          right: { label: 'Working tree', version: 'now', bytes: null },
          kind: 'text',
          truncated: false,
          hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: lines.length, lines }],
          before: null,
          after: lines.map((line) => line.text).join('\n') + '\n',
        },
        metadata,
      )
    }
    return issue(route, 404, 'NOT_FOUND', 'Unexpected fixture request')
  })
  return {
    expireOnRefresh: () => {
      expireOnRefresh = true
    },
    offline: (offline: boolean) => {
      hosts[0].online = !offline
    },
  }
}

async function signIn(page: Page) {
  await page.getByLabel('Username').fill('reviewer')
  await page.getByLabel('Password').fill('correct password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

test('manages hosts and browses, registers and forgets a checkout from an empty workspace', async ({
  page,
  context,
}) => {
  await simulate(context)
  await page.goto('/')
  await page.getByLabel('Username').fill('reviewer')
  await page.getByLabel('Password').fill('incorrect')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('username or password')
  await signIn(page)
  await expect(page.getByText('No repositories available')).toBeVisible()
  await page.getByRole('button', { name: 'Hosts', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const title = dialog.getByRole('heading', { name: 'Hosts', exact: true })
  await expect(title).toBeVisible()
  expect((await title.boundingBox())!.height).toBeLessThan(36)
  await dialog.getByRole('button', { name: 'Add host' }).click()
  await expect(dialog).toContainText('repoperch-agent pair --gateway https://192.168.1.50:4317')
  await expect(dialog).toContainText('T6TK-8EYQ')
  await expect(dialog).toContainText('B4:2C:26:EF')
  await dialog.getByRole('button', { name: 'Done' }).click()
  await dialog.getByRole('button', { name: /East.*0 checkouts.*Connected/ }).click()
  await dialog.getByRole('button', { name: 'Rename' }).click()
  await dialog.getByLabel('Host name').fill('Studio')
  await dialog.getByRole('button', { name: 'Save name' }).click()
  await expect(dialog).toHaveAccessibleName('Studio')
  await dialog.getByRole('button', { name: 'Browse folders' }).click()
  await expect(dialog).toHaveAccessibleName('Open repository')
  await dialog.getByRole('button', { name: 'Inspect this folder' }).click()
  await expect(dialog.getByRole('alert')).toContainText('outside a Git checkout')
  await dialog.getByRole('checkbox', { name: 'Show hidden items' }).check()
  await expect(dialog.getByText('.secret')).toBeVisible()
  await dialog.getByRole('button', { name: 'More entries' }).click()
  await expect(dialog.getByText('notes.txt')).toBeVisible()
  await dialog.getByRole('button', { name: 'app', exact: true }).dblclick()
  await expect(dialog.getByRole('navigation', { name: 'Folder path' })).toContainText('app')
  await dialog.getByRole('button', { name: 'Parent folder' }).click()
  await dialog.getByRole('group', { name: 'Folder contents' })
    .getByRole('button', { name: 'app', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Add and open' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Add and open' }).click()
  await expect(page.locator('.repo-tab.active')).toContainText('Studio/app')
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  await expect(page.locator('main')).toContainText('east-first.txt')
  await page.getByRole('button', { name: 'Hosts', exact: true }).click()
  await dialog.getByRole('button', { name: /Studio.*1 checkout.*Connected/ }).click()
  await dialog.getByRole('button', { name: 'Forget /projects/app' }).click()
  await dialog.getByRole('button', { name: 'Forget checkout' }).click()
  await expect(dialog).toContainText('No checkouts registered')
  await dialog.getByRole('button', { name: 'Revoke host' }).click()
  await dialog.getByRole('button', { name: 'Confirm revoke' }).click()
  await expect(dialog).toHaveAccessibleName('Hosts')
  await expect(dialog.getByRole('button', { name: /Studio/ })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /West/ })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByText('No repositories available')).toBeVisible()
})

test('picker clears the previous host selection when switching machines on mobile', async ({
  page,
  context,
}) => {
  await simulate(context, true)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await signIn(page)
  await page.getByRole('button', { name: 'Open repository', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Browse folders' }).click()
  const dialog = page.getByRole('dialog', { name: 'Open repository' })
  const confirm = dialog.getByRole('button', { name: 'Add and open' })
  await dialog.getByRole('button', { name: 'app', exact: true }).click()
  await expect(confirm).toBeEnabled()
  await dialog.getByRole('button', { name: 'East', exact: true }).click()
  const loaded = page.waitForResponse((response) => response.url().endsWith('/hosts/west/browse'))
  await page.getByRole('menuitemradio', { name: 'West' }).click()
  await loaded
  await expect(confirm).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'West', exact: true })).toBeVisible()
  await expect(confirm).toBeInViewport()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
})

test('keeps two same-named checkouts independent through offline recovery and session expiry', async ({
  page,
  context,
}) => {
  const fixture = await simulate(context, true)
  await page.goto('/')
  await signIn(page)
  const open = () => page.getByRole('button', { name: 'Open', exact: true }).click()
  await open()
  await page.getByRole('option', { name: /East \/ app.*\/projects\/app/ }).click()
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  const diff = page.locator('main .diff .code')
  const eastFile = page.locator('.file-row[title="east-second.txt"]')
  await eastFile.click()
  await expect(eastFile).toHaveAttribute('aria-current', 'true')
  await expect(diff).toContainText('east-second.txt line 100')
  await diff.evaluate((node) => {
    node.scrollTop = 500
  })
  await expect.poll(() => diff.evaluate((node) => node.scrollTop)).toBeGreaterThan(400)
  await open()
  await page.getByRole('option', { name: /West \/ app.*\/work\/app/ }).click()
  await page.getByRole('button', { name: /^Local Changes/ }).first().click()
  await expect(diff).toContainText('west-first.txt line 100')
  const westTab = page.locator('.repo-tab', { hasText: 'West/app' }).getByRole('button').first()
  const eastTab = page.locator('.repo-tab', { hasText: 'East/app' }).getByRole('button').first()
  fixture.offline(true)
  const refreshHosts = async (status: string) => {
    await page.getByRole('button', { name: 'Hosts', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Hosts', exact: true })
    await dialog.getByRole('button', { name: 'Refresh hosts' }).click()
    await expect(dialog.getByRole('button', { name: new RegExp('East.*' + status) })).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  }
  await refreshHosts('Offline')
  await expect(diff).toContainText('west-first.txt line 100')
  await eastTab.click()
  await expect(page.getByText('East offline · Showing cached results')).toBeVisible()
  await expect(diff).toContainText('east-second.txt line 100')
  await expect.poll(() => diff.evaluate((node) => node.scrollTop)).toBeGreaterThan(400)
  fixture.offline(false)
  await refreshHosts('Connected')
  await expect(page.getByText('East offline · Showing cached results')).toHaveCount(0)
  await expect(eastFile).toHaveAttribute('aria-current', 'true')
  await westTab.click()
  await expect(diff).toContainText('west-first.txt line 100')
  const second = await context.newPage()
  await second.goto(page.url())
  await expect(second.locator('main .diff .code')).toContainText('west-first.txt')
  // Focusing the first tab can check the session before the click reaches Refresh.
  fixture.expireOnRefresh()
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(second.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page.locator('.repo-tab')).toHaveCount(0)
  await expect(second.locator('.repo-tab')).toHaveCount(0)
})
