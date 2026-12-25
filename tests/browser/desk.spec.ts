import { test, expect, type Page } from '@playwright/test'

const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const pick = (page: Page, label: string) => page.getByRole('combobox', { name: label, exact: true })
const choose = async (page: Page, key: string, label: string) => {
  await pick(page, key).click()
  await page.getByRole('option', { name: label, exact: true }).click()
}
async function trial(page: Page, reason = 'Unreachable') {
  await page.goto('/')
  await btn(page, 'Try a rescue').click()
  await btn(page, reason).click()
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

test('brand, issue and status filter, shipment drawer, private role limits', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.stat')).toHaveCount(4)
  await choose(page, 'Filter by brand', 'boAt')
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
  await choose(page, 'Language', 'Tamil')
  await expect(page.locator('.lab-table .pager')).toContainText('of 49')
  await page.locator('.lab-table tbody button').first().click()
  await expect(page.getByRole('dialog')).toContainText('Tamil')
  await expect(page.getByRole('dialog').locator('.journal li').first()).toBeVisible()
  await btn(page, 'Close').click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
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

  test('two tabs, operator takeover, financial guard, reply, handback and STOP', async ({
    page,
    context,
  }) => {
    await trial(page)
    const opened = context.waitForEvent('page')
    await page.getByRole('link', { name: 'Open in new tab' }).click()
    const chat = await opened
    await chat.setViewportSize({ width: 386, height: 830 })
    await expect(chat.locator('.customer-body')).toBeVisible()
    await btn(page, 'Back to desk').click()
    await btn(page, 'Take over').click()
    const input = page.getByRole('textbox', { name: 'Operator reply' })
    await expect(input).toBeVisible()
    await expect(chat.locator('.support-note')).toContainText('A person')
    await send(chat, 'Can somebody help me?')
    await expect(page.locator('.thread-body')).toContainText('Can somebody help me?')
    await input.fill('I promise a discount')
    await btn(page, 'Send operator reply').click()
    await expect(page.getByText(/Remove financial promises/)).toBeVisible()
    await input.fill('I can help with the delivery time.')
    await btn(page, 'Send operator reply').click()
    await expect(chat.locator('.customer-log')).toContainText('I can help with the delivery time.')
    await expect(chat.locator('.customer-log')).not.toContainText('discount')
    await btn(page, 'Hand back').click()
    await expect(chat.locator('.customer-log')).toContainText('assistant is back')
    await btn(chat, 'Stop messages').click()
    await btn(chat, 'STOP').click()
    await expect(chat.getByText('Messages stopped', { exact: true })).toBeVisible({
      timeout: 80000,
    })
    await expect(page.locator('.thread-foot')).toContainText('Opted out')
    await expect(btn(page, 'Take over')).toHaveCount(0)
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
