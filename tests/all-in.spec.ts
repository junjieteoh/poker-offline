import { expect, test, type Page } from '@playwright/test'

declare global {
  interface Window {
    pokerEvents: { pushes: number; sounds: number; stops: number; peak: number }
  }
}

async function watchTable(page: Page) {
  await page.addInitScript(() => {
    const events = { pushes: 0, sounds: 0, stops: 0, peak: 0 }
    window.pokerEvents = events
    const stop = AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.stop = function (...args) {
      events.stops++
      return stop.apply(this, args)
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      events.sounds++
      for (const sample of this.buffer!.getChannelData(0))
        events.peak = Math.max(events.peak, Math.abs(sample))
      return start.apply(this, args)
    }
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (node instanceof Element && node.matches('.shove')) events.pushes++
        }
    }).observe(document, { childList: true, subtree: true })
  })
}

const events = (page: Page) => page.evaluate(() => window.pokerEvents)

test('confirmed all-ins reach both phones, with local sound, mute, and no replay', async ({
  browser,
  baseURL,
}) => {
  const host = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const guest = await browser.newPage({ viewport: { width: 360, height: 640 } })
  try {
    await Promise.all([watchTable(host), watchTable(guest)])
    await host.goto(baseURL!)
    await host.getByPlaceholder('e.g. Ace').fill('Ace')
    await host.getByRole('button', { name: 'Create private table' }).click()
    await host.getByRole('heading', { name: 'Your private table' }).waitFor()
    await guest.goto(host.url())
    await guest.getByRole('textbox', { name: 'Your nickname' }).fill('Maya')
    await guest.getByRole('button', { name: 'Enter room' }).click()
    await guest.getByRole('button', { name: 'Take seat 2', exact: true }).click()
    for (const page of [host, guest]) {
      const storedKeys = await page.evaluate(() => {
        const key = 'poker-offline:session:' + location.pathname.split('/').pop()
        return Object.keys(JSON.parse(localStorage.getItem(key)!)).toSorted()
      })
      expect(storedKeys).toEqual(['playerId', 'roomCode', 'token'])
    }
    await host.getByRole('button', { name: 'Start first hand' }).click()
    await host.getByRole('button', { name: 'Cards dealt' }).click()
    await host.getByText('Preflop', { exact: true }).waitFor({ state: 'attached' })
    const [actor, caller] = (await host.locator('.action--raise').count()) ? [host, guest] : [guest, host]
    for (const attempt of [1, 2]) {
      await actor.locator('.action--raise').click()
      await actor.locator('.quick-bets').getByText('All-in').click()
      expect(await events(actor)).toMatchObject({ pushes: attempt - 1, sounds: attempt - 1 })
      await actor.locator('.sheet-primary').click()
      for (const page of [actor, caller]) {
        await expect.poll(async () => (await events(page)).pushes).toBe(attempt)
      }
      expect((await events(actor)).sounds).toBe(attempt)
      expect((await events(actor)).stops).toBe(attempt - 1)
      if (attempt === 1) {
        await actor.getByRole('button', { name: 'Undo last action' }).click()
        await expect(actor.locator('.action--raise')).toBeEnabled()
        await expect.poll(async () => (await events(actor)).stops).toBe(1)
        await expect(caller.locator('.shove')).toHaveCount(0)
        expect(await events(caller)).toMatchObject({ pushes: 1, sounds: 0 })
      }
    }
    expect((await events(actor)).peak).toBeGreaterThan(0.05)
    expect((await events(actor)).peak).toBeLessThan(1)
    expect((await events(caller)).sounds).toBe(0)
    await caller.getByRole('button', { name: 'Table menu' }).click()
    await caller.getByRole('button', { name: /Chip sound: on/ }).click()
    await caller.emulateMedia({ reducedMotion: 'reduce' })
    await caller.reload()
    await caller.locator('.action--call').waitFor()
    expect(await events(caller)).toMatchObject({ pushes: 0, sounds: 0 })
    await caller.locator('.action--call').click()
    await expect.poll(async () => (await events(actor)).pushes).toBe(3)
    await expect.poll(async () => (await events(caller)).pushes).toBe(1)
    await expect(caller.locator('.shove svg')).toBeHidden()
    await expect(actor.locator('.shove')).toHaveCount(0)
    expect((await events(actor)).sounds).toBe(2)
    expect((await events(caller)).sounds).toBe(0)
    await expect(host.getByRole('button', { name: 'Choose winners' })).toBeVisible()
  } finally {
    await host.close()
    await guest.close()
  }
})
