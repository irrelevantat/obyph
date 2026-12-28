import {
  connect,
  expect,
  expectLive,
  openTray,
  pairedDevices,
  pairingLink,
  startBaby,
  test,
} from './fixtures'

test('devices pair through the link and stream video and sound', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)

  expect(parent.url()).toMatch(/#parent$/)
  await expect(baby.getByText('Das Elterngerät empfängt Bild und Ton.')).toBeVisible()
  await expect(baby.getByRole('img', { name: /QR-Code/ })).toBeHidden()
  // The fake microphone beeps once per second.
  await openTray(parent, 'Geräuschalarm')
  await expect(parent.getByText(/^Jetzt [1-9]\d+$/)).toBeVisible()
  await expect(parent.locator('.ob-col')).toHaveCount(60)
})

test('losing the baby device raises an alarm, and it reconnects without new pairing', async ({
  devices,
}) => {
  const { babyDevice, baby, parent } = await pairedDevices(devices)

  await baby.close()
  await expect(parent.getByRole('alertdialog', { name: 'Kein Signal' })).toBeVisible({
    timeout: 12_000,
  })
  await expect(parent.locator('.ob-stage')).toHaveAttribute('data-mode', 'stale')
  await expect(parent.locator('video')).toBeHidden()

  await startBaby(devices, babyDevice)
  await expect(parent.getByText('Die Verbindung ist wieder da.')).toBeVisible({ timeout: 40_000 })
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await expect(parent.getByRole('alertdialog', { name: 'Kein Signal' })).toBeHidden()
  await expectLive(parent)
})

test('a frozen baby page raises the alarm through the missing heartbeat', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  // Blocks the page while the browser keeps the connection itself alive.
  const frozen = baby.evaluate(() => {
    const end = Date.now() + 14_000
    while (Date.now() < end);
  })
  const start = Date.now()
  await expect(parent.getByRole('alertdialog', { name: 'Kein Signal' })).toBeVisible({
    timeout: 13_000,
  })
  expect(Date.now() - start).toBeGreaterThan(8000)
  await frozen
})

test('a foreign device with the link gets no stream after pinning', async ({ devices }) => {
  const { baby, parent, link } = await pairedDevices(devices)
  const intruder = await devices.open(await devices.device(), link)
  await connect(intruder)
  await intruder.waitForTimeout(8000)
  await expect(intruder.getByText('Verbinde …')).toBeVisible()
  await expectLive(parent)
  await expect(baby.getByText('Das Elterngerät empfängt Bild und Ton.')).toBeVisible()
})

test('a foreign device cannot take the place of an absent parent', async ({ devices }) => {
  const { baby, parent, parentDevice, link } = await pairedDevices(devices)
  await parent.close()
  await expect(baby.getByText('Das Elterngerät ist nicht verbunden.')).toBeVisible()
  const intruder = await devices.open(await devices.device(), link)
  await connect(intruder)
  await intruder.waitForTimeout(8000)
  await expect(intruder.getByText('Verbinde …')).toBeVisible()
  await expect(baby.getByText('Das Elterngerät ist nicht verbunden.')).toBeVisible()

  const returning = await devices.open(parentDevice, '/#parent')
  await connect(returning)
  await expect(returning.locator('.ob-live')).toHaveAttribute('data-state', 'watch', {
    timeout: 10_000,
  })
})

test('a second tab of the paired parent does not steal the stream', async ({ devices }) => {
  const { parent, parentDevice } = await pairedDevices(devices)
  const second = await devices.open(parentDevice, '/#parent')
  await connect(second)
  await second.waitForTimeout(8000)
  await expect(second.getByText('Verbinde …')).toBeVisible()
  await expectLive(parent)
})

test('resetting the pairing on the baby device locks the parent out', async ({ devices }) => {
  const { babyDevice, baby, parent, link } = await pairedDevices(devices)
  await baby.getByRole('button', { name: 'Übertragung beenden' }).click()
  await baby.getByRole('button', { name: 'Zurück' }).click()
  await openTray(baby, 'Kopplung und Hinweis')
  await baby.getByRole('button', { name: 'Kopplung löschen' }).click()
  await expect(baby.getByText('Kopplung gelöscht.')).toBeVisible()
  await baby.close()

  const next = await startBaby(devices, babyDevice)
  await expect(next.getByRole('img', { name: /QR-Code/ })).toBeVisible()
  expect(await next.evaluate(() => localStorage.getItem('obyph.v1.baby.pairing'))).not.toContain(
    link.split('.')[1],
  )
  await parent.waitForTimeout(5000)
  await expect(next.getByText('Noch kein Elterngerät gekoppelt.')).toBeVisible()
})

test('one tab per role in the same browser works', async ({ devices }) => {
  const device = await devices.device()
  const baby = await startBaby(devices, device)
  const parent = await devices.open(
    device,
    await baby.evaluate(() => {
      const { roomId, key } = JSON.parse(localStorage.getItem('obyph.v1.baby.pairing') ?? '{}')
      return `/#pair=v1.${roomId}.${key}`
    }),
  )
  await connect(parent)
  await expectLive(parent)
})

test('the first tap on the baby door leads straight to the code, later starts to the button', async ({
  devices,
}) => {
  const device = await devices.device()
  const baby = await devices.open(device, '/')
  await baby.getByRole('button', { name: /Beim Baby/ }).click()
  await expect(baby.getByRole('img', { name: /QR-Code/ })).toBeVisible()
  await expect(baby.locator('video')).toBeHidden()

  const parentDevice = await devices.device()
  const link = await pairingLink(baby)
  const parent = await devices.open(parentDevice, link)
  await connect(parent)
  await expectLive(parent)
  await expect(baby.getByRole('img', { name: /QR-Code/ })).toBeHidden()
  await expect(baby.locator('video')).toBeVisible()
  await parent.close()

  // Both devices keep their place.
  const again = await devices.open(parentDevice, '/')
  await expect(again.getByRole('heading', { name: 'Bereit zum Verbinden' })).toBeVisible()
  await again.getByRole('button', { name: 'Zurück' }).click()
  await expect(again.getByRole('button', { name: /Bei dir.*Gekoppelt/ })).toBeVisible()
  await baby.goto('/')
  await expect(baby.getByRole('heading', { name: 'Bereit zum Starten' })).toBeVisible()
})

test('denied camera access shows a clear message', async ({ devices }) => {
  const device = await devices.device()
  await device.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('denied', 'NotAllowedError'))
  })
  const page = await devices.open(device, '/#baby')
  await page.getByRole('button', { name: 'Starten' }).click()
  await expect(page.getByText('Kein Zugriff auf Kamera und Mikrofon')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Starten' })).toBeVisible()
})
