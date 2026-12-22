import { expect, test } from '@playwright/test'
import { fetchE2EState, getBaseUrl, isolateMockNetwork, randomKey, readEntitlements, registerTestUser, seedHelper } from './helpers.ts'

test.describe('Redeem code email verification gate and in-use revocation', () => {
  test('unverified account is blocked with 403; verified account redeems subscription and revocation ends entitlement', async ({ context, page }) => {
    const baseUrl = getBaseUrl()
    await isolateMockNetwork(context, baseUrl)
    const user = await registerTestUser(page, baseUrl, 'redeem')
    const code = 'E2E-SUBS-2026-TEST'
    await seedHelper(page, baseUrl, {
      op: 'create_redeem_batch',
      batchNo: 'E2EBATCH1',
      kind: 'subscription',
      code,
      credits: 200,
      planSku: 'pro-monthly-stripe',
      durationDays: 30,
    })

    // Ensure email is unverified first.
    await seedHelper(page, baseUrl, { op: 'set_email_verified', userId: user.userId, emailVerified: 0 })
    const blocked = await page.request.post(`${baseUrl}/api/commerce/redeem-code`, {
      headers: user.authHeaders,
      data: { code },
    })
    expect(blocked.status()).toBe(403)

    // Verify email and redeem successfully.
    await seedHelper(page, baseUrl, { op: 'set_email_verified', userId: user.userId, emailVerified: 1 })
    const okRedeem = await page.request.post(`${baseUrl}/api/commerce/redeem-code`, {
      headers: user.authHeaders,
      data: { code },
    })
    expect(okRedeem.ok()).toBe(true)

    const beforeRevoke = await readEntitlements(page, baseUrl, user.authHeaders)
    expect(beforeRevoke.units).toBe(200)

    const stateBefore = await fetchE2EState(page, baseUrl)
    const rec = stateBefore.redeemRecords.find((r) => r.code === code)
    expect(rec).toBeTruthy()
    expect(stateBefore.serviceWindows.some((w) => w.order_id === rec!.order_id && w.status === 'active')).toBe(true)

    // Revoke in-use subscription redeem record -> service window ends and credits reclaimed.
    await seedHelper(page, baseUrl, { op: 'revoke_redeem_record', recordId: rec!.id })
    const afterRevoke = await readEntitlements(page, baseUrl, user.authHeaders)
    expect(afterRevoke.units).toBe(0)
    const stateAfter = await fetchE2EState(page, baseUrl)
    expect(stateAfter.serviceWindows.find((w) => w.order_id === rec!.order_id)?.status).toBe('refunded')
  })
})

for (const edit of [
  { field: 'status', status: 'resolved', priority: 'normal', labels: ['Resolved', 'Normal'] },
  { field: 'priority', status: 'open', priority: 'urgent', labels: ['Open', 'Urgent'] },
] as const) {
  test(`ticket ${edit.field} changes persist only for a writer and update both views`, async ({ page, browser }) => {
    const base = getBaseUrl()
    await isolateMockNetwork(page.context(), base)
    const { userId } = await registerTestUser(page, base, 'support')
    const ticketId = randomKey('ticket')
    const url = `${base}/api/admin/tickets/${ticketId}`
    const data = { status: edit.status, priority: edit.priority }
    const read = () => seedHelper(page, base, { op: 'ticket_state', ticketId })

    const viewer = await browser.newPage()
    try {
      const { userId: viewerId } = await registerTestUser(viewer, base, 'viewer')
      await seedHelper(page, base, { op: 'create_admin_ticket', ticketId, userId, viewerId })
      const session = await (await viewer.request.get(`${base}/api/admin/session`)).json()
      expect(session.principal.roles).toEqual(['viewer'])
      expect(session.confirmToken).toBeTruthy()
      const before = await read()
      expect(before).toMatchObject({ status: 'open', priority: 'normal', edits: 0 })
      const denied = await viewer.request.patch(url, {
        headers: { Origin: base, 'X-Owner-Confirm-Token': session.confirmToken },
        data,
      })
      expect(denied.status()).toBe(403)
      expect(await denied.json()).toMatchObject({ error: 'forbidden', message: expect.stringContaining('admin.tickets.write') })
      expect(await read()).toEqual(before)
    } finally {
      await viewer.close()
    }

    await page.goto(`${base}/admin/tickets?lang=en`)
    const row = page.locator('tr').filter({ hasText: ticketId })
    await row.click()
    const status = page.getByLabel('Update ticket status')
    const priority = page.getByLabel('Update ticket priority')
    await expect(status).toHaveValue('open')
    await expect(priority).toHaveValue('normal')
    const response = page.waitForResponse(r => r.request().method() === 'PATCH')
    await (edit.field === 'status' ? status : priority).selectOption(edit[edit.field])
    const result = await response
    expect(result.status(), result.url()).toBe(200)
    expect(result.url()).toBe(url)
    expect(result.request().postDataJSON()).toEqual(data)
    expect(await result.json()).toMatchObject({ id: ticketId, ...data })

    // The row remains mounted behind the sheet. Both queries must refresh without navigation.
    await expect(status).toHaveValue(edit.status)
    await expect(priority).toHaveValue(edit.priority)
    for (const label of edit.labels) await expect(row.getByText(label, { exact: true })).toHaveCount(1)
    expect(await read()).toMatchObject({ ...data, edits: 1 })
  })
}
