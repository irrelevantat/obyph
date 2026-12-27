import { devices as phones } from '@playwright/test'
import { expect, pairedDevices, startBaby, test } from './fixtures'

test.describe('on a phone', () => {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = phones['iPhone 15']
  test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor })

  test('no screen scrolls sideways', async ({ devices }, info) => {
    const check = async (page: Awaited<ReturnType<typeof startBaby>>, name: string) => {
      await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true })
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, name).toBe(0)
    }
    const home = await devices.open(await devices.device(), '/')
    await check(home, 'home')
    const unpaired = await startBaby(devices, await devices.device())
    await check(unpaired, 'baby-pairing')
    const { baby, parent } = await pairedDevices(devices)
    await check(baby, 'baby')
    await check(parent, 'parent')
    await parent.getByText('Nachtlabor', { exact: true }).click()
    await parent.getByRole('group', { name: 'N3' }).getByLabel('Einschalten').check()
    await parent.getByRole('group', { name: 'N3' }).getByLabel('Vergleich').check()
    await parent.waitForTimeout(1500)
    await check(parent, 'night-lab')
    await parent.getByText('Alarm bei Verbindungsverlust').click()
    await parent.getByRole('button', { name: 'Alarm testen' }).click()
    await expect(parent.getByRole('alertdialog')).toBeVisible()
    await check(parent, 'alarm')
  })
})
