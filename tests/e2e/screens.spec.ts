import { devices as phones, type Page } from '@playwright/test'
import { expect, openTray, pairedDevices, setLimit, startBaby, test } from './fixtures'

const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = phones['iPhone 15']

const LAYOUTS = {
  phone: { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor },
  desktop: { viewport: { width: 1280, height: 900 } },
}

for (const [layout, options] of Object.entries(LAYOUTS)) {
  test.describe(`on a ${layout}`, () => {
    test.use(options)

    test('no screen scrolls sideways', async ({ devices }, info) => {
      const check = async (page: Page, name: string) => {
        await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true })
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )
        expect(overflow, name).toBe(0)
      }
      const home = await devices.open(await devices.device(), '/')
      await check(home, 'home')
      await openTray(home, 'Kopplung und Hinweis')
      await check(home, 'home-tray')
      const unlinked = await devices.open(await devices.device(), '/#parent')
      await unlinked.getByLabel('Kopplungslink').fill('https://example.org/')
      await unlinked.getByRole('button', { name: 'Geräte koppeln' }).click()
      await check(unlinked, 'parent-link')
      const unpaired = await startBaby(devices, await devices.device())
      await expect(unpaired.locator('.ob-state')).toBeInViewport()
      await check(unpaired, 'baby-pairing')

      const { babyDevice, parentDevice, baby, parent } = await pairedDevices(devices)
      await check(baby, 'baby')
      await check(parent, 'parent')
      const picture = await parent.locator('.ob-stage').boundingBox()
      const strip = await parent.locator('.ob-strip').boundingBox()
      expect((picture?.y ?? 0) + (picture?.height ?? 0)).toBeLessThan(strip?.y ?? 0)
      if (layout === 'desktop') {
        expect((strip?.y ?? 0) + (strip?.height ?? 0)).toBeLessThanOrEqual(900)
        const column = parent.locator('.ob-watch-picture')
        const hidden = await column.evaluate((e) => e.scrollHeight - e.clientHeight)
        expect(hidden, 'sound strip cut off').toBeLessThanOrEqual(0)
      }
      await setLimit(parent, 20)
      await expect(parent.locator('.ob-state')).toHaveAttribute('data-state', 'loud')
      await check(parent, 'parent-loud')
      for (const title of ['Alarm', 'Bild', 'Anzeige', 'Dunkles Zimmer', 'Technik']) {
        await openTray(parent, title)
      }
      await parent.getByLabel('Bild aufhellen').fill('3')
      await parent.getByRole('group', { name: 'N3' }).getByLabel('Vergleich').check()
      await parent.waitForTimeout(1500)
      await check(parent, 'parent-trays')
      await parent.getByRole('radio', { name: 'Rot' }).check()
      await check(parent, 'parent-red')
      await parent.getByRole('button', { name: 'Alarm testen' }).click()
      await expect(parent.getByRole('alertdialog')).toBeVisible()
      await check(parent, 'alarm')
      await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
      await baby.close()
      await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
      await expect(parent.getByText(/Unterbrochen seit/)).toBeVisible()
      await check(parent, 'parent-lost')

      await check(await devices.open(parentDevice, '/'), 'parent-ready')
      await check(await devices.open(babyDevice, '/'), 'baby-ready')
    })
  })
}
