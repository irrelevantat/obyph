import { connect, expect, expectLive, pairedDevices, test } from './fixtures'

test('noise raises its own alarm, pauses after it, and the settings persist', async ({
  devices,
}) => {
  const { parent } = await pairedDevices(devices)
  const alarm = parent.getByRole('alertdialog')

  // The fake microphone beeps all the time, but the alarm is off by default.
  await parent.waitForTimeout(3000)
  await expect(alarm).toBeHidden()

  await parent.getByText('Geräuschalarm', { exact: true }).click()
  await parent.getByLabel('Ab Lautstärke').fill('20')
  await parent.getByLabel('Alarm bei Geräuschen').check()
  await expect(alarm).toContainText('Das Baby ist laut!')
  await expect(alarm).toHaveAttribute('data-kind', 'noise')

  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await parent.waitForTimeout(4000)
  await expect(alarm).toBeHidden()

  await parent.reload()
  await connect(parent)
  await expectLive(parent)
  await expect(alarm).toContainText('Das Baby ist laut!')
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await parent.getByText('Geräuschalarm', { exact: true }).click()
  await expect(parent.getByLabel('Ab Lautstärke 20')).toHaveValue('20')
})

test('the loss alarm replaces a running noise alarm', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  await parent.getByText('Geräuschalarm', { exact: true }).click()
  await parent.getByLabel('Alarm bei Geräuschen').check()
  await expect(parent.getByRole('alertdialog')).toContainText('Das Baby ist laut!')
  await baby.close()
  await expect(parent.getByRole('alertdialog')).toContainText('Verbindung verloren!', {
    timeout: 12_000,
  })
})
