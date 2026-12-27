import {
  connect,
  expect,
  expectLive,
  pairedDevices,
  startBaby,
  pairingLink,
  test,
} from './fixtures'

test('the language can be switched and is remembered', async ({ devices }) => {
  const page = await devices.open(await devices.device(), '/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByRole('heading', { name: 'Baby monitor' })).toBeVisible()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByRole('button', { name: 'Baby device' }).click()
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByRole('button', { name: 'Deutsch' }).click()
  await expect(page.getByRole('heading', { name: 'Babyphone' })).toBeVisible()
})

test('manifest and icons are served', async ({ request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({ display: 'standalone', start_url: './' })
  for (const { src } of manifest.icons) expect((await request.get(`/${src}`)).ok(), src).toBe(true)
  expect((await request.get('/icon-180.png')).ok()).toBe(true)
})

test('the parent sees connection quality, and outage time with a retry button', async ({
  devices,
}) => {
  const { babyDevice, baby, parent } = await pairedDevices(devices)
  await expect(parent.getByText(/Verbindung gut · Verzögerung \d+ ms · Verlust 0 %/)).toBeVisible()
  await baby.close()
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await expect(parent.getByText(/Unterbrochen seit 0:\d\d/)).toBeVisible()
  await parent.getByRole('button', { name: 'Jetzt neu verbinden' }).click()
  await startBaby(devices, babyDevice)
  await expectLive(parent)
  await expect(parent.getByRole('button', { name: 'Jetzt neu verbinden' })).toBeHidden()
})

test('a pasted link pairs a Home Screen app', async ({ devices }) => {
  const baby = await startBaby(devices, await devices.device())
  const parent = await devices.open(await devices.device(), '/#parent')
  await parent.getByLabel('Kopplungslink').fill('https://example.org/')
  await parent.getByRole('button', { name: 'Koppeln' }).click()
  await expect(parent.getByText('kein gültiger Kopplungslink')).toBeVisible()
  const link = new URL(await pairingLink(baby), baby.url()).href
  await parent.getByLabel('Kopplungslink').fill(link)
  await parent.getByRole('button', { name: 'Koppeln' }).click()
  await connect(parent)
  await expectLive(parent)
})

test('the alarm keeps the focus and does not flash with reduced motion', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  await parent.emulateMedia({ reducedMotion: 'reduce' })
  await parent.getByText('Alarm bei Verbindungsverlust').click()
  const trigger = parent.getByRole('button', { name: 'Alarm testen' })
  await trigger.click()
  const acknowledge = parent.getByRole('button', { name: 'Alarm ausschalten' })
  await expect(parent.getByRole('alertdialog')).toHaveCSS('animation-name', 'none')
  await expect(acknowledge).toBeFocused()
  await parent.keyboard.press('Tab')
  await expect(acknowledge).toBeFocused()
  await parent.keyboard.press('Enter')
  await expect(trigger).toBeFocused()
})
