import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { availableDates, displayDate } from '../../server/agent/time'

const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const pick = (page: Page, label: string) => page.getByRole('combobox', { name: label, exact: true })
const choose = async (page: Page, key: string, label: string) => {
  await pick(page, key).click()
  await page.getByRole('option', { name: label, exact: true }).click()
}
async function accessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(
    violations.map((v) => ({
      rule: v.id,
      nodes: v.nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
    })),
  ).toEqual([])
}

async function trial(page: Page, reason = 'Unreachable', language = 'English') {
  await page.goto('/')
  await btn(page, 'Try a rescue').click()
  await btn(page, reason).click()
  await page
    .getByRole('group', { name: 'Chat language' })
    .getByRole('button', { name: language, exact: true })
    .click()
  const open = async () => {
    const result = page.waitForResponse(
      (r) => r.url().endsWith('/api/desk/try') && r.request().method() === 'POST',
    )
    await btn(page, 'Open customer chat').click()
    return result
  }
  let response = await open()
  // A quick rehearsal can exhaust the ten demo openings per rolling minute.
  // Observe the same countdown and retained choice that a visitor would see.
  if (response.status() === 429) {
    const wait = Number(response.headers()['retry-after'])
    expect(wait).toBeGreaterThan(0)
    await expect(page.locator('.trial-dialog .retry-note')).toContainText('demo limit')
    await expect(btn(page, reason)).toHaveAttribute('aria-pressed', 'true')
    await expect(btn(page, 'Open customer chat')).toBeEnabled({ timeout: wait * 1000 + 4000 })
    response = await open()
  }
  expect(response.status()).toBe(200)
  await expect(page.locator('.customer-body')).toBeVisible()
}
async function send(page: Page, value: string) {
  const input = page.getByRole('textbox', { name: 'Customer message' })
  await input.fill(value)
  const res = page.waitForResponse(
    (r) => r.url().endsWith('/messages') && r.request().method() === 'POST',
    { timeout: 80000 },
  )
  await btn(page, 'Send message').click()
  expect((await res).ok()).toBeTruthy()
  await expect(page.locator('.typing-bubble')).toHaveCount(0)
}

test(
  'retries a missing lazy chunk once after a deployment',
  { tag: '@deployed' },
  async ({ page }) => {
    let failures = 0
    await page.route(/\/assets\/Desk-[^/]+\.js$/, async (route) => {
      if (!failures) {
        failures++
        await route.abort('failed')
      } else await route.continue()
    })
    await page.goto('/')
    await expect(page.locator('.stat')).toHaveCount(4)
    expect(failures).toBe(1)
    await accessibility(page)
  },
)

test('walkthrough opens the live chooser without starting or sharing a conversation', async ({
  page,
}) => {
  let starts = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/desk/try')) starts++
  })
  let release!: () => void
  const delay = new Promise<void>((done) => {
    release = done
  })
  await page.route('**/api/desk/profile', async (route) => {
    await delay
    await route.continue()
  })
  const requested = page.waitForRequest('**/api/desk/profile')
  await page.goto('/?try=1')
  await requested
  const modal = page.getByRole('dialog', { name: 'Try a rescue' })
  await expect(modal).toHaveCount(0)
  release()
  await expect(modal).toBeVisible()
  await expect(modal.getByRole('group', { name: 'Delivery issue' })).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: /Delivery overview/i })).toBeVisible()
  await expect(modal).toHaveCount(0)
  expect(starts).toBe(0)
})
test('brand, issue and status filter, shipment drawer, private role limits', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.stat')).toHaveCount(4)
  await pick(page, 'Filter by brand').click()
  const lastBrand = page.getByRole('option', { name: 'boAt', exact: true })
  // At desktop height the last option must fit clear of the scroll control.
  await expect(lastBrand).toBeInViewport({ ratio: 0.98 })
  await lastBrand.click()
  await btn(page, 'Pilot scorecard').click()
  await expect(page.getByRole('dialog')).toContainText('boAt · All time')
  await expect(page.getByRole('dialog')).toContainText('Oldest unresolved failure')
  await btn(page, 'Close').click()
  await choose(page, 'Chart measure', 'Recoveries')
  await expect(page.getByRole('heading', { name: 'Recovery activity' })).toBeVisible()
  await page.locator('.reason-list').getByText('Address issue').click()
  await expect(pick(page, 'Issue')).toContainText('Address issue')
  await expect(pick(page, 'Brand')).toContainText('boAt')
  const row = page.locator('tbody tr').first()
  await expect(row).toContainText('boAt')
  await expect(row).toContainText('Address issue')
  await row.click()
  const panel = page.getByRole('dialog')
  await expect(panel.locator('.journal li').first()).toBeVisible()
  await panel.getByRole('button', { name: 'Details' }).click()
  await expect(panel).toContainText('Courier report')
  await btn(page, 'Close').click()
  await expect(pick(page, 'Brand')).toContainText('boAt')
  await choose(page, 'Status', 'All statuses')
  await page.getByRole('link', { name: 'Brand settings' }).click()
  await expect(page.getByText('Preview mode')).toBeVisible()
  await btn(page, 'formal').click()
  await expect(page.locator('.policy-preview')).toContainText('Hello.')
  await expect(btn(page, 'Save changes')).toHaveCount(0)
  const profile = await (await page.request.get('/api/desk/profile')).json()
  expect(profile.admin).toBe(false)
  const policy = profile.policies.boAt
  const res = await page.request.post('/api/desk/policy', { data: { brand: 'boAt', policy } })
  expect(res.status()).toBe(403)
})

test('brand previews respect default language, disabled actions, timers and resets', async ({
  page,
}) => {
  await page.goto('/settings')
  const original = await pick(page, 'Brand').textContent()
  const preview = page.locator('.policy-preview')
  await choose(page, 'Example delivery issue', 'Address issue')
  await choose(page, 'Example language', 'தமிழ்')
  await expect(preview).toContainText('டெல்லிவரி')
  await btn(page, 'தமிழ்').click()
  await expect(pick(page, 'Example language')).toContainText('No preference')
  await choose(page, 'Default language', 'हिंदी')
  await expect(preview).toContainText('डेलिवरी')
  await choose(page, 'Example language', 'English')
  const address = page.getByRole('switch', { name: 'Correct an address' })
  await address.click()
  await expect(address).toHaveAttribute('aria-checked', 'false')
  await expect(preview).toContainText('speak to a person')
  await expect(preview).toContainText('STOP')
  await choose(page, 'Brand', 'boAt')
  await expect(address).toHaveAttribute('aria-checked', 'true')
  await choose(page, 'Brand', original!.trim())
  await expect(address).toHaveAttribute('aria-checked', 'false')
  await expect(pick(page, 'Default language')).toContainText('हिंदी')
  const timer = page.getByRole('spinbutton', { name: /Remind after/ })
  await timer.fill('3')
  await expect(btn(page, 'Test configuration')).toBeDisabled()
  await expect(timer).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('alert')).toContainText('between 5 and 720')
  await timer.fill('90')
  await expect(page.getByRole('alert')).toContainText('later than the reminder')
  await btn(page, 'Reset').click()
  await expect(btn(page, 'Reset')).toBeDisabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(address).toHaveAttribute('aria-checked', 'true')
  await expect(btn(page, 'Save changes')).toHaveCount(0)
  await expect(btn(page, 'Test configuration')).toBeEnabled()
  await page.setViewportSize({ width: 320, height: 740 })
  await page.locator('.brand-tools').getByRole('link', { name: 'Preview' }).click()
  await expect(preview).toBeInViewport()
  await accessibility(page)
  await page.getByRole('link', { name: 'Edit', exact: true }).click()
  await expect(page.locator('.preview-note')).toBeInViewport()
})

test(
  'handset navigation, all 300 benchmark results and trace',
  { tag: '@deployed' },
  async ({ page }) => {
    await page.setViewportSize({ width: 370, height: 800 })
    await page.goto('/')
    await expect(page.locator('.stat')).toHaveCount(4)
    await btn(page, 'Open navigation').click()
    await page.getByRole('link', { name: 'Agent lab' }).click()
    await expect(page.locator('.lab-table .pager')).toContainText('of 300')
    const run = pick(page, 'Evaluation run')
    await expect(run).toContainText('Hosted')
    await page.getByRole('button', { name: 'Tamil · Address correction · 6 of 6 passed' }).click()
    await expect(page.locator('.lab-table')).toBeFocused()
    await expect(page.locator('.lab-table tbody tr')).toHaveCount(6)
    await expect(pick(page, 'Outcome')).toContainText('Address correction')
    await page.getByRole('button', { name: 'All scenarios · 300 of 300 passed' }).click()
    await run.click()
    await page
      .getByRole('option', { name: /Offline/ })
      .first()
      .click()
    await expect(page.locator('.report-meta')).toContainText('Offline engine, simulated TMS')
    await expect(page.locator('.lab-table .pager')).toContainText('of 300')
    await btn(page, 'Compare models').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('23 / 24')
    await expect(dialog).toContainText('24 / 24')
    await expect(dialog).toContainText('மனிதர் உதவி வேண்டும்')
    expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
    await accessibility(page)
    await btn(page, 'Close').click()
    await choose(page, 'Language', 'Tamil')
    await expect(page.locator('.lab-table .pager')).toContainText('of 49')
    await page.locator('.lab-table tbody button').first().click()
    await expect(page.getByRole('dialog')).toContainText('Tamil')
    await expect(page.getByRole('dialog').locator('.journal li').first()).toBeVisible()
    await btn(page, 'Close').click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  },
)

test('access errors stay inside the dialog and keep the last key out of storage', async ({
  page,
}) => {
  let checked = 0
  await page.route('**/api/desk/session', async (route) => {
    checked++
    await route.fulfill({ status: 403, json: { error: 'ACCESS_DENIED' } })
  })
  await page.goto('/')
  await expect(page.locator('.stat')).toHaveCount(4)
  await btn(page, 'Operator menu').click()
  await page.getByRole('menuitem', { name: 'Workspace access' }).click()
  await btn(page, 'Owner access').click()
  const input = page.getByLabel('Operator key')
  await expect(input).toBeFocused()
  await input.fill('fictional-example')
  await input.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('was not accepted')
  await expect(input).toBeFocused()
  await expect(input).toHaveAttribute('type', 'password')
  await accessibility(page)
  await page.keyboard.press('Escape')
  await expect(btn(page, 'Operator menu')).toBeFocused()
  expect(
    await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage]).includes('fictional-example'),
    ),
  ).toBe(false)
  expect(checked).toBe(1)
})
test('demo shows a server-directed cooldown without retrying or losing selections', async ({
  page,
}) => {
  let requests = 0
  await page.route('**/api/desk/try', async (route) => {
    requests++
    await route.fulfill({
      status: 429,
      headers: { 'Retry-After': '3' },
      json: { error: 'TOO_MANY_REQUESTS' },
    })
  })
  await page.goto('/')
  await btn(page, 'Try a rescue').click()
  await btn(page, 'Address issue').click()
  const choice = page
    .getByRole('group', { name: 'Chat language' })
    .getByRole('button', { name: 'தமிழ்' })
  await choice.click()
  await btn(page, 'Open customer chat').click()
  await expect(page.getByRole('alert')).toContainText('demo limit')
  await expect(page.getByRole('button', { name: /Retry in [1-3]s/ })).toBeDisabled()
  await expect(btn(page, 'Open customer chat')).toBeEnabled({ timeout: 7500 })
  await expect(choice).toHaveAttribute('aria-pressed', 'true')
  await expect(btn(page, 'Address issue')).toHaveAttribute('aria-pressed', 'true')
  expect(requests).toBe(1)
})

test('routine report times live in the operator menu and delays remain visible on a phone', async ({
  page,
}) => {
  // Force both states without relying on the upstream service's availability.
  let delay = false
  await page.route('**/api/desk/profile', async (route) => {
    const response = await route.fetch({ headers: { 'Accept-Encoding': 'identity' } })
    const profile = await response.json()
    await route.fulfill({
      response,
      json: {
        ...profile,
        lastSync: new Date(Date.now() - (delay ? 360000 : 0)).toISOString(),
        pendingWrites: 0,
        blockedWrites: 0,
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('.stat')).toHaveCount(4)
  await expect(page.locator('.topbar')).not.toContainText('Reports synced')
  await expect(page.locator('.transport-alert')).toHaveCount(0)
  const operator = btn(page, 'Operator menu')
  await operator.click()
  const entry = page.getByRole('menuitem', { name: /Transport status/ })
  await expect(entry).toContainText(/Last check .+IST|Simulated TMS/)
  await accessibility(page)
  await entry.click()
  const system = page.getByRole('dialog', { name: 'Transport system' })
  await expect(system).toContainText('Last report sync')
  await expect(system).toContainText('Last verified change')
  await page.keyboard.press('Escape')
  await expect(operator).toBeFocused()
  await page.setViewportSize({ width: 320, height: 755 })
  delay = true
  await page.reload()
  await btn(page, 'Reports delayed').click()
  await expect(system).toContainText('Last scheduler check')
  await btn(page, 'Close').click()
  await operator.click()
  await expect(entry).toBeInViewport()
  await expect(page.getByRole('menuitem', { name: /Agent requests/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('shows a verified read separately from delayed writes and opens the review queue', async ({
  page,
}) => {
  // Simulate the failure counters only. Keep the actual inbox and permission checks.
  await page.route('**/api/desk/profile', async (route) => {
    // A Firefox request can advertise zstd, which a Node test process may not decode.
    const response = await route.fetch({ headers: { 'Accept-Encoding': 'identity' } })
    const profile = await response.json()
    await route.fulfill({
      response,
      json: { ...profile, lastSync: new Date().toISOString(), pendingWrites: 2, blockedWrites: 1 },
    })
  })
  await page.goto('/')
  await expect(page.locator('.stat')).toHaveCount(4)
  const status = btn(page, 'Review 1 update')
  await expect(status).toBeVisible()
  await status.click()
  const dialog = page.getByRole('dialog', { name: 'Transport system' })
  await expect(dialog).toContainText('Last report sync')
  await expect(dialog).toContainText('Last verified change')
  await expect(
    dialog.locator('dt').filter({ hasText: 'Awaiting verification' }).locator('..').locator('dd'),
  ).toHaveText('2')
  await expect(
    dialog.locator('dt').filter({ hasText: 'needs review' }).locator('..').locator('dd'),
  ).toHaveText('1')
  await accessibility(page)
  await btn(page, 'View unverified writes').click()
  await expect(pick(page, 'Queue')).toContainText('Unverified writes')
  await expect(page).toHaveURL(/inbox\?phase=unverified/)
  await expect(page.locator('.queue-items')).not.toContainText('unavailable')
})

test('search, keyboard shortcuts and operator menu work without a pointer', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.stat')).toHaveCount(4)
  const operator = btn(page, 'Operator menu')
  await operator.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Demo guide' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Explore RescueOS' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(operator).toBeFocused()
  await page.keyboard.press('Control+k')
  const search = page.getByRole('combobox', { name: 'Search by AWB, brand or city' })
  await expect(search).toBeFocused()
  const entries = page.getByRole('option')
  await expect(entries.nth(1)).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(entries.nth(1)).toHaveAttribute('aria-selected', 'true')
  const selected = (await entries.nth(1).locator('b').innerText()).split(' · ')[0]!
  await accessibility(page)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/inbox\//)
  await expect(page.locator('.conversation-id')).toContainText(selected)
})

test('previous rows remain readable and inactive until new filters load', async ({ page }) => {
  await page.goto('/shipments')
  const results = page.locator('.shipment-results')
  await expect(results.locator('tbody tr').first()).toBeVisible()
  let release!: () => void
  const pause = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/desk/cases?**', async (route) => {
    if (new URL(route.request().url()).searchParams.get('brand') === 'Wakefit') await pause
    await route.continue()
  })
  try {
    await choose(page, 'Brand', 'Wakefit')
    await expect(results).toHaveAttribute('aria-busy', 'true')
    await expect(results).toHaveJSProperty('inert', true)
    await expect(results).toHaveCSS('opacity', '1')
    await expect(page.locator('.field-search [role="status"]')).toHaveText('Updating shipments…')
    await expect(page.locator('.field-search .spin')).toBeVisible()
    await accessibility(page)
  } finally {
    release()
  }
  await expect(results).toHaveAttribute('aria-busy', 'false')
  await expect(results).toHaveJSProperty('inert', false)
  await expect(results.locator('tbody tr').first()).toContainText('Wakefit')
  await expect(page.locator('.field-search .spin')).toHaveCount(0)
})

test('keeps only named shipment filters when saving a view on this device', async ({ page }) => {
  await page.goto('/shipments')
  const search = page.getByRole('textbox', { name: 'Search shipments' })
  await choose(page, 'Brand', 'Wakefit')
  await choose(page, 'Issue', 'Address issue')
  await search.fill('Mumbai')
  await expect(page).toHaveURL(/search=Mumbai/)
  const saved = page.getByRole('button', { name: /^Saved views/ })
  await saved.click()
  await btn(page, 'Save current view').click()
  await expect(page.locator('.saved-choice')).toContainText('Wakefit · Address issue')
  const stored = await page.evaluate(() => localStorage.getItem('rescueos:shipment-views:1'))
  expect(stored).toContain('Wakefit')
  expect(stored).not.toContain('Mumbai')
  expect(stored).not.toContain('search')
  await accessibility(page)
  await btn(page, 'Close').click()
  await page.goto('/shipments')
  await saved.click()
  await page.locator('.saved-choice').click()
  await expect(pick(page, 'Brand')).toContainText('Wakefit')
  await expect(pick(page, 'Issue')).toContainText('Address issue')
  await expect(search).toHaveValue('')
  await expect(page.locator('.shipment-results')).toHaveAttribute('aria-busy', 'false')
  await btn(page, 'Remove filter · Address issue').click()
  await expect(pick(page, 'Issue')).toContainText('All issues')
  await saved.click()
  await page.getByRole('button', { name: /Remove saved view/ }).click()
  await expect(page.locator('.saved-choice')).toHaveCount(0)
  await expect(btn(page, 'Undo')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.saved-choice')).toBeFocused()
  await expect(page.locator('.saved-choice')).toContainText('Wakefit · Address issue')
})

test('switches handoff queues, preserves active filters and inspects the chart by keyboard', async ({
  page,
}) => {
  await page.goto('/')
  const filters = page.getByRole('group', { name: 'Filter handoffs' })
  const plot = page.getByRole('slider')
  await plot.focus()
  for (const key of ['Home', 'End']) {
    await plot.press(key)
    await expect(page.locator('.bar-detail')).toBeInViewport({ ratio: 0.98 })
    await expect(page.locator('.bar-detail')).toContainText('Total')
  }
  await plot.press('Escape')
  await expect(page.locator('.bar-detail')).toHaveCount(0)
  await pick(page, 'Filter by brand').click()
  await accessibility(page)
  await page.getByRole('option', { name: 'Wakefit', exact: true }).click()
  await expect(pick(page, 'Filter by brand')).toBeFocused()
  const noReply = filters.getByRole('button', { name: /No reply/ })
  await noReply.click()
  await expect(noReply).toHaveAttribute('aria-pressed', 'true')
  await btn(page, 'Open inbox').click()
  await expect(pick(page, 'Queue')).toContainText('No reply')
  await expect(page).toHaveURL(/phase=silent/)
  await expect(page).toHaveURL(/brand=Wakefit/)
})

test('checks coverage, mismatch and step-by-step replay without calling a model', async ({
  page,
}) => {
  await page.route('**/api/desk/reports', (route) =>
    route.fulfill({
      json: [
        {
          id: 'offline-sample',
          revision: '1234567',
          mode: 'offline',
          at: '2026-12-21T04:30:00.000Z',
          summary: { total: 3, passed: 2, distinct: 3, date: '2026-12-21T04:30:00.000Z' },
          results: [
            {
              id: '001',
              lang: 'en',
              expected: 'reattempt',
              actual: 'reattempt',
              pass: true,
              trace: ['Opened', 'Confirmed'],
              errors: [],
            },
            {
              id: '002',
              lang: 'en',
              expected: 'address_update',
              actual: 'address_update',
              pass: true,
              trace: ['Opened', 'Confirmed'],
              errors: [],
            },
            {
              id: '003',
              lang: 'en',
              expected: 'address_update',
              actual: 'redirect',
              pass: false,
              trace: ['Opened', 'Redirected'],
              errors: ['Outcome'],
            },
          ],
        },
      ],
    }),
  )
  await page.goto('/lab')
  const mismatch = btn(page, 'English · Address correction · 1/2 passed')
  await btn(page, 'English · Reattempt · 1 of 1 passed').focus()
  await page.keyboard.press('ArrowRight')
  await expect(mismatch).toBeFocused()
  await expect(mismatch).toHaveText('1/2')
  await accessibility(page)
  await page.keyboard.press('Enter')
  await expect(page.locator('.lab-table tbody tr')).toHaveCount(2)
  await btn(page, 'Failures only').click()
  await expect(page.locator('.lab-table tbody tr')).toHaveCount(1)
  await btn(page, 'Replay scenario 003').click()
  const step = page.locator('.replay [aria-current="step"]')
  await expect(step).toHaveText('Opened')
  await btn(page, 'Next step').click()
  await expect(step).toHaveText('Redirected')
  await accessibility(page)
  await btn(page, 'Previous step').click()
  await expect(step).toHaveText('Opened')
  await btn(page, 'Close').click()
  const first = btn(page, 'English · Reattempt · 1 of 1 passed')
  await first.focus()
  await expect(first).toBeFocused()
  await page.setViewportSize({ width: 320, height: 780 })
  await expect(page.locator('.coverage thead th').first()).toHaveText('Outcome')
  await expect(first).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(mismatch).toBeFocused()
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
})

test('narrow phone shows the whole queue and exposes all filters', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/')
  await expect(page.locator('.stat')).toHaveCount(4)
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  expect(await fits()).toBe(true)
  const chart = page.getByRole('slider')
  await chart.scrollIntoViewIfNeeded()
  await chart.focus()
  await chart.press('End')
  await expect(page.locator('.bar-detail')).toBeInViewport({ ratio: 0.95 })
  expect(await fits()).toBe(true)
  await page.goto('/shipments')
  await btn(page, 'Filters').click()
  await choose(page, 'Issue', 'Delivery deferred')
  await choose(page, 'Language', 'Tamil')
  await expect(page.locator('.shipment-results')).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('.applied')).toContainText('Tamil')
  expect(await fits()).toBe(true)
  await accessibility(page)
})

test('keyboard triage, shipment evidence and phone navigation share the same case', async ({
  page,
}) => {
  await page.goto('/inbox?phase=all')
  const queue = page.locator('.queue-item')
  await expect(queue.nth(1)).toBeVisible()
  await queue.first().focus()
  await page.keyboard.press('End')
  await expect(queue.last()).toBeFocused()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  await expect(queue.nth(1)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(queue.nth(1)).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('.thread-body')).toBeVisible()
  const tracking = (await page.locator('.conversation-id .mono').innerText()).trim()
  const timeline = page.getByRole('button', { name: /^Timeline/ })
  await timeline.click()
  await expect(page.locator('.journal li').first()).toBeVisible()
  await accessibility(page)
  await page.setViewportSize({ width: 320, height: 740 })
  await expect(page.locator('.queue')).not.toBeVisible()
  await btn(page, 'Show case details').click()
  await expect(page.getByRole('dialog').locator('.journal li').first()).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Details' }).click()
  await expect(page.getByRole('dialog')).toContainText(tracking)
  await accessibility(page)
  await btn(page, 'Close').click()
  await btn(page, 'All conversations').click()
  await expect(queue.nth(1)).toBeVisible()
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
})

test.describe('Synthetic sandbox writes', () => {
  test.skip(
    process.env.RESCUE_REHEARSAL !== '1' && process.env.SYNTHETIC_WRITES !== '1',
    'Set SYNTHETIC_WRITES=1 to use disposable sandbox cases.',
  )

  test('private brand test isolates drafts, actions and receipts from a second guest', async ({
    page,
    browser,
    baseURL,
  }) => {
    const other = await browser.newPage({ baseURL })
    try {
      await Promise.all([page.goto('/settings'), other.goto('/settings')])
      const first = await pick(page, 'Brand').textContent()
      await expect(pick(other, 'Brand')).toHaveText(first!)
      const prepaid = (p: Page) => p.getByRole('switch', { name: 'Switch to prepaid' })
      await expect(prepaid(page)).toHaveAttribute('aria-checked', 'true')
      await prepaid(page).click()
      await btn(page, 'formal').click()
      await expect(prepaid(other)).toHaveAttribute('aria-checked', 'true')
      const start = (p: Page) =>
        p.waitForResponse(
          (r) => r.url().endsWith('/api/desk/trials') && r.request().method() === 'POST',
        )
      const guests = Promise.all([start(page), start(other)])
      await Promise.all([
        btn(page, 'Test configuration').click(),
        btn(other, 'Test configuration').click(),
      ])
      const results = await guests
      expect(results.map((r) => r.status())).toEqual([200, 200])
      const ids = await Promise.all(results.map(async (r) => (await r.json()).id as string))
      expect(new Set(ids).size).toBe(2)
      const path = '/api/desk/trials/' + ids[0]
      const action = { text: 'STOP', nonce: crypto.randomUUID(), version: 1 }
      expect((await other.request.get(path)).status()).toBe(404)
      expect((await other.request.post(path + '/messages', { data: action })).status()).toBe(404)
      expect((await other.request.post(path + '/advance', { data: { version: 1 } })).status()).toBe(
        404,
      )
      expect((await other.request.get('/api/desk/cases/' + ids[0])).status()).toBe(404)
      expect(
        (
          await other.request.post('/api/eval/conversations/' + ids[0] + '/messages', {
            data: { text: 'STOP' },
          })
        ).status(),
      ).toBe(404)
      await expect(page.locator('.customer-log')).toContainText('Hello. Dellivery')
      await expect(btn(page, 'Pay online')).toHaveCount(0)
      await expect(btn(other, 'Pay online')).toBeVisible()
      await accessibility(page)
      await send(page, 'I want to pay online')
      await expect(page.locator('.test-outcome')).toContainText(
        'This brand has that action turned off.',
      )
      await expect(page.locator('.test-outcome')).toContainText('No shipment changes')
      await expect(other.locator('.test-outcome')).toContainText('Awaiting reply')
      await btn(other, 'Pay online').click()
      await expect(btn(other, 'Yes, confirm')).toBeVisible({ timeout: 35000 })
      await expect(other.locator('.test-outcome')).toContainText('No shipment changes')
      await btn(other, 'Yes, confirm').click()
      await expect(other.locator('.test-outcome')).toContainText('Prepaid requested · Verified', {
        timeout: 80000,
      })
      await expect(page.locator('.test-outcome')).toContainText('No shipment changes')
      await btn(page, 'Close').click()
      await expect(btn(page, 'Test configuration')).toBeFocused()
      await expect(prepaid(page)).toHaveAttribute('aria-checked', 'false')
      await page.reload()
      await expect(prepaid(page)).toHaveAttribute('aria-checked', 'true')
      await expect(btn(page, 'Save changes')).toHaveCount(0)
    } finally {
      await other.close()
    }
  })

  test('private brand test uses the default language and advances both timers on a narrow phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 560 })
    await page.goto('/settings')
    await choose(page, 'Brand', 'Bombay Shaving Co')
    await choose(page, 'Default language', 'தமிழ்')
    await btn(page, 'हिंदी').click()
    await page.getByRole('spinbutton', { name: /Hand over after/ }).fill('1440')
    await page.getByRole('spinbutton', { name: /Remind after/ }).fill('720')
    await page.locator('.brand-tools a').click()
    await btn(page, 'Test configuration').click()
    await expect(page.locator('.customer-log')).toContainText('டெல்லிவரி')
    await expect(pick(page, 'Language')).toContainText('தமிழ்')
    await pick(page, 'Language').click()
    await expect(page.getByRole('option')).toHaveCount(3)
    await expect(page.getByRole('option', { name: 'हिंदी' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    const reminder = btn(page, 'Skip to reminder · 720 min')
    await expect(reminder).toBeInViewport({ ratio: 1 })
    await btn(page, 'Details').click()
    await expect(page.locator('.test-sheet')).toContainText('1440 min')
    await accessibility(page)
    await page.keyboard.press('Escape')
    await accessibility(page)
    await reminder.click()
    await expect(page.locator('.test-outcome')).toContainText('Reminder sent')
    await expect(page.locator('.customer-log .bubble')).toHaveCount(2)
    await expect(btn(page, 'Skip to handoff · 1440 min')).toBeInViewport({ ratio: 1 })
    await btn(page, 'Skip to handoff · 1440 min').click()
    await expect(page.locator('.test-outcome')).toContainText('No reply after 1440 min')
    await expect(page.locator('.customer-log .bubble')).toHaveCount(2)
    await expect(page.locator('.test-clock')).toHaveCount(0)
    await btn(page, 'New test').click()
    await expect(reminder).toBeVisible()
    await expect(page.locator('.customer-log .bubble')).toHaveCount(1)
    await choose(page, 'Language', 'English')
    await expect(page.locator('.customer-log')).toContainText('Dellivery AI assistant')
    await expect(page.locator('.test-clock')).toHaveCount(0)
    await expect(page.locator('.brand-test')).toHaveJSProperty('scrollWidth', 320)
  })

  test('private brand test hands over a disabled address request without collecting details', async ({
    page,
  }) => {
    await page.goto('/settings')
    await choose(page, 'Example delivery issue', 'Address issue')
    await choose(page, 'Example language', 'English')
    await page.getByRole('switch', { name: 'Correct an address' }).click()
    await btn(page, 'Test configuration').click()
    await expect(page.locator('.customer-log')).toContainText('speak to a person')
    await expect(btn(page, 'Fix address')).toHaveCount(0)
    await send(page, 'Yes')
    await expect(page.locator('.test-outcome')).toContainText('Handed off')
    await expect(page.locator('.test-outcome')).toContainText('No shipment changes')
    await expect(page.locator('.customer-log')).not.toContainText('six-digit PIN')
    await expect(page.getByRole('textbox', { name: 'Customer message' })).toHaveCount(0)
    await expect(page.locator('.customer-end')).toContainText('No operator notified')
  })

  test('private brand test retries a lost start reply without creating another chat', async ({
    page,
  }) => {
    await page.goto('/settings')
    let first = ''
    await page.route(
      '**/api/desk/trials',
      async (route) => {
        const response = await route.fetch()
        expect(response.ok()).toBeTruthy()
        first = (await response.json()).id
        await route.abort('failed')
      },
      { times: 1 },
    )
    await btn(page, 'Test configuration').click()
    await expect(page.getByText('Couldn’t open the test')).toBeVisible()
    const seen = page.waitForResponse(
      (r) => r.url().endsWith('/api/desk/trials') && r.request().method() === 'POST',
    )
    await btn(page, 'Retry').click()
    const fresh = await seen
    expect(first).toBeTruthy()
    expect((await fresh.json()).id).toBe(first)
    await expect(page.locator('.customer-log .bubble')).toHaveCount(1)
    await send(page, 'STOP')
    await expect(page.locator('.test-outcome')).toContainText('Opted out · Verified')
    await expect(page.locator('.test-clock')).toHaveCount(0)
  })

  test('customer review → correction → one verified receipt and private scope', async ({
    page,
    browser,
  }) => {
    await trial(page)
    // A fade-in can make the first frame of a usable date picker unreadable.
    const pause = await page.addStyleTag({
      content: '.chat-edit { animation-play-state: paused !important }',
    })
    await btn(page, 'Reschedule').click()
    await expect(page.locator('.chat-edit')).toHaveCSS('opacity', '1')
    await accessibility(page)
    await pause.evaluate((el) => {
      el.parentNode?.removeChild(el)
    })
    const dates = page.locator('.chat-edit .choices').first().getByRole('button')
    await dates.last().click()
    await btn(page, 'morning').click()
    await btn(page, 'Review in chat').click()
    await expect(btn(page, 'Yes, confirm')).toBeVisible()
    await btn(page, 'Change').click()
    await btn(page, 'evening').click()
    await btn(page, 'Review in chat').click()
    await expect(page.locator('.customer-log .bubble p').last()).toContainText('evening')
    await expect(page.locator('.case-sidebar .proof')).toHaveCount(0)
    await btn(page, 'Yes, confirm').click()
    await expect(page.locator('.customer-end')).toBeVisible({ timeout: 80000 })
    await btn(page, 'Back to desk').click()
    const receipt = page.locator('.case-sidebar .proof')
    await expect(receipt).toHaveCount(1)
    await expect(receipt).toContainText('Verified receipt')
    await expect(receipt).toContainText('evening')
    await btn(page, 'View evidence').click()
    await expect(receipt).toContainText('Yes, correct')
    const id = new URL(page.url()).pathname.split('/').at(-1)
    const other = await browser.newContext()
    const origin = new URL(page.url()).origin
    try {
      expect((await other.request.get(origin + '/api/desk/cases/' + id)).status()).toBe(404)
      expect((await other.request.get(origin + '/api/chat/' + id)).status()).toBe(403)
    } finally {
      await other.close()
    }
  })

  test('walkthrough keeps the day when switching from Hinglish to Hindi before confirmation', async ({
    page,
  }) => {
    await trial(page, 'Unreachable', 'Hinglish')
    await btn(page, 'Slot chunein').click()
    const dates = page.locator('.chat-edit .choices').first().getByRole('button')
    await dates.last().click()
    await btn(page, 'subah').click()
    await btn(page, 'Chat mein check karein').click()
    const last = page.locator('.customer-log .bubble p').last()
    await expect(last).toContainText('subah')
    const chosen = await page.locator('.customer-log .mine p').last().innerText()
    const day = chosen.split(' ')[0]!
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    await send(page, 'Nahi, shaam ko')
    await expect(last).toContainText('shaam')
    await choose(page, 'Language', 'हिंदी')
    await expect(last).toContainText('शाम')
    await btn(page, 'हाँ, पुष्टि करें').click()
    await expect(page.locator('.customer-end')).toBeVisible({ timeout: 80000 })
    await btn(page, 'Back to desk').click()
    const proof = page.locator('.case-sidebar .proof')
    await expect(proof).toHaveCount(1)
    await expect(proof).toContainText(day + ' · evening IST')
    await btn(page, 'View evidence').click()
    await expect(proof).toContainText('हाँ, सही है')
    await expect(proof).toContainText('1 entry')
    await page
      .getByRole('button', { name: /^Timeline/ })
      .first()
      .click()
    await expect(page.locator('.journal')).toContainText('Delivery window corrected')
  })

  test('two tabs, operator takeover, financial guard, reply, handback and STOP', async ({
    page,
    context,
  }) => {
    await trial(page)
    const opened = context.waitForEvent('page')
    await page.getByRole('link', { name: 'Open in new tab' }).click()
    const chat = await opened
    await chat.bringToFront()
    await chat.setViewportSize({ width: 386, height: 830 })
    await expect(chat.locator('.customer-body')).toBeVisible()
    await send(chat, 'Please connect me to a human')
    await page.bringToFront()
    await btn(page, 'Back to desk').click()
    const id = new URL(page.url()).pathname.split('/').at(-1)
    const active = await (await page.request.get('/api/desk/cases/' + id)).json()
    expect(active.item.phase).toBe('human')
    await page.goto('/inbox?phase=engaged&search=' + encodeURIComponent(active.item.awb))
    await btn(page, 'Take over').click()
    // Taking ownership removes it from this filter. Keep that same thread open.
    await expect(page.locator('.queue-items')).toContainText('No conversations')
    expect(new URL(page.url()).pathname.endsWith('/' + id)).toBe(true)
    const input = page.getByRole('textbox', { name: 'Operator reply' })
    await expect(input).toBeVisible()
    await chat.bringToFront()
    await expect(chat.locator('.support-note')).toContainText('A person')
    const question = 'Can somebody help me?'
    const customerInput = chat.getByRole('textbox', { name: 'Customer message' })
    await chat.route(
      '**/api/chat/*/messages',
      async (route) => {
        const res = await route.fetch()
        expect(res.ok()).toBe(true)
        await route.abort('failed')
      },
      { times: 1 },
    )
    await customerInput.fill(question)
    await btn(chat, 'Send message').click()
    await expect(chat.getByRole('alert')).toContainText('Couldn’t confirm')
    await expect(customerInput).toHaveValue(question)
    await expect(chat.locator('.customer-log').getByText(question, { exact: true })).toHaveCount(1)
    await send(chat, question)
    await expect(chat.locator('.customer-log').getByText(question, { exact: true })).toHaveCount(1)
    await page.bringToFront()
    await expect(page.locator('.thread-body')).toContainText('Can somebody help me?')
    await input.fill('I promise a discount')
    await btn(page, 'Send operator reply').click()
    await expect(page.getByText(/Remove financial promises/)).toBeVisible()
    await expect(btn(page, 'Hand back')).toBeDisabled()
    await input.fill('I can help with the delivery time.')
    await expect(page.getByText(/Remove financial promises/)).toHaveCount(0)
    // A draft stays with its case when the operator reads a different one.
    await btn(page, 'Reset search').click()
    await choose(page, 'Queue', 'Every case')
    await page.locator('.queue-item').nth(1).click()
    await expect(page.locator('.conversation-id')).not.toContainText(active.item.awb)
    await choose(page, 'Queue', 'Assigned to me')
    await expect(input).toHaveValue('I can help with the delivery time.')
    // Drop a successful reply at the browser boundary. Retrying the unchanged
    // draft must record one operator message and one timeline event.
    await page.route(
      '**/api/desk/cases/*/operate',
      async (route) => {
        const response = await route.fetch()
        expect(response.ok()).toBe(true)
        await route.abort('failed')
      },
      { times: 1 },
    )
    await btn(page, 'Send operator reply').click()
    await expect(page.getByText(/Couldn’t confirm delivery/)).toBeVisible()
    await btn(page, 'Send operator reply').click()
    await expect(input).toHaveValue('')
    const after = await (await page.request.get('/api/desk/cases/' + id)).json()
    expect(
      after.timeline.filter((event: { label: string }) => event.label === 'Operator replied'),
    ).toHaveLength(1)
    expect(
      after.messages.filter((msg: { sender: string }) => msg.sender === 'operator'),
    ).toHaveLength(1)
    await chat.bringToFront()
    await expect(chat.locator('.customer-log')).toContainText('I can help with the delivery time.')
    await expect(chat.locator('.customer-log')).not.toContainText('discount')
    await page.bringToFront()
    await btn(page, 'Hand back').click()
    await chat.bringToFront()
    await expect(chat.locator('.customer-log')).toContainText('assistant is back')
    await btn(chat, 'Stop messages').click()
    await btn(chat, 'STOP').click()
    await expect(chat.getByText('Messages stopped', { exact: true })).toBeVisible({
      timeout: 80000,
    })
    await page.bringToFront()
    await expect(page.locator('.thread-foot')).toContainText('Opted out')
    await expect(btn(page, 'Take over')).toHaveCount(0)
  })

  test('prior payment routes to a clear operator check with no TMS request', async ({ page }) => {
    await trial(page, 'Cash unavailable')
    await send(page, 'Can you send me a payment link?')
    await expect(page.locator('.confirm-chat')).toBeVisible()
    await send(page, 'Actually I already paid by UPI')
    await expect(page.locator('.support-note')).toContainText('Waiting for the delivery team')
    await expect(page.locator('.confirm-chat')).toHaveCount(0)
    await btn(page, 'Back to desk').click()
    const sidebar = page.locator('.case-sidebar')
    await expect(sidebar).toContainText('Customer reports prior payment')
    await expect(sidebar).toContainText('Check the brand’s payment record')
    await expect(sidebar.locator('.proof')).toHaveCount(0)
    await btn(page, 'Take over').click()
    await expect(sidebar).toContainText('Customer reports prior payment')
    await btn(page, 'Hand back').click()
    await expect(sidebar).not.toContainText('Check the brand’s payment record')
  })

  test('STOP stays available while a previous message is delayed', async ({ page }) => {
    await trial(page)
    let held!: () => void
    const wait = new Promise<void>((resolve) => {
      held = resolve
    })
    let received!: () => void
    const delayed = new Promise<void>((resolve) => {
      received = resolve
    })
    await page.route('**/api/chat/*/messages', async (route) => {
      if (route.request().postDataJSON().text === 'Can you try again?') {
        received()
        await wait
      }
      await route.continue()
    })
    await page.getByRole('textbox', { name: 'Customer message' }).fill('Can you try again?')
    await btn(page, 'Send message').click()
    await delayed
    const lateReply = page.waitForResponse(
      (r) =>
        r.url().endsWith('/messages') && r.request().postDataJSON().text === 'Can you try again?',
    )
    try {
      await expect(btn(page, 'Stop messages')).toBeEnabled({ timeout: 2500 })
      await btn(page, 'Stop messages').click()
      await btn(page, 'STOP').click()
      await expect(page.locator('.customer-end')).toContainText('Messages stopped', {
        timeout: 80000,
      })
      await expect(
        page.locator('.customer-log .mine').getByText('STOP', { exact: true }),
      ).toHaveCount(1)
    } finally {
      held()
    }
    expect(await (await lateReply).json()).toEqual({ messages: [] })
    await expect(page.locator('.customer-log')).not.toContainText('Can you try again?')
    await btn(page, 'Back to desk').click()
    await expect(page.locator('.case-sidebar .proof')).toHaveCount(1)
    await expect(page.locator('.thread-foot')).toContainText('Opted out')
  })
  test('mobile Hindi payment finishes with payment pending', async ({ page }) => {
    await page.setViewportSize({ width: 370, height: 800 })
    await trial(page, 'Cash unavailable', 'हिंदी')
    await btn(page, 'ऑनलाइन भुगतान').click()
    await btn(page, 'हाँ, पुष्टि करें').click()
    await expect(page.locator('.customer-end')).toContainText('चैट समाप्त हुई', { timeout: 80000 })
    await expect(page.locator('.customer-log .bubble p').last()).toContainText('भुगतान अभी बाकी')
    await accessibility(page)
  })
  test('Tamil address review, serviceability, editable landmark and verified receipt', async ({
    page,
  }) => {
    await trial(page, 'Address issue', 'தமிழ்')
    const form = page.locator('.chat-edit')
    await btn(page, 'முகவரி மாற்று').click()
    const fields = form.locator('input')
    await fields.nth(3).fill('42')
    await fields.nth(3).blur()
    await expect(form.getByRole('alert')).toContainText('அஞ்சல்')
    await expect(fields.nth(3)).toHaveAttribute('aria-invalid', 'true')
    for (const [i, text] of ['Flat 3B, Fiction Street', 'Library', 'Chennai', '999999'].entries())
      await fields.nth(i).fill(text)
    await expect(form.getByRole('alert')).toHaveCount(0)
    await form.getByRole('button', { name: 'உரையாடலில் சரிபார்' }).click()
    await expect(page.locator('.customer-log .bubble p').last()).toContainText('சேவை இல்லை')
    await send(page, '600020')
    await expect(page.locator('.confirm-chat')).toBeVisible()
    await btn(page, 'மாற்று').click()
    await expect(fields.nth(3)).toHaveValue('600020')
    await fields.nth(1).fill('Example school')
    await form.getByRole('button', { name: 'உரையாடலில் சரிபார்' }).click()
    await expect(page.locator('.customer-log .bubble p').last()).toContainText('Example school')
    await page.locator('.confirm-chat').click()
    await expect(page.locator('.customer-end')).toContainText('உரையாடல் முடிந்தது', {
      timeout: 80000,
    })
    await btn(page, 'Back to desk').click()
    await expect(page.locator('.case-sidebar .proof')).toContainText('Verified receipt')
    await expect(page.locator('.case-sidebar .pending')).toHaveCount(0)
    await accessibility(page)
  })
  test('courier refusal is revisable and a confirmed return stays out of recoveries', async ({
    page,
  }) => {
    await trial(page, 'Refused')
    await send(page, 'I never ordered this')
    await expect(page.locator('.confirm-chat')).toBeVisible()
    await btn(page, 'Change').click()
    await expect(page.locator('.confirm-chat')).toHaveCount(0)
    await send(page, 'Please return it to the seller')
    await page.locator('.confirm-chat').click()
    await expect(page.locator('.customer-end')).toBeVisible({ timeout: 80000 })
    await btn(page, 'Back to desk').click()
    await expect(page.locator('.case-sidebar .proof')).toContainText('Verified receipt')
    const id = new URL(page.url()).pathname.split('/').at(-1)
    const read = await page.request.get('/api/desk/cases/' + id)
    const data = await read.json()
    expect(data.item.outcome).toBe('rto')
    expect(data.receipts).toHaveLength(1)
    const filter = await page.request.get('/api/desk/cases?phase=rescued&search=' + data.item.awb)
    expect((await filter.json()).total).toBe(0)
  })

  test('a disputed courier report opens from the scorecard without changing the shipment', async ({
    page,
  }) => {
    await trial(page)
    const validDay = availableDates(Date.now()).at(-1)!
    await send(page, `The delivery agent never called. Please come on ${validDay} evening.`)
    await expect(page.locator('.confirm-chat')).toBeVisible()
    await btn(page, 'Back to desk').click()
    const sidebar = page.locator('.case-sidebar')
    await expect(sidebar).toContainText('Customer disputes the report')
    await expect(sidebar.locator('.proof')).toHaveCount(0)
    await sidebar.getByRole('button', { name: /Timeline/ }).click()
    await expect(sidebar).toContainText('Customer disputes courier report')
    const id = new URL(page.url()).pathname.split('/').at(-1)
    const detail = await page.request.get('/api/desk/cases/' + id)
    const data = await detail.json()
    expect(data.item.disputed).toBe(true)
    expect(data.receipts).toHaveLength(0)
    await page.goto('/')
    await expect(page.locator('.stat')).toHaveCount(4)
    await btn(page, 'Pilot scorecard').click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Review \d/ })
      .click()
    await expect(pick(page, 'Status')).toContainText('Disputed reports')
    await expect(page.locator('tbody')).toContainText(data.item.awb)
  })

  test('phone chat switches to Hindi and recognises a native-script opt-out', async ({ page }) => {
    await page.setViewportSize({ width: 380, height: 805 })
    await trial(page, 'Cash unavailable')
    const draft = page.getByRole('textbox', { name: 'Customer message' })
    await draft.fill('Can I change the time?')
    await choose(page, 'Language', 'हिंदी')
    await expect(draft).toHaveValue('Can I change the time?')
    await expect(page.locator('.customer-log .bubble p').last()).toContainText(/[\u0900-\u097F]/)
    await send(page, 'संदेश भेजना बंद करो')
    await expect(page.locator('.customer-end')).toContainText('संदेश बंद हैं')
    await btn(page, 'Back to desk').click()
    await btn(page, 'Show case details').click()
    await expect(page.getByRole('dialog')).toContainText('Opted out')
  })
  test('hosted models answer a new question and revise an indirect preference safely', async ({
    page,
  }) => {
    test.skip(
      process.env.RESCUE_AI_TEST !== '1' || process.env.RESCUE_REHEARSAL === '1',
      'Requires a live model and a synthetic sandbox shipment.',
    )
    await page.goto('/?try=1')
    await btn(page, 'Unreachable').click()
    await btn(page, 'Open customer chat').click()
    await expect(page.locator('.customer-body')).toBeVisible()
    const last = page.locator('.customer-log .bubble p').last()
    const ref = await page
      .locator('.customer-log .bubble p')
      .filter({ hasText: '••••' })
      .first()
      .innerText()
    const tail = ref.match(/••••.{4}/)?.[0]
    expect(tail).toBeTruthy()
    await send(page, 'Which store sent this?')
    await expect(last).toContainText(tail!)
    await expect(btn(page, 'Yes, confirm')).toHaveCount(0)
    const chosen = availableDates(Date.now()).at(-1)!
    await send(page, String(Number(chosen.slice(-2))))
    await expect(last).toContainText(displayDate(chosen, 'en'))
    await send(page, 'Once my shift ends')
    await expect(last).toContainText('evening (IST)')
    await expect(btn(page, 'Yes, confirm')).toBeVisible()
    await send(page, 'Are you sure?')
    await expect(btn(page, 'Yes, confirm')).toHaveCount(0)
    await send(page, 'yes')
    await expect(page.locator('.customer-end')).toHaveCount(0)
    await send(page, 'Actually, after lunch instead')
    await expect(last).toContainText(displayDate(chosen, 'en') + ' · afternoon (IST)')
    await btn(page, 'Yes, confirm').click()
    await expect(page.locator('.customer-end')).toBeVisible({ timeout: 80000 })
    await btn(page, 'Back to desk').click()
    const sidebar = page.locator('.case-sidebar')
    await expect(sidebar.locator('.proof')).toContainText(chosen + ' · afternoon IST')
    await btn(page, 'View evidence').click()
    await expect(sidebar.locator('.proof')).toContainText('1 entry')
    await sidebar.getByRole('button', { name: /Timeline/ }).click()
    await expect(sidebar).toContainText(/Gemma|Qwen/)
    await expect(sidebar).toContainText('Time suggested')
    await expect(sidebar).toContainText(/AI wrote reply|AI wording reused/)
  })
  test('free text keeps a time preference and reviews a short day before booking', async ({
    page,
  }) => {
    // This opening offers payment or a new time. The customer's own words choose the task.
    await trial(page, 'Cash unavailable')
    const last = page.locator('.customer-log .bubble p').last()
    const chosen = availableDates(Date.now()).at(-1)!
    const day = Number(chosen.slice(-2))
    await send(page, '32nd December afternoon?')
    await expect(last).toContainText('calendar')
    await expect(last).toContainText('afternoon')
    await expect(btn(page, 'Yes, confirm')).toHaveCount(0)
    await send(page, `${day} afternoon?`)
    await expect(last).toContainText(displayDate(chosen, 'en') + ' · afternoon (IST)')
    await expect(btn(page, 'Yes, confirm')).toBeVisible()
    await send(page, 'Actually, after work would be better')
    // The local rehearsal has no provider. Live inference may suggest a
    // window for review. Either way the old afternoon must not carry over.
    await expect(last).toContainText(/morning[\s\S]*afternoon[\s\S]*evening|evening \(IST\)/i)
    await expect(last).not.toContainText('afternoon (IST)')
    await send(page, 'After lunch instead, please')
    await expect(last).toContainText(displayDate(chosen, 'en') + ' · afternoon (IST)')
    await expect(page.locator('.customer-end')).toHaveCount(0)
    await btn(page, 'Yes, confirm').click()
    await expect(page.locator('.customer-end')).toBeVisible({ timeout: 80000 })
    await btn(page, 'Back to desk').click()
    const proof = page.locator('.case-sidebar .proof')
    await expect(proof).toHaveCount(1)
    await expect(proof).toContainText(chosen + ' · afternoon IST')
    await btn(page, 'View evidence').click()
    await expect(proof).toContainText('1 entry')
  })
})

test('retries a stalled opening read without starting a rescue', async ({ page }) => {
  let reads = 0,
    starts = 0
  let resume!: () => void
  const hold = new Promise<void>((resolve) => {
    resume = resolve
  })
  page.on('request', (r) => {
    if (r.url().endsWith('/api/desk/try')) starts++
  })
  await page.route('**/api/desk/profile', async (route) => {
    if (++reads === 1) {
      await hold
      await route.abort().catch(() => {})
    } else await route.continue()
  })
  try {
    await page.goto('/')
    await expect(page.locator('.stat')).toHaveCount(4)
    expect(reads).toBe(2)
    expect(starts).toBe(0)
  } finally {
    resume()
  }
})
