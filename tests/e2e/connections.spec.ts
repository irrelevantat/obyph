import type { Page } from '@playwright/test'
import {
  connect,
  expect,
  expectLive,
  openSettings,
  openTray,
  pairedDevices,
  pairingLink,
  startBaby,
  test,
} from './fixtures'

const items = (page: Page) => page.locator('.ob-connection')
const stop = async (page: Page) => {
  await openSettings(page)
  await page.getByRole('button', { name: 'Überwachung beenden' }).click()
}
const today = () => new Date().toLocaleDateString('de', { day: 'numeric', month: 'long' })

test('one tap connects again after a drop, a reload and a closed browser', async ({ devices }) => {
  const { babyDevice, parentDevice, baby, parent } = await pairedDevices(devices)
  const expectReady = async (page: Page) => {
    await expect(page.getByRole('heading', { name: 'Bereit zum Verbinden' })).toBeVisible()
    await expect(items(page)).toHaveCount(1)
    await expect(items(page)).toContainText(/Zuletzt verbunden heute um \d\d:\d\d Uhr/)
  }

  // The connection drops, and the parent gives up for now.
  await baby.close()
  await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
  await stop(parent)
  await expectReady(parent)
  await startBaby(devices, babyDevice)
  await connect(parent)
  await expectLive(parent)

  await parent.reload()
  await expectReady(parent)
  await connect(parent)
  await expectLive(parent)

  // Without any fragment, as when the browser is opened again.
  await parent.close()
  const again = await devices.open(parentDevice, '/')
  await expectReady(again)
  await connect(again)
  await expectLive(again)
})

test('a second baby device keeps the first', async ({ devices }) => {
  const { baby, parent, parentDevice } = await pairedDevices(devices)
  await stop(parent)
  await items(parent)
    .getByRole('button', { name: /^Bearbeiten/ })
    .click()
  await parent.getByLabel('Name').fill('Kinderzimmer')
  await parent.getByRole('button', { name: 'Speichern' }).click()
  await expect(items(parent)).toContainText('Kinderzimmer')

  const other = await startBaby(devices, await devices.device())
  const link = await pairingLink(other)
  await parent.getByRole('button', { name: 'Neues Babygerät koppeln' }).click()
  await parent.getByLabel('Kopplungslink').fill(new URL(link, parent.url()).href)
  await parent.getByRole('button', { name: 'Geräte koppeln' }).click()

  // The new one is on top with the only go button, until it has connected once.
  await expect(items(parent)).toHaveCount(2)
  await expect(items(parent).first()).toContainText('Neues BabygerätNoch nicht verbunden')
  await expect(parent.locator('.ob-button-go')).toHaveCount(1)
  await expect(items(parent).first().locator('.ob-button-go')).toBeVisible()
  await connect(parent)
  await expectLive(parent)
  await expect(other.getByText('Das Elterngerät empfängt Bild und Ton.')).toBeVisible()
  await stop(parent)
  await expect(items(parent)).toHaveCount(2)
  await expect(items(parent).first()).toContainText(`Babygerät vom ${today()}`)
  await expect(items(parent).last()).toContainText('Kinderzimmer')

  // The same link again adds nothing.
  const reopened = await devices.open(parentDevice, link)
  await expect(items(reopened)).toHaveCount(2)
  await reopened.close()

  await parent.getByRole('button', { name: 'Verbinden: Kinderzimmer' }).click()
  await expectLive(parent)
  await expect(baby.getByText('Das Elterngerät empfängt Bild und Ton.')).toBeVisible()
  // The one that was used last goes to the top.
  await stop(parent)
  await expect(items(parent).first()).toContainText('Kinderzimmer')

  await parent.getByRole('button', { name: 'Zurück' }).click()
  await expect(parent.getByRole('button', { name: /Bei dir.*2 Verbindungen/ })).toBeVisible()
  await openTray(parent, 'Kopplung und Hinweis')
  await parent.getByRole('button', { name: 'Kopplung löschen' }).click()
  await expect(parent.getByText('Kopplung und alle 2 Verbindungen gelöscht.')).toBeVisible()
  await parent.getByRole('button', { name: /Bei dir/ }).click()
  await expect(parent.getByLabel('Kopplungslink')).toBeVisible()
})

test('a pairing of version 1 is in the list after the update and still connects', async ({
  devices,
}) => {
  const { parent, parentDevice } = await pairedDevices(devices)
  await stop(parent)
  // What version 1 has stored.
  await parent.evaluate(() => {
    const [{ roomId, key, pin }] = JSON.parse(
      localStorage.getItem('obyph.v1.parent.connections') ?? '[]',
    )
    localStorage.removeItem('obyph.v1.parent.connections')
    localStorage.setItem('obyph.v1.parent.pairing', JSON.stringify({ roomId, key, pin }))
  })
  await parent.close()
  const updated = await devices.open(parentDevice, '/')
  await expect(items(updated)).toHaveCount(1)
  await expect(items(updated)).toContainText('BabygerätFrüher verbunden')
  await connect(updated)
  await expectLive(updated)
})

test('a connection can be removed, and an unused link too', async ({ devices }) => {
  const { parent, link } = await pairedDevices(devices)
  await stop(parent)
  await items(parent)
    .getByRole('button', { name: /^Bearbeiten/ })
    .click()
  await parent.getByRole('button', { name: 'Zurück' }).click()
  await expect(items(parent)).toHaveCount(1)
  await items(parent)
    .getByRole('button', { name: /^Bearbeiten/ })
    .click()
  await parent.getByRole('button', { name: 'Verbindung entfernen' }).click()
  await expect(parent.getByRole('heading', { name: 'Noch nicht gekoppelt' })).toBeVisible()

  await parent.getByLabel('Kopplungslink').fill(new URL(link, parent.url()).href)
  await parent.getByRole('button', { name: 'Geräte koppeln' }).click()
  await expect(items(parent)).toContainText('Noch nicht verbunden')
  await parent.getByRole('button', { name: 'Entfernen: Neues Babygerät' }).click()
  await expect(parent.getByRole('heading', { name: 'Noch nicht gekoppelt' })).toBeVisible()
  expect(await parent.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    link.split('.')[1],
  )
})

test('when nothing connects, the stage names the new code as a way out', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  await stop(parent)
  await baby.close()
  await connect(parent)
  const stage = parent.locator('.ob-stage')
  await expect(stage).toContainText('Noch kein Bild')
  await expect(stage).not.toContainText('QR-Code')
  await expect(stage).toContainText(
    'Wurde die Kopplung am Babygerät gelöscht, scanne dort den neuen QR-Code.',
    { timeout: 40_000 },
  )
})
