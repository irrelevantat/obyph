import type { BrowserContext } from '@playwright/test'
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

/** Only the name of the browser. What Safari does with the network cannot be tested here. */
const asSafari = (device: BrowserContext) =>
  device.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'vendor', { get: () => 'Apple Computer, Inc.' })
  })

const inTailnet = (device: BrowserContext) =>
  device.addInitScript(() => {
    Object.defineProperty(RTCIceCandidate.prototype, 'address', { get: () => '100.101.102.103' })
  })

const turnOn = (device: BrowserContext) =>
  device.addInitScript(() => localStorage.setItem('obyph.v1.settings', '{"tailscale":true}'))

const MISSING = /Tailscale ist auf diesem Gerät nicht erreichbar/

test('only browsers that hide the address offer the switch', async ({ devices }) => {
  const home = await devices.open(await devices.device(), '/')
  await expect(home.getByText('Kopplung und Hinweis')).toBeVisible()
  await expect(home.getByText('Tailscale', { exact: true })).toHaveCount(0)
})

test('the switch shows the address of the device and is remembered', async ({ devices }) => {
  const device = await devices.device()
  await asSafari(device)
  await inTailnet(device)
  const home = await devices.open(device, '/')
  await openTray(home, 'Tailscale')
  await home.getByLabel('Über Tailscale verbinden').check()
  await expect(home.getByText('Dieses Gerät hat die Adresse 100.101.102.103.')).toBeVisible()
  await home.reload()
  await openTray(home, 'Tailscale')
  await expect(home.getByLabel('Über Tailscale verbinden')).toBeChecked()
})

test('the switch says when there is no Tailscale', async ({ devices }) => {
  const device = await devices.device()
  await asSafari(device)
  const home = await devices.open(device, '/')
  await openTray(home, 'Tailscale')
  await home.getByLabel('Über Tailscale verbinden').check()
  await expect(home.getByText(MISSING)).toBeVisible()
  await home.getByLabel('Über Tailscale verbinden').uncheck()
  await expect(home.getByText(MISSING)).toBeHidden()
})

test('without Tailscale the devices still connect, and both say what is missing', async ({
  devices,
}) => {
  const prepare = async (device: BrowserContext) => {
    await asSafari(device)
    await turnOn(device)
  }
  const { baby, parent } = await pairedDevices(devices, prepare, prepare)
  await expect(baby.getByText(MISSING)).toBeVisible()
  await openSettings(parent)
  await expect(parent.getByText(MISSING)).toBeVisible()
})

test('a denied camera on the parent device does not stop the connection', async ({ devices }) => {
  const baby = await startBaby(devices, await devices.device())
  const device = await devices.device()
  await asSafari(device)
  await turnOn(device)
  await device.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('denied', 'NotAllowedError'))
  })
  const parent = await devices.open(device, await pairingLink(baby))
  await connect(parent)
  await expectLive(parent)
})
