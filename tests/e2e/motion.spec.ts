import type { Page } from '@playwright/test'
import {
  change,
  closeSettings,
  connect,
  expect,
  expectLive,
  openSettings,
  openTray,
  pairedDevices,
  roomCamera,
  limitOf,
  setLimit,
  test,
  trayOf,
  watchMotion,
} from './fixtures'

const alarmSettings = async (parent: Page) => {
  await openTray(parent, 'Bewegungsalarm')
  await expect(nowOf(parent)).toHaveText(/^Jetzt \d/)
}

const nowOf = (parent: Page) =>
  trayOf(parent, 'Bewegungsalarm').locator('.ob-strip .ob-row-between > .note').first()

test('movement raises its own alarm, pauses after it, and the settings persist', async ({
  devices,
}) => {
  const { baby, parent } = await pairedDevices(devices, roomCamera)
  const alarm = parent.getByRole('alertdialog')
  const summary = trayOf(parent, 'Bewegungsalarm').locator('summary')

  // The movement is always measured, but the alarm is off by default.
  await change(baby, { moving: true })
  await alarmSettings(parent)
  await expect(nowOf(parent)).toHaveText(/^Jetzt [1-9]/)
  await parent.waitForTimeout(3000)
  await expect(alarm).toBeHidden()
  await change(baby, { moving: false })
  await expect(nowOf(parent)).toHaveText('Jetzt 0 %')

  await watchMotion(parent)
  await expect(summary).toContainText('An, ab 1 % des Bildes')
  await parent.waitForTimeout(5000)
  await expect(alarm).toBeHidden()

  await change(baby, { moving: true })
  await expect(alarm).toContainText('Bewegung')
  await expect(alarm).toContainText(/Auf [\d,]+ % des Bildes, deine Grenze ist 1 %\./)
  await expect(alarm).toHaveAttribute('data-kind', 'motion')

  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await expect(parent.getByText(/Bewegungsalarm pausiert noch \d+ Sekunden/)).toBeVisible()
  await parent.waitForTimeout(4000)
  await expect(alarm).toBeHidden()

  await parent.reload()
  await connect(parent)
  await expectLive(parent)
  await expect(alarm).toContainText('Bewegung')
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await openTray(parent, 'Bewegungsalarm')
  await expect(parent.getByLabel('Alarm bei Bewegung')).toBeChecked()
  await expect(limitOf(parent, 'Bewegungsalarm')).toHaveAttribute('aria-valuenow', '0.01')
})

test('light, a frozen picture and another quality are no movement', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices, roomCamera)
  const alarm = parent.getByRole('alertdialog')
  const inactive = trayOf(parent, 'Bewegungsalarm').getByText('aber nicht aktiv')
  await alarmSettings(parent)
  await watchMotion(parent)

  await change(baby, { light: 1.8 })
  await parent.waitForTimeout(4000)
  await change(baby, { light: 0.5 })
  await parent.waitForTimeout(4000)
  await expect(alarm).toBeHidden()
  await expect(inactive).toBeHidden()

  // The connection and the heartbeat go on, only the picture stands still.
  await change(baby, { frozen: true })
  await expect(inactive).toBeVisible()
  await expect(parent.getByText('weil kein aktuelles Bild ankommt')).toBeVisible()
  await change(baby, { frozen: false, light: 1 })
  await expect(inactive).toBeHidden()

  await openTray(parent, 'Bild')
  await parent.getByRole('radio', { name: 'Nur Ton' }).check()
  await expect(inactive).toBeVisible()
  await expect(parent.getByText('weil nur Ton ankommt')).toBeVisible()
  await closeSettings(parent)
  await expect(parent.locator('.ob-facts')).toContainText('Bewegungsalarm nicht aktiv.')
  await expect(parent.locator('.ob-facts')).toContainText(/Letzte Bewegung ?nicht messbar/)
  await openSettings(parent)
  await parent.getByRole('radio', { name: /^Mittel 15/ }).check()
  await expect(inactive).toBeHidden()
  await expect(nowOf(parent)).toHaveText(/^Jetzt \d/)
  await parent.waitForTimeout(4000)
  await expect(alarm).toBeHidden()

  // After all of that it still works.
  await change(baby, { moving: true })
  await expect(alarm).toContainText('Bewegung')
})

test('noise replaces a running motion alarm, and loss replaces both', async ({ devices }) => {
  // The fake camera moves and the fake microphone beeps all the time.
  const { baby, parent } = await pairedDevices(devices)
  const alarm = parent.getByRole('alertdialog')
  await setLimit(parent, 20)
  await alarmSettings(parent)
  await parent.getByLabel('Mindestens so lange laut').fill('10')
  await parent.getByLabel('Alarm bei Geräuschen').check()
  await watchMotion(parent)
  await expect(alarm).toHaveAttribute('data-kind', 'motion')
  await expect(alarm).toHaveAttribute('data-kind', 'loud')
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  // Whoever is on the way to the baby is not alarmed again by its movement.
  await expect(parent.getByText('Geräusch- und Bewegungsalarm pausieren noch')).toBeVisible()
  await baby.close()
  await expect(alarm).toHaveAttribute('data-kind', 'lost')
})

test('the loss alarm replaces a running motion alarm', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  const alarm = parent.getByRole('alertdialog')
  await alarmSettings(parent)
  await watchMotion(parent)
  await expect(alarm).toHaveAttribute('data-kind', 'motion')
  await baby.close()
  await expect(alarm).toHaveAttribute('data-kind', 'lost')
})
