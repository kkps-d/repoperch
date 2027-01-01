import { expect, test } from '@playwright/test'

test('dragging a background repository tab animates and saves its new position', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?demo=1')
  const tabs = page.locator('[data-repo-tab]')
  const labels = tabs.locator('.repo-tab-label')
  await expect(tabs).toHaveCount(3)
  const original = await labels.allTextContents()
  const activeLabel = page.locator('.repo-tab-label[aria-current="page"]')
  const selected = await activeLabel.textContent()
  const url = page.url()
  const start = (await labels.nth(2).boundingBox())!
  const end = (await labels.first().boundingBox())!

  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(end.x + 3, start.y + start.height / 2, { steps: 8 })
  await expect(tabs.nth(2)).toHaveAttribute('data-dragging', '')
  await expect(tabs.first()).toHaveCSS('transition-property', 'translate')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(labels).toHaveText(original)
  await expect(tabs.nth(2)).not.toHaveAttribute('data-dragging', '')

  await labels.nth(2).hover()
  await page.mouse.down()
  await page.mouse.move(end.x + 3, start.y + start.height / 2, { steps: 8 })
  await page.mouse.up()
  const reordered = [original[2], original[0], original[1]]
  await expect(labels).toHaveText(reordered)
  await expect(activeLabel).toHaveText(selected!)
  await expect(page).toHaveURL(url)
  await page.reload()
  await expect(labels).toHaveText(reordered)
  await expect(activeLabel).toHaveText(selected!)
  await expect(page.locator('.tab-bar > :first-child')).toHaveText('Repositories')
})

test('live repository move commands preserve focus and honor reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByRole('option', { name: /Local \/ history/ }).click()
  await expect(page.locator('main')).toContainText('Merge topic for review')
  const tabs = page.locator('[data-repo-tab]')
  await expect(tabs).toHaveCount(2)
  const history = tabs.locator('.repo-tab-label').filter({ hasText: 'history' })
  await history.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move left' }).click()
  await expect(tabs.first()).toContainText('history')
  await expect(history).toBeFocused()
  expect(await tabs.first().evaluate((tab) => tab.getAnimations().length)).toBe(0)
  await history.press('Alt+Shift+ArrowRight')
  await expect(tabs.last()).toContainText('history')
  await expect(history).toBeFocused()
  await expect(page.locator('main')).toContainText('Merge topic for review')
})

test.describe('touch tab strip', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 800 } })

  test('dragging a grip scrolls the strip and moves the tab past hidden tabs', async ({
    page,
  }) => {
    await page.goto('/?demo=1')
    const strip = page.locator('.tab-bar')
    const tabs = strip.locator('.repo-tab-label')
    await expect(tabs).toHaveCount(3)
    const original = await tabs.allTextContents()
    const grip = tabs.first().locator('[data-tab-grip]')
    await grip.scrollIntoViewIfNeeded()
    const start = (await grip.boundingBox())!
    const bounds = (await strip.boundingBox())!
    const session = await page.context().newCDPSession(page)
    const y = start.y + start.height / 2
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: start.x + start.width / 2, y }],
    })
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: bounds.x + bounds.width - 2, y }],
    })
    await expect
      .poll(() =>
        strip.evaluate(
          (element) => element.scrollWidth - element.clientWidth - element.scrollLeft,
        ),
      )
      .toBeLessThan(2)
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    })
    await expect(tabs).toHaveText([original[1], original[2], original[0]])
  })
})
