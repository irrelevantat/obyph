import {
  connect,
  expect,
  expectLive,
  openSettings,
  openTray,
  pairedDevices,
  startBaby,
  pairingLink,
  test,
} from './fixtures'

test('the language can be switched and is remembered', async ({ devices }) => {
  const page = await devices.open(await devices.device(), '/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByRole('heading', { name: 'Where is this device?' })).toBeVisible()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByRole('button', { name: /With the baby/ }).click()
  await expect(page.getByText('No parent device paired yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByRole('button', { name: 'Deutsch' }).click()
  await expect(page.getByRole('heading', { name: 'Wo steht dieses Gerät?' })).toBeVisible()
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
  await openTray(parent, 'Technik')
  await expect(parent.getByText('Verbindung gut')).toBeVisible()
  await expect(parent.getByText(/Verzögerung \d+ ms · Verlust 0 %/)).toBeVisible()
  await baby.close()
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await expect(parent.locator('.ob-live')).toHaveText(/^Kein Signal0:\d\d$/)
  await parent.getByRole('button', { name: 'Jetzt neu verbinden' }).click()
  await startBaby(devices, babyDevice)
  await expectLive(parent)
  await expect(parent.getByRole('button', { name: 'Jetzt neu verbinden' })).toBeHidden()
})

test('a pasted link pairs a Home Screen app', async ({ devices }) => {
  const baby = await startBaby(devices, await devices.device())
  const parent = await devices.open(await devices.device(), '/#parent')
  await parent.getByLabel('Kopplungslink').fill('https://example.org/')
  await parent.getByRole('button', { name: 'Geräte koppeln' }).click()
  await expect(parent.getByText('kein gültiger Kopplungslink')).toBeVisible()
  const link = new URL(await pairingLink(baby), baby.url()).href
  await parent.getByLabel('Kopplungslink').fill(link)
  await parent.getByRole('button', { name: 'Geräte koppeln' }).click()
  await connect(parent)
  await expectLive(parent)
})

test('the alarm keeps the focus and does not flash with reduced motion', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  await parent.emulateMedia({ reducedMotion: 'reduce' })
  await openSettings(parent)
  const trigger = parent.getByRole('button', { name: 'Alarm testen' })
  await trigger.click()
  const acknowledge = parent.getByRole('button', { name: 'Alarm ausschalten' })
  await expect(parent.getByRole('alertdialog')).toHaveCSS('animation-name', 'none')
  await expect(acknowledge).toBeFocused()
  await parent.keyboard.press('Tab')
  await expect(acknowledge).toBeFocused()
  await parent.keyboard.press('Enter')
  // The alarm has closed the settings, so the way back leads to the main screen.
  await expect(trigger).toBeHidden()
  await expect(parent.getByRole('button', { name: /^Einstellungen/ })).toBeFocused()
})

test('the theme follows the device at the start and the choice while running', async ({
  devices,
}) => {
  const { parent } = await pairedDevices(devices)
  const root = parent.locator('html')
  await expect(root).toHaveAttribute('data-theme', 'night')
  await openTray(parent, 'Anzeige')
  await parent.getByRole('radio', { name: 'Rot' }).check()
  await expect(root).toHaveAttribute('data-theme', 'red')
  await expect(parent.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#080000')

  await parent.reload()
  await parent.emulateMedia({ colorScheme: 'light' })
  await expect(root).toHaveAttribute('data-theme', 'day')
  await parent.emulateMedia({ colorScheme: 'dark' })
  await expect(root).toHaveAttribute('data-theme', 'night')
  await connect(parent)
  await expect(root).toHaveAttribute('data-theme', 'red')
})

test('the alarm can be tested before connecting', async ({ devices }) => {
  const baby = await startBaby(devices, await devices.device())
  const parent = await devices.open(await devices.device(), await pairingLink(baby))
  await parent.getByRole('button', { name: 'Alarm testen' }).click()
  await expect(parent.getByRole('alertdialog', { name: 'Testalarm' })).toBeVisible()
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await expect(parent.getByRole('button', { name: 'Alarm testen' })).toBeFocused()
})
