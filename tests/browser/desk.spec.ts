import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { availableDates } from '../../server/agent/time'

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
  expect(violations.map((v) => v.id)).toEqual([])
}

async function trial(page: Page, reason = 'Unreachable', language = 'English') {
  await page.goto('/')
  await btn(page, 'Try a rescue').click()
  await btn(page, reason).click()
  await page
    .getByRole('group', { name: 'Chat language' })
    .getByRole('button', { name: language, exact: true })
    .click()
  await btn(page, 'Open customer chat').click()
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

test('retries a missing lazy chunk once after a deployment', async ({ page }) => {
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

test('handset navigation, all 300 benchmark results and trace', async ({ page }) => {
  await page.setViewportSize({ width: 370, height: 800 })
  await page.goto('/')
  await expect(page.locator('.stat')).toHaveCount(4)
  await btn(page, 'Open navigation').click()
  await page.getByRole('link', { name: 'Agent lab' }).click()
  await expect(page.locator('.lab-table .pager')).toContainText('of 300')
  const run = pick(page, 'Evaluation run')
  await expect(run).toContainText('Hosted')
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
  const status = page.locator('.live-dot')
  await expect(status).toHaveClass(/stale/)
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

test.describe('Synthetic sandbox writes', () => {
  test.skip(
    !process.env.SYNTHETIC_WRITES,
    'Set SYNTHETIC_WRITES=1 to use disposable sandbox cases.',
  )

  test('customer review → correction → one verified receipt and private scope', async ({
    page,
    browser,
  }) => {
    await trial(page)
    await btn(page, 'Reschedule').click()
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
    await send(chat, 'Can somebody help me?')
    await page.bringToFront()
    await expect(page.locator('.thread-body')).toContainText('Can somebody help me?')
    await input.fill('I promise a discount')
    await btn(page, 'Send operator reply').click()
    await expect(page.getByText(/Remove financial promises/)).toBeVisible()
    await input.fill('I can help with the delivery time.')
    await btn(page, 'Send operator reply').click()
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
    for (const [i, text] of ['Flat 3B, Fiction Street', 'Library', 'Chennai', '999999'].entries())
      await fields.nth(i).fill(text)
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
    await choose(page, 'Language', 'हिंदी')
    await expect(page.locator('.customer-log .bubble p').last()).toContainText(/[\u0900-\u097F]/)
    await send(page, 'संदेश भेजना बंद करो')
    await expect(page.locator('.customer-end')).toContainText('संदेश बंद हैं')
    await btn(page, 'Back to desk').click()
    await btn(page, 'Show case details').click()
    await expect(page.getByRole('dialog')).toContainText('Opted out')
  })
})
