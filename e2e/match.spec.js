import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('phone signup announces the active form and can retry a service error', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Create an account' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create account' })
  await expect(dialog).toBeVisible()
  await page.route(
    '**/api/auth/signup',
    (route) =>
      route.fulfill({ status: 503, contentType: 'text/html', body: '<h1>Unavailable</h1>' }),
    { times: 1 },
  )
  const demo = dialog.getByRole('button', { name: 'Try as a demo fan' })
  await demo.click()
  await expect(dialog.getByRole('alert')).toContainText('Try again')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await demo.click()
  await expect(page.locator('#account')).toHaveText(/^Fan /)
})

test('a fan can sign up, predict, post, ask and sign out with a phone viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto('/')
  await expect(page.locator('#connection')).toHaveText('Connected')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Display name').fill('First fan')
  await page.getByLabel('Email').fill(crypto.randomUUID() + '@example.org')
  await page.getByLabel('Password').fill(crypto.randomUUID())
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.locator('#account')).toHaveText('First fan')
  await page.getByRole('button', { name: '6–10' }).click()
  await expect(page.locator('#picked')).toContainText('Pick saved')
  await page.getByRole('button', { name: 'Ranks' }).click()
  await expect(page.locator('#rows')).toContainText('First fan')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Who is the top scorer?' }).click()
  await expect(page.locator('#answers')).toContainText('leads this innings')
  await page.getByRole('button', { name: 'Fan chat' }).click()
  await page.getByLabel('Message', { exact: true }).fill('Great over!')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.locator('#messages')).toContainText('Great over!')
  await page.getByLabel('Message', { exact: true }).fill('you idiot')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.locator('#chat-note')).toContainText('respectful')
  await page.getByRole('button', { name: 'First fan' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.locator('#account')).toHaveText('Sign in')
  expect(errors).toEqual([])
})
test('offline reload retains a readable scorecard and reconnects', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('#connection')).toHaveText('Connected')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload()
  await expect(page.locator('#connection')).toHaveText('Connected')
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('#notice')).toContainText('last saved')
  await page.getByRole('button', { name: 'Scorecard' }).click()
  await expect(page.locator('#card')).toContainText('Total')
  await expect(page.locator('[data-bucket="11+"]')).toBeDisabled()
  await context.setOffline(false)
  await expect(page.locator('#connection')).toHaveText('Connected')
})
test('narrow and desktop layouts fit, commentary can be paused', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#connection')).toHaveText('Connected')
  for (const width of [320, 390, 768, 800, 1360]) {
    await page.setViewportSize({ width, height: 860 })
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.getByRole('button', { name: 'Pause' }).click()
  const frozen = await page.locator('#commentary').textContent()
  const cursor = await page.locator('#teams').getAttribute('data-seq')
  await expect(page.locator('#teams')).not.toHaveAttribute('data-seq', cursor, { timeout: 7000 })
  expect(await page.locator('#commentary').textContent()).toBe(frozen)
  await page.getByRole('button', { name: 'Resume' }).click()
})
test('automated accessibility check and demo fan entry', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#connection')).toHaveText('Connected')
  const scan = await new AxeBuilder({ page }).analyze()
  expect(scan.violations.map((issue) => issue.id)).toEqual([])
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Try as a demo fan' }).click()
  await expect(page.locator('#account')).toHaveText(/^Fan /)
})

test('run chart lets fans inspect an over and return to the live ball sequence', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('#connection')).toHaveText('Connected')
  await page.getByRole('button', { name: 'Run chart' }).click()
  const bars = page.locator('#bars button')
  await expect(bars).toHaveCount(10)
  await expect(page.locator('#sequence .dot').first()).toBeVisible()
  await bars.first().click()
  await expect(page.locator('#selectedOver')).toHaveText(/^Over 1 · /)
  await expect(bars.first()).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Latest over' }).click()
  const [sequence, live, aggregate, tally] = await page.evaluate(() =>
    ['#sequence', '#over', '#sum', '#tally'].map((s) => document.querySelector(s).textContent),
  )
  expect(sequence).toBe(live)
  expect(tally).toContain(aggregate + ' ·')
  await page.setViewportSize({ width: 320, height: 700 })
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(320)
  const scan = await new AxeBuilder({ page }).include('#graph').analyze()
  expect(scan.violations.map((issue) => issue.id)).toEqual([])
})

test('a rejected system alert falls back to the match page without interrupting play', async ({
  page,
}) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' })
    Notification.requestPermission = async () => 'granted'
    ServiceWorkerRegistration.prototype.showNotification = async () => {
      window.rejectedAlert = true
      throw new DOMException('Blocked by browser', 'NotAllowedError')
    }
  })
  await page.routeWebSocket(/\/ws\?matchId=demo/, (client) => {
    const server = client.connectToServer()
    server.onMessage((raw) => {
      const event = JSON.parse(raw.toString())
      if (event.type === 'ball') {
        event.wicket = true
        event.commentary = 'Caught at cover.'
      }
      client.send(JSON.stringify(event))
    })
  })
  await page.goto('/')
  await expect(page.locator('#connection')).toHaveText('Connected')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  const bell = page.getByRole('button', { name: 'Wicket alerts' })
  await expect(bell).toHaveAttribute('aria-pressed', 'false')
  await bell.click()
  await expect(page.locator('#notice')).toHaveText('Wicket! Caught at cover.', { timeout: 8000 })
  expect(await page.evaluate(() => window.rejectedAlert)).toBe(true)
  const seq = await page.locator('#teams').getAttribute('data-seq')
  await bell.click()
  await expect(page.locator('#teams')).not.toHaveAttribute('data-seq', seq, { timeout: 8000 })
  await expect(page.locator('#notice')).toHaveText('Wicket alerts are off.')
  expect(errors).toEqual([])
})
