import { test, expect } from '@playwright/test'

test('two phones: lock, sit-out recovery, refresh, offline reconnect, and next hand', async ({
  browser,
  baseURL,
}) => {
  const a = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const b = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const host = await a.newPage(),
    guest = await b.newPage()
  try {
    await host.goto(baseURL!)
    await host.getByRole('textbox', { name: 'Your nickname', exact: true }).fill('Host')
    await host.getByRole('button', { name: 'Create private table' }).click()
    await host.getByRole('heading', { name: 'Your private table' }).waitFor()
    const url = host.url()
    await guest.goto(url)
    await guest.getByRole('textbox', { name: 'Your nickname', exact: true }).fill('Guest')
    await guest.getByRole('button', { name: 'Enter room' }).click()
    await guest.getByRole('button', { name: 'Take seat 2', exact: true }).click()
    await host.getByRole('button', { name: 'Start first hand' }).click()
    await host.getByRole('button', { name: 'Cards dealt' }).click()
    await guest.getByRole('button', { name: 'Table menu' }).click()
    await guest.getByRole('button', { name: /Sit out next hand/ }).click()
    await guest.getByRole('dialog').waitFor({ state: 'detached' })
    await expect(guest.getByText('Sitting out next hand', { exact: true })).toBeVisible()
    const actor = (await host.getByRole('button', { name: 'Fold', exact: true }).isVisible()) ? host : guest
    await actor.getByRole('button', { name: 'Fold', exact: true }).click()
    await expect(host.getByText('Guest is sitting out', { exact: true })).toBeVisible()
    await expect(host.getByRole('button', { name: 'New hand', exact: true })).toHaveCount(0)
    await guest.reload()
    await expect(guest.getByRole('button', { name: 'Return to play' })).toBeVisible()
    await b.setOffline(true)
    await expect(guest.getByText('You’re offline', { exact: true })).toBeVisible()
    await b.setOffline(false)
    await expect(guest.getByRole('button', { name: 'Return to play' })).toBeEnabled({ timeout: 15000 })
    await guest.getByRole('button', { name: 'Return to play' }).click()
    await expect(host.getByRole('button', { name: 'New hand', exact: true })).toBeVisible()
    await host.getByRole('button', { name: 'Table menu' }).click()
    await expect(host.getByRole('button', { name: /Reopen joining/ })).toBeVisible()
    await expect(host.getByText(/Rooms are saved for 30 days/)).toBeVisible()
    // Existing players remain connected while the host changes access.
    await host.getByRole('button', { name: /Reopen joining/ }).click()
    await host.getByRole('button', { name: 'New hand', exact: true }).click()
    await expect(host.getByRole('button', { name: 'Cards dealt' })).toBeVisible()
    for (const page of [host, guest]) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  } finally {
    await a.close()
    await b.close()
  }
})
