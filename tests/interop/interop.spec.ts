import type { Page } from '@playwright/test'
import {
  connect,
  expect,
  expectLive,
  pairingLink,
  startBaby,
  test as base,
  type Devices,
} from '../e2e/fixtures'
import { NativeDevice, serveRelay, type Start } from './device'

// The native signaling and media code against the web app, in both roles.

const test = base.extend<{ native: (start: Start) => Promise<NativeDevice> }>({
  native: async ({ devices, browser, contextOptions }, use, testInfo) => {
    const server = await serveRelay(devices.relay)
    const running: NativeDevice[] = []
    await use(async (start) => {
      const device = await NativeDevice.start(
        start,
        devices.relay,
        server.urls,
        browser,
        contextOptions,
      )
      running.push(device)
      return device
    })
    for (const [index, device] of running.entries()) {
      if (testInfo.status !== testInfo.expectedStatus) {
        const log = [...device.events.map((line) => JSON.stringify(line)), ...device.errors]
        await testInfo.attach(`device ${index}`, { body: log.slice(-200).join('\n') })
      }
      await device.kill()
    }
    server.close()
  },
})

const LINK = `#pair=v1.${'A'.repeat(22)}.${'b'.repeat(32)}`

const expectPlaying = async (device: NativeDevice): Promise<void> => {
  await expect.poll(async () => (await device.playing()).width).toBeGreaterThan(0)
  await expect.poll(async () => (await device.playing()).sound).toBeGreaterThan(0.01)
  const { frames } = await device.playing()
  await expect.poll(async () => (await device.playing()).frames).toBeGreaterThan(frames + 5)
}

/** Sends heartbeats like the baby screen of the app will. */
const beat = (device: NativeDevice): (() => void) => {
  const send = () => device.send({ type: 'hb', level: 7, mic: true, camera: true })
  send()
  const timer = setInterval(send, 1000)
  return () => clearInterval(timer)
}

const openParent = async (devices: Devices): Promise<Page> => {
  const page = await devices.open(await devices.device(), `/${LINK}`)
  await connect(page)
  return page
}

test.describe('native parent, web baby', () => {
  test('pairs, plays video and sound, and controls the baby device', async ({
    devices,
    native,
  }) => {
    const baby = await startBaby(devices, await devices.device())
    const parent = await native({ role: 'parent', link: await pairingLink(baby) })
    await expect.poll(() => parent.isConnected).toBe(true)
    await expect(baby.getByText('Das Elterngerät empfängt Bild und Ton.')).toBeVisible()
    await expectPlaying(parent)

    // Both sides have pinned each other.
    const pin = await baby.evaluate(
      () => JSON.parse(localStorage.getItem('obyph.v1.baby.pairing') ?? '{}').pin,
    )
    expect(pin).toBe(parent.userId)
    expect(parent.pin).toMatch(/^[0-9A-Za-z]{22}$/)

    await expect
      .poll(() => parent.messages('hb').some(({ mic, camera }) => mic === true && camera === true))
      .toBe(true)
    parent.send({ type: 'setQuality', quality: 'low' })
    await expect
      .poll(() => (parent.messages('state').at(-1)?.state as { quality?: string })?.quality)
      .toBe('low')
    await expect.poll(async () => (await parent.playing()).width).toBe(320)
  })

  test('comes back after a reload of the baby page', async ({ devices, native }) => {
    const device = await devices.device()
    const baby = await startBaby(devices, device)
    const parent = await native({ role: 'parent', link: await pairingLink(baby) })
    await expectPlaying(parent)
    await baby.close()
    await expect.poll(() => parent.isConnected).toBe(false)
    await startBaby(devices, device)
    await expect.poll(() => parent.isConnected, { timeout: 40_000 }).toBe(true)
    await expect.poll(() => parent.of('stream').length).toBe(2)
    await expectPlaying(parent)
    expect(parent.of('pinned')).toHaveLength(1)
  })

  test('reconnects after a crash and a restart', async ({ devices, native }) => {
    const baby = await startBaby(devices, await devices.device())
    const link = await pairingLink(baby)
    const first = await native({ role: 'parent', link })
    await expect.poll(() => first.isConnected).toBe(true)
    const { identity, pin } = first
    await first.kill()
    const second = await native({ role: 'parent', link, identity, pin })
    await expect.poll(() => second.isConnected, { timeout: 40_000 }).toBe(true)
    await expectPlaying(second)
  })

  test('a foreign native device gets nothing after pinning', async ({ devices, native }) => {
    const baby = await startBaby(devices, await devices.device())
    const link = await pairingLink(baby)
    const parent = await native({ role: 'parent', link })
    await expect.poll(() => parent.isConnected).toBe(true)
    const intruder = await native({ role: 'parent', link })
    await baby.waitForTimeout(8000)
    expect(intruder.isConnected).toBe(false)
    expect(intruder.of('stream')).toHaveLength(0)
    expect(parent.isConnected).toBe(true)
    await expectPlaying(parent)
  })
})

test.describe('native baby, web parent', () => {
  test('pairs, streams video and sound, and obeys the parent', async ({ devices, native }) => {
    const baby = await native({ role: 'baby', link: LINK })
    const parent = await openParent(devices)
    await expect.poll(() => baby.isConnected).toBe(true)
    const stop = beat(baby)
    await expectLive(parent)
    await expect(parent.getByText('Jetzt 7')).toBeVisible()

    // The parent sends its settings as soon as it is connected.
    await expect.poll(() => baby.messages('setQuality').at(-1)?.quality).toBe('medium')
    await expect.poll(() => baby.messages('setNight').length).toBeGreaterThan(0)
    await expect.poll(() => baby.messages('setLight').length).toBeGreaterThan(0)

    // Another camera takes over without a new connection.
    baby.write({ do: 'replaceVideo' })
    await expectLive(parent)
    expect(baby.of('disconnected')).toHaveLength(0)
    stop()
  })

  test('a killed native baby raises the alarm and comes back', async ({ devices, native }) => {
    const first = await native({ role: 'baby', link: LINK })
    const parent = await openParent(devices)
    const stopFirst = beat(first)
    await expectLive(parent)
    const { identity, pin } = first
    stopFirst()
    await first.kill()
    await expect(parent.getByRole('alertdialog', { name: 'Kein Signal' })).toBeVisible()
    const second = await native({ role: 'baby', link: LINK, identity, pin })
    const stopSecond = beat(second)
    await expect(parent.getByText('Die Verbindung ist wieder da.')).toBeVisible({ timeout: 40_000 })
    await parent.getByRole('button', { name: 'Alarm ausschalten' }).click()
    await expectLive(parent)
    stopSecond()
  })

  test('stopping says goodbye at once', async ({ devices, native }) => {
    const baby = await native({ role: 'baby', link: LINK })
    const parent = await openParent(devices)
    const stop = beat(baby)
    await expectLive(parent)
    stop()
    await baby.stop()
    // Without the goodbye the alarm would come after ten seconds of silence.
    await expect(parent.getByRole('alertdialog', { name: 'Kein Signal' })).toBeVisible({
      timeout: 5000,
    })
  })

  test('sends nothing to a foreign web parent', async ({ devices, native }) => {
    const baby = await native({ role: 'baby', link: LINK, pin: 'x'.repeat(22) })
    const intruder = await openParent(devices)
    await intruder.waitForTimeout(8000)
    await expect(intruder.getByText('Verbinde …')).toBeVisible()
    expect(baby.isConnected).toBe(false)
  })
})

test('two native devices', async ({ native }) => {
  const baby = await native({ role: 'baby', link: LINK })
  const parent = await native({ role: 'parent', link: LINK })
  await expect.poll(() => parent.isConnected && baby.isConnected).toBe(true)
  await expectPlaying(parent)
  parent.send({ type: 'setLight', light: { on: true, intensity: 5 } })
  await expect.poll(() => baby.messages('setLight')).toHaveLength(1)
})
