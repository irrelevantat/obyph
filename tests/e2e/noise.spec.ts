import {
  closeSettings,
  connect,
  expect,
  expectLive,
  openTray,
  pairedDevices,
  setLimit,
  test,
} from './fixtures'

test('noise raises its own alarm, pauses after it, and the settings persist', async ({
  devices,
}) => {
  const { parent } = await pairedDevices(devices)
  const alarm = parent.getByRole('alertdialog')

  // The fake microphone beeps all the time, but the alarm is off by default.
  await parent.waitForTimeout(3000)
  await expect(alarm).toBeHidden()

  await setLimit(parent, 20)
  await parent.getByLabel('Alarm bei Geräuschen').check()
  await expect(alarm).toContainText('Es ist laut')
  await expect(alarm).toContainText(/Lautstärke \d+, deine Grenze ist 20\./)
  await expect(parent.locator('.ob-alarm')).toHaveAttribute('data-kind', 'loud')

  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await closeSettings(parent)
  await expect(parent.getByText(/Geräuschalarm pausiert noch \d+ Sekunden/)).toBeVisible()
  await parent.waitForTimeout(4000)
  await expect(alarm).toBeHidden()

  await parent.reload()
  await connect(parent)
  await expectLive(parent)
  await expect(alarm).toContainText('Es ist laut')
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await openTray(parent, 'Geräuschalarm')
  await expect(parent.getByRole('slider', { name: 'Grenze' })).toHaveAttribute(
    'aria-valuenow',
    '20',
  )
  await expect(parent.getByText('An, ab Lautstärke 20')).toBeVisible()
})

test('the loss alarm replaces a running noise alarm', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  await setLimit(parent, 20)
  await parent.getByLabel('Alarm bei Geräuschen').check()
  await expect(parent.getByRole('alertdialog')).toContainText('Es ist laut')
  await baby.close()
  await expect(parent.getByRole('alertdialog')).toContainText('Kein Signal', {
    timeout: 12_000,
  })
})
