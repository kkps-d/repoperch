// End-to-end test with two packaged agents and writable Linux checkouts.
// Build gateway and first with both Compose files before running this script.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chromium, expect } from '@playwright/test'
import { request } from 'node:https'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const project = 'repoperch-check-' + randomUUID()
const origin = 'https://127.0.0.1:4317'
const password = randomUUID()
const username = 'reviewer'
const compose = (args, input) =>
  execFileSync(
    'docker',
    [
      'compose',
      '--project-name',
      project,
      '-f',
      'compose.yaml',
      '-f',
      'deploy/verify.yaml',
      ...args,
    ],
    {
      env: { ...process.env, REPOPERCH_IP: '127.0.0.1', REPOPERCH_IMAGE: 'repoperch-gateway:local' },
      input,
      encoding: 'utf8',
      timeout: 90000,
      stdio: ['pipe', 'pipe', 'inherit'],
    },
  )
const exec = (service, args, input) => compose(['exec', '-T', service, ...args], input)
let ca, cookie, csrf, pin
function api(path, body, method = body ? 'POST' : 'GET', expected = 200) {
  const headers = { Origin: origin, 'X-RepoPerch': '1' }
  if (cookie) headers.Cookie = cookie
  if (csrf) headers['X-RepoPerch-CSRF'] = csrf
  if (body) headers['Content-Type'] = 'application/json'
  return new Promise((resolve, reject) => {
    const req = request(origin + '/api/v1' + path, { ca, headers, method }, (res) => {
      if (!pin) {
        const publicKey = res.socket
          .getPeerX509Certificate()
          .publicKey.export({ type: 'spki', format: 'der' })
        pin = createHash('sha256').update(publicKey).digest('base64')
      }
      let raw = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => {
        raw += chunk
      })
      res.on('end', () => {
        try {
          const json = JSON.parse(raw)
          assert.equal(
            res.statusCode,
            expected,
            path + ' ' + res.statusCode + ' ' + (json.error?.message ?? ''),
          )
          const setCookie = res.headers['set-cookie']?.[0]
          if (setCookie) cookie = setCookie.split(';')[0]
          resolve(json.data)
        } catch (error) {
          reject(error)
        }
      })
    })
    req.on('error', reject)
    req.setTimeout(25000, () => req.destroy(new Error('Timeout ' + path)))
    req.end(body ? JSON.stringify(body) : undefined)
  })
}
async function connect(name) {
  const { gateway, code, fingerprint } = await api('/pairings', {})
  assert.equal(gateway, origin)
  exec(
    name,
    ['agent', 'pair', '--gateway', gateway, '--name', name],
    fingerprint + '\n' + code + '\n',
  )
  compose(['exec', '-T', '-d', name, 'sh', '-c', 'exec agent run >/tmp/agent.log 2>&1'])
  for (let i = 0; i < 40; i++) {
    const host = (await api('/hosts')).find((item) => item.name === name && item.online)
    if (host) return '/hosts/' + host.id
    await delay(250)
  }
  console.error(exec(name, ['tail', '-c', '1400', '/tmp/agent.log']))
  throw new Error('Agent did not connect: ' + name)
}
async function register(host) {
  const roots = await api(host + '/locations')
  const root = roots.items.find((item) => item.displayPath === '/')
  const listing = await api(host + '/browse', { handle: root.handle })
  const { handle } = listing.items.find((item) => item.name === 'sample')
  const preview = await api(host + '/inspect', { handle })
  const { target } = await api(host + '/register', { handle })
  assert.deepEqual(target, preview.checkout.target)
  const path = host + '/repositories/' + target.repo + '/worktrees/' + target.worktree
  const status = await api(path + '/status')
  assert.equal(status.counts.unstaged, 1)
  const changes = await api(path + '/changes?side=unstaged&snapshot=' + status.snapshot)
  const diff = await api(path + '/diff?comparisonId=' + changes.items[0].comparisonId)
  assert.equal(diff.after, 'changed\n')
  assert.equal((await api(path + '/history')).items.at(-1).subject, 'initial')
  return target
}
function checkoutState(name) {
  const paths = ['/sample/hello.txt', '/sample/.git/index', '/sample/.git/HEAD']
  for (const path of ['/sample', ...paths]) exec(name, ['test', '-w', path])
  return {
    files: exec(name, ['sha256sum', ...paths]),
    refs: exec(name, ['git', '-C', '/sample', 'show-ref']),
  }
}
async function checkBrowser() {
  // Trust only the ephemeral server key authenticated above, in this browser process.
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    args: ['--ignore-certificate-errors-spki-list=' + pin],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(10000)
    page.on('pageerror', (error) => console.error(error.message))
    await page.goto(origin)
    await page.getByLabel('Username').fill(username)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('button', { name: 'Open', exact: true }).click()
    await page.getByRole('option', { name: /first \/ sample/ }).click()
    // Newly opened checkouts start in All Commits, even with pending changes.
    await expect(page.getByRole('listbox', { name: 'Commit history' })).toBeVisible()
    await page.getByRole('button', { name: /^Local Changes/ }).click()
    await expect(page.locator('main .diff .code')).toContainText('changed', { timeout: 10000 })
    await page.getByRole('button', { name: 'Hosts', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('first')
    await expect(dialog).toContainText('second')
    if (process.env.REPOPERCH_PREVIEW) await page.screenshot({ path: process.env.REPOPERCH_PREVIEW })
    await page.keyboard.press('Escape')
    const button = (name) => page.getByRole('button', { name, exact: true })
    await button('Repositories').click()
    await button('Link clones').click()
    await expect(dialog).toContainText('github.com/example/sample', { timeout: 15000 })
    await button('Link').click()
    await expect(dialog.getByRole('button', { name: 'Compare', exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    const capture = async (name) => {
      if (process.env.REPOPERCH_CLONE_PREVIEWS)
        await page.screenshot({ path: process.env.REPOPERCH_CLONE_PREVIEWS + '/' + name + '.png' })
    }
    await expect(page.locator('.clone-table')).toContainText('Diverged', { timeout: 15000 })
    await capture('overview')
    await button('Compare branches').click()
    await expect(page.getByRole('heading', { name: 'Branches have diverged' })).toBeVisible()
    await expect(page.locator('.clone-commit')).toHaveCount(4)
    await capture('compare')
    await button('Swap sides').click()
    await page.locator('.clone-commit').filter({ hasText: 'second independent change' }).click()
    await expect(page.locator('.repo-tab.active')).toContainText('second')
    await expect(page.locator('main .inspector')).toContainText('second independent change')
    await page.reload()
    await page.locator('.clone-trigger').click()
    await expect(page.locator('.clone-menu')).toContainText('Diverged', { timeout: 15000 })
    await capture('menu')
    console.log(
      'Verified suggested linking, persisted groups, diverged commits, swap and cross-host inspection.',
    )
  } finally {
    await browser.close()
  }
}
try {
  compose(['up', '--wait', '--pull', 'never', '--no-build'])
  // Both fixtures start at the same image commit. Add independent local tips without
  // touching the working edit, and two equivalent remotes which must never be contacted.
  for (const name of ['first', 'second']) {
    exec(name, [
      'git',
      '-C',
      '/sample',
      'remote',
      'add',
      'origin',
      name === 'first'
        ? 'git@github.com:example/sample.git'
        : 'https://github.com/example/sample.git',
    ])
    exec(name, [
      'git',
      '-C',
      '/sample',
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '--allow-empty',
      '-m',
      name + ' independent change',
    ])
    exec(name, [
      'git',
      '-C',
      '/sample',
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '--allow-empty',
      '-m',
      name + ' follow-up',
    ])
  }
  const before = [checkoutState('first'), checkoutState('second')]
  ca = exec('gateway', ['cat', '/data/tls/ca.crt'])
  exec(
    'gateway',
    ['node', 'packages/gateway/cli.ts', 'owner-init'],
    [username, password, password, ''].join('\n'),
  )
  await api('/hosts', undefined, 'GET', 401)
  csrf = (await api('/session', { username, password })).session.csrfToken
  const first = await connect('first')
  const second = await connect('second')
  const a = await register(first)
  const b = await register(second)
  assert.notEqual(a.host, b.host)
  assert.equal((await api('/hosts')).length, 2)
  await checkBrowser()
  await api(first + '/forget', { target: a })
  assert.equal((await api(first + '/repositories')).items.length, 0)
  await api(first, undefined, 'DELETE')
  assert.equal((await api(second + '/repositories')).items.length, 1)
  await api('/session', undefined, 'DELETE')
  await api('/hosts', undefined, 'GET', 401)
  assert.deepEqual([checkoutState('first'), checkoutState('second')], before)
  console.log(
    'Passed owner login, pairing, two-host discovery, status, diff, history, forget, revoke and logout.',
  )
} catch (error) {
  compose(['logs', '--tail', '20', 'gateway'])
    .split('\n')
    .forEach((line) => console.error(line))
  throw error
} finally {
  // Never operate on the user's Compose project or persistent volume.
  compose(['down', '--volumes', '--timeout', '5'])
}
